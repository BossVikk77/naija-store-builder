import { randomToken } from "./util.ts";

export type Cart = Map<number, number>; // variant id to quantity

export interface Zone {
	id: number;
	state: string;
	name: string;
	fee_kobo: number;
	bulky_fee_kobo: number | null;
	time: string;
	pickup: number;
	active: number;
}

export interface Order {
	id: number;
	token: string;
	pay_ref: string;
	pay_url: string | null;
	status: string;
	issue: string;
	name: string;
	phone: string;
	phone2: string;
	email: string;
	area: string;
	pickup: number;
	address: string;
	landmark: string;
	note: string;
	items_kobo: number;
	fee_kobo: number;
	total_kobo: number;
	created_at: number;
	paid_at: number | null;
	paid_kobo: number | null;
	stock_taken: number;
	refund_try: number;
	email_error: string;
	customer_id: number | null;
}

export interface OrderItem {
	variant_id: number;
	name: string;
	label: string;
	price_kobo: number;
	qty: number;
}

export interface CartLine extends OrderItem {
	product_id: number;
	delivery: string;
	problem: string;
}

export interface ZoneOption extends Zone {
	fee: number;
}

export const MAX_QTY = 99;
const MAX_LINES = 30;

export function readCart(request: Request): Cart {
	const cart: Cart = new Map();
	const raw = /(?:^|;\s*)cart=([\d.-]*)/.exec(request.headers.get("Cookie") ?? "")?.[1] ?? "";
	for (const part of raw.split("-").slice(0, MAX_LINES)) {
		const match = /^(\d{1,9})\.(\d{1,2})$/.exec(part);
		if (match && Number(match[2]) > 0) cart.set(Number(match[1]), Number(match[2]));
	}
	return cart;
}

/** Only item numbers and quantities, so the page may read it to show the number on the cart. */
export function cartCookie(cart: Cart, secure: boolean): string {
	const value = [...cart]
		.slice(0, MAX_LINES)
		.map(([id, qty]) => `${id}.${qty}`)
		.join("-");
	return `cart=${value}; Path=/; SameSite=Lax; Max-Age=${value ? 2592000 : 0}${secure ? "; Secure" : ""}`;
}

/** Looks up today's names, prices and stock. The browser only ever supplies ids and quantities. */
export async function cartLines(db: D1Database, cart: Cart): Promise<CartLine[]> {
	if (cart.size === 0) return [];
	const marks = [...cart].map(() => "?").join(",");
	const { results } = await db
		.prepare(
			`SELECT v.id variant_id, v.label, v.price_kobo, v.stock, v.active AND p.active active,
			        p.id product_id, p.name, p.delivery
			 FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id IN (${marks})`,
		)
		.bind(...cart.keys())
		.all<Omit<CartLine, "qty" | "problem"> & { stock: number | null; active: number }>();
	const found = new Map(results.map((row) => [row.variant_id, row]));
	return [...cart].flatMap(([id, qty]) => {
		const row = found.get(id);
		if (!row) return [];
		let problem = "";
		if (!row.active || row.delivery === "ask")
			problem = "This item can't be bought online. Please remove it.";
		else if (row.stock === 0) problem = "Sold out. Please remove it.";
		else if (row.stock !== null && row.stock < qty)
			problem = `Only ${row.stock} left. Please reduce the quantity.`;
		return [{ ...row, qty, problem }];
	});
}

export function itemsTotal(lines: OrderItem[]): number {
	return lines.reduce((sum, line) => sum + line.price_kobo * line.qty, 0);
}

/** The areas this cart can go to. The strictest item decides. */
export async function zonesFor(db: D1Database, lines: CartLine[]): Promise<ZoneOption[]> {
	const { results } = await db
		.prepare("SELECT * FROM zones WHERE active = 1 ORDER BY pickup DESC, state, name")
		.all<Zone>();
	const pickupOnly = lines.some((line) => line.delivery === "pickup");
	const bulky = lines.some((line) => line.delivery === "bulky");
	return results.flatMap((zone) => {
		if (zone.pickup) return [{ ...zone, fee: zone.fee_kobo }];
		if (pickupOnly) return [];
		const fee = bulky ? zone.bulky_fee_kobo : zone.fee_kobo;
		return fee === null ? [] : [{ ...zone, fee }];
	});
}

export type NewOrder = Pick<
	Order,
	"token" | "name" | "phone" | "phone2" | "email" | "address" | "landmark" | "note"
>;

export async function createOrder(
	db: D1Database,
	details: NewOrder,
	lines: CartLine[],
	zone: ZoneOption,
	customerId: number | null = null,
): Promise<Order> {
	const items = itemsTotal(lines);
	const area = zone.pickup ? zone.name : `${zone.name}, ${zone.state}`;
	const save = (token: string) =>
		db.batch([
			db
				.prepare(
					`INSERT INTO orders (token, pay_ref, name, phone, phone2, email, area, pickup, address, landmark, note,
					   items_kobo, fee_kobo, total_kobo, created_at, customer_id)
					 VALUES (?1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`,
				)
				.bind(
					token,
					details.name,
					details.phone,
					details.phone2,
					details.email,
					area,
					zone.pickup,
					details.address,
					details.landmark,
					details.note,
					items,
					zone.fee,
					items + zone.fee,
					Date.now(),
					customerId,
				),
			...lines.map((line) =>
				db
					.prepare(
						`INSERT INTO order_items (order_id, variant_id, name, label, price_kobo, qty)
						 SELECT id, ?2, ?3, ?4, ?5, ?6 FROM orders WHERE token = ?1`,
					)
					.bind(token, line.variant_id, line.name, line.label, line.price_kobo, line.qty),
			),
		]);

	const earlier = await orderByToken(db, details.token);
	if (!earlier) {
		try {
			await save(details.token);
			return (await orderByToken(db, details.token))!;
		} catch (error) {
			// A double tap can save the same form twice at once. Any other failure is real.
			if (!(await orderByToken(db, details.token))) throw error;
		}
	}
	const first = earlier ?? (await orderByToken(db, details.token))!;
	const sameOrder =
		first.status === "awaiting_payment" &&
		first.area === area &&
		first.total_kobo === items + zone.fee &&
		(["name", "phone", "phone2", "email", "address", "landmark", "note"] as const).every(
			(key) => first[key] === details[key],
		) &&
		itemKey(await orderItems(db, first.id)) === itemKey(lines);
	if (sameOrder) return first;
	const token = randomToken();
	await save(token);
	return (await orderByToken(db, token))!;
}

function itemKey(items: OrderItem[]): string {
	return items
		.map((item) => `${item.variant_id}x${item.qty}`)
		.sort()
		.join();
}

export function orderByToken(db: D1Database, token: string): Promise<Order | null> {
	return db.prepare("SELECT * FROM orders WHERE token = ?").bind(token).first<Order>();
}

export function orderById(db: D1Database, id: number): Promise<Order | null> {
	return db.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first<Order>();
}

export async function orderItems(db: D1Database, id: number): Promise<OrderItem[]> {
	return (
		await db.prepare("SELECT * FROM order_items WHERE order_id = ?").bind(id).all<OrderItem>()
	).results;
}

const NOT_ENOUGH = `EXISTS (SELECT 1 FROM order_items i JOIN variants v ON v.id = i.variant_id
	WHERE i.order_id = orders.id AND v.stock < i.qty)`;

/** Runs straight after an order is moved to stock_taken = 2, in the same database step. */
function takeStock(db: D1Database, orderId: number): D1PreparedStatement[] {
	return [
		db
			.prepare(
				`UPDATE variants SET stock = stock - (SELECT qty FROM order_items WHERE order_id = ?1 AND variant_id = variants.id)
				 WHERE id IN (SELECT variant_id FROM order_items WHERE order_id = ?1)
				   AND EXISTS (SELECT 1 FROM orders WHERE id = ?1 AND stock_taken = 2)`,
			)
			.bind(orderId),
		db.prepare("UPDATE orders SET stock_taken = 1 WHERE id = ? AND stock_taken = 2").bind(orderId),
	];
}

/**
 * Records a successful payment once, however many times Paystack reports it.
 * Returns the order only the first time, so alerts are sent once.
 */
export async function recordPayment(
	db: D1Database,
	payment: { reference: string; amount: number; currency: string },
): Promise<Order | null> {
	const order = await db
		.prepare("SELECT * FROM orders WHERE pay_ref = ?")
		.bind(payment.reference)
		.first<Order>();
	if (!order) {
		console.error("Payment for an unknown order", payment.reference);
		return null;
	}
	const now = Date.now();
	if (payment.amount !== order.total_kobo || payment.currency !== "NGN") {
		const result = await db
			.prepare(
				`UPDATE orders SET status = 'paid_needs_attention', paid_at = ?, paid_kobo = ?, issue = ?
				 WHERE id = ? AND paid_at IS NULL`,
			)
			.bind(
				now,
				payment.amount,
				`Paystack received a different amount: ${payment.amount / 100} ${payment.currency}.`,
				order.id,
			)
			.run();
		return result.meta.changes ? orderById(db, order.id) : null;
	}
	const [first] = await db.batch([
		db
			.prepare(
				`UPDATE orders SET paid_at = ?1, paid_kobo = ?2,
				   issue = CASE WHEN status != 'awaiting_payment' THEN 'Paid after the order was cancelled.'
				                WHEN ${NOT_ENOUGH} THEN 'Paid, but there is not enough stock.' ELSE '' END,
				   stock_taken = CASE WHEN status = 'awaiting_payment' AND NOT ${NOT_ENOUGH} THEN 2 ELSE 0 END,
				   status = CASE WHEN status = 'awaiting_payment' AND NOT ${NOT_ENOUGH} THEN 'paid' ELSE 'paid_needs_attention' END
				 WHERE id = ?3 AND paid_at IS NULL`,
			)
			.bind(now, payment.amount, order.id),
		...takeStock(db, order.id),
	]);
	return first!.meta.changes ? orderById(db, order.id) : null;
}

/** The steps the owner can move an order through by hand. */
export function nextSteps(order: Order): string[] {
	const ready = order.pickup ? "ready_for_pickup" : "out_for_delivery";
	const steps: Record<string, string[]> = {
		awaiting_payment: ["cancelled"],
		paid: ["preparing"],
		preparing: [ready],
		[ready]: ["completed"],
	};
	return steps[order.status] ?? [];
}

export async function moveOrder(db: D1Database, order: Order, to: string): Promise<boolean> {
	if (!nextSteps(order).includes(to)) return false;
	const result = await db
		.prepare("UPDATE orders SET status = ? WHERE id = ? AND status = ?")
		.bind(to, order.id, order.status)
		.run();
	return result.meta.changes === 1;
}

/** The owner has sorted out the problem. Takes the stock now if it wasn't taken before. */
export async function acceptOrder(db: D1Database, id: number): Promise<boolean> {
	const [first] = await db.batch([
		db
			.prepare(
				`UPDATE orders SET status = 'paid', issue = '', stock_taken = CASE stock_taken WHEN 1 THEN 1 ELSE 2 END
				 WHERE id = ? AND status = 'paid_needs_attention' AND (stock_taken = 1 OR NOT ${NOT_ENOUGH})`,
			)
			.bind(id),
		...takeStock(db, id),
	]);
	return first!.meta.changes === 1;
}

/** Puts a refunded order's items back on sale, once. */
export async function returnStock(db: D1Database, id: number): Promise<void> {
	const ready =
		"SELECT 1 FROM orders WHERE id = ?1 AND stock_taken = 1 AND status IN ('refund_pending', 'refunded')";
	await db.batch([
		db
			.prepare(
				`UPDATE variants SET stock = stock + (SELECT qty FROM order_items WHERE order_id = ?1 AND variant_id = variants.id)
				 WHERE id IN (SELECT variant_id FROM order_items WHERE order_id = ?1) AND EXISTS (${ready})`,
			)
			.bind(id),
		db.prepare(`UPDATE orders SET stock_taken = 0 WHERE id = ?1 AND EXISTS (${ready})`).bind(id),
	]);
}

/** Applies what Paystack says about a refund, whether it was started here or in Paystack's dashboard. */
export async function recordRefund(
	db: D1Database,
	refund: { payRef: string; status: string; amount: number },
): Promise<void> {
	const order = await db
		.prepare("SELECT * FROM orders WHERE pay_ref = ?")
		.bind(refund.payRef)
		.first<Order>();
	if (!order || order.paid_kobo === null || order.status === "refunded") return;
	const set = (status: string, issue: string) =>
		db
			.prepare("UPDATE orders SET status = ?, issue = ? WHERE id = ? AND status != 'refunded'")
			.bind(status, issue, order.id)
			.run();
	if (refund.amount < order.paid_kobo) {
		await set(
			order.status,
			`Part refund of ₦${refund.amount / 100} is ${refund.status} in Paystack.`,
		);
	} else if (refund.status === "processed") {
		await set("refunded", "");
	} else if (refund.status === "failed") {
		await set(
			"paid_needs_attention",
			"The refund failed. Try again, or refund the customer another way.",
		);
	} else if (refund.status === "needs-attention") {
		await set(
			"refund_pending",
			"Paystack needs the customer's bank details. Finish this refund in your Paystack dashboard.",
		);
	} else {
		await set("refund_pending", "");
	}
}
