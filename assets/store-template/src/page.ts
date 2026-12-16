import { store } from "../store.config.ts";
import { paystackUrl, secrets } from "./paystack.ts";
import { signInOn } from "./sign-in.ts";
import { html, Safe } from "./util.ts";

export function whatsapp(message: string): string {
	return `https://wa.me/${store.whatsapp}?text=${encodeURIComponent(message)}`;
}

const icons = {
	search: html`<circle cx="11" cy="11" r="7" /> <path d="m20 20-4-4" />`,
	user: html`<circle cx="12" cy="8" r="4" /> <path d="M4 21c0-4 3.600-7 8-7s8 3 8 7" />`,
	bag: html`<path d="M5 8h14l1 13H4z" /> <path d="M8.500 8V7a3.500 3.500 0 0 1 7 0v1" />`,
	menu: html`<path d="M4 7h16M4 12h16M4 17h16" />`,
	close: html`<path d="m6 6 12 12M18 6 6 18" />`,
};
const icon = (name: keyof typeof icons) =>
	html`<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name]}</svg>`;

interface PageOptions {
	title: string;
	body: Safe;
	cartCount?: number;
	status?: number;
	headers?: Record<string, string>;
	/** What search engines and shared links say about the page. Cut to 160 letters. */
	description?: string;
	/** Details for search engines, such as prices, in the form schema.org describes. */
	facts?: object[];
	/** A public page's full address, for search engines and shared links. */
	address?: string;
	/** Full address of the picture shown when the page is shared. */
	image?: string;
	owner?: boolean;
	home?: boolean;
	/** Keep out of search engines and shared caches. */
	privatePage?: boolean;
}

export function page(options: PageOptions): Response {
	const { title, body, cartCount = 0, owner = false } = options;
	const hidden = owner || options.privatePage;
	const practice =
		store.checkout === "paystack" && !secrets.PAYSTACK_SECRET_KEY?.startsWith("sk_live_");
	const words = (options.description ?? store.intro).replace(/\s+/g, " ");
	const description = words.length > 160 ? `${words.slice(0, 159).replace(/\s\S*$/, "")}…` : words;
	const { address } = options;
	const image =
		options.image ?? (address && store.photos.share && new URL(store.photos.share, address));
	const document = html`<!doctype html>
		<html lang="en-NG">
			<head>
				<meta charset="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<title>${title === store.name ? title : `${title} | ${store.name}`}</title>
				<meta name="description" content="${description}" />
				<meta property="og:type" content="website" />
				<meta name="twitter:card" content="summary_large_image" />
				<meta property="og:title" content="${title}" />
				<meta property="og:description" content="${description}" />
				<meta property="og:site_name" content="${store.name}" />
				${
					address &&
					html`<link rel="canonical" href="${address}" />
						<meta property="og:url" content="${address}" />
						${image && html`<meta property="og:image" content="${image}" />`}`
				}
				${(hidden || practice) && html`<meta name="robots" content="noindex" />`}
				${
					options.facts &&
					html`<script type="application/ld+json">
						${new Safe(
						// No "<" may get through, or a product's words could close the script and start their own.
						JSON.stringify({
							"@context": "https://schema.org",
							"@graph": options.facts,
						}).replaceAll("<", "\\u003c"),
					)}
					</script>`
				}
				<link rel="icon" href="/icon.svg" type="image/svg+xml" />
				<link rel="apple-touch-icon" href="/icon.png" />
				<link rel="preload" href="/fonts/jakarta.woff2" as="font" type="font/woff2" crossorigin />
				<link rel="stylesheet" href="/style.css" />
				<script src="/store.js" defer></script>
			</head>
			<body class="${owner ? "owner" : "shop"}${options.home && " home"}">
				<a class="skip" href="#main">Skip to the main content</a>
				${practice && html`<p class="practice">Practice store. Orders and payments here are not real.</p>`}
				<header class="top">
					${
						owner
							? html`<a class="brand" href="/owner">${store.name} <small>Owner</small></a>
									<nav aria-label="Owner pages">
										<a href="/owner">Orders</a><a href="/owner/products">Products</a
										><a href="/owner/delivery">Delivery</a><a href="/">View store</a>
									</nav>`
							: html`<a class="brand" href="/">${store.name}</a>
									<nav class="types-nav" id="menu" popover aria-label="Main">
										<button
											class="phone"
											popovertarget="menu"
											popovertargetaction="hide"
											aria-label="Close menu"
										>
											${icon("close")}
										</button>
										<a href="/shop">All products</a><a href="/delivery">Delivery fees</a
										><a href="/contact">Contact</a>
									</nav>
									<div class="links">
										<a href="/shop#q" aria-label="Search products">${icon("search")}</a>
										${signInOn() && html`<a href="/account" aria-label="Your account">${icon("user")}</a>`}
										<a
											id="cart"
											href="/cart"
											aria-label="Cart${cartCount > 0 && `, ${cartCount} ${cartCount === 1 ? "item" : "items"}`}"
											>${icon("bag")}<b ${cartCount === 0 && html` hidden`}>${cartCount}</b></a
										>
										<button class="phone" popovertarget="menu" aria-label="Menu">
											${icon("menu")}
										</button>
									</div>
									<p class="sr" id="news" role="status"></p>`
					}
				</header>
				<main id="main">${body}</main>
				${
					!owner &&
					html`<footer>
						<div>
							<strong class="brand">${store.name}</strong>
							<p>${store.address}<br />${store.hours}</p>
							${store.cacNumber && html`<p>CAC ${store.cacNumber}</p>`}
						</div>
						<div>
							<h2>Delivery and pickup</h2>
							<p>
								Choose your area at checkout to see the fee before you pay, or pick up from our
								shop.
							</p>
						</div>
						<nav aria-label="Help">
							<a href="/delivery">Delivery fees</a><a href="/returns">Returns and refunds</a
							><a href="/privacy">Privacy</a><a href="/contact">Contact</a>
						</nav>
					</footer>`
				}
			</body>
		</html>`;
	const pay = import.meta.env.DEV
		? `https://checkout.paystack.com ${paystackUrl()}`
		: "https://checkout.paystack.com";
	// WhatsApp opens in a new tab, so the store stays open behind it.
	const text = document.text.replaceAll(
		'href="https://wa.me/',
		'target="_blank" rel="noopener" href="https://wa.me/',
	);
	return new Response(text, {
		status: options.status ?? 200,
		headers: {
			"Content-Type": "text/html; charset=utf-8",
			"Cache-Control": hidden ? "no-store" : "private, no-cache",
			// form-action includes Paystack because the Pay button ends up there.
			"Content-Security-Policy": `default-src 'self'; img-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' ${pay}`,
			"X-Content-Type-Options": "nosniff",
			"Referrer-Policy": "strict-origin-when-cross-origin",
			"Strict-Transport-Security": "max-age=31536000",
			"Permissions-Policy": "camera=(), microphone=(), geolocation=()",
			...options.headers,
		},
	});
}

export function message(title: string, text: string, status = 200, owner = false): Response {
	return page({
		title,
		status,
		owner,
		privatePage: true,
		body: html`<section class="narrow">
			<h1>${title}</h1>
			<p>${text}</p>
			<p>
				<a class="button" href="${owner ? "/owner" : "/"}"
					>${owner ? "Back to orders" : "Back to the store"}</a
				>
			</p>
		</section>`,
	});
}

export const statusNames: Record<string, string> = {
	awaiting_payment: "Waiting for payment",
	paid: "Paid",
	preparing: "Being prepared",
	out_for_delivery: "Out for delivery",
	ready_for_pickup: "Ready for pickup",
	completed: "Completed",
	paid_needs_attention: "Paid, needs attention",
	cancelled: "Cancelled",
	refund_pending: "Refund in progress",
	refunded: "Refunded",
};
