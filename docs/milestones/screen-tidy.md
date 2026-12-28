# Tidier Transactions, Plan and Home (2026-12-29)

Owner requests, each with a screenshot from the iPhone: hide filter rows 2 and 3 behind a button, "beautify this screen and fix the alignment" (Plan), "I want these cards to be more compact" (Home) and "beautify this card Icon and grids if or other suggestions" (the totals card). Decisions D-280 to D-283. No migration, no new dependency.

**Status: built, with unit tests. Looked at in a browser preview: the app's own screens on a real SQLite database with made-up entries, in light and dark, English and Bangla, at 360, 411 and 430 wide. Nothing was run on a phone or an emulator.**

## Also fixed

- Amounts in Up next did not line up on the iPhone. Paper sets every text to left, and iOS took that from the currency symbol. The preview cannot show this fault, so the fix needs a look on the iPhone.
- "1 items" is "1 item", and "in 1 weeks" is "in 1 week".
- The occasion and lent-money cards showed Latin digits in Bangla.

## To check on the phone

1. Transactions: one row of filters. The button opens the rest. Choose a category, fold them: the category stays in view.
2. Home, Up next: the amounts end on one line at the right.
3. Plan: the gap between the tiles is in one place. Answer "Still using these?" for one bill: the next one moves up.
4. `npm run e2e:filters` and `npm run e2e:list`.
