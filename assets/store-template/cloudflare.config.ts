import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

// Short name for this store: small letters, numbers and dashes only.
const STORE_ID = "sample-store";
// Such as "mystore.com". The www. address sends people here too. Empty uses the free workers.dev address.
const DOMAIN: string = "";
// Such as "orders@mystore.com". Leave empty until the domain is set up for sending email.
const EMAIL_FROM: string = "";
const LOCAL_DB = "00000000-0000-4000-8000-000000000001";

export default defineConfig({
	worker: ({ mode }) => {
		// Staging has its own database and secrets, so practice orders never touch live ones.
		const name = mode === "staging" ? `${STORE_ID}-staging` : STORE_ID;
		return {
			name,
			compatibilityDate: "2026-12-08",
			entrypoint,
			domains: mode === "production" && DOMAIN ? [DOMAIN, `www.${DOMAIN}`] : undefined,
			// Once the store has its own address, the free one is switched off, so there is only one to protect.
			workersDev: mode !== "production" || !DOMAIN,
			observability: { enabled: true },
			env: {
				// On your own computer the database needs a made-up ID, so `npm run db:local` can find it.
				DB: bindings.d1({ name: `${name}-db`, ...(mode === "development" && { id: LOCAL_DB }) }),
				LIMIT: bindings.rateLimit({ namespace: "1001", simple: { limit: 20, period: 60 } }),
				// Password tries for one email address.
				SIGN_IN_LIMIT: bindings.rateLimit({ namespace: "1002", simple: { limit: 5, period: 60 } }),
				// Read from .env.local here. Online, set PAYSTACK_SECRET_KEY and PAYSTACK_WEBHOOK_SECRET in Cloudflare.
				// They aren't listed for online use because Cloudflare would refuse the first upload without them.
				...(mode === "development" && {
					PAYSTACK_SECRET_KEY: bindings.secret(),
					DEV_PAYSTACK_URL: bindings.secret(),
					DEV_GOOGLE_URL: bindings.secret(),
					GOOGLE_CLIENT_ID: bindings.secret(),
					GOOGLE_CLIENT_SECRET: bindings.secret(),
					DEV_OWNER_EMAIL: bindings.secret(),
				}),
				EMAIL_FROM: bindings.text(EMAIL_FROM),
				EMAIL: EMAIL_FROM
					? bindings.sendEmail({ allowedSenderAddresses: [EMAIL_FROM] })
					: undefined,
			},
		};
	},
});
