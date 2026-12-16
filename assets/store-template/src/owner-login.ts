import { secrets } from "./paystack.ts";

interface Key extends JsonWebKey {
	kid: string;
}

let cached: { team: string; keys: Key[]; at: number } | undefined;

async function signingKey(team: string, kid: string): Promise<Key | undefined> {
	const find = () =>
		cached?.team === team ? cached.keys.find((key) => key.kid === kid) : undefined;
	const age = cached ? Date.now() - cached.at : Infinity;
	// Cloudflare changes these keys every few weeks. Look again for an unknown one, at most once a minute.
	if (cached?.team !== team || age > 3_600_000 || (!find() && age > 60_000)) {
		const response = await fetch(`https://${team}.cloudflareaccess.com/cdn-cgi/access/certs`);
		if (!response.ok) throw new Error(`Could not load login keys: ${response.status}`);
		cached = { team, keys: ((await response.json()) as { keys: Key[] }).keys, at: Date.now() };
	}
	return find();
}

const bytes = (text: string) =>
	Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const json = (text: string) => JSON.parse(new TextDecoder().decode(bytes(text)));

/**
 * The signed-in owner's email, or null. This checks Cloudflare's signed login token itself, because
 * ctx.access is not passed to a Worker that also has static files.
 */
export async function ownerEmail(
	request: Request,
	team: string,
	audiences: string[],
): Promise<string | null> {
	// Only on your own computer. Online builds drop this line.
	if (import.meta.env.DEV && secrets.DEV_OWNER_EMAIL) return secrets.DEV_OWNER_EMAIL;
	const token = request.headers.get("Cf-Access-Jwt-Assertion");
	if (!token || !team || audiences.length === 0) return null;
	try {
		const [head, body, signature] = token.split(".");
		if (!head || !body || !signature) return null;
		const { alg, kid } = json(head);
		if (alg !== "RS256") return null;
		const jwk = await signingKey(team, kid);
		if (!jwk) return null;
		const rsa = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
		const key = await crypto.subtle.importKey("jwk", jwk, rsa, false, ["verify"]);
		const signed = new TextEncoder().encode(`${head}.${body}`);
		if (!(await crypto.subtle.verify(rsa, key, bytes(signature), signed))) return null;
		const claims = json(body);
		const now = Date.now() / 1000;
		const forThisStore = [claims.aud].flat().some((aud: string) => audiences.includes(aud));
		if (!forThisStore || claims.iss !== `https://${team}.cloudflareaccess.com`) return null;
		if (!(claims.exp > now) || claims.nbf > now + 60) return null;
		return typeof claims.email === "string" && claims.email ? claims.email : null;
	} catch (error) {
		console.error("Owner login check failed", error instanceof Error ? error.message : "");
		return null;
	}
}
