# Capture sheet redesign (2026-12-29)

Owner request, with a screenshot from the iPhone: "redesign the quick entry panel" (the sheet behind the + button). Decision D-295. No migration, no new dependency, no action removed.

| Before | Now |
|---|---|
| Five headed sections filling the screen, three rows with empty slots | Two headings, every row fills its columns |
| Expense the same size as Baki | Expense and Income are the two large tiles |
| Saved entries in narrower tiles with their own left edge | One row of pills, on the same left edge |
| Voice a full tile that says "Coming soon" | A quiet last row |
| "Continue where you left off" at the bottom, pushing the tiles up when it loaded | Above the tiles, so they stay where they are |

The second line under Shopping, Paid a bill, Pocket check and Baki is no longer drawn. Screen readers still say it.

**Status: built, with unit tests. Looked at in a browser preview with made-up entries, in light and dark, English and Bangla. Not run on a phone or an emulator.**

## To check on the phone

1. Open + from any tab: the tiles do not jump while the saved entries load.
2. Every action opens what it opened before, and a saved entry opens the keypad with its amount.
3. With the largest text size, the sheet still fits and no label is cut.
4. `npm run e2e:smoke`, `npm run e2e:quick-add` and `npm run e2e:shopping`.
