# Cloudflare hosting

Facts and commands here were checked on 16 December 2026 with `cf` 1.1.0. Cloudflare changes often, so find the current command with `cf cli search "<task>"` and check `--help` before running it. Keep business names, emails and domains out of those searches.

## What each part does

| Part | Plain meaning | Used for |
|---|---|---|
| **Worker** | The site and its server code | Pages, cart, checkout, Paystack messages |
| **D1** | The database | Products, photos, stock, orders, delivery zones |
| **Access** | A login in front of a page | The owner's orders and products page |
| **Email Service** | Sends email | Order alerts and receipts |

Don't add other Cloudflare products unless the store has a need these can't meet.

## Free or paid

Read the current [Workers](https://developers.cloudflare.com/workers/platform/pricing/) and [email](https://developers.cloudflare.com/email-service/platform/pricing/) prices before quoting a cost.

| | Workers Free | Workers Paid (from $5 a month per account) |
|---|---|---|
| Good for | Building and testing | Real customers |
| Server requests | 100,000 a day, then errors | 10 million a month, then a small charge |
| Email to customers | No, only to the account's verified addresses | 3,000 a month, then a small charge |
| Undo database mistakes | Last 7 days | Last 30 days |

Recommend Paid before a full store launches, because errors at checkout cost more than $5. A small WhatsApp catalogue can start on Free. The $20 and $200 website plans aren't needed to start.

The template keeps shrunk product photos in the database, so the owner doesn't need R2, Cloudflare's file storage. R2 has a free allowance, but turning it on needs a checkout step.

## Set up the account

1. The owner creates the account with a business email and turns on two-factor authentication.
2. Install the tool with `npm install -g cf`. On Windows, if PowerShell blocks or can't find `cf`, use `cf.cmd`.
3. The owner runs `cf auth login` and approves it in the browser. This gives wide access to the account, so use it only on a computer they trust.
4. Check with `cf auth whoami`. If more than one account appears, confirm the right one before creating anything.

Use a separate Cloudflare account for each business. Limits, bills and access are shared across an account, so one store's problem could stop another.

## Build and test on the computer

- Start from the store template, following `template.md`.
- Settings go in `cloudflare.config.ts`. Don't add a Wrangler file to a `cf` project.
- `cf dev` runs the store locally with its own test database.
- Keep test keys in `.env.local`, and make sure `.gitignore` covers it before the first commit.
- Make every database change through a migration file, so test and live databases stay the same.

## Keep test and live apart

Create two copies, each with its own Worker, database and secrets: **test**, using Paystack test keys, and **live**, using live keys. Practising on the live database risks real orders.

Paystack must be able to reach the webhook address, so payment confirmation needs the online test copy. Keep the webhook address outside any login, and rely on its signature check.

## Put it online

Ask the owner first, then:

1. Preview with `cf deploy --dry-run`, and check the account and store name.
2. For a new store, follow "Put it online" in `template.md`, because the first deploy creates the database.
3. For an update, note the time, then apply database migrations before deploying. Make changes that the old code can still work with, such as adding a column before removing one.
4. Have the owner enter each secret with `cf workers secrets update <NAME> --worker <WORKER>`. It hides the value as they type.
5. Deploy, then open the site and place a test order.

**Domain:** use the business's own domain for launch. Cloudflare recommends this over the free `workers.dev` address. Turn the `workers.dev` address off afterwards, or protect it, so it doesn't become an unprotected way in. Check whether the registrar or Cloudflare supports `.ng` and `.com.ng` before promising where to buy it.

## Protect the owner's pages

Put Cloudflare Access in front of the owner's pages and the server addresses they use, and allow only named email addresses. This is safer than writing a new password system. The template also checks Cloudflare's signed login itself, so a settings mistake doesn't expose customer orders.

Test it in a private browser window. Both the page and its server addresses must refuse a stranger, on every web address the store uses.

## Email

Send order emails from the business's domain, after setting up the records Cloudflare asks for. An email failure must never cancel or repeat an order. Save the order first, send the email after, and show failed emails on the orders page.

## Costs and problems

- Set up a spending **alert** by email. A spending **limit** can stop the whole store when it's reached, so use one only if the owner understands that.
- Use `cf observability tail --worker <WORKER>` to watch errors live. If it shows nothing, read the saved requests with `cf o11y telemetry query --query-id temp --view events --parameters-datasets cloudflare-workers --timeframe-from <ms> --timeframe-to <ms>`. Never log card details, secrets, full addresses or phone numbers.

## When something goes wrong

**Bad code:** roll back to the previous version in the Cloudflare dashboard, under the Worker's deployments. This doesn't undo database changes.

**Bad data:** `cf d1 time-travel restore` takes the database back to an earlier minute. It **overwrites the live database, including every order made since then**. Before using it:

1. Pause checkout by setting `checkout` to `"whatsapp"` and deploying.
2. Export all orders and save the current bookmark with `cf d1 time-travel get-bookmark`.
3. Tell the owner exactly which orders would be lost, and get a clear yes.
4. Restore, then add the missing orders back using the export and Paystack's records.

For a small mistake, such as a few wrong prices, fix those rows instead.

Time-travel history isn't a full backup. Export orders and products regularly, and keep a copy outside Cloudflare.

## Commands that need a clear yes

Deploying to live, changing the live database, changing the domain, restoring, upgrading, and anything that deletes. Use `--dry-run` first where it's available, and never add `--force` just to get past a question.
