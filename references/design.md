# Design

Most customers will arrive on a phone, often from WhatsApp or Instagram, and may be on slow or costly data. Design for that person first: they want to find the item, trust the seller and pay.

## Use the design skills that are installed

Check your list of available skills and use these when they're there. When they aren't, this guide is enough by itself, so don't make the owner install anything.

| Skill | Use it for |
|---|---|
| `frontend-design` | Choosing the look before you build |
| `ui-ux-pro-max` | Looking up colours, font pairings and usability rules. Treat its picks as ideas, because they can be generic |
| `impeccable` | Reviewing and polishing the finished pages |

Use one for each job, not all three on the same question. They don't know Nigerian shoppers or this template, so this guide wins when they disagree: keep the fast loading, the ₦ sign, WhatsApp, plain CSS and real product photos. Don't add React, Tailwind or animation libraries, and don't use any part of a skill that needs a paid account unless the owner agrees.

## Give each business its own look

Look at the owner's logo, packaging, shop and products before choosing anything. Pick one clear idea that comes from the business. A gas equipment shop might borrow from gauges and workshop labels, and a fabric seller from the patterns they sell.

Choose and record in `store-profile.md`:

- one main colour, one accent, and neutral colours with readable contrast
- one or two fonts that display ₦ properly
- one memorable feature, used with restraint

Avoid looks that could belong to anyone: purple gradients, huge vague slogans, identical rounded cards, stock photos of smiling offices, and green and white only because the business is Nigerian.

## Page order

**Home:** what is sold and where it's delivered, search, main categories, popular products, reasons to trust the seller, contact.

The template's home page follows this order. The first owner rejected a plain design without real photos and loved one led by a strong photo, so look for that photo early. On a phone, the shop button must be visible without scrolling.

**Product:** photos, name, price, stock, options, add to cart, delivery information, then details. For technical products, put the specifications in a table and explain what fits what. Keep the add to cart button easy to reach.

**Checkout:** one page, few fields, no forced account. Show the items, delivery fee and total beside the pay button.

## Words

- Write the way the owner speaks to customers: clear, warm and direct.
- Say what a button does: "Pay ₦18,500", not "Submit".
- Error messages say what to do next: "Enter an 11-digit phone number, like 0803 123 4567".
- Never invent reviews, customer numbers, awards, discounts, countdowns or "only 2 left" messages.

## Photos

Use real photos of the actual products. Help the owner take them: daylight, a plain background, the same angle each time, plus one close-up of any label or connection.

**Home page photos** go in `public/images` and are named in `store.config.ts`. The page also works without them.

| Setting | Size | Notes |
|---|---|---|
| `hero` | 1500 x 1400, `.webp`, under 100 KB | The subject sits in the middle or right, because the words go on the left. A dark background blends best |
| `heroSmall` | 860 x 1200, `.webp`, under 50 KB | The same photo for phones. The words go below it |
| `share` | 1200 x 630, `.jpg`, under 300 KB | Shown when the store's link is shared on WhatsApp |

If the owner has no photos yet, free stock photos can stand in on the test copy. Check that the licence allows business use, write each source in a `SOURCES.md` file, and replace product photos with real ones before launch.

AI images can be used for backgrounds or decoration. Don't use them to show a product, because customers would be buying something they haven't really seen. If a photo is missing, use a plain placeholder and add it to the **To confirm** list.

## Fast and easy to use

- Aim for under 1 MB on the first load of the home page, and no autoplaying video.
- Resize and compress photos, and load the ones further down only when needed.
- Text at least 16px, and buttons at least 44px tall.
- Everything works with a keyboard and has proper labels for screen readers.
- Don't rely on colour alone to show stock or errors.
- Respect the phone's "reduce motion" setting.
- Keep the cart if the page reloads or the network drops.

## Check your work

Look at screenshots at 360px and 1280px wide, with real product names, a very long name, a missing photo and a sold-out item. Fix what looks wrong before showing the owner.
