import { store } from "../store.config.ts";
import {
	type CartLine,
	type Order,
	type ZoneOption,
	cartCookie,
	cartLines,
	createOrder,
	itemsTotal,
	orderByToken,
	orderItems,
	readCart,
	zonesFor,
} from "./orders.ts";
import { page, statusNames, whatsapp } from "./page.ts";
import { confirmPayment } from "./payment.ts";
import { PaystackError, paymentPage } from "./paystack.ts";
import { currentCustomer, signInOn } from "./sign-in.ts";
import { isSecure, lineName, notFound } from "./shop.ts";
import { type Safe, field, html, naira, phoneNumber, randomToken, redirect } from "./util.ts";

const FIELDS = ["name", "phone", "phone2", "email", "address", "landmark", "note"] as const;
type Field = (typeof FIELDS)[number];
type Values = Partial<Record<Field | "zone", string>>;

function checkoutPage(
	lines: CartLine[],
	zones: ZoneOption[],
	values: Values,
	errors: Record<string, string>,
	notice = "",
	offerSignIn = false,
): Response {
	const items = itemsTotal(lines);
	const chosen = zones.find((zone) => String(zone.id) === values.zone);
	const total = items + (chosen?.fee ?? 0);
	const input = (name: Field, label: string, attributes: Safe, hint = "") => {
		const described = [hint && `${name}-hint`, errors[name] && `${name}-error`]
			.filter(Boolean)
			.join(" ");
		return html`<div class="field">
			<label for="${name}">${label}</label>
			${hint && html`<small id="${name}-hint">${hint}</small>`}
			<input
				id="${name}"
				name="${name}"
				value="${values[name]}"
				${attributes}${described && html` aria-describedby="${described}"`}${errors[name] && html` aria-invalid="true"`}
			/>
			${errors[name] && html`<p class="error" id="${name}-error">${errors[name]}</p>`}
		</div>`;
	};
	const option = (z: ZoneOption) =>
		html`<option
			value="${z.id}"
			data-fee="${z.fee}"
			data-pickup="${z.pickup}"
			${z === chosen && html` selected`}
		>
			${z.name}: ${z.fee ? naira(z.fee) : "free"}, ${z.time}
		</option>`;
	const states = [...new Set(zones.map((zone) => zone.state))];
	const list = lines.map((l) => `${l.qty} x ${lineName(l)}`).join(", ");
	return page({
		title: "Checkout",
		cartCount: lines.reduce((sum, line) => sum + line.qty, 0),
		privatePage: true,
		status: notice || Object.keys(errors).length ? 422 : 200,
		body: html`<h1>Checkout</h1>
			${notice && html`<p class="error" role="alert">${notice}</p>`}
			${offerSignIn && html`<p><a href="/account?next=checkout">Sign in</a> to fill in your last details, or continue below without an account.</p>`}
			${
				zones.length === 0
					? html`<p>
							We can't deliver these items online.
							<a href="${whatsapp(`Hello, I need a delivery quote for: ${list}`)}"
								>Ask us for a delivery quote on WhatsApp</a
							>.
						</p>`
					: html`<form class="checkout" method="post" action="/checkout" data-items="${items}">
							<input type="hidden" name="token" value="${randomToken()}" />
							<input type="hidden" name="expected" value="${total}" />
							<div>
								<div class="field">
									<label for="zone">Delivery or pickup</label>
									<select
										id="zone"
										name="zone"
										required${errors.zone && html` aria-invalid="true" aria-describedby="zone-error"`}
									>
										<option value="">Choose your area</option>
										${states.map(
											(state) =>
												html`<optgroup label="${state}">
													${zones.filter((z) => z.state === state).map(option)}
												</optgroup>`,
										)}
									</select>
									${errors.zone && html`<p class="error" id="zone-error">${errors.zone}</p>`}
									<small
										>Your area isn't listed?
										<a href="${whatsapp(`Hello, do you deliver to my area? I want: ${list}`)}"
											>Ask us on WhatsApp</a
										>
										before paying.</small
									>
								</div>
								${input("name", "Full name", html`autocomplete="name" maxlength="80" required`)}
								${input("phone", "Phone number", html`type="tel" autocomplete="tel" maxlength="25" required`, "Like 0803 123 4567")}
								${input("phone2", "Second phone number (optional)", html`type="tel" maxlength="25"`)}
								${input("email", "Email", html`type="email" autocomplete="email" maxlength="120" required`, "For your payment receipt")}
								<div data-address>
									${input("address", "Street address", html`autocomplete="street-address" maxlength="200"`)}
									${input("landmark", "Nearest landmark or bus stop", html`maxlength="120"`, "This helps the rider find you")}
								</div>
								${input("note", "Note for us (optional)", html`maxlength="300"`)}
							</div>
							<aside class="summary">
								<h2>Your order</h2>
								<ul class="summary-list">
									${lines.map((l) => html`<li><span>${l.qty} x ${lineName(l)}</span> <b>${naira(l.price_kobo * l.qty)}</b></li>`)}
									<li>
										<span>Delivery</span>
										<b data-delivery
											>${chosen ? (chosen.fee ? naira(chosen.fee) : "Free") : "Choose your area"}</b
										>
									</li>
								</ul>
								<p class="total">
									<span>Total</span> <b data-total aria-live="polite">${naira(total)}</b>
								</p>
								<button>Pay <span data-total>${naira(total)}</span></button>
								<p>
									<small
										>You'll pay on Paystack's secure page. Read our
										<a href="/returns">returns policy</a> and
										<a href="/privacy">privacy policy</a>.</small
									>
								</p>
							</aside>
						</form>`
			}`,
	});
}

export async function checkoutForm(request: Request, db: D1Database): Promise<Response> {
	const lines = await cartLines(db, readCart(request));
	if (store.checkout !== "paystack" || lines.length === 0 || lines.some((line) => line.problem))
		return redirect("/cart");
	const zones = await zonesFor(db, lines);
	const customer = await currentCustomer(request, db);
	if (!customer) return checkoutPage(lines, zones, {}, {}, "", signInOn());
	// Start from the customer's last order, so they don't type everything again.
	const last = await db
		.prepare("SELECT * FROM orders WHERE customer_id = ? ORDER BY id DESC LIMIT 1")
		.bind(customer.id)
		.first<Order>();
	const zone = zones.find((z) => (z.pickup ? z.name : `${z.name}, ${z.state}`) === last?.area);
	return checkoutPage(
		lines,
		zones,
		{ email: customer.email, ...last, note: "", zone: String(zone?.id ?? "") },
		{},
	);
}

export async function submitCheckout(
	request: Request,
	db: D1Database,
	form: FormData,
	ctx: ExecutionContext,
	origin: string,
): Promise<Response> {
	const lines = await cartLines(db, readCart(request));
	if (store.checkout !== "paystack" || lines.length === 0 || lines.some((line) => line.problem))
		return redirect("/cart");
	const zones = await zonesFor(db, lines);
	const values = Object.fromEntries(FIELDS.map((name) => [name, field(form, name, 300)])) as Record<
		Field,
		string
	>;
	const zoneId = field(form, "zone", 10);
	const zone = zones.find((z) => String(z.id) === zoneId);
	const phone = phoneNumber(values.phone);
	const phone2 = values.phone2 ? phoneNumber(values.phone2) : "";
	const errors: Record<string, string> = {};
	if (!zone) errors.zone = "Choose your delivery area, or pickup.";
	if (values.name.length < 2) errors.name = "Enter your full name.";
	if (!phone) errors.phone = "Enter an 11-digit phone number, like 0803 123 4567.";
	if (phone2 === null) errors.phone2 = "Enter an 11-digit phone number, or leave this empty.";
	if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email))
		errors.email = "Enter your email, like name@example.com.";
	if (zone && !zone.pickup && values.address.length < 5)
		errors.address = "Enter your street address.";
	if (zone && !zone.pickup && values.landmark.length < 3)
		errors.landmark = "Enter a landmark or bus stop near you.";
	const shown = { ...values, zone: zoneId };
	if (!zone || !phone || phone2 === null || Object.keys(errors).length)
		return checkoutPage(lines, zones, shown, errors);

	// Prices or fees may have changed since the page opened. Never charge a total the customer hasn't seen.
	if (Number(field(form, "expected", 15)) !== itemsTotal(lines) + zone.fee) {
		return checkoutPage(lines, zones, shown, {}, "Please check the total, then press Pay again.");
	}
	const given = field(form, "token", 32);
	const token = /^[0-9a-f]{32}$/.test(given) ? given : randomToken();
	const customer = await currentCustomer(request, db);
	const details = { ...values, phone, phone2, token };
	return pay(db, await createOrder(db, details, lines, zone, customer?.id), ctx, origin);
}

/** Sends the customer to Paystack, or back to their order with a clear way to try again. */
export async function pay(
	db: D1Database,
	order: Order,
	ctx: ExecutionContext,
	origin: string,
): Promise<Response> {
	if (order.status !== "awaiting_payment") return redirect(`/order/${order.token}`);
	// They may have paid and lost network. Paystack shows an error if a paid link is opened again.
	if (await confirmPayment(db, order, ctx, origin)) return redirect(`/order/${order.token}?thanks`);
	try {
		return redirect(await paymentPage(db, order, origin));
	} catch (error) {
		if (!(error instanceof PaystackError)) throw error;
		console.error("Could not start payment for order", order.id, error.message);
		return redirect(`/order/${order.token}?problem=pay`);
	}
}

const explain: Record<string, string> = {
	awaiting_payment: "We haven't received your payment yet.",
	paid: "Thank you. We have your payment and will prepare your order.",
	preparing: "We're preparing your order.",
	out_for_delivery: "Your order is on its way. Please keep your phone on.",
	ready_for_pickup: "Your order is ready. Bring your order number when you collect it.",
	completed: "This order is complete. Thank you.",
	paid_needs_attention:
		"We have your payment, but need to check something with you. We'll contact you soon.",
	cancelled: "This order was cancelled.",
	refund_pending: "Your refund is in progress.",
	refunded: "Your refund has been sent. Your bank may take up to 10 business days to show it.",
};

export async function orderPage(
	request: Request,
	db: D1Database,
	url: URL,
	token: string,
): Promise<Response> {
	const order = await orderByToken(db, token);
	if (!order) return notFound();
	const items = await orderItems(db, order.id);
	const waiting = order.status === "awaiting_payment";
	const justPaid = order.paid_at !== null && url.searchParams.has("thanks");
	return page({
		title: `Order ${order.id}`,
		privatePage: true,
		headers: justPaid ? { "Set-Cookie": cartCookie(new Map(), isSecure(request)) } : {},
		body: html`<section class="narrow">
			<h1>Order ${order.id}</h1>
			<p class="status ${order.status}">
				<b>${statusNames[order.status]}</b><br />${explain[order.status]}
			</p>
			${url.searchParams.get("problem") === "pay" && waiting && html`<p class="error" role="alert">We couldn't open the payment page. You haven't been charged. Please try again, or message us.</p>`}
			${
				waiting &&
				html`<form method="post" action="/order/${order.token}/pay">
						<button>Pay ${naira(order.total_kobo)}</button>
					</form>
					<p>
						Already paid? <a href="/order/${order.token}/return">Check my payment</a>. Please don't
						pay twice.
					</p>`
			}
			<ul class="summary-list">
				${items.map((i) => html`<li><span>${i.qty} x ${lineName(i)}</span> <b>${naira(i.price_kobo * i.qty)}</b></li>`)}
				<li>
					<span>${order.pickup ? "Pickup" : `Delivery to ${order.area}`}</span>
					<b>${order.fee_kobo ? naira(order.fee_kobo) : "Free"}</b>
				</li>
			</ul>
			<p class="total"><span>Total</span> <b>${naira(order.total_kobo)}</b></p>
			<p>Save this page's link to check your order later.</p>
			<p>
				<a
					class="button whatsapp"
					href="${whatsapp(`Hello, I have a question about order ${order.id}.`)}"
					>Ask about this order</a
				>
			</p>
		</section>`,
	});
}
