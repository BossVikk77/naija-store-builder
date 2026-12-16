// A pretend Paystack and Google sign-in for trying the whole store on your own computer, with no account and no money.
// Run `npm run paystack` beside `npm run dev`. It is never part of the online store.
import { createHash, createHmac } from "node:crypto";
import { createServer } from "node:http";

const PORT = 4900;
const STORE = process.env.STORE_URL ?? "http://localhost:5173";
const SECRET = "sk_test_local";
const payments = new Map<string, { amount: number; back: string; status: string }>();
const googleVisits = new Map<string, URLSearchParams>();
const refunds = new Map<string, { status: string; amount: number; transaction: string }>();

async function tell(event: string, data: object): Promise<void> {
	const body = JSON.stringify({ event, data });
	const signature = createHmac("sha512", SECRET).update(body).digest("hex");
	const response = await fetch(`${STORE}/webhooks/paystack`, {
		method: "POST",
		body,
		headers: { "x-paystack-signature": signature },
	});
	console.log(event, response.status);
}

createServer(async (request, response) => {
	const url = new URL(request.url!, `http://localhost:${PORT}`);
	const send = (data: unknown, status = 200) => {
		response.writeHead(status, { "Content-Type": "application/json" });
		response.end(
			JSON.stringify({ status: status < 400, message: status < 400 ? "OK" : "Not found", data }),
		);
	};
	let body = "";
	for await (const chunk of request) body += chunk;

	if (url.pathname === "/google/sign-in") {
		const code = String(googleVisits.size + 1);
		googleVisits.set(code, url.searchParams);
		const back = `${url.searchParams.get("redirect_uri")}?state=${url.searchParams.get("state")}`;
		response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
		return response.end(`<meta name="viewport" content="width=device-width"><h1>Pretend Google</h1>
<p><a href="${back}&code=${code}">Continue as ada.practice@gmail.com</a></p><p><a href="${back}&error=access_denied">Cancel</a></p>`);
	}
	if (url.pathname === "/google/token") {
		const form = new URLSearchParams(body);
		const visit = googleVisits.get(form.get("code") ?? "");
		const proof = createHash("sha256")
			.update(form.get("code_verifier") ?? "")
			.digest("base64url");
		if (!visit || visit.get("code_challenge") !== proof) return send(null, 400);
		const claims = {
			iss: "https://accounts.google.com",
			aud: visit.get("client_id"),
			exp: Date.now() / 1000 + 3600,
			nonce: visit.get("nonce"),
			sub: "practice-1",
			email: "ada.practice@gmail.com",
			email_verified: true,
		};
		response.writeHead(200, { "Content-Type": "application/json" });
		return response.end(
			JSON.stringify({
				id_token: `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.x`,
			}),
		);
	}
	if (url.pathname === "/transaction/initialize") {
		const { reference, amount, callback_url } = JSON.parse(body);
		payments.set(reference, { amount: Number(amount), back: callback_url, status: "abandoned" });
		return send({ authorization_url: `http://localhost:${PORT}/pay/${reference}`, reference });
	}
	const [, page, reference = "", choice] = url.pathname.split("/");
	if (page === "transaction") {
		const found = payments.get(url.pathname.split("/")[3] ?? "");
		return found
			? send({
					status: found.status,
					reference: url.pathname.split("/")[3],
					amount: found.amount,
					currency: "NGN",
				})
			: send(null, 404);
	}
	if (page === "refund" && request.method === "POST") {
		const { transaction, reference: ref } = JSON.parse(body);
		const refund = { status: "pending", amount: payments.get(transaction)!.amount, transaction };
		refunds.set(ref, refund);
		setTimeout(() => {
			refund.status = "processed";
			void tell("refund.processed", {
				status: "processed",
				transaction_reference: transaction,
				amount: String(refund.amount),
				currency: "NGN",
			});
		}, 3000);
		return send(refund);
	}
	if (page === "refund")
		return send([refunds.get(url.searchParams.get("reference") ?? "")].filter(Boolean));

	const payment = payments.get(reference);
	if (page !== "pay" || !payment) return send(null, 404);
	if (choice === "success" || choice === "lost") {
		payment.status = "success";
		await tell("charge.success", {
			status: "success",
			reference,
			amount: payment.amount,
			currency: "NGN",
		});
	} else if (choice === "decline") payment.status = "failed";
	if (choice && choice !== "lost") {
		response.writeHead(303, { Location: payment.back });
		return response.end();
	}
	response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
	response.end(
		choice
			? "<h1>Paid, but the customer lost network</h1><p>The store should still show this order as paid.</p>"
			: `<meta name="viewport" content="width=device-width"><h1>Pretend Paystack</h1><p>₦${payment.amount / 100}. No real money.</p>
<p><a href="/pay/${reference}/success">Pay</a></p><p><a href="/pay/${reference}/decline">Card declined</a></p><p><a href="/pay/${reference}/lost">Pay, then lose network</a></p>`,
	);
}).listen(PORT, () => console.log(`Pretend Paystack is ready on http://localhost:${PORT}`));
