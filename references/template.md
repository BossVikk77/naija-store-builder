# The store template

`assets/store-template/` is a complete store: product pages, search, cart, delivery fees, Paystack checkout, WhatsApp ordering, optional customer accounts, and the owner's pages for orders, refunds, products, photos and delivery areas.

## What has been proven

Checked on 16 December 2026:

- 48 automatic tests pass. They cover paying once, repeated and fake webhooks, wrong amounts, the last item, delivery rules, refunds, owner login, customer sign-in, unsafe forms and what search engines are given. They use their own settings, so they pass for a Paystack store and a WhatsApp-only store.
- The first real store used a real Paystack account in test mode. On its online test copy, card payment, a customer who paid and never came back, Paystack's messages and a refund all worked. A declined card and a closed payment page were checked on a computer.
- The owner's login worked online with Cloudflare Access and an emailed code. Strangers were sent to the login, and the shop stayed open.
- A new store set up from this folder by following the steps below worked on a computer, through to a paid practice order.
- Google sign-in and email accounts worked with a pretend Google and pretend emails.
- Pages fit on phone, tablet and computer widths, from 320px to 1280px. The home page was checked with and without photos.

**Not proven yet:** a live Paystack key and real money, transfer, USSD and bank payments, Paystack's newer signing secret (`whsec_`), real Google sign-in, real emails, uploading a photo online, a database restore, the `www.` address, and a real phone. Until the ones a store uses have passed on its own online test copy, don't tell an owner it's ready for real money. Update this section when they pass.

## Start a store

1. Copy the folder into the business's own project folder, without `node_modules`, `.cloudflare` or `.env.local`.
2. Run `npm install`. npm may say that it blocked install scripts for `workerd` and `esbuild`. The store works without them.
3. Copy `.env.example` to `.env.local`. It holds practice values only.
4. Run `npm run db:local`, then `npm run db:sample` for practice products.
5. Run `npm run dev` and, in a second window, `npm run paystack`, which also pretends to be Google. Open http://localhost:5173. The owner's pages are at `/owner`. Practice emails, including password links, are printed in the first window.

If Windows PowerShell blocks `npm`, use `npm.cmd`.

**Adding many products at once:** write them in `products.sql`, set out like `sample-data.sql`, using only facts from the owner. Put photos in `product-photos/`, shrunk to 1200px or less and named by product number, such as `12.jpg`. Then run `npm run db:products` while `npm run dev` is on. It replaces **all** products, areas and orders on this computer, and never touches an online store.

## What to change for each business

| File | What goes there |
|---|---|
| `store.config.ts` | Name, contacts, city, where you deliver, hours, the line shown in Google results, WhatsApp or Paystack checkout, home page words and photos, reasons to buy, policies, owner's login details |
| `cloudflare.config.ts` | Only the three settings at the top: short store name, domain, sender email |
| `public/style.css` | Colours and font at the top, then layout if the design needs it |
| `public/icon.svg`, `public/icon.png` | The small icon in the browser tab, and the same one at 180 x 180 for phones |
| `public/images/` | Home page photos. See `design.md` for sizes |
| `public/fonts/` | The font files. If you change the font, change the preload line in `src/page.ts` too |
| `src/page.ts`, `src/shop.ts` | Wording and layout of the customer pages |

Mark anything temporary, such as the owner's personal email used for testing, with the words TEST ONLY in `store.config.ts`. `npm run deploy:live` refuses to run while those words are there.

The two settings files are separate because Cloudflare's local server refuses to share a file between them. Don't import one into the other.

The default look is a starting point. Read `design.md` and give each business its own look.

Don't rewrite `orders.ts`, `paystack.ts`, `payment.ts`, `checkout.ts`, `owner-login.ts`, `sign-in.ts`, `google.ts` or `account.ts` to suit a design. If a change there is truly needed, add a test for it.

Add products, photos, stock and delivery areas through the owner's pages. Never load `sample-data.sql` into an online store.

## How it behaves

- **Product delivery types:** standard, large (its own fee), pickup only, and quote only (customers ask on WhatsApp, with no online payment). A cart follows its strictest item.
- **Home page groups** come from the products themselves, each with a photo of its first product. A new group appears by itself.
- **Search engines** get `/robots.txt`, a `/sitemap.xml` that lists every product by itself, and each product's price and stock. Carts, orders, accounts and the owner's pages are marked to stay out. A Paystack store stays out of Google completely until its live key is in.
- **The `www.` address** sends people to the main one, once the domain is set.
- **Deleting a product** that is in past orders hides it instead, so the records stay.
- **Paying twice:** if a customer paid but lost network, pressing Pay again checks with Paystack first and shows the order as paid.
- **Empty stock** means made to order, so it never sells out.
- **Photos of one option**, such as a colour or size, are added on the owner's product page by choosing the option first. Customers see that photo when they pick the option, and in the cart. An option without its own photo shows the product's main photo. Suggest this for options that look different.
- **Photos** are shrunk to 1200px in the owner's browser and stored in the database, so file storage (R2) isn't needed. Check Cloudflare's current database size limit before a store passes about 1,000 photos.
- **Refunds** from the owner's page are full refunds. Part refunds are done in Paystack and noted by the owner.
- **To pause online payment,** set `checkout` to `"whatsapp"` and deploy. Customer accounts are hidden meanwhile, and private order links keep working.
- A "Practice store" banner shows until a live Paystack key is set, and search engines are told to stay away.

## Customer accounts

Customers can always buy without an account. Signed-in customers see their past orders, get checkout filled in from their last order, and can order again. There is no on/off setting: each way to sign in appears when its setup is complete, so a half-finished button never shows.

| Way | Needs | Cost |
|---|---|---|
| **Google** | A Google Cloud project in the business's name | Free |
| **Email and password** | A domain set up for email, `EMAIL_FROM`, and `emailCustomers: true` | Workers Paid, for customer emails and safe password checks |

**Google setup.** The owner does this while signed in to the business's Google account. Check [Google's guide](https://developers.google.com/identity/openid-connect/openid-connect) first, because the screens change.

1. Create a project at console.cloud.google.com and fill in the sign-in screen's details: store name, support email and privacy page link. Choose **External** users.
2. Create a client of type **Web application**. Add the redirect address `https://<store address>/account/google/return`. It must match exactly. Make separate clients for the test copy and the live store.
3. The owner sets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` with `cf workers secrets update`, not in chat.
4. Press **Publish app**. Until then only the test users they list can sign in. The store asks Google only for the customer's email. Google may check the business before showing its name and logo.

Google sign-in accepts Gmail and Google Workspace addresses. Other addresses can use email and password, or buy without an account.

**Good to know**

- Creating an account and resetting a password are the same step: an emailed link that works once, for an hour. Resetting signs out every other device.
- Limits: 3 links an hour for each person, 100 for the whole store, and 5 password tries a minute for each email.
- Orders placed without signing in aren't added to an account later.
- Deleting an account removes the sign-in details and keeps the store's order records. Say so in the privacy policy, and mention Google if it's used.
- A store made before accounts existed needs `cf d1 migrations apply <ID>` **before** the new version is deployed. Without it, checkout stops working.

## Put it online

Ask the owner first. Steps 1 to 4 worked for the first store's test copy on 16 December 2026, including the owner signing in and changing an order. The rest follow Cloudflare's documentation but haven't been run yet, so check each result.

**Test copy:**

1. `npm run deploy:staging -- --dry-run`, then the same without `--dry-run`. The first upload creates the database. On a new Cloudflare account it stops and asks for a free `workers.dev` name, which only works in the owner's own terminal: they choose a business name, not a personal one.
2. Find the database ID with `cf d1 list`, then run `cf d1 migrations apply <ID>`. The store shows an error page until this is done.
3. The owner sets `PAYSTACK_SECRET_KEY` (a test key) with `cf workers secrets update`. Paystack's webhook address is `https://<store address>/webhooks/paystack`. The owner saves it in Paystack under **Developers > API configuration**, in the test or live section that matches the key. If Paystack gives a webhook secret, the owner sets `PAYSTACK_WEBHOOK_SECRET` the same way.
4. The owner turns on Zero Trust in the Cloudflare dashboard. Cloudflare's [setup guide](https://developers.cloudflare.com/cloudflare-one/setup/) asks for payment details even on the Free plan, which isn't charged. Tell the owner this before they start, and never enter the card for them. They click **Access controls**, then **Enable Access**. They must not choose **Protect all Workers**, which locks customers out of the shop. Until this step is finished nobody can open the owner's pages, which is the safe way round. Then:
   - Check it's on with `cf zero-trust organization get`. The first part of `auth_domain` is the team name. Cloudflare may have picked it.
   - Emailed codes aren't on by default. Add them: `cf zero-trust identity-providers create --body '{"name":"Email code","type":"onetimepin","config":{}}'`
   - Allow only the owner: `cf zero-trust access policies create --body '{"name":"Store owner","decision":"allow","include":[{"email":{"email":"<OWNER EMAIL>"}}]}'`
   - Lock the owner's pages: `cf zero-trust access applications create --body '{"name":"Owner pages","type":"self_hosted","destinations":[{"type":"public","uri":"<STORE ADDRESS>/owner"}],"policies":[{"id":"<POLICY ID>","precedence":1}],"allowed_idps":["<LOGIN ID>"],"session_duration":"24h","app_launcher_visible":false}'`. `/owner` covers everything under it.
   - Put the team name in `accessTeam` and the application's `aud` in `accessAud`, then deploy again. Mark a test copy's `aud` with TEST ONLY, so the live store can't go out with only that one.
   - Check that `/owner` sends strangers to the login while `/`, `/cart` and `/webhooks/paystack` don't. The owner then signs in with their own code.
5. Deploy again, and check with `cf workers secrets list` that the keys are still there.
6. Copy the real products across with `npm run db:online -- <ID>`. It copies products, photos and delivery areas from this computer to an online store that has none yet, and refuses practice products. After that, make changes in the owner's pages.
7. Run `launch-checks.md`.

**Live store:** the same steps with `npm run deploy:live`. It stops if business details are missing or a test fails. Live has its own database, keys and Access setup.

## Check after any change

Run `npm test` and `npm run check`. Add a test for any change to money, stock, delivery or login.
