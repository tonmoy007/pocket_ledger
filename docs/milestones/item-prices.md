# Item prices, step 1: right prices and the item's page (2026-12-29)

Owner request: "How we can show the market trend in item section if it has different buying price in different time and different shop and how it can show me where i bought any item cheap and shop review to remind me about item". The owner chose to build all three steps, one pull request each. This is the first. Decisions D-300 to D-304, migration 018.

**Status: built, with unit and integration tests. The item page, its prices, the odd price and Finish shopping were looked at in a browser preview: the app's own screens on a real SQLite database with made-up purchases. The discount on a receipt line was not looked at. Nothing was run on a phone or an emulator, and no real receipt was scanned with it.**

"Market trend" means the user's own purchases: the app is offline and has no outside prices.

![Prices in English and in Bangla on dark, the item page, and Finish shopping](./item-prices-screens.png)

## What it does

- **Prices of an item:** what was paid last and how that compares with the usual price, a line over time, and the shops by their latest price with "Cheapest now". A tap on a shop marks its prices; a tap on a point names its day and shop.
- **Very different prices are set aside,** with "Same kind" and "Make its own item".
- **The printed name** shows under each purchase.
- **Finish shopping** can take what each item cost.
- **Receipts:** a discount printed on a line comes off the item's price, and "12's" is read as 12 pieces.

## Limits

- Receipts saved before keep their prices: discounts on lines and "12's" are read on new scans only.
- Jumbo eggs at ৳19 against ৳11 are not set aside, because that is less than twice. "Merge" and "Make its own item" remain the user's call.
- One shop under two names is still two shops. That is step 2, with the notes.

## To check on the phone

1. Install over the app: every entry and item is still there.
2. Item page > the price card: the last price and the shops match the receipts.
3. Scan a receipt with a discount on a line: the line says how much is off, and the total is unchanged.
4. Finish shopping > Add item prices: the keyboard must not cover the fields; the sheet scrolls.
5. Largest text size: shop names and prices do not overlap.
6. `npm run e2e:shopping`.
