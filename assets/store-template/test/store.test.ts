import { applyD1Migrations } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, inject, it, vi } from "vite-plus/test";
import {
	acceptOrder,
	cartLines,
	orderById,
	readCart,
	recordPayment,
	recordRefund,
} from "../src/orders.ts";
import { store } from "../store.config.ts";
import { ownerEmail } from "../src/owner-login.ts";
import { csvCell } from "../src/owner.ts";
import { fromPaystack, secrets } from "../src/paystack.ts";
import { html, naira, phoneNumber, toKobo } from "../src/util.ts";

const SITE = "https://store.test";
const db = env.DB;
let paystack: Record<string, (body: any, url: URL) => Response>;
let started: any[];

const ok = (data: unknown) => Response.json({ status: true, message: "OK", data });
let visitor = 0;
// Each visit comes from its own address, so the limit on tries only matters in its own test.
const visit = (path: string, init: RequestInit = {}) =>
	exports.default.fetch(SITE + path, {
		redirect: "manual",
		...init,
		headers: {
			"CF-Connecting-IP": `visitor-${visitor++}`,
			...(init.headers as Record<string, string>),
		},
	});
const send = (path: string, fields: Record<string, string>, headers: Record<string, string> = {}) =>
	visit(path, {
		method: "POST",
		body: new URLSearchParams(fields),
		headers: { Origin: SITE, "Content-Length": "500", ...headers },
	});
const stockOf = async (id: number) =>
	(await db.prepare("SELECT stock FROM variants WHERE id = ?").bind(id).first<{ stock: number }>())!
		.stock;

const customer = {
	name: "Ada Obi",
	phone: "0803 123 4567",
	phone2: "",
	email: "ada@example.com",
	address: "12 Allen Avenue",
	landmark: "Opposite the bank",
	note: "",
	zone: "2",
};

/** Checks out a cart and returns the order. Variant 1 costs ₦45,500 and delivery ₦2,500. */
async function order(cart = "1.1", fields: Record<string, string> = {}) {
	const lines = await cartLines(
		db,
		readCart(new Request(SITE, { headers: { Cookie: `cart=${cart}` } })),
	);
	const expected = lines.reduce((sum, l) => sum + l.price_kobo * l.qty, 0) + 250000;
	const response = await send(
		"/checkout",
		{ ...customer, expected: String(expected), ...fields },
		{ Cookie: `cart=${cart}` },
	);
	const row = await db
		.prepare("SELECT id FROM orders ORDER BY id DESC LIMIT 1")
		.first<{ id: number }>();
	return { response, order: row && (await orderById(db, row.id))! };
}

async function webhook(event: string, data: object, secret = "sk_test_unit") {
	const body = JSON.stringify({ event, data });
	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(secret),
		{ name: "HMAC", hash: "SHA-512" },
		false,
		["sign"],
	);
	const signature = new Uint8Array(
		await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)),
	).toHex();
	return visit("/webhooks/paystack", {
		method: "POST",
		body,
		headers: { "x-paystack-signature": signature },
	});
}
const charge = (reference: string, amount: number, currency = "NGN") =>
	webhook("charge.success", { status: "success", reference, amount, currency });

beforeEach(async () => {
	await applyD1Migrations(db, inject("migrations"));
	for (const table of [
		"order_items",
		"orders",
		"sessions",
		"customers",
		"email_links",
		"photos",
		"variants",
		"products",
		"zones",
	])
		await db.exec(`DELETE FROM ${table}`);
	await db.batch(inject("sample").map((sql) => db.prepare(sql)));
	// These tests check the code, so they use their own settings and not this business's.
	Object.assign(store, {
		checkout: "paystack",
		photos: { hero: "", heroSmall: "", heroAlt: "", share: "/images/share.jpg" },
		ownerEmail: "",
		emailCustomers: false,
	});
	Object.assign(secrets, {
		PAYSTACK_SECRET_KEY: "sk_test_unit",
		PAYSTACK_WEBHOOK_SECRET: undefined,
		DEV_OWNER_EMAIL: undefined,
		DEV_PAYSTACK_URL: undefined,
		DEV_GOOGLE_URL: undefined,
		GOOGLE_CLIENT_ID: undefined,
		GOOGLE_CLIENT_SECRET: undefined,
	});
	started = [];
	paystack = {
		"/transaction/initialize": (body) => {
			started.push(body);
			return ok({ authorization_url: `https://checkout.paystack.com/${body.reference}` });
		},
	};
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
		const url = new URL(String(input));
		const handler = paystack[url.pathname];
		if (!handler) throw new Error(`Unexpected request to ${url}`);
		const body = init?.body;
		return handler(typeof body === "string" ? JSON.parse(body) : body, url);
	});
	vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

// Payments

it("charges the server's price and records a successful payment once", async () => {
	const { response, order: made } = await order();
	expect(response.headers.get("Location")).toBe(made!.pay_url);
	expect(started).toHaveLength(1);
	expect(started[0]).toMatchObject({
		amount: "4800000",
		currency: "NGN",
		reference: made!.pay_ref,
	});

	expect((await charge(made!.pay_ref, 4800000)).status).toBe(200);
	expect((await charge(made!.pay_ref, 4800000)).status).toBe(200);
	expect(await orderById(db, made!.id)).toMatchObject({
		status: "paid",
		paid_kobo: 4800000,
		stock_taken: 1,
	});
	expect(await stockOf(1)).toBe(7);
});

it("records the webhook and the customer's return together only once", async () => {
	const { order: made } = await order();
	const payment = { reference: made!.pay_ref, amount: 4800000, currency: "NGN" };
	const results = await Promise.all([
		recordPayment(db, payment),
		recordPayment(db, payment),
		recordPayment(db, payment),
	]);
	expect(results.filter(Boolean)).toHaveLength(1);
	expect(await stockOf(1)).toBe(7);
});

it("never charges a total the customer hasn't seen", async () => {
	const { response, order: made } = await order("1.1", { expected: "100" });
	expect(response.status).toBe(422);
	expect(made).toBeNull();
	expect(started).toHaveLength(0);
});

it("rejects fake, changed and unsigned webhooks", async () => {
	const { order: made } = await order();
	const data = { status: "success", reference: made!.pay_ref, amount: 4800000, currency: "NGN" };
	expect((await webhook("charge.success", data, "wrong-key")).status).toBe(401);
	expect((await visit("/webhooks/paystack", { method: "POST", body: "{}" })).status).toBe(401);
	expect((await orderById(db, made!.id))!.status).toBe("awaiting_payment");
});

it("checks Paystack's newer signature, including its age", async () => {
	const body = new TextEncoder().encode('{"event":"charge.success"}');
	const time = 1_800_000_000;
	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode("whsec_unit"),
		{ name: "HMAC", hash: "SHA-512" },
		false,
		["sign"],
	);
	const signed = new Uint8Array([...new TextEncoder().encode(`${time}.`), ...body]);
	const good = new Uint8Array(await crypto.subtle.sign("HMAC", key, signed)).toHex();
	const check = (header: string, seconds = time, message: Uint8Array = body) =>
		fromPaystack(
			new Headers({ "Paystack-Signature": header }),
			message.slice().buffer as ArrayBuffer,
			{ PAYSTACK_WEBHOOK_SECRET: "whsec_unit", PAYSTACK_SECRET_KEY: "sk" },
			seconds * 1000,
		);
	expect(await check(`t=${time},v1=whk_old:${"0".repeat(128)},v1=whk_new:${good}`)).toBe(true);
	expect(await check(`t=${time},v1=whk_new:${good}`, time + 301)).toBe(false);
	expect(await check(`t=${time + 1},v1=whk_new:${good}`)).toBe(false);
	expect(await check(`t=${time},v1=whk_new:${good}`, time, new TextEncoder().encode("{}"))).toBe(
		false,
	);
	expect(await check(`t=${time}`)).toBe(false);
});

it("doesn't treat a wrong amount or currency as paid", async () => {
	const { order: first } = await order();
	await charge(first!.pay_ref, 100);
	expect((await orderById(db, first!.id))!.status).toBe("paid_needs_attention");
	const { order: second } = await order();
	await charge(second!.pay_ref, 4800000, "USD");
	expect((await orderById(db, second!.id))!.status).toBe("paid_needs_attention");
	expect(await stockOf(1)).toBe(8);
});

it("never sends someone who has already paid back to the payment page", async () => {
	const token = "a".repeat(32);
	const again = {
		"the order page": (path: string) => send(path, {}),
		checkout: async () => (await order("1.1", { token })).response,
	};
	for (const press of Object.values(again)) {
		await db.exec("DELETE FROM order_items");
		await db.exec("DELETE FROM orders");
		const { order: made } = await order("1.1", { token });
		// Paystack took the money, but the customer lost network before coming back.
		let status = "abandoned";
		paystack[`/transaction/verify/${made!.pay_ref}`] = () =>
			ok({ status, reference: made!.pay_ref, amount: 4800000, currency: "NGN" });
		const pay = `/order/${made!.token}/pay`;
		expect((await press(pay)).headers.get("Location")).toBe(made!.pay_url);
		status = "success";
		expect((await press(pay)).headers.get("Location")).toBe(`/order/${made!.token}?thanks`);
		expect((await orderById(db, made!.id))!.status).toBe("paid");
	}
});

it("returning to the store proves nothing without Paystack's confirmation", async () => {
	const { order: made } = await order();
	let status = "failed";
	paystack[`/transaction/verify/${made!.pay_ref}`] = () =>
		ok({ status, reference: made!.pay_ref, amount: 4800000, currency: "NGN" });
	await visit(`/order/${made!.token}/return`);
	expect((await orderById(db, made!.id))!.status).toBe("awaiting_payment");
	status = "success";
	const back = await visit(`/order/${made!.token}/return`);
	expect(back.headers.get("Location")).toContain("?thanks");
	expect((await orderById(db, made!.id))!.status).toBe("paid");
});

it("reuses one payment page per order, and recovers when Paystack is down", async () => {
	const working = paystack["/transaction/initialize"]!;
	paystack["/transaction/initialize"] = () => new Response("down", { status: 503 });
	const { response, order: made } = await order();
	expect(response.headers.get("Location")).toBe(`/order/${made!.token}?problem=pay`);
	paystack["/transaction/initialize"] = working;
	const first = await send(`/order/${made!.token}/pay`, {});
	const second = await send(`/order/${made!.token}/pay`, {});
	expect(first.headers.get("Location")).toContain("checkout.paystack.com");
	expect(second.headers.get("Location")).toBe(first.headers.get("Location"));
	expect(started).toHaveLength(1);
});

it("a double tap on Pay makes one order, but a changed cart makes a new one", async () => {
	const token = "a".repeat(32);
	await Promise.all([order("1.1", { token }), order("1.1", { token })]);
	const total = () => db.prepare("SELECT COUNT(*) n FROM orders").first<number>("n");
	expect(await total()).toBe(1);
	await order("1.2", { token });
	expect(await total()).toBe(2);
});

// Stock and delivery

it("sells the last item once, and flags the second payment", async () => {
	const { order: a } = await order("3.1");
	const { order: b } = await order("3.1");
	await Promise.all([charge(a!.pay_ref, a!.total_kobo), charge(b!.pay_ref, b!.total_kobo)]);
	const statuses = [
		(await orderById(db, a!.id))!.status,
		(await orderById(db, b!.id))!.status,
	].sort();
	expect(statuses).toEqual(["paid", "paid_needs_attention"]);
	expect(await stockOf(3)).toBe(0);

	const flagged = (await orderById(db, a!.id))!.status === "paid" ? b! : a!;
	expect(await acceptOrder(db, flagged.id)).toBe(false);
	await db.prepare("UPDATE variants SET stock = 1 WHERE id = 3").run();
	expect(await acceptOrder(db, flagged.id)).toBe(true);
	expect(await stockOf(3)).toBe(0);
});

it("takes no stock at all when only some items are available", async () => {
	const { order: made } = await order("1.2-3.1");
	await db.prepare("UPDATE variants SET stock = 0 WHERE id = 3").run();
	await charge(made!.pay_ref, made!.total_kobo);
	expect((await orderById(db, made!.id))!.status).toBe("paid_needs_attention");
	expect(await stockOf(1)).toBe(8);
});

it("flags a payment that arrives after the order was cancelled", async () => {
	const { order: made } = await order();
	await db.prepare("UPDATE orders SET status = 'cancelled' WHERE id = ?").bind(made!.id).run();
	await charge(made!.pay_ref, 4800000);
	expect(await orderById(db, made!.id)).toMatchObject({
		status: "paid_needs_attention",
		stock_taken: 0,
	});
});

it("won't sell sold-out, hidden or quote-only items", async () => {
	for (const cart of ["7.1", "6.1", "1.9"])
		expect((await order(cart)).response.headers.get("Location")).toBe("/cart");
	await db.prepare("UPDATE products SET active = 0 WHERE id = 1").run();
	expect((await order("1.1")).response.headers.get("Location")).toBe("/cart");
	expect(started).toHaveLength(0);
});

it("only offers Add to cart in the shop when it can add the right item", async () => {
	const page = await (await visit("/shop")).text();
	const cards = page.split('<li class="card">').slice(1);
	const of = (name: string) => cards.find((c) => c.includes(name))!;
	expect(of("rechargeable fan")).toContain('name="variant" value="1"');
	expect(of("ankara fabric")).toContain("Choose an option");
	expect(of("industrial oven")).toContain("https://wa.me/");
	expect(of("stainless pot")).toContain("Sold out");
	for (const name of ["ankara fabric", "industrial oven", "stainless pot"])
		expect(of(name)).not.toContain("/cart/add");
});

it("applies the strictest delivery rule in the cart", async () => {
	const form = async (cart: string) =>
		(await visit("/checkout", { headers: { Cookie: `cart=${cart}` } })).text();
	expect(await form("1.1")).toContain("Ibadan: ₦5,500");
	const bulky = await form("1.1-4.1");
	expect(bulky).toContain("Ikeja and Maryland: ₦15,000");
	expect(bulky).not.toContain("Ibadan");
	const pickup = await form("1.1-5.1");
	expect(pickup).toContain("Collect from our shop");
	expect(pickup).not.toContain("Ikeja");
	expect((await order("5.1")).response.status).toBe(422);
});

it("asks for an address only when delivering", async () => {
	expect((await order("1.1", { address: "" })).response.status).toBe(422);
	expect(
		(await order("1.1", { address: "", landmark: "", zone: "1", expected: "4550000" })).response
			.status,
	).toBe(303);
});

it("a WhatsApp store sends the cart to WhatsApp and takes no payment", async () => {
	store.checkout = "whatsapp";
	try {
		const cart = await (await visit("/cart", { headers: { Cookie: "cart=1.2" } })).text();
		expect(cart).toContain(`https://wa.me/${store.whatsapp}?text=`);
		expect(decodeURIComponent(cart)).toContain("Items total: ₦91,000");
		expect((await order()).response.headers.get("Location")).toBe("/cart");
		expect(started).toHaveLength(0);
	} finally {
		store.checkout = "paystack";
	}
});

// Refunds

it("refunds once, then puts stock back once", async () => {
	secrets.DEV_OWNER_EMAIL = "owner@store.test";
	const { order: made } = await order();
	await charge(made!.pay_ref, 4800000);
	const sent: any[] = [];
	paystack["/refund"] = (body) => {
		sent.push(body);
		return ok({ status: "pending", amount: 4800000 });
	};
	const refund = () => send(`/owner/orders/${made!.id}`, { action: "refund", sure: "yes" });
	await Promise.all([refund(), refund()]);
	expect(sent).toHaveLength(1);
	expect((await orderById(db, made!.id))!.status).toBe("refund_pending");
	await webhook("refund.processed", {
		status: "processed",
		transaction_reference: made!.pay_ref,
		amount: "4800000",
		currency: "NGN",
	});
	await webhook("refund.pending", {
		status: "pending",
		transaction_reference: made!.pay_ref,
		amount: "4800000",
		currency: "NGN",
	});
	expect((await orderById(db, made!.id))!.status).toBe("refunded");
	await send(`/owner/orders/${made!.id}`, { action: "return-stock" });
	await send(`/owner/orders/${made!.id}`, { action: "return-stock" });
	expect(await stockOf(1)).toBe(8);
});

it("handles refused, uncertain and failed refunds without losing track", async () => {
	secrets.DEV_OWNER_EMAIL = "owner@store.test";
	const { order: made } = await order();
	await charge(made!.pay_ref, 4800000);
	const act = (action: string) => send(`/owner/orders/${made!.id}`, { action, sure: "yes" });
	const now = async () => (await orderById(db, made!.id))!;

	paystack["/refund"] = () =>
		Response.json({ status: false, message: "Balance too low" }, { status: 400 });
	await act("refund");
	expect(await now()).toMatchObject({
		status: "paid",
		issue: "Paystack refused the refund: Balance too low",
	});

	const references: string[] = [];
	paystack["/refund"] = (body, url) => {
		if (!body) return ok([]);
		references.push(body.reference);
		return references.length === 1
			? new Response("timeout", { status: 504 })
			: ok({ status: "pending", amount: 4800000 });
	};
	await act("refund");
	expect((await now()).status).toBe("refund_pending");
	await act("check-refund");
	expect(references).toHaveLength(2);
	expect(references[0]).toBe(references[1]);

	await recordRefund(db, { payRef: made!.pay_ref, status: "failed", amount: 4800000 });
	expect((await now()).status).toBe("paid_needs_attention");
	expect(await acceptOrder(db, made!.id)).toBe(true);
	expect(await stockOf(1)).toBe(7);
});

// Safety

it("keeps every owner page closed to strangers", async () => {
	for (const path of [
		"/owner",
		"/owner/",
		"/owner/orders.csv",
		"/owner/products",
		"/owner/products/1",
		"/owner/delivery",
	]) {
		expect((await visit(path)).status, path).toBe(403);
		expect(
			(await visit(path, { headers: { "Cf-Access-Jwt-Assertion": "a.b.c" } })).status,
			path,
		).toBe(403);
	}
	expect((await send("/owner/products/1", { name: "Hacked" })).status).toBe(403);
});

it("accepts only a genuine, current Cloudflare login for this store", async () => {
	const rsa = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
	const pair = () =>
		crypto.subtle.generateKey(
			{ ...rsa, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
			true,
			["sign", "verify"],
		) as Promise<CryptoKeyPair>;
	const [real, fake] = [await pair(), await pair()];
	paystack["/cdn-cgi/access/certs"] = () => jwks;
	const jwks = Response.json({
		keys: [
			{ ...((await crypto.subtle.exportKey("jwk", real.publicKey)) as JsonWebKey), kid: "k1" },
		],
	});
	const part = (value: object) =>
		btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
	const now = Math.floor(Date.now() / 1000);
	const good = {
		aud: ["store-aud"],
		iss: "https://shop.cloudflareaccess.com",
		exp: now + 60,
		nbf: now - 60,
		email: "owner@store.test",
	};
	const login = async (claims: object, signer = real, alg = "RS256") => {
		const text = `${part({ alg, kid: "k1" })}.${part(claims)}`;
		const signature = new Uint8Array(
			await crypto.subtle.sign(rsa, signer.privateKey, new TextEncoder().encode(text)),
		);
		const token = `${text}.${signature.toBase64({ alphabet: "base64url", omitPadding: true })}`;
		return ownerEmail(
			new Request(SITE, { headers: { "Cf-Access-Jwt-Assertion": token } }),
			"shop",
			["store-aud"],
		);
	};
	expect(await login(good)).toBe("owner@store.test");
	expect(await login(good, fake)).toBeNull();
	expect(await login(good, real, "none")).toBeNull();
	expect(await login({ ...good, aud: ["another-app"] })).toBeNull();
	expect(await login({ ...good, iss: "https://evil.cloudflareaccess.com" })).toBeNull();
	expect(await login({ ...good, exp: now - 1 })).toBeNull();
	expect(await login({ ...good, exp: undefined })).toBeNull();
});

it("slows down someone who keeps pressing Pay", async () => {
	const statuses = [];
	for (let i = 0; i < 25; i++)
		statuses.push((await send("/checkout", {}, { "CF-Connecting-IP": "same-person" })).status);
	expect(statuses[0]).toBe(303);
	expect(statuses.at(-1)).toBe(429);
});

it("refuses forms sent from other websites", async () => {
	expect(
		(await send("/cart/add", { variant: "1", qty: "1" }, { Origin: "https://evil.test" })).status,
	).toBe(403);
	expect(
		(
			await visit("/cart/add", {
				method: "POST",
				body: new URLSearchParams({ variant: "1", qty: "1" }),
			})
		).status,
	).toBe(403);
});

it("an order page hides contact details, and can't be guessed from the order number", async () => {
	const { order: made } = await order();
	const text = await (await visit(`/order/${made!.token}`)).text();
	expect(text).toContain(`Order ${made!.id}`);
	for (const secret of ["Ada", "8031234567", "ada@example.com", "Allen Avenue"])
		expect(text).not.toContain(secret);
	expect((await visit(`/order/${made!.id}`)).status).toBe(404);
});

it("gives shared links one proper address and a picture, but not on private pages", async () => {
	const read = async (path: string) => (await visit(path)).text();
	const home = await read("/?utm_source=whatsapp");
	expect(home).toContain(`<link rel="canonical" href="${SITE}/" />`);
	expect(home).toContain(`content="${SITE}/images/share.jpg"`);
	// Any wording after the product number opens the product, so search engines need to know the real address.
	const product = await read("/product/1/anything");
	expect(product).toMatch(new RegExp(`canonical" href="${SITE}/product/1/(?!anything)`));
	expect(await read("/shop?category=A%26B&stock=1")).toContain(
		`href="${SITE}/shop?category=A%26B"`,
	);
	expect(await read("/cart")).not.toContain("canonical");
});

it("shows a home page that works before there are any photos", async () => {
	const home = async () => (await visit("/")).text();
	const plain = await home();
	expect(plain).not.toContain("<picture>");
	expect(plain).not.toContain("<img");
	expect(plain).toContain('href="/shop?category=Fabric"');
	store.photos.hero = "/images/hero.webp";
	await db
		.prepare(
			"INSERT INTO photos (id, product_id, type, data, added_at) VALUES ('p2', 2, 'image/jpeg', x'ffd8', 1)",
		)
		.run();
	const full = await home();
	expect(full).toContain('<img src="/images/hero.webp"');
	expect(/category=Fabric"[^]*?<\/a/.exec(full)![0]).toContain("/photo/p2");
	expect(/category=Home"[^]*?<\/a/.exec(full)![0]).not.toContain("/photo/");
});

it("has an All filter that shows every product, and only one filter is marked at a time", async () => {
	const filters = async (path: string) => {
		const text = await (await visit(path)).text();
		return text.slice(text.indexOf('class="categories"'), text.indexOf('class="filter"'));
	};
	const count = await db
		.prepare("SELECT COUNT(*) total FROM products WHERE active = 1")
		.first<{ total: number }>();
	const marked = /aria-current="page"\s*>\s*(\w+) <small>(\d+)/g;
	expect([...(await filters("/shop")).matchAll(marked)].map((m) => m.slice(1))).toEqual([
		["All", String(count!.total)],
	]);
	const kitchen = [...(await filters("/shop?category=Kitchen")).matchAll(marked)];
	expect(kitchen.map((m) => m[1])).toEqual(["Kitchen"]);
	expect(await filters("/shop?q=fan")).not.toContain("aria-current");
});

it("opens every WhatsApp link in a new tab", async () => {
	secrets.DEV_OWNER_EMAIL = "owner@store.test";
	const { order: made } = await order();
	for (const path of [
		"/",
		"/shop?q=nothing-like-this",
		"/product/1/x",
		"/product/5/x",
		"/delivery",
		"/contact",
		"/checkout",
		`/order/${made!.token}`,
		`/owner/orders/${made!.id}`,
	]) {
		const text = await (await visit(path, { headers: { Cookie: "cart=1.1" } })).text();
		const links = text.match(/<a[^>]*wa\.me[^>]*>/g) ?? [];
		expect(links.length, path).toBeGreaterThan(0);
		for (const link of links) expect(link, path).toContain('target="_blank"');
	}
});

it("gives search engines a page list, prices and proper titles", async () => {
	store.searchTitle = "Solar lamps in Aba";
	store.sellsTo = "Nigeria";
	await db
		.prepare("UPDATE products SET description = ? WHERE id = 1")
		.bind("Bright </script><script>alert(1)</script>")
		.run();
	const text = async (path: string) => (await visit(path)).text();

	expect(await text("/robots.txt")).toContain(`Sitemap: ${SITE}/sitemap.xml`);
	const list = [...(await text("/sitemap.xml")).matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]!);
	expect(list).toContain(`${SITE}/contact`);
	expect(list.join()).not.toMatch(/owner|cart|checkout|account|order/);
	for (const address of list) {
		const found = await visit(address.slice(SITE.length));
		expect(found.status, address).toBe(200);
		expect(await found.text(), address).toContain(`<link rel="canonical" href="${address}"`);
	}

	expect(await text("/")).toContain("<title>Solar lamps in Aba | ");
	expect(await text("/shop")).toContain("<title>All products in Nigeria | ");
	const product = await text(
		list.find((address) => address.includes("/product/1/"))!.slice(SITE.length),
	);
	expect(product).not.toContain("<script>alert");
	const facts = JSON.parse(/ld\+json">([^<]*)</.exec(product)![1]!)["@graph"][0];
	expect(facts.description).toContain("</script>");
	expect(facts.offers).toMatchObject({ price: 45500, priceCurrency: "NGN" });

	// Made-up groups could otherwise be listed under the store's name.
	expect(await text("/shop?category=Made+up")).toContain('content="noindex"');
});

it("sends the www address to the main one", async () => {
	const response = await exports.default.fetch("https://www.store.test/shop?page=2", {
		redirect: "manual",
	});
	expect(response.status).toBe(301);
	expect(response.headers.get("Location")).toBe(`${SITE}/shop?page=2`);
});

it("escapes what people type, on pages and in Excel files", () => {
	expect(html`<p title="${'"><script>'}">${"<b>&"}</p>`.text).toBe(
		'<p title="&quot;&gt;&lt;script&gt;">&lt;b&gt;&amp;</p>',
	);
	expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
});

// Owner's work

it("saving a product keeps sales made while the page was open", async () => {
	secrets.DEV_OWNER_EMAIL = "owner@store.test";
	const form = {
		name: "Fan",
		category: "Home",
		delivery: "standard",
		active: "1",
		rows: "1",
		id0: "1",
		label0: "",
		price0: "46,000",
		was0: "8",
		active0: "1",
	};
	await db.prepare("UPDATE variants SET stock = 5 WHERE id = 1").run(); // three sold meanwhile
	expect((await send("/owner/products/1", { ...form, stock0: "10" })).status).toBe(303); // owner adds two
	expect(await stockOf(1)).toBe(7);
	expect((await send("/owner/products/1", { ...form, stock0: "0" })).status).toBe(400);
	expect(await stockOf(1)).toBe(7);
});

it("deletes a product, but only hides one that is in past orders", async () => {
	secrets.DEV_OWNER_EMAIL = "owner@store.test";
	await order(); // of product 1
	const shown = (id: number) =>
		db.prepare("SELECT active FROM products WHERE id = ?").bind(id).first("active");
	expect((await send("/owner/products/2/delete", {})).status).toBe(400);
	expect(await shown(2)).toBe(1);
	const gone = await send("/owner/products/2/delete", { sure: "yes" });
	expect(gone.headers.get("Location")).toBe("/owner/products?deleted");
	expect(await shown(2)).toBeNull();
	expect((await send("/owner/products/1/delete", { sure: "yes" })).status).toBe(200);
	expect(await shown(1)).toBe(0);
	expect(await stockOf(1)).not.toBeNull();
	expect((await visit("/product/1")).status).toBe(404);
});

it("adds a product with options, and shows every page", async () => {
	secrets.DEV_OWNER_EMAIL = "owner@store.test";
	const made = await send("/owner/products/new", {
		name: "Gas hose",
		category: "Gas",
		delivery: "standard",
		active: "1",
		rows: "2",
		label0: "1 metre",
		price0: "2500",
		stock0: "4",
		active0: "1",
		label1: "2 metres",
		price1: "4500.50",
		stock1: "",
		active1: "1",
	});
	const id = /products\/(\d+)/.exec(made.headers.get("Location")!)![1];
	expect(await (await visit(`/product/${id}`)).text()).toContain("₦2,500 to ₦4,500.50");
	expect(await (await visit("/shop?q=HOSE+metre")).text()).toContain("Gas hose");
	const { order: paid } = await order();
	await charge(paid!.pay_ref, 4800000);
	for (const path of [
		"/",
		"/shop",
		"/shop?category=Home&stock=1",
		"/product/2/x",
		"/cart",
		"/delivery",
		"/returns",
		"/privacy",
		"/contact",
		"/owner",
		"/owner?q=0803+123+4567",
		`/owner/orders/${paid!.id}`,
		"/owner/products",
		"/owner/products/new",
		"/owner/products/2",
		"/owner/delivery",
	]) {
		expect((await visit(path)).status, path).toBe(200);
	}
	expect(await (await visit("/owner/orders.csv")).text()).toContain("1 x Sample rechargeable fan");
});

it("stores a real photo and refuses other files", async () => {
	secrets.DEV_OWNER_EMAIL = "owner@store.test";
	const upload = (data: number[], type: string) => {
		const form = new FormData();
		form.set("photo", new File([new Uint8Array(data)], "x.jpg", { type }));
		return visit("/owner/products/1/photo", {
			method: "POST",
			body: form,
			headers: { Origin: SITE, "Content-Length": "500" },
		});
	};
	expect((await upload([60, 115, 99, 114], "image/jpeg")).status).toBe(400);
	expect((await upload([0xff, 0xd8, 0xff, 1, 2], "image/jpeg")).status).toBe(303);
	const id = await db.prepare("SELECT id FROM photos").first<string>("id");
	const photo = await visit(`/photo/${id}`);
	expect(photo.headers.get("Content-Type")).toBe("image/jpeg");
	expect([...new Uint8Array(await photo.arrayBuffer())]).toEqual([0xff, 0xd8, 0xff, 1, 2]);
});

it("shows each option's own photo on its product page and in the cart", async () => {
	secrets.DEV_OWNER_EMAIL = "owner@store.test";
	// Product 2 has option 2 (5 yards) and option 3 (10 yards). Product 1 has option 1.
	const add = async (option: string, mark: number) => {
		const form = new FormData();
		form.set("option", option);
		form.set("photo", new File([new Uint8Array([0xff, 0xd8, 0xff, mark])], "x.jpg"));
		const answer = await visit("/owner/products/2/photo", {
			method: "POST",
			body: form,
			headers: { Origin: SITE, "Content-Length": "500" },
		});
		expect(answer.status).toBe(303);
		return (await db
			.prepare("SELECT id FROM photos WHERE data = ?")
			.bind(new Uint8Array([0xff, 0xd8, 0xff, mark]))
			.first<string>("id"))!;
	};
	const shown = async (path: string, Cookie = "") => {
		const text = await (await visit(path, { headers: { Cookie } })).text();
		return [...text.matchAll(/src="\/photo\/([0-9a-f]{32})"/g)].map((m) => m[1]);
	};
	const ten = await add("3", 1);
	const whole = await add("", 2);
	const five = await add("2", 3);
	expect(
		(await visit("/owner/products/2").then((r) => r.text())).match(/<small>10 yards/g),
	).toHaveLength(1);

	expect(await shown("/product/2/x")).toEqual([five, whole, ten]);
	expect(await shown("/shop?category=Fabric")).toEqual([whole]);
	expect(await shown("/cart", "cart=3.1-2.1")).toEqual([ten, five]);

	// An option that's off sale takes its photo with it, and another product's option is never used.
	await db.prepare("UPDATE variants SET active = 0 WHERE id = 3").run();
	const stray = await add("1", 4);
	expect(await shown("/product/2/x")).toEqual([five, whole, stray]);
	await db.prepare("DELETE FROM photos WHERE id IN (?, ?)").bind(whole, stray).run();
	await db.prepare("UPDATE variants SET active = 1 WHERE id = 3").run();
	await db.prepare("DELETE FROM photos WHERE id = ?").bind(ten).run();
	expect(await shown("/cart", "cart=3.1")).toEqual([five]);
});

it("reads Nigerian phone numbers and prices the way people type them", () => {
	for (const text of [
		"08031234567",
		"0803 123 4567",
		"+2348031234567",
		"234803-123-4567",
		"+234 0803 123 4567",
		"8031234567",
	]) {
		expect(phoneNumber(text), text).toBe("+2348031234567");
	}
	for (const text of ["", "0803123456", "080312345678", "01234567890", "hello"])
		expect(phoneNumber(text), text).toBeNull();
	expect([
		toKobo("₦18,500"),
		toKobo("18500.5"),
		toKobo("0.10"),
		toKobo("-5"),
		toKobo("1e3"),
		toKobo(""),
	]).toEqual([1850000, 1850050, 10, null, null, null]);
	expect([naira(1850000), naira(450050)]).toEqual(["₦18,500", "₦4,500.50"]);
});

// Customer accounts

const cookieOf = (response: Response) => response.headers.get("Set-Cookie")!.split(";")[0]!;
const lastRow = (sql: string) => db.prepare(sql).first<any>();

/** Asks for a password link and returns it. Practice emails are printed instead of sent. */
async function passwordLink(email: string): Promise<string | undefined> {
	secrets.DEV_OWNER_EMAIL = "owner@store.test"; // turns practice emails on
	const print = vi.spyOn(console, "log").mockImplementation(() => {});
	expect((await send("/account/new", { email })).status).toBe(200);
	const link = /\/account\/password\/[0-9a-f]{32}/.exec(print.mock.calls.flat().join())?.[0];
	print.mockRestore();
	return link;
}
async function register(email = "ada@example.com", password = "correct horse battery") {
	const link = (await passwordLink(email))!;
	return { link, cookie: cookieOf(await send(link, { password })) };
}

it("hides accounts until a way to sign in is set up, and still sells", async () => {
	expect((await visit("/account")).status).toBe(404);
	expect(await (await visit("/")).text()).not.toContain('href="/account"');
	expect((await order()).order!.customer_id).toBeNull();
});

it("creates an account by email link, once, then signs in and out", async () => {
	const { link, cookie } = await register("Ada@Example.com");
	expect(await (await visit("/account", { headers: { Cookie: cookie } })).text()).toContain(
		"ada@example.com",
	);
	expect((await send(link, { password: "another long password" })).status).toBe(400);
	const saved = await lastRow("SELECT password FROM customers");
	expect(saved.password).not.toContain("correct horse");
	expect((await lastRow("SELECT id FROM sessions")).id).not.toBe(cookie.slice(8));

	const tryIt = (email: string, password: string) => send("/account/sign-in", { email, password });
	const wrong = await tryIt("ada@example.com", "wrong password");
	const nobody = await tryIt("nobody@example.com", "wrong password");
	expect([wrong.status, nobody.status]).toEqual([422, 422]);
	expect((await wrong.text()).replaceAll("ada@", "nobody@")).toBe(await nobody.text());
	const right = await tryIt("ada@example.com", "correct horse battery");
	expect(right.headers.get("Set-Cookie")).toMatch(/HttpOnly; SameSite=Lax; .*Secure/);

	const headers = { Cookie: cookieOf(right) };
	await send("/account/sign-out", {}, headers);
	expect(await (await visit("/account", { headers })).text()).toContain("<h1>Sign in</h1>");
});

it("refuses short passwords and expired links", async () => {
	const link = (await passwordLink("ada@example.com"))!;
	expect((await send(link, { password: "short" })).status).toBe(422);
	await db.prepare("UPDATE email_links SET created_at = created_at - 3600001").run();
	expect((await send(link, { password: "correct horse battery" })).status).toBe(400);
	expect(await lastRow("SELECT id FROM customers")).toBeNull();
});

it("signs out other devices when the password is reset", async () => {
	const { cookie } = await register();
	await register("ada@example.com", "a brand new password");
	expect(await (await visit("/account", { headers: { Cookie: cookie } })).text()).toContain(
		"<h1>Sign in</h1>",
	);
	expect(
		(
			await send("/account/sign-in", {
				email: "ada@example.com",
				password: "correct horse battery",
			})
		).status,
	).toBe(422);
});

it("limits password emails and password tries for one person", async () => {
	for (let i = 0; i < 3; i++) expect(await passwordLink("busy@example.com")).toBeTruthy();
	expect(await passwordLink("busy@example.com")).toBeUndefined();
	const replies = [];
	// Five a minute are allowed. Eleven always go over, even if a new minute starts half way.
	for (let i = 0; i < 11; i++)
		replies.push(
			await (
				await send("/account/sign-in", { email: "guess@example.com", password: `${i}` })
			).text(),
		);
	expect(replies[0]).toContain("don&#39;t match");
	expect(replies.join()).toContain("Too many tries");
});

it("keeps each customer's orders private, refills checkout and orders again", async () => {
	const ada = { Cookie: (await register()).cookie };
	const ben = { Cookie: (await register("ben@example.com")).cookie };
	const cart = `${ada.Cookie}; cart=1.1`;
	await send("/checkout", { ...customer, expected: "4800000" }, { Cookie: cart });
	const made = await lastRow("SELECT * FROM orders");
	expect(made.customer_id).toBe(
		(await lastRow("SELECT id FROM customers WHERE email = 'ada@example.com'")).id,
	);

	const page = async (path: string, headers: Record<string, string>) =>
		(await visit(path, { headers })).text();
	expect(await page("/account", ada)).toContain(made.token);
	expect(await page("/account", ben)).not.toContain(made.token);
	expect(await page("/checkout", { Cookie: cart })).toContain("12 Allen Avenue");
	expect(await page("/checkout", { Cookie: `${ben.Cookie}; cart=1.1` })).not.toContain(
		"12 Allen Avenue",
	);

	const again = { order: String(made.id) };
	expect(cookieOf(await send("/account/again", again, ada))).toBe("cart=1.1");
	expect((await send("/account/again", again, ben)).status).toBe(404);

	await send("/account/delete", { sure: "yes" }, ada);
	expect((await orderById(db, made.id))!.customer_id).toBeNull();
	expect((await lastRow("SELECT COUNT(*) n FROM sessions")).n).toBe(1);
});

it("signs in with Google only when every check passes", async () => {
	Object.assign(secrets, { GOOGLE_CLIENT_ID: "shop-id", GOOGLE_CLIENT_SECRET: "shop-secret" });
	const google = async (change: object = {}, tamper = "") => {
		const start = await visit("/account/google?next=checkout");
		const asked = new URL(start.headers.get("Location")!);
		expect(asked.origin).toBe("https://accounts.google.com");
		const claims = {
			iss: "https://accounts.google.com",
			aud: "shop-id",
			exp: Date.now() / 1000 + 600,
			nonce: asked.searchParams.get("nonce"),
			sub: "g-1",
			email: "ada@gmail.com",
			email_verified: true,
			...change,
		};
		paystack["/token"] = (body: URLSearchParams) => {
			expect(body.get("client_secret")).toBe("shop-secret");
			return Response.json({ id_token: `x.${btoa(JSON.stringify(claims))}.x` });
		};
		return visit(
			`/account/google/return?code=abc&state=${asked.searchParams.get("state")}${tamper}`,
			{
				headers: { Cookie: cookieOf(start) },
			},
		);
	};
	for (const bad of [
		{ aud: "another-site" },
		{ iss: "https://evil.example" },
		{ exp: 1 },
		{ nonce: "old" },
		{ email_verified: false },
		{ email: "ada@example.com" }, // Google doesn't run this email, so it can't vouch for the owner today
	])
		expect((await google(bad)).status, JSON.stringify(bad)).toBe(400);
	expect((await google({}, "x")).status).toBe(400);
	expect(await lastRow("SELECT id FROM customers")).toBeNull();

	const good = await google();
	expect(good.headers.get("Location")).toBe("/checkout");
	expect(await (await visit("/account", { headers: { Cookie: cookieOf(good) } })).text()).toContain(
		"ada@gmail.com",
	);
	await google({ email: "new-address@gmail.com" });
	expect(await lastRow("SELECT COUNT(*) n, email FROM customers")).toEqual({
		n: 1,
		email: "ada@gmail.com",
	});
});

it("joins Google and password sign-in for the same Gmail address", async () => {
	await register("ada@gmail.com");
	await db.prepare("UPDATE customers SET google_id = 'g-1'").run();
	await register("ada@gmail.com", "a brand new password");
	expect(await lastRow("SELECT COUNT(*) n, google_id FROM customers")).toEqual({
		n: 1,
		google_id: "g-1",
	});
});

it("uses the real Google as soon as a real client ID is added", async () => {
	const origin = async (id: string) => {
		Object.assign(secrets, {
			DEV_GOOGLE_URL: "http://localhost:4900",
			GOOGLE_CLIENT_ID: id,
			GOOGLE_CLIENT_SECRET: "secret",
		});
		return new URL((await visit("/account/google")).headers.get("Location")!).origin;
	};
	expect(await origin("practice-google")).toBe("http://localhost:4900");
	expect(await origin("1-a.apps.googleusercontent.com")).toBe("https://accounts.google.com");
});

it("lets the page read the cart, so the number on the cart is right", async () => {
	const added = await send("/cart/add", { variant: "1", qty: "2" }, { Cookie: "cart=2.1" });
	expect(added.headers.get("Location")).toBe("/cart");
	expect(added.headers.get("Set-Cookie")).toMatch(/^cart=2\.1-1\.2; /);
	expect(added.headers.get("Set-Cookie")).not.toContain("HttpOnly");
});
