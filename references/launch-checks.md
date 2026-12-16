# Launch checks

Run these on the real test site, not by reading the code. Record each one as **Passed**, **Failed** or **Not run**, with what you saw. For a WhatsApp catalogue, skip the payment and stock sections.

Use Paystack's [test payment details](https://paystack.com/docs/payments/test-payments/) for payment checks.

## Payments: Must pass

- [ ] A successful payment creates one paid order with the right items, fee and total
- [ ] A declined payment leaves the order unpaid, and the customer can try again
- [ ] Closing the payment page leaves the order unpaid
- [ ] Payment is still recorded if the customer never returns to the site
- [ ] A customer who paid, lost network and presses Pay again sees a paid order, not an error
- [ ] The newer webhook signing secret is set for this copy, and a payment still works with it
- [ ] The same webhook sent twice changes the order and stock once
- [ ] A webhook with a wrong or missing signature is rejected
- [ ] A payment with the wrong amount or currency doesn't mark the order as paid
- [ ] Changing a price in the browser doesn't change what is charged
- [ ] A full refund and a failed refund both show the right status

## Stock and delivery: Must pass

- [ ] Two people buying the last item can't both get a normal paid order
- [ ] Sold-out items can't be bought
- [ ] Each delivery zone charges the fee the owner confirmed
- [ ] An area that isn't covered is stopped before payment
- [ ] Bulky and restricted items follow their own delivery rules

## Security: Must pass

- [ ] The orders and products pages, and the server addresses they use, can't be opened without signing in, on every web address the store has
- [ ] A customer can't see another person's order by changing the web address
- [ ] No secret keys appear in browser code, GitHub or logs
- [ ] Forms reject bad input on the server, not only in the browser
- [ ] Login and checkout limit repeated attempts
- [ ] The owner has two-factor authentication on Cloudflare, Paystack, GitHub, email and the domain account

## Customer sign-in: Must pass if it's turned on

- [ ] Someone can buy without an account
- [ ] Google sign-in works for a person who isn't a listed test user
- [ ] The account email arrives, and not in spam, on Gmail and one other service
- [ ] A password link works once, and an old one is refused
- [ ] One customer can't see another's orders or saved details
- [ ] The privacy policy covers accounts

## Content: Must pass

- [ ] Nothing in `store-profile.md` is still under **To confirm**
- [ ] The owner has checked every price, specification and delivery fee
- [ ] Contact, delivery, returns and privacy pages are complete
- [ ] No sample products, invented reviews or placeholder text remain
- [ ] Any certificates or approvals shown have proof

## Being found on Google

- [ ] `/robots.txt` and `/sitemap.xml` open on the live address, and the sitemap lists every product
- [ ] The live home page no longer has a `noindex` mark (a practice store has one on purpose)
- [ ] The `www.` address goes to the main one
- [ ] Google's [Rich Results Test](https://search.google.com/test/rich-results) reads the price on a live product page
- [ ] The owner has added the store to [Google Search Console](https://search.google.com/search-console) and sent it the sitemap address
- [ ] The owner has a free [Google Business Profile](https://business.google.com) with the same name, address and phone number, if customers can visit

## Recovery: Must pass

- [ ] A practice restore of the database has worked on a test copy
- [ ] The owner can export orders, and a spending alert is set up in Cloudflare
- [ ] The previous version of the site can be put back
- [ ] The owner gets an alert for each new order, and problems are logged somewhere you can check

## Experience

- [ ] A full order works on a real Android phone using mobile data
- [ ] Pages look right at 360px and 1280px wide
- [ ] The WhatsApp button opens the correct number
- [ ] Links shared on WhatsApp show a proper title and picture
- [ ] Someone who hasn't seen the store can place a test order without help

## Going live

Ask the owner for a clear yes, listing what will change and what it costs. Then:

1. Follow "Put it online" in `template.md`, on the hosting plan you agreed.
2. Connect the domain and check that the secure address (`https`) works.
3. Have the owner add the live Paystack keys and live webhook address. Remove all test orders.
4. Ask the owner to buy one low-cost item with their own card, then refund it from the store.
5. Check that the payment, stock, email and refund all match in the store and in Paystack.
6. Watch the first real orders closely, and check for paid orders that need attention every day in the first week.

If a payment problem appears after launch, pause checkout and switch to WhatsApp orders until it's fixed. Don't keep taking money while you investigate.
