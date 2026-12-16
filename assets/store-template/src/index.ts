import { env } from "cloudflare:workers";
import { store } from "../store.config.ts";
import { account } from "./account.ts";
import { checkoutForm, orderPage, pay, submitCheckout } from "./checkout.ts";
import { finishGoogle, startGoogle } from "./google.ts";
import { orderByToken } from "./orders.ts";
import { ownerEmail } from "./owner-login.ts";
import * as owner from "./owner.ts";
import { message } from "./page.ts";
import { confirmPayment, webhook } from "./payment.ts";
import * as shop from "./shop.ts";
import { redirect } from "./util.ts";

const MAX_BODY = 2_500_000;

async function ownerPages(
	request: Request,
	url: URL,
	ctx: ExecutionContext,
	form: FormData | null,
): Promise<Response> {
	if (!(await ownerEmail(request, store.accessTeam, store.accessAud))) {
		return message("Owner only", "Sign in with the store owner's email to see this page.", 403);
	}
	const db = env.DB;
	const path = url.pathname.replace(/\/$/, "");
	const saved = url.searchParams.has("saved");
	const order = /^\/owner\/orders\/(\d{1,9})$/.exec(path);
	const product = /^\/owner\/products\/(\d{1,9})(\/photo|\/delete)?$/.exec(path);
	if (form) {
		if (order) return owner.changeOrder(db, form, Number(order[1]), ctx, url.origin);
		if (path === "/owner/products/new") return owner.saveProduct(db, form, null);
		if (product?.[2] === "/delete") return owner.deleteProduct(db, form, Number(product[1]));
		if (product?.[2]) return owner.changePhoto(db, form, Number(product[1]));
		if (product) return owner.saveProduct(db, form, Number(product[1]));
		if (path === "/owner/delivery") return owner.saveZone(db, form);
	} else {
		if (path === "/owner") return owner.ordersPage(db, url);
		if (path === "/owner/orders.csv") return owner.ordersCsv(db);
		if (order) return owner.ownerOrderPage(db, Number(order[1]));
		if (path === "/owner/products") return owner.productsPage(db, url.searchParams.has("deleted"));
		if (path === "/owner/products/new") return owner.productForm(db, null);
		if (product && !product[2]) return owner.productForm(db, Number(product[1]), saved);
		if (path === "/owner/delivery") return owner.zonesPage(db, saved);
	}
	return message("Page not found", "Check the address.", 404, true);
}

async function customerPages(
	request: Request,
	url: URL,
	ctx: ExecutionContext,
	form: FormData | null,
): Promise<Response> {
	const db = env.DB;
	const path = url.pathname;
	const order = /^\/order\/([0-9a-f]{32})(\/pay|\/return)?$/.exec(path);
	const isAccount = path === "/account" || path.startsWith("/account/");
	const limited =
		(form && (path === "/checkout" || isAccount)) ||
		path === "/account/google/return" ||
		order?.[2];
	if (limited) {
		// Many phones on one network can share an address, so this limit is generous.
		const { success } = await env.LIMIT.limit({
			key: request.headers.get("CF-Connecting-IP") ?? "unknown",
		});
		if (!success)
			return message(
				"Please wait a minute",
				"There were too many tries from your network. Wait a minute, then try again.",
				429,
			);
	}
	if (!form && path === "/account/google") return startGoogle(request, url);
	if (!form && path === "/account/google/return") return finishGoogle(request, db, url);
	if (isAccount) return account(request, db, url, ctx, form, env.SIGN_IN_LIMIT);
	if (form) {
		if (path === "/cart/add") return shop.changeCart(request, form, true);
		if (path === "/cart/set") return shop.changeCart(request, form, false);
		if (path === "/checkout") return submitCheckout(request, db, form, ctx, url.origin);
		if (order?.[2] === "/pay") {
			const found = await orderByToken(db, order[1]!);
			return found ? pay(db, found, ctx, url.origin) : shop.notFound();
		}
		return shop.notFound();
	}
	if (path === "/") return shop.home(request, db);
	if (path === "/shop") return shop.shop(request, db, url);
	if (path === "/cart") return shop.cartPage(request, db);
	if (path === "/checkout") return checkoutForm(request, db);
	if (path === "/robots.txt") return shop.robots(url);
	if (path === "/sitemap.xml") return shop.sitemap(db, url);
	if (path === "/delivery") return shop.deliveryPage(request, db);
	if (path === "/returns")
		return shop.textPage(request, "Returns and refunds", store.policies.returns);
	if (path === "/privacy") return shop.textPage(request, "Privacy", store.policies.privacy);
	if (path === "/contact") return shop.contactPage(request);
	const product = /^\/product\/(\d{1,9})(\/|$)/.exec(path);
	if (product) return shop.product(request, db, url, Number(product[1]));
	const photo = /^\/photo\/([0-9a-f]{32})$/.exec(path);
	if (photo) return shop.photo(db, photo[1]!);
	if (order?.[2] === "/return") {
		const found = await orderByToken(db, order[1]!);
		if (!found) return shop.notFound();
		const isPaid = await confirmPayment(db, found, ctx, url.origin);
		return redirect(`/order/${found.token}${isPaid ? "?thanks" : ""}`);
	}
	if (order && !order[2]) return orderPage(request, db, url, order[1]!);
	return shop.notFound();
}

export default {
	async fetch(request, _env, ctx): Promise<Response> {
		const url = new URL(request.url);
		try {
			if (!["GET", "HEAD", "POST"].includes(request.method))
				return new Response("Not allowed", { status: 405 });
			// One address for the store, without "www.", and always private (https). Your own computer has no https.
			const proper = new URL(url);
			proper.hostname = url.hostname.replace(/^www\./, "");
			if (!import.meta.env.DEV) proper.protocol = "https:";
			if (proper.href !== url.href) return Response.redirect(proper.href, 301);
			if (request.method === "POST" && url.pathname === "/webhooks/paystack")
				return await webhook(request, env.DB, ctx, url.origin);
			let form: FormData | null = null;
			if (request.method === "POST") {
				// Stops other websites from sending forms here in a visitor's name.
				if (request.headers.get("Origin") !== url.origin)
					return message("That didn't work", "Please open the store again and retry.", 403);
				if (!(Number(request.headers.get("Content-Length") ?? Infinity) <= MAX_BODY))
					return message("Too large", "Please send something smaller.", 413);
				try {
					form = await request.formData();
				} catch {
					return message("That didn't work", "Please go back and try again.", 400);
				}
			}
			const isOwner = url.pathname === "/owner" || url.pathname.startsWith("/owner/");
			return await (isOwner ? ownerPages : customerPages)(request, url, ctx, form);
		} catch (error) {
			console.error(
				"Page failed",
				request.method,
				url.pathname.replace(/[0-9a-f]{32}/, "..."),
				error instanceof Error ? error.stack : error,
			);
			return message(
				"Something went wrong",
				"Please try again in a minute. If you were paying, check your order before paying again.",
				500,
			);
		}
	},
} satisfies ExportedHandler;
