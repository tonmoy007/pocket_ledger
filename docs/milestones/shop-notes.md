# Item prices, step 2: shops with notes and reminders (2026-12-29)

The second of the three steps in [item-prices.md](./item-prices.md). Decisions D-305 to D-308, migration 019.

**Status: built, with unit and integration tests. The shop page, the list with a chosen shop, the item's prices and the note sheet were looked at in a browser preview with made-up purchases. Nothing was run on a phone or an emulator, and there is no Maestro step for it yet.**

![The list at a shop, a shop's page, and a note on an item's prices](./shop-notes-screens.png)

## What it does

- **Notes:** on an item's prices, each shop has "Add a note": Good, OK or Avoid, and a short line.
- **Reminders:** choose where you are shopping on the list. Each item then shows your note and "Cheapest here", or how much less it is at another shop.
- **A shop's page:** what is cheapest there, what is better elsewhere, the rest you bought there, and a note about the shop.
- **Same shop, another name:** joins two names of one shop. Undo, or "Take apart" later.

## Limits

- Only shops of purchases that are matched to an item appear.
- The chosen shop is forgotten when the app closes.
- Prices compare only within the last 60 days, as in step 1.

## To check on the phone

1. Install over the app: every entry and item is still there.
2. Item prices > "Add a note": the keyboard must not cover the field or Save.
3. The list: choose a shop, and the notes and prices show under the items. Finish shopping has that shop filled in.
4. A shop's page > "Same shop, another name", then Undo.
5. Largest text size and Bangla: long shop names do not push the buttons out.
