# Items on entries typed by hand (2026-12-28)

Owner request: "I want to add item lists and categories for manual entry also similar to invoice entry and suggestions from previous items". Decisions D-271 to D-273, migration 017 (schema 17).

**Status: built, with unit and integration tests. The card and the item sheet were looked at in a browser preview with stand-in data (English, Bangla, light, dark). Nothing was run on a phone or an emulator, and the new Maestro flow has not been run.**

## What it does

- New entry and edit, for expenses: "Add items" opens a sheet with name, quantity, amount paid and category. "Add another" keeps the sheet open.
- The amount follows the items until another is typed. Then the card shows the difference and offers "Make the amount X".
- Each item counts under its own category in every figure about categories; the entry stays one entry.
- Suggestions: items bought before, from receipts and typed lists, with the last price; this shop's first.
- The entry's screen shows the items as it does for a receipt, with "typed" said plainly. Attaching a receipt replaces them, with undo.

## Existing data

Migration 017 adds one column with the value 0. `tests/integration/migration-017.test.ts` upgrades a version 16 ledger and compares every row. A backup from an older version restores; a backup made after this needs this version or later.

## To check on the phone

1. Install over the app: every entry and receipt is still there.
2. Add an expense with three items in two categories. The keyboard must not cover Done, also after "Add another".
3. Reports by category shows the item amounts; the total has the entry once.
4. Edit an item, then Undo.
5. A second entry at the same shop offers the items with their prices.
6. Attach a receipt to an entry with typed items, then Undo.
