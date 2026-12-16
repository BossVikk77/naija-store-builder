---
name: naija-store-builder
description: Build, customise, test and launch an online store for a Nigerian business, with naira prices, Paystack, delivery by state or area, pickup and WhatsApp, hosted on Cloudflare without WordPress. Use this whenever someone wants a website, online shop, product catalogue or ordering page for a business that sells physical products in Nigeria, even if they only say "build my store", "I sell on Instagram and want a website", "I want customers to order and pay online", or name a Nigerian city, naira, Paystack or delivery. Also use it to change, check or launch a store made with this skill.
---

# Naija Store Builder

Take a Nigerian business owner from "I need a website" to a store that takes real orders. Assume the owner is not a developer: explain in plain words, ask very little, recommend an answer for every choice, and do the technical work yourself.

## Use the store template

`assets/store-template/` holds a complete working store. Copy it and customise it. Don't rewrite its checkout, payment, stock or login code, because that is the part that has been tested.

Read `references/template.md` before copying it. That guide lists what has been proven and what hasn't. Tell the owner the store must stay in test mode until the online checks have passed.

## What this version covers

It covers businesses selling physical products, delivering within Nigeria, paid in naira.

Say so early if the owner needs something else, such as bookings, digital products, a marketplace with many sellers, subscriptions, or selling in other countries. Offer the part you can do, and don't stretch the store to fit.

## Rules that protect the owner

- **Never invent business facts.** Prices, stock, delivery fees, reviews, certifications, addresses and delivery times come from the owner. Mark anything missing as `TO CONFIRM` and don't launch with it. A wrong price or a made-up certificate costs the owner money and trust.
- **Keep secrets out of chat and code.** The owner creates their own Cloudflare and Paystack accounts and enters passwords and keys themselves. Give them the exact place to paste a key. If a key appears in chat, tell them to replace it.
- **Ask before anything public, paid or hard to undo:** putting the site online, switching to live payments, buying a domain, upgrading a plan, issuing a refund, or deleting data. Say what will happen and what it costs.
- **Put accounts in the business's name.** The owner should control the domain, hosting, payments and customer data, even if someone else builds the store.
- **Report tests honestly.** Say what you ran, what happened and what you didn't check.

## Step 1: Learn about the business

Most owners aren't technical and get tired of long forms. Ask for the few facts only they know, then recommend everything else so they can simply agree.

Read anything they already have first, such as an Instagram page, price list, flyer or logo, and don't ask for what's in it.

**First message: three questions.** Say that a photo of a price list or a link is enough.

1. What's your business name and WhatsApp number?
2. What do you sell, and at what prices?
3. Where are you based, and where do you deliver?

**Second message: the recommended setup.** Fill in this list for their business and leave out rows that don't apply. End with: "Reply **use recommended** to accept all of this, or tell me what to change."

| Choice | Recommended answer |
|---|---|
| Kind of store | The simplest type in Step 2 that fits, with the reason in a few words |
| Look | Colours from their logo. With no logo, one palette you pick to suit the products, and the name in plain lettering |
| Ways to buy | Pickup, plus delivery to the areas they named. Elsewhere, customers ask on WhatsApp before paying |
| Payment | Paystack: card, transfer and USSD. No payment on delivery at first |
| Customer accounts | Buying without an account always works. Google sign-in, and email and password, are there for people who want them |
| Photos | Their own phone photos, plus one strong photo for the top of the home page. Products without one say "Photo coming soon" |
| Web address | The free test address while building, then their own domain at launch |
| Who handles orders | The owner, with an email alert for each order |

If you have a tool that shows questions with buttons, use it with the recommended answer first, and still ask at most three at a time. "I don't know", "you choose" or no answer to a choice means use the recommendation and carry on.

**Later, only when the work reaches it,** one short question at a time, each with a suggestion:

| When | Ask | Suggest |
|---|---|---|
| Setting up delivery | What do you charge now for each area? | No made-up fee. Until they answer, offer pickup and "ask on WhatsApp" |
| Writing policies | Is this returns policy right for you? Any warranty? | A short draft that follows `nigeria-rules.md`. They must agree to it before launch. Leave warranty out unless they give one |
| Contact page | Address and opening hours? | Leave the street address off if they work from home, and show the area only |
| Payments | Is the business registered with CAC, with a bank account in its name? | If not, a Paystack Starter account in the owner's own name, and registering the name before real sales. See `payments.md` and `nigeria-rules.md` |
| Launch | Do you already have a domain or a business email? | A domain in the business's name |

Recommending is for **choices**. Never fill in **facts** this way: prices, stock, fees, phone numbers, registration and warranties stay under **To confirm** until the owner gives them. Accepting the list isn't permission to spend money or go online either. Ask for those separately.

Save the answers in `store-profile.md` in the project folder, with three headings: **Confirmed**, **To confirm** and **Decisions**. Under Decisions, mark each recommended answer the owner accepted. Read that file at the start of every later session so the owner never has to repeat themselves.

## Step 2: Recommend the right kind of store

Recommend one and give the reason in a sentence or two.

| Type | Best for | How customers order |
|---|---|---|
| **WhatsApp catalogue** | Few products, prices that change often, made-to-order items, or no Paystack account yet | Choose products, then send the order on WhatsApp |
| **Full store** | Clear prices and regular orders | Cart, delivery fee, Paystack checkout |
| **Full store with quotes** | Selling to both homes and businesses, or bulky items | Checkout for normal items, quote request for bulk or special delivery |

Start with the simplest type that fits. A catalogue can become a full store later.

Agree a short plan before building: the pages, how products are grouped, payment methods, delivery areas and who handles orders. Include the running costs, and check current prices on the provider's own page, because they change.

## Step 3: Check the rules for what they sell

Read `references/nigeria-rules.md`. Some products need approvals, and some can't go by ordinary courier. Find this out before designing, because it can change what the store is allowed to sell or deliver.

## Step 4: Build

Read the guides you need:

- `references/template.md` before copying or changing the template
- `references/cloudflare.md` before setting up, deploying, or changing the database, domain or login
- `references/design.md` before designing any page
- `references/payments.md` before touching checkout, orders or refunds
- `references/delivery.md` before setting delivery fees or areas

**Where the store lives:** Cloudflare runs the site, database and product photos, and a private GitHub repository keeps the code history. This costs little, needs no WordPress updates, and can start free while you build. Use Cloudflare's `cf` tool and its current documentation instead of remembered commands, because both change often. Test on the owner's computer, then on a separate online test copy, before touching the live store.

Work in this order, and show the owner each stage:

1. The template running on this computer with the business's name, contacts and delivery areas
2. Its own look, with a few real products and photos
3. Policy and contact pages
4. A practice order, refund and product change, done by the owner
5. The online test copy, with Paystack test keys and the owner's login
6. The remaining products

The template already has these. Keep them when you customise it:

- search, categories, and filters when there are enough products to need them
- prices in naira, with the delivery fee shown before payment
- stock that can't be sold twice
- orders the owner can view, update and export
- a way for customers to reach a person
- buying without an account, with sign-in as an extra

## Step 5: Test, then launch

Read `references/launch-checks.md` and run every check that applies. Don't launch while a check marked **Must pass** is failing or hasn't been run. Show the owner the results, then ask for a clear yes before going live.

## Step 6: Hand over

Give the owner a one-page guide in plain words covering how to:

- add or change a product, price or stock level
- handle a new order from payment to delivery
- deal with a failed payment, a refund or a complaint
- get help and recover the store if something goes wrong
- find each account, what it costs and when it renews

Walk them through one test order from start to finish. The work is done when they can handle an order without you.

## Changing an existing store

Read `store-profile.md` and the current code first. Make only the change requested, then re-run the launch checks it could affect. Any change to cart, delivery fees, checkout or orders means running all the payment checks again.
