# Naija Store Builder

**Shop don open.** A free skill for [Claude Code](https://claude.com/claude-code) that builds an online store for a Nigerian business.

You tell Claude what you sell. It asks a few short questions, recommends the rest, and builds the store with you, step by step. You don't need to be a developer, and there's no WordPress.

## What you get

- Product pages with search, groups, prices in naira, and photos for each size or colour
- A cart and Paystack checkout, or orders sent straight to your WhatsApp
- Delivery fees for each area, shown before the customer pays, plus pickup
- Your own private pages for orders, refunds, products, photos and delivery fees
- Buying without an account, with Google or email sign-in for customers who want it
- Guides for delivery, payments, design, Nigerian business rules and launch checks

It's for businesses that sell physical products and deliver within Nigeria. It doesn't cover bookings, digital products, marketplaces with many sellers, or selling to other countries.

## Read this before you take real money

This is a first version. It was checked on 16 December 2026 with Paystack in **test mode**, with 48 automatic tests and one real store's online test copy.

**Not tested yet:** real payments, bank transfer and USSD, real Google sign-in, real emails, and restoring a lost database. The [launch checks](references/launch-checks.md) cover these, and the skill tells Claude not to launch a store until the important ones pass on your own test copy. The full list is in [the template guide](references/template.md).

The guide to Nigerian rules is a starting point, not legal advice.

## Install it

You need [Claude Code](https://claude.com/claude-code), [Git](https://git-scm.com/downloads) and [Node.js](https://nodejs.org) 24 (24.22 or newer).

On Windows, in PowerShell:

```powershell
git clone https://github.com/BossVikk77/naija-store-builder.git "$HOME\.claude\skills\naija-store-builder"
```

On Mac or Linux:

```bash
git clone https://github.com/BossVikk77/naija-store-builder.git ~/.claude/skills/naija-store-builder
```

Then open an empty folder for your business in Claude Code, start a new session, and say something like:

> Build an online store for my fabric business in Aba.

## What it costs

The skill is free. These are paid to other companies, so check their current prices:

| | When | Roughly |
|---|---|---|
| Claude | While you build | Your Claude plan |
| [Cloudflare](https://developers.cloudflare.com/workers/platform/pricing/), which runs the store | Free while you build. Paid is recommended for a store that takes payments | From $5 a month |
| Web address, such as mystore.com | At launch | A yearly fee |
| [Paystack](https://paystack.com/pricing) | Only when a customer pays | A small cut of each sale |

The Cloudflare and Paystack accounts are yours. You enter your own passwords and keys, and Claude asks before it puts anything online or spends money.

## Something not working?

Open an [issue](https://github.com/BossVikk77/naija-store-builder/issues) and say what you did and what happened. Issues are public, so never paste keys, passwords or customer details.

## Licence

[MIT](LICENSE). Use it, change it and share it for free, but keep the licence notice. The Plus Jakarta Sans font in the template has [its own licence](assets/store-template/public/fonts/OFL.txt).
