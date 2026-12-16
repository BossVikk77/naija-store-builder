import { env as workerEnv } from "cloudflare:workers";
import type { Order } from "./orders.ts";
import { randomToken } from "./util.ts";

/** Secrets and local-only settings. They are entered by the owner, never written in the code. */
export interface Secrets {
	PAYSTACK_SECRET_KEY?: string;
	PAYSTACK_WEBHOOK_SECRET?: string;
	GOOGLE_CLIENT_ID?: string;
	GOOGLE_CLIENT_SECRET?: string;
	DEV_OWNER_EMAIL?: string;
	DEV_GOOGLE_URL?: string;
	DEV_PAYSTACK_URL?: string;
}
export const secrets = workerEnv as unknown as Secrets;

// The pretend Paystack can only be used on your own computer. Online builds drop this line.
export const paystackUrl = () =>
	(import.meta.env.DEV && secrets.DEV_PAYSTACK_URL) || "https://api.paystack.co";

export class PaystackError extends Error {
	/** True when Paystack clearly refused, so nothing happened. False when we can't be sure. */
	readonly refused: boolean;
	constructor(message: string, refused: boolean) {
		super(message);
		this.refused = refused;
	}
}

async function call<T>(path: string, body?: unknown): Promise<T> {
	if (!secrets.PAYSTACK_SECRET_KEY) throw new PaystackError("Paystack is not set up", true);
	let response: Response;
	let data: { status?: boolean; message?: string; data?: T };
	try {
		response = await fetch(paystackUrl() + path, {
			method: body ? "POST" : "GET",
			headers: {
				Authorization: `Bearer ${secrets.PAYSTACK_SECRET_KEY}`,
				"Content-Type": "application/json",
			},
			body: body ? JSON.stringify(body) : undefined,
			signal: AbortSignal.timeout(15_000),
		});
		data = await response.json();
	} catch {
		throw new PaystackError("Could not reach Paystack", false);
	}
	if (!response.ok || !data.status || data.data === undefined) {
		// 409 means this exact request was already accepted earlier.
		const refused =
			response.status >= 400 && response.status < 500 && ![408, 409, 429].includes(response.status);
		throw new PaystackError(data.message ?? `Paystack error ${response.status}`, refused);
	}
	return data.data;
}

/** The Paystack page for this order. The same page is reused, so one order can't be paid twice. */
export async function paymentPage(db: D1Database, order: Order, origin: string): Promise<string> {
	if (order.pay_url) return order.pay_url;
	// An earlier attempt never gave the customer a link, so its reference is dead and safe to replace.
	const reference = randomToken();
	const { authorization_url } = await call<{ authorization_url: string }>(
		"/transaction/initialize",
		{
			email: order.email,
			amount: String(order.total_kobo),
			currency: "NGN",
			reference,
			callback_url: `${origin}/order/${order.token}/return`,
			metadata: JSON.stringify({
				order: order.id,
				cancel_action: `${origin}/order/${order.token}`,
			}),
		},
	);
	// Only the first of two simultaneous taps wins. The other uses the winner's page.
	await db
		.prepare(
			"UPDATE orders SET pay_ref = ?, pay_url = ? WHERE id = ? AND pay_url IS NULL AND status = 'awaiting_payment'",
		)
		.bind(reference, authorization_url, order.id)
		.run();
	const saved = await db
		.prepare("SELECT pay_url FROM orders WHERE id = ?")
		.bind(order.id)
		.first<{ pay_url: string | null }>();
	if (!saved?.pay_url) throw new PaystackError("This order can no longer be paid", true);
	return saved.pay_url;
}

export interface Transaction {
	status: string;
	reference: string;
	amount: number;
	currency: string;
}

export function checkPayment(reference: string): Promise<Transaction> {
	return call<Transaction>(`/transaction/verify/${encodeURIComponent(reference)}`);
}

export interface Refund {
	status: string;
	amount: number | string;
}

const refundReference = (order: Order) =>
	`refund-${order.id}-${order.refund_try}-${order.token.slice(0, 8)}`;

export function startRefund(order: Order): Promise<Refund> {
	return call<Refund>("/refund", { transaction: order.pay_ref, reference: refundReference(order) });
}

/** Null when Paystack has never heard of this refund, so it is safe to send again. */
export async function findRefund(order: Order): Promise<Refund | null> {
	return (await call<Refund[]>(`/refund?reference=${refundReference(order)}`))[0] ?? null;
}

async function hmac(secret: string, parts: BufferSource[]): Promise<Uint8Array> {
	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(secret),
		{ name: "HMAC", hash: "SHA-512" },
		false,
		["sign"],
	);
	return new Uint8Array(await crypto.subtle.sign("HMAC", key, await new Blob(parts).arrayBuffer()));
}

function matches(expected: Uint8Array, hex: string): boolean {
	if (!/^[0-9a-f]{128}$/.test(hex)) return false;
	const given = Uint8Array.from(hex.match(/../g)!, (pair) => parseInt(pair, 16));
	return crypto.subtle.timingSafeEqual(expected, given);
}

/** True only if Paystack sent this message. Follows paystack.com/docs/payments/webhooks. */
export async function fromPaystack(
	headers: Headers,
	body: ArrayBuffer,
	keys: Secrets = secrets,
	now = Date.now(),
): Promise<boolean> {
	const modern = headers.get("Paystack-Signature");
	if (modern && keys.PAYSTACK_WEBHOOK_SECRET) {
		const parts = modern.split(",").map((part) => part.trim());
		const times = parts.filter((part) => part.startsWith("t="));
		const time = times[0]?.slice(2) ?? "";
		if (times.length !== 1 || !/^\d+$/.test(time) || Math.abs(now / 1000 - Number(time)) > 300)
			return false;
		const expected = await hmac(keys.PAYSTACK_WEBHOOK_SECRET, [
			new TextEncoder().encode(`${time}.`),
			body,
		]);
		return parts.some(
			(part) => part.startsWith("v1=") && matches(expected, part.slice(part.indexOf(":") + 1)),
		);
	}
	const older = headers.get("x-paystack-signature");
	if (older && keys.PAYSTACK_SECRET_KEY)
		return matches(await hmac(keys.PAYSTACK_SECRET_KEY, [body]), older);
	return false;
}
