# Payments and orders

Paystack facts here were checked against its documentation on 16 December 2026. Check the linked pages again before building, because payment rules change.

## Payment choices

| Method | Use it when | Watch for |
|---|---|---|
| **Paystack checkout** | Default for a full store | The business must finish Paystack's verification before taking real money. See "Which Paystack account" below |
| **Order on WhatsApp** | Catalogue stores, quotes | The owner confirms price and payment by hand |
| **Direct bank transfer** | The owner insists on it | Confirm only when the money shows in the bank account. Screenshots and SMS alerts can be faked |
| **Pay on delivery** | Trusted areas, low-value goods | Refused deliveries cost money. Suggest limiting it by area and order value |

Paystack's fees are on its [pricing page](https://paystack.com/pricing). Read them there when working out costs. Adding fees on top of prices is the owner's decision, and customers must see it before they pay.

## Which Paystack account

| | Starter | Registered |
|---|---|---|
| For | A business not yet registered with CAC | A business registered with CAC |
| Needs | The owner's ID, BVN and personal bank account, all in the same name | CAC papers, proof of address and a bank account in the business's name |
| Limit | ₦8 million in total, then it must upgrade | None |

Check the current [account types](https://support.paystack.com/en/articles/2128898), [requirements](https://support.paystack.com/en/articles/2123970) and [fees](https://support.paystack.com/en/articles/2130306). On 16 December 2026 a local card payment cost 1.5% plus ₦100, capped at ₦2,000, with the ₦100 dropped under ₦2,500.

- The name on the account appears to customers when they pay, so it should match the store.
- Keep Paystack's setting that passes fees to customers **off**. The store expects the exact total, and marks any other amount as needing attention.
- If the products are close to something on Paystack's refused list, ask Paystack support in writing before building around it.

Flutterwave can be added later for other African countries. Don't add a second provider in version 1 without a real need, because every provider doubles the payment testing.

## How a paid order works

1. The browser sends only product IDs, quantities, the delivery area and customer details.
2. The **server** looks up prices, stock and the delivery fee, and works out the total. Never accept a price or total from the browser, because a customer can change it.
3. The server saves the order as `awaiting_payment`, with its own unique reference and a copy of the names, prices and fee used.
4. The server [starts the Paystack payment](https://paystack.com/docs/payments/accept-payments/) using that reference, then sends the customer to pay.
5. Paystack confirms payment through a webhook, a message it sends straight to the server.
6. The server checks the message, marks the order `paid` once, and reduces stock.

Store money as whole kobo (₦5,000 is `500000`). Decimals cause rounding errors, and Paystack expects kobo.

Paystack requires an email address. Ask for it at checkout and explain it's for the receipt. Don't make one up for the customer.

## Confirming payment safely

The return page is not proof of payment. Someone can open it without paying, and a real customer's phone can lose network before reaching it. Use the [webhook](https://paystack.com/docs/payments/webhooks/) as the main confirmation, and [verify the payment](https://paystack.com/docs/payments/verify-payments/) from the server when the customer returns.

Before marking an order as paid, check that:

- the webhook signature is valid
- `data.status` is `success` (the outer `status` only says the request worked)
- the reference belongs to an order in this store
- the amount and currency match the saved order exactly

**Signature:** Paystack now sends a `Paystack-Signature` header, signed with a webhook secret that starts with `whsec_`. Older accounts may only send `x-paystack-signature`, signed with the secret key. The template accepts both. The older one worked in the first store's test, but Paystack is phasing it out, so before launch have the owner create a webhook signing secret under **Developers > API configuration** and store it as `PAYSTACK_WEBHOOK_SECRET`. Test and live each have their own. Follow the current steps on the webhook page. Either way, check the signature against the raw request body before reading it as JSON, and compare in constant time.

**Repeats:** Paystack resends a webhook until it gets a `200` reply, for up to 72 hours in live mode. The same payment will sometimes arrive twice, or at the same moment as the customer's return. Handling it twice must not reduce stock or send emails twice. Save the result, then reply `200` quickly, and do slow work such as emails afterwards.

**Missed messages:** give the owner a "check payment" button on unpaid orders that asks Paystack for the true status.

## Stock

Reduce stock in the same database step that marks the order as paid, and only if enough is left. If two people buy the last item, the second order becomes `paid_needs_attention` so the owner can restock or refund. Never hide it or let stock go below zero.

## Order statuses

`awaiting_payment` → `paid` → `preparing` → `out_for_delivery` or `ready_for_pickup` → `completed`

Others: `paid_needs_attention`, `cancelled`, `refund_pending`, `refunded`.

If a payment arrives for a cancelled order, mark it `paid_needs_attention`. The customer's money has been taken, so someone must act.

## Refunds

- Only the signed-in owner can start one, after confirming the order and amount.
- Send your own unique reference with each [refund request](https://paystack.com/docs/payments/refunds/), so a retry can't refund twice.
- A refund isn't instant and can fail. Show `refund_pending` until Paystack confirms it. In test mode this took 12 to 23 minutes, so don't treat a wait as a fault.
- `needs-attention` means Paystack needs the customer's bank details. Tell the owner to complete it in their Paystack dashboard.

## Keys

- Use test keys until the owner approves launch. Test and live have separate keys and webhook settings.
- The secret key and webhook secret stay on the server as Cloudflare secrets. They never go in browser code, GitHub, logs or chat.
- Don't store card details. Paystack's checkout collects them, so the store never needs to see them.
