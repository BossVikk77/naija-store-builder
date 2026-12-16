import { store } from "../store.config.ts";
import { canEmail, canEmailCustomers, sendEmail } from "./email.ts";
import { type Order, orderByToken, orderItems, recordPayment, recordRefund } from "./orders.ts";
import { checkPayment, fromPaystack } from "./paystack.ts";
import { lineName } from "./shop.ts";
import { naira } from "./util.ts";

/** Tells the owner, and the customer if that is turned on. An email problem never affects the order. */
async function sendAlerts(db: D1Database, order: Order, origin: string): Promise<void> {
	if (!canEmail()) return;
	try {
		const items = (await orderItems(db, order.id))
			.map((i) => `${i.qty} x ${lineName(i)}`)
			.join("\n");
		if (store.ownerEmail) {
			await sendEmail(
				store.ownerEmail,
				`${order.status === "paid" ? "New order" : "Order needs attention"}: ${order.id}, ${naira(order.total_kobo)}`,
				`${order.issue ? `${order.issue}\n\n` : ""}${items}\n\n${order.pickup ? "Pickup" : `Delivery to ${order.area}`}\n\nOpen the order: ${origin}/owner/orders/${order.id}`,
			);
		}
		if (canEmailCustomers()) {
			await sendEmail(
				order.email,
				`We have your payment for order ${order.id}`,
				`Thank you, ${order.name}.\n\n${items}\nTotal paid: ${naira(order.paid_kobo ?? 0)}\n\nCheck your order: ${origin}/order/${order.token}\n\n${store.name}`,
			);
		}
	} catch (error) {
		const reason = error instanceof Error ? error.message.slice(0, 200) : "Unknown problem";
		await db.prepare("UPDATE orders SET email_error = ? WHERE id = ?").bind(reason, order.id).run();
	}
}

async function paid(
	db: D1Database,
	payment: { reference: string; amount: number; currency: string },
	ctx: ExecutionContext,
	origin: string,
) {
	const order = await recordPayment(db, payment);
	if (order) ctx.waitUntil(sendAlerts(db, order, origin));
}

/** Asks Paystack directly. True once the order has been paid. */
export async function confirmPayment(
	db: D1Database,
	order: Order,
	ctx: ExecutionContext,
	origin: string,
): Promise<boolean> {
	if (order.paid_at !== null) return true;
	if (!order.pay_url) return false;
	try {
		const payment = await checkPayment(order.pay_ref);
		if (payment.status === "success" && payment.reference === order.pay_ref)
			await paid(db, payment, ctx, origin);
	} catch (error) {
		console.error(
			"Could not check payment for order",
			order.id,
			error instanceof Error ? error.message : "",
		);
	}
	return (await orderByToken(db, order.token))?.paid_at !== null;
}

interface Event {
	event: string;
	data: {
		status: string;
		reference?: string;
		transaction_reference?: string;
		amount: number | string;
		currency: string;
	};
}

/** Messages from Paystack. Anything but a 200 makes Paystack send it again later. */
export async function webhook(
	request: Request,
	db: D1Database,
	ctx: ExecutionContext,
	origin: string,
): Promise<Response> {
	const body = await request.arrayBuffer();
	if (!(await fromPaystack(request.headers, body)))
		return new Response("Not from Paystack", { status: 401 });
	const { event, data } = JSON.parse(new TextDecoder().decode(body)) as Event;
	if (event === "charge.success" && data.status === "success" && data.reference) {
		await paid(
			db,
			{ reference: data.reference, amount: Number(data.amount), currency: data.currency },
			ctx,
			origin,
		);
	} else if (event.startsWith("refund.") && data.transaction_reference) {
		await recordRefund(db, {
			payRef: data.transaction_reference,
			status: event.slice("refund.".length),
			amount: Number(data.amount),
		});
	}
	return new Response("OK");
}
