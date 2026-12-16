import {
	type Order,
	type OrderItem,
	type Zone,
	acceptOrder,
	moveOrder,
	nextSteps,
	orderById,
	orderItems,
	recordRefund,
	returnStock,
} from "./orders.ts";
import { confirmPayment } from "./payment.ts";
import { message, page, statusNames } from "./page.ts";
import { PaystackError, type Refund, findRefund, startRefund } from "./paystack.ts";
import { MAIN_FIRST, lineName } from "./shop.ts";
import { field, html, naira, phoneNumber, randomToken, redirect, toKobo, when } from "./util.ts";

const PAGE_SIZE = 50;
const oops = (text: string) => message("That didn't work", text, 400, true);

export async function ordersPage(db: D1Database, url: URL): Promise<Response> {
	const status = url.searchParams.get("status") ?? "";
	const q = (url.searchParams.get("q") ?? "").trim().slice(0, 60);
	const before = Number(url.searchParams.get("before")) || Number.MAX_SAFE_INTEGER;
	let sql = "SELECT * FROM orders WHERE id < ?";
	const values: (string | number)[] = [before];
	if (q) {
		sql += " AND (id = ? OR phone = ? OR instr(lower(name), ?))";
		values.push(Number(q) || 0, phoneNumber(q) ?? "", q.toLowerCase());
	} else if (status) {
		sql += " AND status = ?";
		values.push(status);
	} else {
		sql += " AND status NOT IN ('awaiting_payment', 'cancelled')";
	}
	const [{ results }, counts] = await Promise.all([
		db
			.prepare(`${sql} ORDER BY id DESC LIMIT ?`)
			.bind(...values, PAGE_SIZE + 1)
			.all<Order>(),
		db
			.prepare("SELECT status, COUNT(*) total FROM orders GROUP BY status")
			.all<{ status: string; total: number }>(),
	]);
	const total = new Map(counts.results.map((row) => [row.status, row.total]));
	const next = new URLSearchParams(url.search);
	next.set("before", String(results[PAGE_SIZE - 1]?.id ?? 0));
	return page({
		title: "Orders",
		owner: true,
		body: html`<h1>Orders</h1>
			<form class="search" action="/owner">
				<label class="sr" for="find">Find an order</label
				><input
					id="find"
					name="q"
					type="search"
					value="${q}"
					placeholder="Order number, phone or name"
				/><button>Find</button>
			</form>
			<nav class="categories" aria-label="Order status">
				<a href="/owner" ${!status && !q && html` aria-current="page"`}>All paid</a
				>${Object.entries(statusNames).map(
					([key, label]) =>
						html`<a href="/owner?status=${key}" ${key === status && html` aria-current="page"`}
							>${label} <small>${total.get(key) ?? 0}</small></a
						>`,
				)}
			</nav>
			${
				results.length === 0
					? html`<p>No orders here.</p>`
					: html`<div class="scroll" tabindex="0" role="region" aria-label="Orders">
							<table>
								<thead>
									<tr>
										<th scope="col">Order</th>
										<th scope="col">Status</th>
										<th scope="col">Total</th>
										<th scope="col">Customer</th>
										<th class="wide" scope="col">Area</th>
									</tr>
								</thead>
								<tbody>
									${results.slice(0, PAGE_SIZE).map(
										(o) =>
											html`<tr>
												<th scope="row">
													<a href="/owner/orders/${o.id}">${o.id}</a><br /><small
														>${when(o.created_at)}</small
													>
												</th>
												<td><span class="status ${o.status}">${statusNames[o.status]}</span></td>
												<td>${naira(o.total_kobo)}</td>
												<td>${o.name}<br /><small>${o.phone}</small></td>
												<td class="wide">${o.area}</td>
											</tr>`,
									)}
								</tbody>
							</table>
						</div>`
			}
			${results.length > PAGE_SIZE && html`<p><a class="button quiet" href="/owner?${next}">Older orders</a></p>`}
			<p><a href="/owner/orders.csv">Download all orders for Excel</a></p>`,
	});
}

const buttons: Record<string, string> = {
	preparing: "Start preparing",
	out_for_delivery: "Mark as out for delivery",
	ready_for_pickup: "Mark as ready for pickup",
	completed: "Mark as completed",
	cancelled: "Cancel order",
};

export async function ownerOrderPage(db: D1Database, id: number): Promise<Response> {
	const order = await orderById(db, id);
	if (!order) return message("Order not found", "Check the order number.", 404, true);
	const items = await orderItems(db, id);
	const action = (name: string, label: string, quiet = false) =>
		html`<form method="post" action="/owner/orders/${id}"><input type="hidden" name="action" value="${name}"><button${quiet && html` class="quiet"`}>${label}</button></form>`;
	const canRefund =
		order.paid_at !== null && !["refund_pending", "refunded"].includes(order.status);
	const row = (label: string, value: unknown) =>
		Boolean(value) &&
		html`<tr>
			<th scope="row">${label}</th>
			<td>${value}</td>
		</tr>`;
	return page({
		title: `Order ${id}`,
		owner: true,
		body: html`<p><a href="/owner">All orders</a></p>
			<h1>Order ${id}</h1>
			<p class="status ${order.status}">
				<b>${statusNames[order.status]}</b>${order.issue && html`<br />${order.issue}`}
			</p>
			<div class="actions">
				${nextSteps(order).map((step) => action(step, buttons[step]!, step === "cancelled"))}
				${order.status === "awaiting_payment" && action("check", "Check payment with Paystack")}
				${order.status === "paid_needs_attention" && action("accept", "Problem sorted, continue with order")}
				${order.status === "refund_pending" && action("check-refund", "Check refund with Paystack")}
				${["refund_pending", "refunded"].includes(order.status) && order.stock_taken === 1 && action("return-stock", "Put items back in stock", true)}
			</div>
			${order.email_error && html`<p class="error">An email about this order wasn't sent: ${order.email_error}</p>`}
			<h2>Items</h2>
			<ul class="summary-list">
				${items.map((i) => html`<li><span>${i.qty} x ${lineName(i)}</span> <b>${naira(i.price_kobo * i.qty)}</b></li>`)}
				<li>
					<span>${order.pickup ? "Pickup" : "Delivery"}</span> <b>${naira(order.fee_kobo)}</b>
				</li>
			</ul>
			<p class="total"><span>Total</span> <b>${naira(order.total_kobo)}</b></p>
			<h2>Customer</h2>
			<table>
				${row("Name", order.name)}
				${row("Phone", html`<a href="tel:${order.phone}">${order.phone}</a> <a href="https://wa.me/${order.phone.slice(1)}">WhatsApp</a>`)}
				${row("Second phone", order.phone2 && html`<a href="tel:${order.phone2}">${order.phone2}</a>`)}
				${row("Email", order.email)}${row("Area", order.area)}${row("Address", order.address)}${row("Landmark", order.landmark)}${row("Note", order.note)}
				${row("Ordered", when(order.created_at))}${row("Paid", order.paid_at && `${when(order.paid_at)}, ${naira(order.paid_kobo ?? 0)}`)}${row("Paystack reference", order.pay_ref)}
			</table>
			${
				canRefund &&
				html`<details>
					<summary>Refund this order</summary>
					<form method="post" action="/owner/orders/${id}">
						<input type="hidden" name="action" value="refund" />
						<p>
							This sends the full ${naira(order.paid_kobo ?? 0)} back to the customer. It can't be
							undone. For a part refund, use your Paystack dashboard.
						</p>
						<label
							><input type="checkbox" name="sure" value="yes" required /> Yes, refund
							${naira(order.paid_kobo ?? 0)} to ${order.name}</label
						>
						<p><button class="danger">Send refund</button></p>
					</form>
				</details>`
			}`,
	});
}

async function applyRefund(db: D1Database, order: Order, refund: Refund): Promise<void> {
	await recordRefund(db, {
		payRef: order.pay_ref,
		status: refund.status,
		amount: Number(refund.amount),
	});
}

async function refund(db: D1Database, order: Order): Promise<Response> {
	// Claim the refund first, so two taps can't both reach Paystack.
	const claimed = await db
		.prepare(
			`UPDATE orders SET status = 'refund_pending', issue = '', refund_try = refund_try + 1
			 WHERE id = ? AND status = ? AND paid_at IS NOT NULL AND status NOT IN ('refund_pending', 'refunded')`,
		)
		.bind(order.id, order.status)
		.run();
	const back = redirect(`/owner/orders/${order.id}`);
	if (!claimed.meta.changes) return back;
	const current = (await orderById(db, order.id))!;
	try {
		await applyRefund(db, current, await startRefund(current));
	} catch (error) {
		if (!(error instanceof PaystackError)) throw error;
		const [status, issue] = error.refused
			? [order.status, `Paystack refused the refund: ${error.message}`]
			: [
					"refund_pending",
					"We couldn't confirm the refund. Press Check refund before doing anything else.",
				];
		await db
			.prepare("UPDATE orders SET status = ?, issue = ? WHERE id = ? AND status = 'refund_pending'")
			.bind(status, issue, order.id)
			.run();
	}
	return back;
}

async function checkRefund(db: D1Database, order: Order): Promise<void> {
	const note = (text: string) =>
		db
			.prepare("UPDATE orders SET issue = ? WHERE id = ? AND status = 'refund_pending'")
			.bind(text, order.id)
			.run();
	if (order.refund_try === 0) {
		await note(
			"This refund was started in Paystack. Check its progress in your Paystack dashboard.",
		);
		return;
	}
	try {
		// If Paystack never received it, sending the same reference again can't refund twice.
		await applyRefund(db, order, (await findRefund(order)) ?? (await startRefund(order)));
	} catch (error) {
		if (!(error instanceof PaystackError)) throw error;
		await note(`Paystack said: ${error.message}. Check this refund in your Paystack dashboard.`);
	}
}

export async function changeOrder(
	db: D1Database,
	form: FormData,
	id: number,
	ctx: ExecutionContext,
	origin: string,
): Promise<Response> {
	const order = await orderById(db, id);
	if (!order) return message("Order not found", "Check the order number.", 404, true);
	const action = field(form, "action", 30);
	if (action === "refund")
		return field(form, "sure") === "yes"
			? refund(db, order)
			: oops("Tick the box to confirm the refund.");
	if (action === "check") {
		if (!(await confirmPayment(db, order, ctx, origin))) {
			return message(
				"Not paid yet",
				"Paystack has no successful payment for this order.",
				200,
				true,
			);
		}
	} else if (action === "check-refund") {
		await checkRefund(db, order);
	} else if (action === "return-stock") {
		await returnStock(db, id);
	} else if (action === "accept") {
		if (!(await acceptOrder(db, id)))
			return oops(
				"There still isn't enough stock for this order. Update the stock first, or refund the customer.",
			);
	} else if (!(await moveOrder(db, order, action))) {
		return oops("This order has changed. Open it again to see its latest status.");
	}
	return redirect(`/owner/orders/${id}`);
}

/** Quotes a value for Excel, and stops customer text from running as a formula. */
export function csvCell(value: unknown): string {
	const text = String(value ?? "");
	const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
	return `"${safe.replace(/"/g, '""')}"`;
}

export async function ordersCsv(db: D1Database): Promise<Response> {
	// shortcut: loads every order at once. Export by month once there are tens of thousands.
	const [orders, items] = await db.batch([
		db.prepare("SELECT * FROM orders ORDER BY id"),
		db.prepare("SELECT * FROM order_items ORDER BY order_id"),
	]);
	const lines = new Map<number, string[]>();
	for (const item of items!.results as (OrderItem & { order_id: number })[]) {
		lines.set(item.order_id, [
			...(lines.get(item.order_id) ?? []),
			`${item.qty} x ${lineName(item)}`,
		]);
	}
	const head = [
		"Order",
		"Status",
		"Ordered",
		"Paid",
		"Name",
		"Phone",
		"Second phone",
		"Email",
		"Area",
		"Address",
		"Landmark",
		"Note",
		"Items",
		"Items total",
		"Delivery fee",
		"Total",
		"Paystack reference",
		"Issue",
	];
	const rows = (orders!.results as Order[]).map((o) => [
		o.id,
		statusNames[o.status],
		when(o.created_at),
		o.paid_at ? when(o.paid_at) : "",
		o.name,
		o.phone,
		o.phone2,
		o.email,
		o.area,
		o.address,
		o.landmark,
		o.note,
		(lines.get(o.id) ?? []).join("; "),
		o.items_kobo / 100,
		o.fee_kobo / 100,
		o.total_kobo / 100,
		o.pay_ref,
		o.issue,
	]);
	// The first character tells Excel the file is UTF-8.
	return new Response(`﻿${[head, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")}`, {
		headers: {
			"Content-Type": "text/csv; charset=utf-8",
			"Content-Disposition": `attachment; filename="orders-${new Date().toISOString().slice(0, 10)}.csv"`,
			"Cache-Control": "no-store",
		},
	});
}

interface Product {
	id: number;
	name: string;
	category: string;
	description: string;
	specs: string;
	delivery: string;
	active: number;
}

interface Variant {
	id: number;
	label: string;
	price_kobo: number;
	stock: number | null;
	active: number;
}

export async function productsPage(db: D1Database, deleted = false): Promise<Response> {
	const { results } = await db
		.prepare(
			`SELECT p.*, MIN(v.price_kobo) price, SUM(v.stock) stock, MAX(v.stock IS NULL) unlimited, MAX(v.stock = 0) some_out
			 FROM products p LEFT JOIN variants v ON v.product_id = p.id AND v.active = 1 GROUP BY p.id ORDER BY p.active DESC, p.name`,
		)
		.all<
			Product & { price: number | null; stock: number | null; unlimited: number; some_out: number }
		>();
	return page({
		title: "Products",
		owner: true,
		body: html`<h1>Products</h1>
			${deleted && html`<p class="saved" role="status">Product deleted.</p>`}
			<p><a class="button" href="/owner/products/new">Add a product</a></p>
			<div class="scroll" tabindex="0" role="region" aria-label="Products">
				<table>
					<thead>
						<tr>
							<th scope="col">Product</th>
							<th class="wide" scope="col">Group</th>
							<th scope="col">Price</th>
							<th scope="col">Stock</th>
							<th scope="col">On the store</th>
						</tr>
					</thead>
					<tbody>
						${results.map(
							(p) =>
								html`<tr>
									<th scope="row"><a href="/owner/products/${p.id}">${p.name}</a></th>
									<td class="wide">${p.category}</td>
									<td>${p.price === null ? "None" : naira(p.price)}</td>
									<td>
										${p.unlimited ? "Made to order" : (p.stock ?? 0)}${p.some_out === 1 && html`<br /><small class="out">An option is sold out</small>`}
									</td>
									<td>${p.active ? "Showing" : "Hidden"}</td>
								</tr>`,
						)}
					</tbody>
				</table>
			</div>`,
	});
}

const deliveryTypes: Record<string, string> = {
	standard: "Standard: can go to any area",
	bulky: "Large: uses the large item fee",
	pickup: "Pickup only: can't be delivered",
	ask: "Quote only: customers contact you",
};

export async function productForm(
	db: D1Database,
	id: number | null,
	saved = false,
): Promise<Response> {
	const product =
		id === null
			? null
			: await db.prepare("SELECT * FROM products WHERE id = ?").bind(id).first<Product>();
	if (id !== null && !product)
		return message("Product not found", "It may have been removed.", 404, true);
	const variants = product
		? (
				await db
					.prepare("SELECT * FROM variants WHERE product_id = ? ORDER BY id")
					.bind(id)
					.all<Variant>()
			).results
		: [];
	const photos = product
		? (
				await db
					.prepare(
						`SELECT f.id, o.label FROM photos f LEFT JOIN variants o ON o.id = f.variant_id
						 WHERE f.product_id = ? ${MAIN_FIRST}`,
					)
					.bind(id)
					.all<{ id: string; label: string | null }>()
			).results
		: [];
	const groups = (
		await db
			.prepare("SELECT DISTINCT category FROM products ORDER BY category")
			.all<{ category: string }>()
	).results;
	const rows: (Variant | null)[] = [...variants, null, null, null];
	const named = variants.length > 1 ? variants.filter((v) => v.label) : [];
	return page({
		title: product?.name ?? "Add a product",
		owner: true,
		body: html`<p><a href="/owner/products">All products</a></p>
			<h1>${product?.name ?? "Add a product"}</h1>
			${saved && html`<p class="saved" role="status">Saved.</p>`}
			<form method="post" action="/owner/products/${id ?? "new"}">
				<div class="field">
					<label for="name">Name</label
					><input id="name" name="name" value="${product?.name}" maxlength="120" required />
				</div>
				<div class="field">
					<label for="category">Group</label
					><input
						id="category"
						name="category"
						value="${product?.category}"
						list="groups"
						maxlength="60"
						required
					/>
					<datalist id="groups">
						${groups.map((g) => html`<option value="${g.category}">`)}
					</datalist>
				</div>
				<div class="field">
					<label for="description">Description</label
					><textarea id="description" name="description" rows="5" maxlength="4000">
${product?.description}</textarea>
				</div>
				<div class="field">
					<label for="specs">Details</label
					><small id="specs-hint"
						>One per line, like "Size: 12.5 kg". Only write what you can confirm.</small
					><textarea
						id="specs"
						name="specs"
						rows="5"
						maxlength="4000"
						aria-describedby="specs-hint"
					>
${product?.specs}</textarea>
				</div>
				<div class="field">
					<label for="delivery">Delivery</label
					><select id="delivery" name="delivery">
						${Object.entries(deliveryTypes).map(([key, label]) => html`<option value="${key}" ${key === product?.delivery && html` selected`}>${label}</option>`)}
					</select>
				</div>
				<fieldset>
					<legend>Prices and stock</legend>
					<p>
						<small
							>Use one row for each size, colour or type. If there is only one, leave its option
							name empty. Leave stock empty for items made to order.</small
						>
					</p>
					<input type="hidden" name="rows" value="${rows.length}" />
					<div class="scroll">
						<table class="edit">
							<thead>
								<tr>
									<th scope="col">Option name</th>
									<th scope="col">Price (₦)</th>
									<th scope="col">Stock</th>
									<th scope="col">On sale</th>
								</tr>
							</thead>
							<tbody>
								${rows.map(
									(v, i) =>
										html`<tr>
											<td>
												<input type="hidden" name="id${i}" value="${v?.id}" /><input
													type="hidden"
													name="was${i}"
													value="${v?.stock}"
												/><input
													name="label${i}"
													value="${v?.label}"
													maxlength="60"
													aria-label="Option name, row ${i + 1}"
												/>
											</td>
											<td>
												<input
													name="price${i}"
													value="${v && v.price_kobo / 100}"
													inputmode="decimal"
													size="10"
													aria-label="Price, row ${i + 1}"
												/>
											</td>
											<td>
												<input
													name="stock${i}"
													value="${v?.stock}"
													inputmode="numeric"
													size="6"
													aria-label="Stock, row ${i + 1}"
												/>
											</td>
											<td>
												<input
													type="checkbox"
													name="active${i}"
													value="1"
													${(v?.active ?? 1) === 1 && html` checked`}
													aria-label="On sale, row ${i + 1}"
												/>
											</td>
										</tr>`,
								)}
							</tbody>
						</table>
					</div>
				</fieldset>
				<p>
					<label
						><input
							type="checkbox"
							name="active"
							value="1"
							${(product?.active ?? 1) === 1 && html` checked`}
						/>
						Show this product on the store</label
					>
				</p>
				<button>Save product</button>
			</form>
			${
				product
					? html`<h2>Photos</h2>
							<ul class="photo-list">
								${photos.map(
									(p) =>
										html`<li>
											<img src="/photo/${p.id}" alt="" width="160" height="160" />
											${named.length > 0 && html`<small>${p.label ?? "All options"}</small>`}
											<form method="post" action="/owner/products/${id}/photo">
												<input type="hidden" name="remove" value="${p.id}" /><button class="link">
													Remove photo
												</button>
											</form>
										</li>`,
								)}
							</ul>
							<form
								method="post"
								action="/owner/products/${id}/photo"
								enctype="multipart/form-data"
							>
								${
									named.length > 0 &&
									html`<div class="field">
										<label for="option">Which option does the new photo show?</label
										><small>Customers see it when they choose that option.</small
										><select id="option" name="option">
											<option value="">All options</option>
											${named.map((v) => html`<option value="${v.id}">${v.label}</option>`)}
										</select>
									</div>`
								}
								<div class="field">
									<label for="photo">Add a photo</label
									><small>The first photo is the main one. Use real photos of the item.</small
									><input id="photo" name="photo" type="file" accept="image/*" required />
								</div>
								<button class="quiet">Add photo</button>
							</form>
							<details>
								<summary>Delete this product</summary>
								<form method="post" action="/owner/products/${id}/delete">
									<p>
										This removes the product and its photos for good. If it may come back, untick
										"Show this product on the store" instead.
									</p>
									<p>
										<label
											><input type="checkbox" name="sure" value="yes" required /> Yes, delete
											${product.name}</label
										>
									</p>
									<p><button class="danger">Delete product</button></p>
								</form>
							</details>`
					: html`<p>You can add photos after saving.</p>`
			}`,
	});
}

export async function saveProduct(
	db: D1Database,
	form: FormData,
	id: number | null,
): Promise<Response> {
	const name = field(form, "name", 120);
	const category = field(form, "category", 60);
	const delivery = field(form, "delivery", 20);
	if (!name || !category || !Object.hasOwn(deliveryTypes, delivery))
		return oops("Enter a name and a group. Go back to keep what you typed.");

	const rows = [];
	for (let i = 0; i < Math.min(Number(field(form, "rows", 4)) || 0, 60); i++) {
		const label = field(form, `label${i}`, 60);
		const price = field(form, `price${i}`, 20);
		const stock = field(form, `stock${i}`, 8);
		const variant = Number(field(form, `id${i}`, 12)) || null;
		if (!variant && !label && !price && !stock) continue;
		const kobo = toKobo(price);
		if (!kobo)
			return oops(`Row ${i + 1}: enter a price, like 18500. Go back to keep what you typed.`);
		if (stock && !/^\d{1,6}$/.test(stock))
			return oops(
				`Row ${i + 1}: stock must be a whole number, or empty. Go back to keep what you typed.`,
			);
		const was = field(form, `was${i}`, 8);
		rows.push({
			variant,
			label,
			kobo,
			stock: stock ? Number(stock) : null,
			was: was ? Number(was) : null,
			active: form.has(`active${i}`) ? 1 : 0,
		});
	}
	if (rows.length === 0) return oops("Enter at least one price. Go back to keep what you typed.");
	if (rows.filter((row) => row.active).length > 1 && rows.some((row) => row.active && !row.label)) {
		return oops(
			"Give every option a name, such as its size or colour. Go back to keep what you typed.",
		);
	}

	const details = [
		name,
		category,
		field(form, "description", 4000),
		field(form, "specs", 4000),
		delivery,
		form.has("active") ? 1 : 0,
	];
	let productId = id;
	if (productId === null) {
		const added = await db
			.prepare(
				"INSERT INTO products (name, category, description, specs, delivery, active) VALUES (?, ?, ?, ?, ?, 0) RETURNING id",
			)
			.bind(...details.slice(0, 5))
			.first<{ id: number }>();
		productId = added!.id;
	}
	try {
		await db.batch([
			db
				.prepare(
					"UPDATE products SET name = ?, category = ?, description = ?, specs = ?, delivery = ?, active = ? WHERE id = ?",
				)
				.bind(...details, productId),
			...rows.map((row) =>
				row.variant
					? db
							.prepare(
								// Adds the difference, so a sale made while this page was open isn't lost.
								`UPDATE variants SET label = ?1, price_kobo = ?2, active = ?3,
								   stock = CASE WHEN ?4 IS NULL THEN NULL WHEN ?5 IS NULL OR stock IS NULL THEN ?4 ELSE stock + ?4 - ?5 END
								 WHERE id = ?6 AND product_id = ?7`,
							)
							.bind(row.label, row.kobo, row.active, row.stock, row.was, row.variant, productId)
					: db
							.prepare(
								"INSERT INTO variants (product_id, label, price_kobo, stock, active) VALUES (?, ?, ?, ?, ?)",
							)
							.bind(productId, row.label, row.kobo, row.stock, row.active),
			),
		]);
	} catch (error) {
		if (!String(error).includes("CHECK constraint")) throw error;
		return oops(
			"Some of this stock was sold while you were editing. Open the product again to see the new numbers.",
		);
	}
	return redirect(`/owner/products/${productId}?saved`);
}

export async function deleteProduct(db: D1Database, form: FormData, id: number): Promise<Response> {
	if (field(form, "sure") !== "yes") return oops("Tick the box to confirm.");
	try {
		await db.batch([
			db.prepare("DELETE FROM photos WHERE product_id = ?").bind(id),
			db.prepare("DELETE FROM variants WHERE product_id = ?").bind(id),
			db.prepare("DELETE FROM products WHERE id = ?").bind(id),
		]);
	} catch (error) {
		// Past orders point to the product's options, so the database refuses and nothing is removed.
		if (!String(error).includes("FOREIGN KEY")) throw error;
		await db.prepare("UPDATE products SET active = 0 WHERE id = ?").bind(id).run();
		return message(
			"Hidden, not deleted",
			"This product is in past orders, so it was kept for your records. Customers can't see it any more.",
			200,
			true,
		);
	}
	return redirect("/owner/products?deleted");
}

/** The real image type, read from the file itself and not from what the browser claims. */
function imageType(data: Uint8Array): string | null {
	const starts = (...values: number[]) => values.every((value, i) => data[i] === value);
	if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
	if (starts(0x89, 0x50, 0x4e, 0x47)) return "image/png";
	if (starts(0x52, 0x49, 0x46, 0x46) && String.fromCharCode(...data.slice(8, 12)) === "WEBP")
		return "image/webp";
	return null;
}

export async function changePhoto(db: D1Database, form: FormData, id: number): Promise<Response> {
	const remove = field(form, "remove", 40);
	if (remove) {
		await db.prepare("DELETE FROM photos WHERE id = ? AND product_id = ?").bind(remove, id).run();
		return redirect(`/owner/products/${id}`);
	}
	const file = form.get("photo") as unknown;
	if (!(file instanceof File)) return oops("Choose a photo first.");
	// One database row can hold 2 MB. The page shrinks photos before sending, so this is rarely reached.
	if (file.size > 1_500_000) return oops("This photo is too large. Use one under 1.5 MB.");
	const data = new Uint8Array(await file.arrayBuffer());
	const type = imageType(data);
	if (!type) return oops("Use a JPG, PNG or WebP photo.");
	if (!(await db.prepare("SELECT 1 FROM products WHERE id = ?").bind(id).first()))
		return message("Product not found", "It may have been removed.", 404, true);
	await db
		.prepare(
			// An option from another product isn't found, so the photo is saved for all options.
			`INSERT INTO photos (id, product_id, type, data, added_at, variant_id)
			 VALUES (?1, ?2, ?3, ?4, ?5, (SELECT id FROM variants WHERE id = ?6 AND product_id = ?2))`,
		)
		.bind(randomToken(), id, type, data, Date.now(), Number(field(form, "option", 12)) || null)
		.run();
	return redirect(`/owner/products/${id}?saved`);
}

export async function zonesPage(db: D1Database, saved = false): Promise<Response> {
	const { results } = await db
		.prepare("SELECT * FROM zones ORDER BY active DESC, pickup DESC, state, name")
		.all<Zone>();
	const form = (z: Zone | null) => {
		const key = z?.id ?? "new";
		const input = (name: string, label: string, value: unknown, hint = "") =>
			html`<div class="field">
				<label for="${name}${key}">${label}</label>${hint && html`<small>${hint}</small>`}<input
					id="${name}${key}"
					name="${name}"
					value="${value}"
					maxlength="80"
				/>
			</div>`;
		return html`<details${z === null && results.length === 0 && html` open`}><summary>${z ? html`${z.name}, ${z.state}: ${z.fee_kobo ? naira(z.fee_kobo) : "Free"}${!z.active && " (hidden)"}` : "Add an area"}</summary>
<form method="post" action="/owner/delivery"><input type="hidden" name="id" value="${z?.id}">
${input("state", "State", z?.state, "For a pickup point, write Pickup")}${input("name", "Area", z?.name, "Like Ikeja and Maryland")}
${input("fee", "Delivery fee (₦)", z && z.fee_kobo / 100, "0 for free")}
${input("bulky", "Fee for large items (₦)", z?.bulky_fee_kobo == null ? "" : z.bulky_fee_kobo / 100, "Leave empty if customers should ask for a quote")}
${input("time", "Time", z?.time, "Like 1 to 2 working days")}
<p><label><input type="checkbox" name="pickup" value="1"${z?.pickup === 1 && html` checked`}> This is a pickup point</label></p>
<p><label><input type="checkbox" name="active" value="1"${(z?.active ?? 1) === 1 && html` checked`}> Offer this area</label></p>
<button>Save area</button></form></details>`;
	};
	return page({
		title: "Delivery areas",
		owner: true,
		body: html`<h1>Delivery areas</h1>
			${saved && html`<p class="saved" role="status">Saved.</p>`}
			<p>Changes apply to new orders straight away.</p>
			${results.map(form)}${form(null)}`,
	});
}

export async function saveZone(db: D1Database, form: FormData): Promise<Response> {
	const state = field(form, "state", 80);
	const name = field(form, "name", 80);
	const time = field(form, "time", 80);
	const fee = toKobo(field(form, "fee", 20));
	const bulkyText = field(form, "bulky", 20);
	const bulky = bulkyText ? toKobo(bulkyText) : null;
	if (!state || !name || !time)
		return oops("Enter the state, area and delivery time. Go back to keep what you typed.");
	if (fee === null || (bulkyText && bulky === null))
		return oops("Enter fees as numbers, like 2500. Go back to keep what you typed.");
	const values = [
		state,
		name,
		fee,
		bulky,
		time,
		form.has("pickup") ? 1 : 0,
		form.has("active") ? 1 : 0,
	];
	const id = Number(field(form, "id", 12));
	await (
		id
			? db
					.prepare(
						"UPDATE zones SET state = ?, name = ?, fee_kobo = ?, bulky_fee_kobo = ?, time = ?, pickup = ?, active = ? WHERE id = ?",
					)
					.bind(...values, id)
			: db
					.prepare(
						"INSERT INTO zones (state, name, fee_kobo, bulky_fee_kobo, time, pickup, active) VALUES (?, ?, ?, ?, ?, ?, ?)",
					)
					.bind(...values)
	).run();
	return redirect("/owner/delivery?saved");
}
