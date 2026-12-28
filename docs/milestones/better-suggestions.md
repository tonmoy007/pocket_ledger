# Better suggestions, other names and ways to items (2026-12-28)

Owner requests: "Improve the suggestions for all entry points Items, Paid to, Paid for and other relevant fields, improve items predictions also, and category predictions on items from previous category", "How can I add or update the Also field for items?" and "Only way to navigate to items is Shopping List". Decisions D-274 to D-279. No migration.

**Status: built, with unit and integration tests. New entry, the item sheet, the item page with its names sheet, the items of an entry, Plan and Categories > Groups were looked at in a browser preview: the app's own screens on a real SQLite database with made-up entries. The other places were not looked at. Nothing was run on a phone or an emulator.** How much better the ranking is on real entries has not been measured.

## What it does

- "Paid to" and "What was it for?" offer earlier texts, also in edit, receipt review, bills, quick add, the weekly rule, finishing a shopping trip and Baki.
- The wallet starts at the one usually used for that payee.
- Items: any name of an item finds it; what is usually bought together moves up, what was just bought moves down.
- An item's category follows earlier choices for it, for its other names, and for items with similar names.
- The "Also" line on an item's page opens a sheet to add, correct or remove names.
- Items open from Plan, Settings, Categories > Groups, a receipt's lines and an entry's items.

## Fixed on the way

The learned category model was sure about names it knew nothing of: with a few corrections, "umbrella" and "headphones" went to Personal care as certain. It now says nothing, and the entry's own category is used.

## To check on the phone

1. Install over the app: every entry is still there.
2. New entry: tap "Paid to". Earlier shops show under it. One tap on a shop fills the field while the keyboard is open.
3. After the shop is filled, "What was it for?" offers what was written there before, and the wallet is the usual one.
4. Add an item, then a second: what is usually bought with it comes early.
5. Item page > "Also": add a name, then type that name in a new entry. The item is offered. The keyboard must not cover "Add name".
6. Open an item from Plan, Settings, a receipt and an entry.
