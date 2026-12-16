import { store } from "../store.config.ts";
import {
	type Cart,
	MAX_QTY,
	cartCookie,
	cartLines,
	itemsTotal,
	readCart,
	type Zone,
} from "./orders.ts";
import { message, page, whatsapp } from "./page.ts";
import { type Safe, field, html, naira, phoneNumber, redirect } from "./util.ts";

const PAGE_SIZE = 48;

interface Card {
	id: number;
	name: string;
	category: string;
	delivery: string;
	price: number;
	options: number;
	variant: number;
	in_stock: number;
	photo: string | null;
}

interface Group {
	category: string;
	total: number;
	photo: string | null;
}

const withoutQuery = (request: Request) => request.url.split("?")[0]!;
const count = (cart: Cart) => [...cart.values()].reduce((sum, qty) => sum + qty, 0);

/** Photos customers can see. One that shows an option that's off sale stays hidden. */
const PHOTOS = `photos f LEFT JOIN variants o ON o.id = f.variant_id WHERE IFNULL(o.active, 1) = 1`;
/** The first photo is the main one. Photos of the whole product come before photos of one option. */
export const MAIN_FIRST = "ORDER BY f.variant_id IS NOT NULL, f.added_at, f.id";

const CARDS = `SELECT p.id, p.name, p.category, p.delivery, MIN(v.price_kobo) price, COUNT(*) options, MIN(v.id) variant,
	MAX(v.stock IS NULL OR v.stock > 0) in_stock,
	(SELECT f.id FROM ${PHOTOS} AND f.product_id = p.id ${MAIN_FIRST} LIMIT 1) photo
	FROM products p JOIN variants v ON v.product_id = p.id AND v.active = 1
	WHERE p.active = 1`;

function picture(id: string | null, alt: string, lazy = true): Safe {
	return id
		? html`<img
				src="/photo/${id}"
				alt="${alt}"
				width="600"
				height="600"
				${lazy && html` loading="lazy"`}
			/>`
		: html`<span class="no-photo">Photo coming soon</span>`;
}

export const productLink = (id: number, name: string) =>
	`/product/${id}/${name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, 60)}`;

export const lineName = (line: { name: string; label: string }) =>
	line.label ? `${line.name} (${line.label})` : line.name;

function card(p: Card): Safe {
	const link = productLink(p.id, p.name);
	let action: Safe;
	if (p.delivery === "ask")
		action = html`<a
			class="button soft"
			href="${whatsapp(`Hello, I want to ask about ${p.name}.`)}"
			aria-label="Ask us first about ${p.name}"
			>Ask us first</a
		>`;
	else if (!p.in_stock)
		action = html`<a class="button soft" href="${link}" aria-label="Sold out: ${p.name}"
			>Sold out</a
		>`;
	else if (p.options > 1)
		action = html`<a class="button dark" href="${link}" aria-label="Choose an option for ${p.name}"
			>Choose an option</a
		>`;
	else
		action = html`<form method="post" action="/cart/add">
			<input type="hidden" name="variant" value="${p.variant}" /><input
				type="hidden"
				name="qty"
				value="1"
			/><button class="dark" aria-label="Add ${p.name} to cart">Add to cart</button>
		</form>`;
	return html`<li class="card">
		<a href="${link}">
			<span class="photo">${picture(p.photo, "")}</span>
			<span class="card-name">${p.name}</span>
		</a>
		<span class="price">${p.options > 1 && html`<small>from</small> `}${naira(p.price)}</span>
		${action}
	</li>`;
}

async function categories(db: D1Database): Promise<Group[]> {
	const { results } = await db
		.prepare(
			`SELECT category, COUNT(*) total,
			 (SELECT f.id FROM ${PHOTOS} AND f.product_id IN (SELECT id FROM products WHERE category = p.category AND active = 1)
			  ORDER BY f.product_id, f.variant_id IS NOT NULL, f.added_at, f.id LIMIT 1) photo
			 FROM products p WHERE active = 1
			 AND EXISTS (SELECT 1 FROM variants v WHERE v.product_id = p.id AND v.active = 1)
			 GROUP BY category ORDER BY category`,
		)
		.all<Group>();
	return results;
}

const groupLink = (name: string) => `/shop?category=${encodeURIComponent(name)}`;

const categoryLinks = (groups: Group[], current: string, all: boolean) =>
	html`<nav class="categories" aria-label="Product groups">
		<a href="/shop" ${all && html` aria-current="page"`}
			>All <small>${groups.reduce((sum, g) => sum + g.total, 0)}</small></a
		>
		${groups.map(
			(g) =>
				html`<a
					href="${groupLink(g.category)}"
					${g.category === current && html` aria-current="page"`}
					>${g.category} <small>${g.total}</small></a
				>`,
		)}
	</nav>`;

export async function home(request: Request, db: D1Database): Promise<Response> {
	const [groups, { results }] = await Promise.all([
		categories(db),
		db.prepare(`${CARDS} GROUP BY p.id ORDER BY in_stock DESC, p.id DESC LIMIT 8`).all<Card>(),
	]);
	const { hero, heroSmall, heroAlt } = store.photos;
	const url = withoutQuery(request);
	return page({
		title: store.searchTitle,
		address: url,
		facts: [
			{
				"@type": "Store",
				name: store.name,
				description: store.intro,
				url,
				image: store.photos.share ? new URL(store.photos.share, url) : undefined,
				telephone: phoneNumber(store.phone) ?? store.phone,
				address: {
					"@type": "PostalAddress",
					streetAddress: store.address,
					addressLocality: store.city,
					addressCountry: "NG",
				},
			},
			{ "@type": "WebSite", name: store.name, url },
		],
		cartCount: count(readCart(request)),
		home: true,
		body: html`<section class="hero">
				${
					hero &&
					html`<picture>
						${heroSmall && html`<source media="(max-width: 47.99rem)" srcset="${heroSmall}" />`}
						<img src="${hero}" alt="${heroAlt}" width="1500" height="1400" fetchpriority="high" />
					</picture>`
				}
				<div class="pitch">
					<h1>${store.tagline}</h1>
					<p>${store.intro}</p>
					<div class="actions">
						<a class="button" href="/shop">Shop all products</a>
						<a class="button outline" href="${whatsapp("Hello, I have a question.")}"
							>Ask on WhatsApp</a
						>
					</div>
				</div>
			</section>
			${
				groups.length > 1 &&
				html`<section>
					<h2>Find what you need</h2>
					<div class="types">
						${groups.map(
							(g) =>
								html`<a href="${groupLink(g.category)}"
									>${
										g.photo &&
										html`<img
											src="/photo/${g.photo}"
											alt=""
											width="600"
											height="600"
											loading="lazy"
										/>`
									}<span>${g.category}</span></a
								>`,
						)}
					</div>
				</section>`
			}
			<section>
				<div class="section-top">
					<h2>In the shop</h2>
					<a href="/shop">See all products</a>
				</div>
				<ul class="grid">
					${results.map(card)}
				</ul>
			</section>
			${
				store.reasons.length > 0 &&
				html`<section class="reasons">
					<h2>Why buy from us</h2>
					<ul>
						${store.reasons.map((reason) => html`<li>${reason}</li>`)}
					</ul>
				</section>`
			}
			<section>
				<div class="ask">
					<h2>Not sure what to buy?</h2>
					<p>Tell us what you need on WhatsApp, and we'll help you choose before you pay.</p>
					<a class="button whatsapp" href="${whatsapp("Hello, please help me choose.")}"
						>Ask on WhatsApp</a
					>
				</div>
			</section>`,
	});
}

export async function shop(request: Request, db: D1Database, url: URL): Promise<Response> {
	const q = (url.searchParams.get("q") ?? "").trim().slice(0, 60);
	const category = (url.searchParams.get("category") ?? "").slice(0, 80);
	const inStock = url.searchParams.get("stock") === "1";
	const at = Math.max(
		1,
		Math.min(1000, Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1),
	);
	let sql = CARDS;
	const values: (string | number)[] = [];
	for (const word of q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6)) {
		sql += " AND instr(lower(p.name || ' ' || p.category || ' ' || p.specs || ' ' || v.label), ?)";
		values.push(word);
	}
	if (category) {
		sql += " AND p.category = ?";
		values.push(category);
	}
	if (inStock) sql += " AND (v.stock IS NULL OR v.stock > 0)";
	sql += " GROUP BY p.id ORDER BY in_stock DESC, p.category, price, p.name LIMIT ? OFFSET ?";
	const [{ results }, groups] = await Promise.all([
		db
			.prepare(sql)
			.bind(...values, PAGE_SIZE + 1, (at - 1) * PAGE_SIZE)
			.all<Card>(),
		categories(db),
	]);
	const link = (to: number) => {
		const params = new URLSearchParams(url.search);
		params.set("page", String(to));
		return `/shop?${params}`;
	};
	const title = q ? `Results for "${q}"` : category || "All products";
	const place = new URL(category ? groupLink(category) : "/shop", url);
	if (at > 1) place.searchParams.set("page", String(at));
	const names = results.slice(0, 5).map((p) => p.name);
	return page({
		title: q ? title : `${title} in ${store.sellsTo}`,
		address: place.href,
		description: category
			? `See prices and order for delivery or pickup: ${names.join("; ")}.`
			: undefined,
		cartCount: count(readCart(request)),
		// An empty list stays out of search engines, so nobody can get made-up groups listed there.
		privatePage: Boolean(q) || results.length === 0,
		body: html`<h1>${title}</h1>
			<form class="search" action="/shop" role="search">
				<label class="sr" for="q">Search products</label
				><input
					id="q"
					name="q"
					type="search"
					value="${q}"
					placeholder="Search products"
					maxlength="60"
				/><button class="dark">Search</button>
			</form>
			${categoryLinks(groups, category, !category && !q)}
			<form class="filter" action="/shop">
				${q && html`<input type="hidden" name="q" value="${q}" />`}${category && html`<input type="hidden" name="category" value="${category}" />`}
				<label
					><input type="checkbox" name="stock" value="1" ${inStock && html` checked`} /> Only show
					items in stock</label
				>
				<noscript><button class="quiet">Apply</button></noscript>
			</form>
			${
				results.length === 0
					? html`<p>
							Nothing matches. Try a shorter word, or
							<a href="${whatsapp(`Hello, do you have ${q || "this item"}?`)}">ask us on WhatsApp</a
							>.
						</p>`
					: html`<ul class="grid">
							${results.slice(0, PAGE_SIZE).map(card)}
						</ul>`
			}
			<p class="pages">
				${at > 1 && html`<a class="button quiet" href="${link(at - 1)}">Previous</a>`}
				${results.length > PAGE_SIZE && html`<a class="button quiet" href="${link(at + 1)}">Next</a>`}
			</p>`,
	});
}

const deliveryNotes: Record<string, string> = {
	standard: "Delivery fee is shown before you pay.",
	bulky:
		"Large item. It has its own delivery fee. If your area isn't listed at checkout, ask us for a quote.",
	pickup: "Collect from our shop. This item can't be delivered.",
	ask: "Contact us for a price and delivery.",
};

interface Option {
	id: number;
	label: string;
	price_kobo: number;
	stock: number | null;
}

export async function product(
	request: Request,
	db: D1Database,
	url: URL,
	id: number,
): Promise<Response> {
	const p = await db.prepare("SELECT * FROM products WHERE id = ? AND active = 1").bind(id).first<{
		id: number;
		name: string;
		category: string;
		description: string;
		specs: string;
		delivery: string;
	}>();
	if (!p) return notFound();
	const { results: options } = await db
		.prepare(
			"SELECT id, label, price_kobo, stock FROM variants WHERE product_id = ? AND active = 1 ORDER BY price_kobo, id",
		)
		.bind(id)
		.all<Option>();
	if (options.length === 0) return notFound();
	const { results: photos } = await db
		.prepare(`SELECT f.id, f.variant_id, o.label FROM ${PHOTOS} AND f.product_id = ? ${MAIN_FIRST}`)
		.bind(id)
		.all<{ id: string; variant_id: number | null; label: string | null }>();
	// One item from each of the other groups, newest first.
	const { results: others } = await db
		.prepare(
			`SELECT * FROM (${CARDS} AND p.category <> ? AND p.delivery <> 'ask' GROUP BY p.id) WHERE in_stock
			 ORDER BY ROW_NUMBER() OVER (PARTITION BY category ORDER BY id DESC), category LIMIT 4`,
		)
		.bind(p.category)
		.all<Card>();
	const specs = p.specs
		.split("\n")
		.map((line) => line.split(/:(.*)/s))
		.filter(([label, value]) => label?.trim() && value?.trim());
	const firstReady = options.find((o) => o.stock === null || o.stock > 0);
	// The chosen option's photos, then photos of the whole product, then the other options'.
	const place = (item: (typeof photos)[number]) =>
		item.variant_id === null ? 1 : item.variant_id === firstReady?.id ? 0 : 2;
	const gallery = photos.toSorted((a, b) => place(a) - place(b));
	const ask = whatsapp(
		`Hello, I want to ask about ${p.name}. ${url.origin}${productLink(p.id, p.name)}`,
	);
	const low = options[0]!.price_kobo;
	const high = options.at(-1)!.price_kobo;
	const prices = low === high ? naira(low) : `${naira(low)} to ${naira(high)}`;
	const choices =
		options.length > 1
			? html`<fieldset>
					<legend>Choose an option</legend>
					${options.map(
						(o) =>
							html`<label class="option"
								><input
									type="radio"
									name="variant"
									value="${o.id}"
									required${o.stock === 0 && html` disabled`}${o.id === firstReady?.id && html` checked`}
								/>
								<span>${o.label}</span>
								<b>${naira(o.price_kobo)}</b
								>${o.stock === 0 && html` <small class="out">Sold out</small>`}</label
							>`,
					)}
				</fieldset>`
			: html`<input type="hidden" name="variant" value="${options[0]!.id}" />`;
	const buy = html`<form method="post" action="/cart/add">
			${choices}
			${
				firstReady
					? html`<div class="buy">
							<label for="qty">Quantity</label>
							<input
								id="qty"
								type="number"
								name="qty"
								value="1"
								min="1"
								max="${MAX_QTY}"
								inputmode="numeric"
								required
							/><button>Add to cart</button>
						</div>`
					: html`<p class="out"><b>Sold out</b></p>`
			}
		</form>
		<p><a href="${ask}">Ask about this on WhatsApp</a></p>`;
	const address = url.origin + productLink(p.id, p.name);
	const images = photos.map((item) => `${url.origin}/photo/${item.id}`);
	const steps = [
		["All products", `${url.origin}/shop`],
		[p.category, url.origin + groupLink(p.category)],
		[p.name, address],
	];
	return page({
		title: p.name,
		address,
		description: `${prices}. ${p.description}`,
		image: images[0],
		facts: [
			{
				"@type": "Product",
				name: p.name,
				category: p.category,
				description: p.description || undefined,
				image: images,
				offers: {
					...(options.length > 1
						? {
								"@type": "AggregateOffer",
								lowPrice: low / 100,
								highPrice: high / 100,
								offerCount: options.length,
							}
						: { "@type": "Offer", price: low / 100 }),
					priceCurrency: "NGN",
					availability: `https://schema.org/${firstReady ? "InStock" : "OutOfStock"}`,
					url: address,
				},
			},
			{
				"@type": "BreadcrumbList",
				itemListElement: steps.map(([name, item], i) => ({
					"@type": "ListItem",
					position: i + 1,
					name,
					item,
				})),
			},
		],
		cartCount: count(readCart(request)),
		body: html`<p class="crumbs">
				<a href="/shop">All products</a> /
				<a href="${groupLink(p.category)}">${p.category}</a>
			</p>
			<article class="product">
				<div class="photos">
					${
						gallery.length
							? gallery.map((item, i) => {
									const alt = item.label
										? lineName({ name: p.name, label: item.label })
										: p.name + (i ? `, photo ${i + 1}` : "");
									return html`<span class="photo" data-option="${item.variant_id}"
										>${picture(item.id, alt, i > 0)}</span
									>`;
								})
							: html`<span class="photo">${picture(null, "")}</span>`
					}
				</div>
				<div>
					<h1>${p.name}</h1>
					<p class="price big">${prices}</p>
					${p.delivery === "ask" ? html`<p><a class="button" href="${ask}">Ask for a quote</a></p>` : buy}
					<p class="note">
						${deliveryNotes[p.delivery]} <a href="/delivery">Delivery fees and times</a>
					</p>
					${
						p.description &&
						html`<h2>About this item</h2>
							<p class="lines">${p.description}</p>`
					}
					${
						specs.length > 0 &&
						html`<h2>Details</h2>
							<table>
								${specs.map(
									([label, value]) =>
										html`<tr>
											<th scope="row">${label!.trim()}</th>
											<td>${value!.trim()}</td>
										</tr>`,
								)}
							</table>`
					}
				</div>
			</article>
			${
				others.length > 0 &&
				html`<section class="others">
					<h2>You may also like</h2>
					<ul class="grid">
						${others.map(card)}
					</ul>
				</section>`
			}`,
	});
}

/** Pages to keep out carry a "noindex" mark instead, which search engines only see if they may open them. */
export const robots = (url: URL) =>
	new Response(`User-agent: *\nAllow: /\n\nSitemap: ${url.origin}/sitemap.xml\n`);

/** Every public page, for search engines. */
export async function sitemap(db: D1Database, url: URL): Promise<Response> {
	const [groups, { results }] = await Promise.all([
		categories(db),
		db.prepare(`${CARDS} GROUP BY p.id ORDER BY p.id`).all<Card>(),
	]);
	const paths = [
		"/",
		"/shop",
		...groups.map((g) => groupLink(g.category)),
		...results.map((p) => productLink(p.id, p.name)),
		"/delivery",
		"/returns",
		"/privacy",
		"/contact",
	];
	const list = html`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
		>${paths.map((path) => html`<url><loc>${url.origin + path}</loc></url>`)}</urlset
	>`;
	return new Response(`<?xml version="1.0" encoding="UTF-8"?>${list.text}`, {
		headers: { "Content-Type": "application/xml; charset=utf-8" },
	});
}

export async function photo(db: D1Database, id: string): Promise<Response> {
	const row = await db
		.prepare("SELECT type, data FROM photos WHERE id = ?")
		.bind(id)
		.first<{ type: string; data: number[] }>();
	if (!row) return new Response("Not found", { status: 404 });
	return new Response(new Uint8Array(row.data), {
		headers: {
			"Content-Type": row.type,
			"Cache-Control": "public, max-age=31536000, immutable",
			"X-Content-Type-Options": "nosniff",
		},
	});
}

export const isSecure = (request: Request) => request.url.startsWith("https:");

export function changeCart(request: Request, form: FormData, adding: boolean): Response {
	const cart = readCart(request);
	const variant = Number(field(form, "variant", 10));
	const qty = Number(field(form, "qty", 4));
	if (
		!Number.isSafeInteger(variant) ||
		variant < 1 ||
		variant > 999_999_999 ||
		!Number.isInteger(qty) ||
		qty < 0
	) {
		return message(
			"That didn't work",
			"Please go back, choose an option and enter a quantity.",
			400,
		);
	}
	const next = Math.min(MAX_QTY, adding ? (cart.get(variant) ?? 0) + qty : qty);
	if (next > 0) cart.set(variant, next);
	else cart.delete(variant);
	return redirect("/cart", { "Set-Cookie": cartCookie(cart, isSecure(request)) });
}

export async function cartPage(request: Request, db: D1Database): Promise<Response> {
	const cart = readCart(request);
	const lines = await cartLines(db, cart);
	if (lines.length === 0) {
		return page({
			title: "Your cart",
			privatePage: true,
			body: html`<section class="narrow">
				<h1>Your cart is empty</h1>
				<p><a class="button" href="/shop">See products</a></p>
			</section>`,
		});
	}
	const ids = lines.map((line) => line.product_id);
	const { results: photos } = await db
		.prepare(
			`SELECT f.product_id, f.variant_id, f.id FROM ${PHOTOS} AND f.product_id IN (${ids.map(() => "?").join()}) ${MAIN_FIRST}`,
		)
		.bind(...ids)
		.all<{ product_id: number; variant_id: number | null; id: string }>();
	const photoOf = (line: { product_id: number; variant_id: number }) =>
		photos.find((p) => p.variant_id === line.variant_id) ??
		photos.find((p) => p.product_id === line.product_id);
	const blocked = lines.some((line) => line.problem);
	const total = naira(itemsTotal(lines));
	const order = `Hello, I want to order:\n${lines.map((l) => `${l.qty} x ${lineName(l)}: ${naira(l.price_kobo * l.qty)}`).join("\n")}\nItems total: ${total}\nMy delivery area is: `;
	let next: Safe;
	if (blocked) next = html`<p class="error">Fix the items marked above to continue.</p>`;
	else if (store.checkout === "whatsapp")
		next = html`<p>Send your order and we'll confirm the delivery fee and how to pay.</p>
			<p><a class="button whatsapp" href="${whatsapp(order)}">Send order on WhatsApp</a></p>`;
	else
		next = html`<p>You'll see the delivery fee on the next page, before you pay.</p>
			<p><a class="button" href="/checkout">Continue to delivery</a></p>`;
	return page({
		title: "Your cart",
		cartCount: count(cart),
		privatePage: true,
		body: html`<section class="narrow">
			<h1>Your cart</h1>
			<ul class="cart">
				${lines.map(
					(line) =>
						html`<li>
							<span class="photo">${picture(photoOf(line)?.id ?? null, "")}</span>
							<div class="cart-name">
								<a href="${productLink(line.product_id, line.name)}">${lineName(line)}</a
								><br /><small>${naira(line.price_kobo)} each</small
								>${line.problem && html`<p class="error">${line.problem}</p>`}
							</div>
							<b>${naira(line.price_kobo * line.qty)}</b>
							<form method="post" action="/cart/set">
								<input type="hidden" name="variant" value="${line.variant_id}" /><input
									id="qty-${line.variant_id}"
									aria-label="Quantity of ${lineName(line)}"
									type="number"
									name="qty"
									value="${line.qty}"
									min="1"
									max="${MAX_QTY}"
									inputmode="numeric"
									required
								/><noscript><button class="quiet">Update</button></noscript>
							</form>
							<form method="post" action="/cart/set">
								<input type="hidden" name="variant" value="${line.variant_id}" /><input
									type="hidden"
									name="qty"
									value="0"
								/><button class="link" aria-label="Remove ${lineName(line)}">Remove</button>
							</form>
						</li>`,
				)}
			</ul>
			<p class="total"><span>Items total</span> <b>${total}</b></p>
			${next}
			<p><a href="/shop">Keep shopping</a></p>
		</section>`,
	});
}

export async function deliveryPage(request: Request, db: D1Database): Promise<Response> {
	const { results } = await db
		.prepare("SELECT * FROM zones WHERE active = 1 ORDER BY pickup DESC, state, name")
		.all<Zone>();
	const fee = (kobo: number | null) =>
		kobo === null ? "Ask for a quote" : kobo ? naira(kobo) : "Free";
	return page({
		title: "Delivery fees and times",
		address: withoutQuery(request),
		description: `See what delivery costs in your area and how long it takes, or pick up from ${store.address}.`,
		cartCount: count(readCart(request)),
		body: html`<h1>Delivery fees and times</h1>
			<div class="scroll" tabindex="0" role="region" aria-label="Delivery fees">
				<table>
					<thead>
						<tr>
							<th scope="col">Area</th>
							<th scope="col">Fee</th>
							<th scope="col">Large items</th>
							<th scope="col">Time</th>
						</tr>
					</thead>
					<tbody>
						${results.map(
							(z) =>
								html`<tr>
									<th scope="row">${z.pickup ? z.name : `${z.name}, ${z.state}`}</th>
									<td>${fee(z.fee_kobo)}</td>
									<td>${fee(z.pickup ? z.fee_kobo : z.bulky_fee_kobo)}</td>
									<td>${z.time}</td>
								</tr>`,
						)}
					</tbody>
				</table>
			</div>
			<p>
				Your area isn't listed?
				<a href="${whatsapp("Hello, do you deliver to my area?")}">Ask us on WhatsApp</a>.
			</p>`,
	});
}

export function textPage(request: Request, title: string, text: string): Response {
	return page({
		title,
		address: withoutQuery(request),
		description: text,
		cartCount: count(readCart(request)),
		body: html`<section class="narrow">
			<h1>${title}</h1>
			<p class="lines">${text}</p>
		</section>`,
	});
}

export function contactPage(request: Request): Response {
	return page({
		title: "Contact",
		address: withoutQuery(request),
		description: `${store.phone}. ${store.address}. ${store.hours}`,
		cartCount: count(readCart(request)),
		body: html`<section class="narrow">
			<h1>Contact</h1>
			<table>
				<tr>
					<th scope="row">Phone</th>
					<td><a href="tel:${store.phone}">${store.phone}</a></td>
				</tr>
				<tr>
					<th scope="row">Email</th>
					<td><a href="mailto:${store.email}">${store.email}</a></td>
				</tr>
				<tr>
					<th scope="row">Address</th>
					<td>${store.address}</td>
				</tr>
				<tr>
					<th scope="row">Hours</th>
					<td>${store.hours}</td>
				</tr>
			</table>
			<p>
				<a class="button whatsapp" href="${whatsapp("Hello, I have a question.")}"
					>Chat on WhatsApp</a
				>
			</p>
		</section>`,
	});
}

export function notFound(): Response {
	return message("Page not found", "This page doesn't exist, or the item is no longer sold.", 404);
}
