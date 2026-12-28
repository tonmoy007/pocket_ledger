# Category and item trends in "Where your money went" (2026-12-29)

Owner request: "add a tab view in where your money went one tab shows the category trend and other shows the items trend". The owner chose to build it on Home and Reports. Decisions D-290 and D-291. No migration, no new dependency. No existing total changed.

**Status: built, with unit and integration tests. Looked at in a browser preview: the app's own screens on a real SQLite database with made-up entries, in light and dark, English and Bangla, at 360 wide, and with large text. Nothing was run on a phone or an emulator.**

| Where | What |
|---|---|
| `src/domain/report/spend-trend.ts` | The periods, sums and the rule for the change of a row |
| `src/domain/shopping/item-trend.ts` | Lines of receipts and typed lists into rows |
| `src/services/spend-trends.ts`, `item-trend-service.ts` | One query per period for categories; items load when their tab opens. Both are cached with the other derived figures |
| `src/features/trends/` | The tabs, the row and the item list, shared by Home and Reports |

Tests check that the categories add up to the total of every period, that a shared receipt counts once. The category queries stay inside the 50 ms budget on 20,000 entries. The generated ledger holds no receipt lines; timed apart, 1,000 receipts of 20 lines in six months took about 190 ms in Node the first time, then the result is cached.

Left out: a full page per trend, a list of things no longer bought, notifications.

## To check on the phone

1. Home, Month: the Categories and Items tabs switch; the figures match the ones in Reports.
2. Hide amounts on Home: the amounts of both tabs and the differences in taka are hidden.
3. Items: tap an unmatched name, choose its item, go back. The row now has the item's name.
4. "All items in Reports" opens Reports on the Items tab of the same period.
5. Largest text size of the phone: names and amounts do not overlap (the bars step aside).
6. `npm run e2e:reports` and `npm run e2e:home`.
