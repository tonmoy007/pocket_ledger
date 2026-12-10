# M1 session 2 — close M1 (2026-12-10)

Session 2 of the batched order (D-62): weekly and monthly reports, `derived_cache` with the 20,000-entry check, and the M1 leftovers (custom date range, filter by source, tap a category to open the filtered list, receipt photos on the detail screen). Decisions D-75 to D-78 in [`plan.md`](../plan.md).

**Status: built and tested off-device. Not yet run on an emulator or a phone.** M1 is not accepted until the flows below have run and the screens have been looked at in both languages.

## What was built

| Area | What | Where |
|---|---|---|
| Reports screen | The Reports tab, which was a placeholder. Week / Month / Year switch; arrows to step back (and forward up to the current period) with a "This month" chip to return. A summary card: spent (large), received, net, spent per day, a verdict ("12% less than before") and a sentence that says what is compared with what. A bar per day (week, month) or per month (year), switchable between spent and received; tap a bar for its figures and "See entries". The trend of the last 8 weeks, 6 months or 4 years, spent and received side by side; tap a period to open it. Every category of the period, by expense or income, with amount, share and a bar; tap one to open its entries. The three largest expenses. "Export CSV" of the period's entries, after the unencrypted-file warning | `src/features/reports/`, `app/(tabs)/reports.tsx` |
| Report rules | Ranges, stepping, comparison (running period against the same days of the previous one, finished period against the whole previous one; leap years cut), buckets with zero days kept, trend, the daily average in whole poisha with integer arithmetic only | `src/domain/report/report.ts` |
| Report queries | Totals per category for either type, per day, per month, the largest entries, "has any entry" | `src/db/repositories/transaction-repository.ts` |
| `derived_cache` (D-53, D-75) | Migration 006; a figure is valid for one `ledger_version` and one local day; not stored when the ledger changed while it was computed; an unreadable or missing cache falls back to computing. Home and the reports use it | `src/db/migrations/006-derived-cache.ts`, `src/db/repositories/derived-cache-repository.ts`, `src/services/derived-cache.ts` |
| Query plans (D-76) | A covering totals index replaces the date index; a live-rows index in list order; the `deleted_at` index is dropped because SQLite without statistics chose it and read every row through it | Migration 006 |
| 20,000-entry check | Generates 20,000 entries over two years (2% deleted), records every query Home, the three reports and the list run, and checks (1) no plan reads `transactions` row by row, (2) each query's p95 is under 50 ms, (3) Home and the month report as a whole, (4) a cached Home load. `npm run perf:home` prints the table | `tests/integration/home-performance.test.ts` |
| On-device timing | Development builds: Settings → Developer tools → "Add 20,000 entries for the speed check" and "Time Home and Reports" (median and p95, cache bypassed, no amounts shown) | `src/dev/home-timing.ts`, `src/db/dev-bulk-insert.ts` |
| List filters (D-78) | "Pick dates…" in the period menu (from and to, a reversed pick is swapped); a Source chip (typed, voice, receipt); the summary card names the range | `src/features/transactions/transaction-filters.tsx`, `src/domain/transaction/transaction-query.ts` |
| Tap-through | Home's category rows and the report's categories, bars and summary open the Transactions tab already filtered. Route parameters are validated with Zod; anything that does not parse is dropped | `src/features/transactions/open-filtered.ts`, `filterFromParams` |
| Receipt photos | The detail screen of a receipt entry shows the kept photos as thumbnails; tap for full size, step through the parts. When photos were not kept (Settings → Receipts) or are missing (a restore on another phone; backups carry no photos), it says so. Stored paths are checked against the pattern the app writes before a file is opened | `src/features/transactions/receipt-photos.tsx`, `receiptPhotoUri` |
| CSV of a period | `exportCsv` takes an optional range; the file is named after it | `src/services/backup-service.ts`, `src/db/repositories/export-repository.ts` |

Motion follows the Home conventions: sections slide in staggered, bars grow from the baseline, the period title cross-fades. Everything follows the system reduce-motion setting and carries nothing the text does not say. Bars are drawn with views (no chart library, no new dependency); every bar has a spoken label with both amounts, and the legend is written out.

## Checks run

| Command | Result |
|---|---|
| `npm run verify` | Typecheck (app and tests), lint, jest: all pass (counts in the PR) |
| `npm run test:sqlcipher`, then the backup service tests | Pass, including the new period export |
| `npm run perf:home` | Node's SQLite on the cloud container, 20,000 entries: every query's p95 at most 6 ms; Home 3 ms median, month report 2 ms median, cache bypassed; a cached Home load under 1 ms. No plan scans `transactions` row by row |

New tests: report rules (ranges for every period and week start, stepping over month and year ends, comparisons including leap years, buckets, trend, the average's rounding and its refusals), report formatting in both languages (ranges, months, weekdays, compact lakh and crore amounts), the report service on real SQL (deleted and future entries, totals equal the sum of the bars, categories of both types, largest entries, the year view, the week start, a bad anchor, a new entry shown at once), the cache (hit, write, new day, change during computing, unreadable value, missing table, never bumps the version, Home sees a new entry and a new opening balance at once), migration 006 from version 5 with data, the list's source and custom range filters, route parameters, the period CSV, receipt photos on the detail.

## Not verified

- Nothing of session 2 has run on an emulator or a phone. Two new Maestro flows are written: `npm run e2e:reports` and `npm run e2e:filters`. The custom range flow keeps the dialog's default dates, because the system date picker differs between Android versions.
- The CI timings are not the phone's: the SRS §3 Home budget (each query 50 ms or less at p95, balance within 1.5 s) is measured on the reference phone on the phone day with the developer tools above.
- The screens have not been seen in Bangla, in dark mode or with large text. Bangla month and weekday abbreviations on the chart are a first choice and should be checked by eye.
- iOS not built.
- No native dependency was added, so no new prebuild is needed for this session.

## Emulator checklist for this session

1. `npm run e2e:reports` and `npm run e2e:filters` on the release build.
2. With "Add 20,000 entries" on a debug build: Home and Reports open without a visible pause; "Time Home and Reports" gives the numbers for the report.
3. Reports in Bangla: chart labels fit, the month title and the comparison sentence read naturally.
4. A receipt entry with kept photos: thumbnails, full-size viewer, previous / next; with "Delete receipt photos after saving" on, the note appears instead.
5. Tap a category on Home and on Reports, a bar and "See entries": the list opens filtered to the right dates; "Clear filters" brings everything back.
