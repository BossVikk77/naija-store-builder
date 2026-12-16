import { scrypt, timingSafeEqual } from "node:crypto";
import { store } from "../store.config.ts";
import { canEmailCustomers } from "./email.ts";
import { secrets } from "./paystack.ts";
import { randomToken } from "./util.ts";

export interface Customer {
	id: number;
	email: string;
	password: string | null;
}

const MONTH = 30 * 24 * 3_600_000;

/** Each way to sign in appears by itself once its settings are in place. */
export function signInWays(): { google: boolean; password: boolean } {
	const orders = store.checkout === "paystack"; // WhatsApp orders aren't saved, so accounts would be empty
	return {
		google: orders && Boolean(secrets.GOOGLE_CLIENT_ID && secrets.GOOGLE_CLIENT_SECRET),
		password: orders && canEmailCustomers(),
	};
}

export const signInOn = () => Object.values(signInWays()).some(Boolean);

export async function fingerprint(secret: string): Promise<string> {
	const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
	return Buffer.from(hash).toString("hex");
}

// Slow on purpose, so stolen passwords are hard to guess. This needs the Workers Paid plan.
const scramble = (password: string, salt: string) =>
	new Promise<Buffer>((done, fail) =>
		scrypt(password.normalize("NFKC"), salt, 32, { N: 16384, r: 8, p: 5 }, (error, key) =>
			error ? fail(error) : done(key),
		),
	);

export async function hidePassword(password: string): Promise<string> {
	const salt = randomToken();
	return `${salt}.${(await scramble(password, salt)).toString("hex")}`;
}

/** Takes the same time whether or not the account exists, so nobody can find out who has one. */
export async function passwordMatches(password: string, saved: string | null): Promise<boolean> {
	const [salt, key] = (saved ?? `${"0".repeat(32)}.${"0".repeat(64)}`).split(".");
	const same = timingSafeEqual(await scramble(password, salt!), Buffer.from(key!, "hex"));
	return same && saved !== null;
}

function sessionToken(request: Request): string | undefined {
	return /(?:^|;\s*)session=([0-9a-f]{64})/.exec(request.headers.get("Cookie") ?? "")?.[1];
}

export async function currentCustomer(request: Request, db: D1Database): Promise<Customer | null> {
	const token = sessionToken(request);
	if (!token || !signInOn()) return null;
	return db
		.prepare(
			"SELECT c.* FROM sessions s JOIN customers c ON c.id = s.customer_id WHERE s.id = ? AND s.expires_at > ?",
		)
		.bind(await fingerprint(token), Date.now())
		.first<Customer>();
}

const cookie = (value: string, seconds: number, secure: boolean) =>
	`session=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure ? "; Secure" : ""}`;

/** Signs the customer in and returns the cookie to set. */
export async function startSession(
	db: D1Database,
	customerId: number,
	secure: boolean,
): Promise<string> {
	const token = randomToken() + randomToken();
	const now = Date.now();
	await db.batch([
		db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
		db
			.prepare("INSERT INTO sessions (id, customer_id, expires_at) VALUES (?, ?, ?)")
			.bind(await fingerprint(token), customerId, now + MONTH),
	]);
	return cookie(token, MONTH / 1000, secure);
}

export async function endSession(
	request: Request,
	db: D1Database,
	secure: boolean,
): Promise<string> {
	const token = sessionToken(request);
	if (token)
		await db
			.prepare("DELETE FROM sessions WHERE id = ?")
			.bind(await fingerprint(token))
			.run();
	return cookie("", 0, secure);
}
