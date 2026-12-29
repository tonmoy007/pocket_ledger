# Item prices, step 3: the question after shopping, and what went up or down (2026-12-29)

The last of the three steps in [item-prices.md](./item-prices.md), after [shop-notes.md](./shop-notes.md). Decisions D-311 and D-312, migration 020.

**Status: built, with unit and integration tests. The card on the list, the price list and All items were looked at in a browser preview with made-up purchases. The card on Home was not looked at. Nothing was run on a phone or an emulator, and there is no Maestro step for it yet.**

![The question after shopping, the price list, and both in Bangla on dark](./shop-questions-screens.png)

## What it does

- **"How were these?"** After a receipt is saved or shopping is finished with a shop, a card on Home and on the list asks about up to three items: Good, OK or Avoid. Avoid takes a reason. The answer is the same note as in step 2. Skip is one tap, and no item is asked about twice at one shop.
- **Item prices** (All items > "What went up or down"): the last price of every item, with Went up and Went down against the usual price.

## Limits

- No question without a shop's name, or for shopping more than three days ago.
- Up and down need three prices and a purchase in the last 60 days.

## To check on the phone

1. Install over the app: every entry and item is still there.
2. Save a receipt from today with known items: Undo is still in reach, and the card is on Home.
3. Choose Avoid: the keyboard must not cover the reason or Save.
4. Skip: the card does not come back for the same items.
5. All items > "What went up or down": a tap opens the item's prices.
