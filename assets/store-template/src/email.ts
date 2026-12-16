import { env } from "cloudflare:workers";
import { store } from "../store.config.ts";
import { secrets } from "./paystack.ts";

const binding = env as { EMAIL?: SendEmail; EMAIL_FROM?: string };

// On your own computer, emails are printed in the window running `npm run dev`. Online builds drop this.
const practice = () => import.meta.env.DEV && Boolean(secrets.DEV_OWNER_EMAIL);

export const canEmail = () => practice() || Boolean(binding.EMAIL && binding.EMAIL_FROM);
export const canEmailCustomers = () => practice() || (canEmail() && store.emailCustomers);

export async function sendEmail(to: string, subject: string, text: string): Promise<void> {
	if (import.meta.env.DEV && practice()) {
		console.log(`--- Practice email to ${to}: ${subject}\n${text}\n---`);
		return;
	}
	await binding.EMAIL!.send({
		from: { name: store.name, email: binding.EMAIL_FROM! },
		to,
		subject,
		text,
	});
}
