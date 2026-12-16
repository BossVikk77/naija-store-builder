import { store } from "../store.config.ts";
import { sendEmail } from "./email.ts";
import { MAX_QTY, type Order, cartCookie, orderItems, readCart } from "./orders.ts";
import { message, page, statusNames } from "./page.ts";
import { isSecure, notFound } from "./shop.ts";
import {
	type Customer,
	currentCustomer,
	endSession,
	fingerprint,
	hidePassword,
	passwordMatches,
	signInOn,
	signInWays,
	startSession,
} from "./sign-in.ts";
import { type Safe, field, html, naira, randomToken, redirect, when } from "./util.ts";

const HOUR = 3_600_000;
const MIN_PASSWORD = 10;

const emailOf = (form: FormData) => {
	const email = field(form, "email", 120).toLowerCase();
	return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
};
// Not trimmed or cut, because spaces are allowed in a password.
const passwordOf = (form: FormData) => {
	const value = form.get("password");
	return typeof value === "string" ? value : "";
};

const small = (title: string, body: Safe, status = 200) =>
	page({
		title,
		status,
		privatePage: true,
		body: html`<section class="narrow">
			<h1>${title}</h1>
			${body}
		</section>`,
	});

function signInPage(next: string, email = "", error = ""): Response {
	const ways = signInWays();
	return small(
		"Sign in",
		html`${error && html`<p class="error" role="alert">${error}</p>`}
			${
				ways.google &&
				html`<p>
					<a class="button quiet google" href="/account/google${next && "?next=checkout"}"
						><img src="/google.svg" alt="" width="20" height="20" /> Continue with Google</a
					>
				</p>`
			}
			${ways.google && ways.password && html`<p>or use your email</p>`}
			${
				ways.password &&
				html`<form method="post" action="/account/sign-in">
						<input type="hidden" name="next" value="${next}" />
						<div class="field">
							<label for="email">Email</label
							><input
								id="email"
								name="email"
								type="email"
								value="${email}"
								autocomplete="username"
								maxlength="120"
								required
							/>
						</div>
						<div class="field">
							<label for="password">Password</label
							><input
								id="password"
								name="password"
								type="password"
								autocomplete="current-password"
								maxlength="200"
								required
							/>
						</div>
						<button>Sign in</button>
					</form>
					<p>
						<a href="/account/new">Create an account</a> or
						<a href="/account/new?forgot">reset your password</a>
					</p>`
			}
			<p>
				You don't need an account to buy.
				<a href="${next ? "/checkout" : "/shop"}">Continue without one</a>
			</p>`,
		error ? 422 : 200,
	);
}

function newAccountPage(forgot: boolean, error = ""): Response {
	return small(
		forgot ? "Reset your password" : "Create an account",
		html`<p>
				Enter your email. We'll send you a link to choose ${forgot ? "a new" : "your"} password.
			</p>
			<form method="post" action="/account/new">
				${forgot && html`<input type="hidden" name="forgot" value="1" />`}
				<div class="field">
					<label for="email">Email</label
					><input
						id="email"
						name="email"
						type="email"
						autocomplete="username"
						maxlength="120"
						required${error && html` aria-invalid="true" aria-describedby="email-error"`}
					/>${error && html`<p class="error" id="email-error">${error}</p>`}
				</div>
				<button>Send me the link</button>
			</form>
			<p><a href="/account">Back to sign in</a></p>`,
		error ? 422 : 200,
	);
}

/** Emails a link. Creating an account and resetting a password are the same step, so every email is confirmed. */
async function sendLink(
	db: D1Database,
	form: FormData,
	ctx: ExecutionContext,
	origin: string,
): Promise<Response> {
	const email = emailOf(form);
	if (!email) return newAccountPage(form.has("forgot"), "Enter your email, like name@example.com.");
	const now = Date.now();
	const token = randomToken();
	// Three links an hour for one person, and 100 for the whole store, so nobody can flood inboxes or run up a bill.
	// shortcut: one person could use up the store's 100. Add Cloudflare Turnstile if that ever happens.
	const [, added] = await db.batch([
		db.prepare("DELETE FROM email_links WHERE created_at < ?").bind(now - HOUR),
		db
			.prepare(
				`INSERT INTO email_links (id, email, created_at) SELECT ?1, ?2, ?3
				 WHERE (SELECT COUNT(*) FROM email_links WHERE email = ?2) < 3 AND (SELECT COUNT(*) FROM email_links) < 100`,
			)
			.bind(await fingerprint(token), email, now),
	]);
	if (added!.meta.changes) {
		ctx.waitUntil(
			sendEmail(
				email,
				`Choose your ${store.name} password`,
				`Open this link to choose your password. It works once, for one hour:\n\n${origin}/account/password/${token}\n\nIf you didn't ask for this, ignore this email.`,
			).catch((error) =>
				console.error(
					"Could not send a password link",
					error instanceof Error ? error.message : "",
				),
			),
		);
	}
	// The same words every time, so nobody can find out who has an account.
	return small(
		"Check your email",
		html`<p>We've sent a link to <b>${email}</b>. It works for one hour.</p>
			<p>Nothing after a few minutes? Check your spam folder, or try again in an hour.</p>`,
	);
}

const findLink = async (db: D1Database, token: string) =>
	db
		.prepare("SELECT email FROM email_links WHERE id = ? AND created_at > ?")
		.bind(await fingerprint(token), Date.now() - HOUR)
		.first<{ email: string }>();

const oldLink = () =>
	small(
		"This link has expired",
		html`<p>Links work once, for one hour.</p>
			<p><a class="button" href="/account/new">Get a new link</a></p>`,
		400,
	);

async function passwordPage(db: D1Database, token: string, error = ""): Promise<Response> {
	const link = await findLink(db, token);
	if (!link) return oldLink();
	return small(
		"Choose your password",
		html`<form method="post" action="/account/password/${token}">
			<div class="field">
				<label for="email">Email</label
				><input id="email" type="email" value="${link.email}" autocomplete="username" readonly />
			</div>
			<div class="field">
				<label for="password">Password</label
				><small id="password-hint"
					>At least ${MIN_PASSWORD} characters. Three or four words together work well.</small
				><input
					id="password"
					name="password"
					type="password"
					autocomplete="new-password"
					minlength="${MIN_PASSWORD}"
					maxlength="200"
					required
					aria-describedby="password-hint${error && " password-error"}"
					${error && html` aria-invalid="true"`}
				/>${error && html`<p class="error" id="password-error">${error}</p>`}
			</div>
			<button>Save and sign in</button>
		</form>`,
		error ? 422 : 200,
	);
}

async function savePassword(
	request: Request,
	db: D1Database,
	form: FormData,
	token: string,
): Promise<Response> {
	const password = passwordOf(form);
	if (password.length < MIN_PASSWORD || password.length > 200)
		return passwordPage(db, token, `Use at least ${MIN_PASSWORD} characters.`);
	if (!(await findLink(db, token))) return oldLink();
	const hidden = await hidePassword(password);
	// Deleting the link is what uses it up, so two taps can't both succeed.
	const link = await db
		.prepare("DELETE FROM email_links WHERE id = ? RETURNING email")
		.bind(await fingerprint(token))
		.first<{ email: string }>();
	if (!link) return oldLink();
	const customer = await db
		.prepare(
			`INSERT INTO customers (email, password, created_at) VALUES (?, ?, ?)
			 ON CONFLICT (email) DO UPDATE SET password = excluded.password RETURNING id`,
		)
		.bind(link.email, hidden, Date.now())
		.first<{ id: number }>();
	// A new password signs out every other phone and computer, and cancels other links.
	await db.batch([
		db.prepare("DELETE FROM sessions WHERE customer_id = ?").bind(customer!.id),
		db.prepare("DELETE FROM email_links WHERE email = ?").bind(link.email),
	]);
	return redirect("/account", {
		"Set-Cookie": await startSession(db, customer!.id, isSecure(request)),
	});
}

async function signIn(
	request: Request,
	db: D1Database,
	form: FormData,
	tries: RateLimit,
): Promise<Response> {
	const email = emailOf(form);
	const next = field(form, "next") === "checkout" ? "checkout" : "";
	const password = passwordOf(form);
	if (!(await tries.limit({ key: `sign-in:${email}` })).success)
		return signInPage(next, email, "Too many tries. Wait a minute, or reset your password.");
	const customer = await db
		.prepare("SELECT * FROM customers WHERE email = ?")
		.bind(email)
		.first<Customer>();
	if (!(await passwordMatches(password.slice(0, 200), customer?.password ?? null)))
		return signInPage(
			next,
			email,
			"That email and password don't match. Try again, or reset your password.",
		);
	return redirect(next ? "/checkout" : "/account", {
		"Set-Cookie": await startSession(db, customer!.id, isSecure(request)),
	});
}

async function accountPage(
	request: Request,
	db: D1Database,
	customer: Customer,
): Promise<Response> {
	const { results } = await db
		.prepare("SELECT * FROM orders WHERE customer_id = ? ORDER BY id DESC LIMIT 50")
		.bind(customer.id)
		.all<Order>();
	return page({
		title: "Your account",
		privatePage: true,
		cartCount: [...readCart(request).values()].reduce((sum, qty) => sum + qty, 0),
		body: html`<section class="narrow">
			<h1>Your account</h1>
			<p>Signed in as <b>${customer.email}</b></p>
			<h2>Your orders</h2>
			${
				results.length === 0
					? html`<p>Orders you place while signed in will show here.</p>
							<p><a class="button" href="/shop">See products</a></p>`
					: html`<ul class="orders">
							${results.map(
								(o) =>
									html`<li>
										<div>
											<a href="/order/${o.token}"><b>Order ${o.id}</b></a
											><br /><small>${when(o.created_at)}</small>
										</div>
										<div><b>${naira(o.total_kobo)}</b><br />${statusNames[o.status]}</div>
										<form method="post" action="/account/again">
											<input type="hidden" name="order" value="${o.id}" /><button
												class="quiet"
												aria-label="Order ${o.id} again"
											>
												Order again
											</button>
										</form>
									</li>`,
							)}
						</ul>`
			}
			<h2>Settings</h2>
			<form method="post" action="/account/sign-out"><button class="quiet">Sign out</button></form>
			${signInWays().password && html`<p><a href="/account/new?forgot">${customer.password ? "Change" : "Add a"} password</a></p>`}
			<details>
				<summary>Delete my account</summary>
				<form method="post" action="/account/delete">
					<p>
						This removes your sign-in details. The store keeps its records of orders you've placed.
					</p>
					<p>
						<label
							><input type="checkbox" name="sure" value="yes" required /> Yes, delete my
							account</label
						>
					</p>
					<button class="danger">Delete account</button>
				</form>
			</details>
		</section>`,
	});
}

/** Puts an old order's items in the cart. The cart page then shows today's prices and stock. */
async function orderAgain(
	request: Request,
	db: D1Database,
	form: FormData,
	customer: Customer,
): Promise<Response> {
	const order = await db
		.prepare("SELECT id FROM orders WHERE id = ? AND customer_id = ?")
		.bind(Number(field(form, "order", 12)) || 0, customer.id)
		.first<{ id: number }>();
	if (!order) return notFound();
	const cart = readCart(request);
	for (const item of await orderItems(db, order.id))
		cart.set(item.variant_id, Math.min(MAX_QTY, (cart.get(item.variant_id) ?? 0) + item.qty));
	return redirect("/cart", { "Set-Cookie": cartCookie(cart, isSecure(request)) });
}

export async function account(
	request: Request,
	db: D1Database,
	url: URL,
	ctx: ExecutionContext,
	form: FormData | null,
	tries: RateLimit,
): Promise<Response> {
	if (!signInOn()) return notFound();
	const path = url.pathname.slice("/account".length);
	const token = /^\/password\/([0-9a-f]{32})$/.exec(path)?.[1];
	if (signInWays().password) {
		if (form && path === "/sign-in") return signIn(request, db, form, tries);
		if (path === "/new")
			return form
				? sendLink(db, form, ctx, url.origin)
				: newAccountPage(url.searchParams.has("forgot"));
		if (token) return form ? savePassword(request, db, form, token) : passwordPage(db, token);
	}
	const customer = await currentCustomer(request, db);
	if (path === "" && !form)
		return customer
			? accountPage(request, db, customer)
			: signInPage(url.searchParams.get("next") === "checkout" ? "checkout" : "");
	if (!form) return notFound();
	if (!customer) return redirect("/account");
	if (path === "/again") return orderAgain(request, db, form, customer);
	if (path === "/sign-out")
		return redirect("/", { "Set-Cookie": await endSession(request, db, isSecure(request)) });
	if (path === "/delete" && field(form, "sure") === "yes") {
		await db.prepare("DELETE FROM customers WHERE id = ?").bind(customer.id).run();
		return message(
			"Account deleted",
			"Your sign-in details are gone. You can still buy without an account.",
		);
	}
	return notFound();
}
