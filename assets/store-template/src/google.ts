import { message } from "./page.ts";
import { secrets } from "./paystack.ts";
import { isSecure } from "./shop.ts";
import { fingerprint, signInWays, startSession } from "./sign-in.ts";
import { randomToken, redirect } from "./util.ts";

// The pretend Google only works on your own computer, until a real Google client ID is added. Online builds drop it.
const pretend = () =>
	import.meta.env.DEV &&
	!secrets.GOOGLE_CLIENT_ID?.endsWith(".apps.googleusercontent.com") &&
	secrets.DEV_GOOGLE_URL;
const returnTo = (url: URL) => `${url.origin}/account/google/return`;

const failed = (text = "Google sign-in didn't finish. Please try again.") =>
	message("You're not signed in", text, 400);

/** Sends the customer to Google, and remembers in a short cookie which browser asked. */
export async function startGoogle(request: Request, url: URL): Promise<Response> {
	if (!signInWays().google) return redirect("/account");
	const [state, nonce, proof] = [randomToken(), randomToken(), randomToken() + randomToken()];
	const hash = await fingerprint(proof);
	const query = new URLSearchParams({
		client_id: secrets.GOOGLE_CLIENT_ID!,
		redirect_uri: returnTo(url),
		response_type: "code",
		scope: "openid email",
		state,
		nonce,
		code_challenge: Buffer.from(hash, "hex").toString("base64url"),
		code_challenge_method: "S256",
		prompt: "select_account",
	});
	const next = url.searchParams.get("next") === "checkout" ? "checkout" : "account";
	const where = pretend()
		? `${pretend()}/google/sign-in`
		: "https://accounts.google.com/o/oauth2/v2/auth";
	return redirect(`${where}?${query}`, {
		"Set-Cookie": `google=${[state, nonce, proof, next].join(".")}; Path=/account/google; HttpOnly; SameSite=Lax; Max-Age=600${isSecure(request) ? "; Secure" : ""}`,
	});
}

interface Claims {
	iss: string;
	aud: string;
	exp: number;
	nonce: string;
	sub: string;
	email?: string;
	email_verified?: boolean;
	hd?: string;
}

export async function finishGoogle(request: Request, db: D1Database, url: URL): Promise<Response> {
	if (!signInWays().google) return redirect("/account");
	const cookie = /(?:^|;\s*)google=([0-9a-f]{32})\.([0-9a-f]{32})\.([0-9a-f]{64})\.(\w+)/.exec(
		request.headers.get("Cookie") ?? "",
	);
	const code = url.searchParams.get("code");
	if (!cookie || !code || url.searchParams.get("state") !== cookie[1]) return failed();

	let claims: Claims;
	try {
		const response = await fetch(
			pretend() ? `${pretend()}/google/token` : "https://oauth2.googleapis.com/token",
			{
				method: "POST",
				body: new URLSearchParams({
					code,
					client_id: secrets.GOOGLE_CLIENT_ID!,
					client_secret: secrets.GOOGLE_CLIENT_SECRET!,
					redirect_uri: returnTo(url),
					grant_type: "authorization_code",
					code_verifier: cookie[3]!,
				}),
				signal: AbortSignal.timeout(15_000),
			},
		);
		if (!response.ok) throw new Error(`Google replied ${response.status}`);
		// This comes straight from Google over a secure connection, so its signature needs no extra check.
		const { id_token } = (await response.json()) as { id_token: string };
		claims = JSON.parse(Buffer.from(id_token.split(".")[1]!, "base64url").toString());
	} catch (error) {
		console.error("Google sign-in failed", error instanceof Error ? error.message : "");
		return failed();
	}
	const genuine =
		["https://accounts.google.com", "accounts.google.com"].includes(claims.iss) &&
		claims.aud === secrets.GOOGLE_CLIENT_ID &&
		claims.exp > Date.now() / 1000 &&
		claims.nonce === cookie[2] &&
		claims.sub;
	if (!genuine) return failed();

	let customer = await db
		.prepare("SELECT id FROM customers WHERE google_id = ?")
		.bind(claims.sub)
		.first<{ id: number }>();
	if (!customer) {
		const email = claims.email?.toLowerCase() ?? "";
		// Google only vouches for who owns an email today when it runs that email itself.
		if (!claims.email_verified || !(email.endsWith("@gmail.com") || claims.hd)) {
			return failed(
				"Google can't confirm this email address for us. Use a Gmail address, or continue without an account.",
			);
		}
		customer = await db
			.prepare(
				`INSERT INTO customers (email, google_id, created_at) VALUES (?, ?, ?)
				 ON CONFLICT (email) DO UPDATE SET google_id = excluded.google_id RETURNING id`,
			)
			.bind(email, claims.sub, Date.now())
			.first<{ id: number }>();
	}
	return redirect(cookie[4] === "checkout" ? "/checkout" : "/account", {
		"Set-Cookie": await startSession(db, customer!.id, isSecure(request)),
	});
}
