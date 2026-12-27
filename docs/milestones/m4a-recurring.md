# M4a session 3 — recurring payments and bills (2026-12-10)

Session 3 of the batched order (D-62): manual bills with one row per due date (D-56), recurring detection with the SRS §12 review screen, upcoming payments, the income-cycle detector (SRS §23.3) and the essentials flag in the category screens (D-52). The owner also asked for the reminder and the one-tap Paid of Bill Diyechi? (SRS §23.5.15) in this session, so those cards are built here rather than in H1 (D-79). Decisions D-79 to D-85 in [`plan.md`](../plan.md).

**Status: built and tested off-device. Not yet run on an emulator or a phone.** M4a is not accepted until `e2e:bills` has run and the screens have been looked at in both languages.

## What was built

| Area | What | Where |
|---|---|---|
| Migration 007 | `recurring_expenses` gains `is_variable`, `remind_days_before` (0 to 14, default 3), `ended_at`. New `recurring_occurrences`: one row per bill and due date, state open / paid / skipped / lapsed, `transaction_id` set exactly when paid, unique per entry. Backed up, with `ledger_version` triggers | `src/db/migrations/007-recurring-bills.ts` |
| Schedule | Weekly, monthly, every 3 months, yearly, every N days. Months count from the first due date, so a bill on the 31st is due on 28 February and back on 31 March | `src/domain/recurring/schedule.ts` |
| Due dates | Written only up to today plus the reminder lead time. Of the due dates already passed only the newest stays open; older ones are lapsed, never paid | `src/domain/recurring/bill.ts` (`planOccurrences`), `writeDueDates` |
| Paid | One transaction: the expense (usual amount, category, payee, dated today, `source = recurring`) and the due date moved from open to paid, logged as one group (D-48). The entry id is made when the card is built, so a second tap writes nothing. Undo removes the entry and reopens the due date together | `src/services/recurring-service.ts` (`markPaid`, `undo`) |
| Paid, different amount | A small amount dialog; for a variable bill it starts empty and shows the recent range | `src/features/bills/amount-sheet.tsx` |
| Not this time | Marks the due date skipped; no entry. Undoable | `skip` |
| Already recorded | An entry of the same payee (or category when the bill has none), within 10% of the usual amount (or inside the recent range for a variable bill), within 5 days of the due date, is offered: "Looks paid on 4 Dec? ৳1,180 is already recorded." Yes links it; No shows the normal buttons. Nothing is linked without the tap | `findLikelyPayment`, `linkPayment` |
| Deleting a paid entry | Reopens its due date in the same transaction; undoing the delete pays it again if it is still open (D-83) | `src/services/transaction-service.ts` |
| Usual amount | Median of the last six paid entries, or the amount the user set before the first payment; a bill is variable when the user says so or those payments differ by more than 10% | `usualAmount` |
| Detection | From the last 400 days of confirmed expenses, reconcile entries left out (D-51). Same payee, or the same category with amounts within 10%; at least three payments; three quarters of the gaps weekly (6–8 days), monthly (26–35), every 3 months (84–98) or yearly (350–380). A payee whose amount moves (within 60%) at a steady interval is a variable bill. Stops being suggested two periods after the last payment. Tracked and dismissed ones are left out. Cached in `derived_cache` until the next write or day (D-80) | `src/domain/recurring/detection.ts` |
| Income cycle | Regular: at least three incomes of similar amount at a monthly or weekly interval; the next date is the usual pay day. Irregular: at least four gaps; the next date is the 75th percentile gap after the last income, the amount the 25th percentile. Never the average. A hand-set date (setting `nextIncomeDate`) wins while it is today or later. "Later than usual" when the date passes without an income (D-84) | `src/domain/income/income-cycle.ts` |
| Bills screen | Next income (with Set / Change / Use the estimate); due-now cards; "Found in your history" with merchant, typical amount, frequency, last seen (observed), next expected (labelled an estimate), confidence, range for variable bills, Track it / Not a bill; tracked bills with frequency, next date and yearly cost; bills no longer tracked, with Resume | `src/features/bills/bills-screen.tsx`, `app/bills/index.tsx` |
| Bill editor | Name, expected amount, payee, category (the entry form's picker), frequency chips, every N days, next due date, "The amount changes each time", reminder lead time (− / +), Save. For a tracked bill: usual amount, the last 12 due dates and what happened to each, Stop tracking / Resume. Opened from a suggestion it is prefilled; route parameters are validated with Zod (D-78) | `src/features/bills/bill-editor-screen.tsx`, `candidate-params.ts`, `app/bills/edit.tsx` |
| Home | After the quick actions: at most one bill card (the most urgent due date from its lead time to 3 days late), then Upcoming (bills due in the next 14 days) and "N possible bills found · Review". Nothing is shown until there is a bill or a suggestion. A Paid on Home reloads the balance | `src/features/bills/home-bills.tsx`, `src/features/dashboard/dashboard-screen.tsx` |
| Essentials flag | The category editor has "Kind of spending": Essential / Everyday / Optional (neutral / discretionary in the database), for expense categories. The category list marks essentials. Saved like a pin, outside the undo log (D-85) | `src/features/categories/category-editor.tsx`, `CategoryService.setSpendClass` |
| Settings | Settings → Bills and subscriptions | `src/features/settings/settings-screen.tsx` |
| Transactions | Source "Bill paid" ("Repeating" since D-255) in the list, the detail and the source filter; CSV labels | `TransactionSource` |

Motion: cards slide in, leave with a short fade when paid or skipped, and the list closes the gap smoothly; the "Looks paid?" question cross-fades to the buttons. Every animation follows the system reduce-motion setting. Paid gives a success haptic. Overdue wording is plain ("3 days since it was due"): no red, no "missed" (AGENTS.md invariant 11). Colours come from the theme's tertiary container, so no hex-alpha string is built.

## Checks run

| Command | Result |
|---|---|
| `npm run verify` | Typecheck (app and tests), lint, jest: all 736 tests pass once the SQLCipher test library is built (without it the 22 SQLCipher tests are skipped, as before) |
| `npm run test:sqlcipher` | Encrypted backup suite passes, now with a bill and a paid due date in the round trip |
| `tests/integration/home-performance.test.ts` | Home's bill queries added to the 20,000-entry plan check: no full scan of `transactions`; the detection read is about 10 ms p95 on the CI machine |

New tests: `tests/unit/recurring-schedule.test.ts`, `tests/unit/recurring-detection.test.ts` (with three synthetic persona ledgers in `tests/fixtures/personas/`: salaried, freelancer, student), `tests/integration/recurring-service.test.ts`, `tests/integration/migration-007.test.ts`.

Persona results (SRS §17 M4a acceptance, "the expected results on the persona datasets"):

| Persona | Bills found | Income cycle |
|---|---|---|
| Salaried: rent, internet, Netflix, variable electricity, daily food, transport, groceries | Exactly the four bills; electricity marked variable; Netflix high confidence | Regular, pay day the 1st |
| Freelancer: irregular income, a weekly mobile pack, daily food, online shopping | Only the weekly pack | Irregular, cautious estimate |
| Student: allowance, canteen and books only | None | Regular, the 3rd |

## Device checks still open

Run on the emulator (Android, release build), in English and in Bangla:

1. `npm run e2e:bills` (new): add a bill, the due card, Paid, Undo, Paid again, Home.
2. Look at: the Bills screen with suggestions (add a few entries to the same payee a month apart, dated in the past); the "Looks paid?" question; Paid, different amount on a variable bill; Stop tracking and Resume; the next income card and its date picker; the essentials control in the category editor; Home with a due card and with only Upcoming; reduce motion on.
3. Re-run `e2e:home`, `e2e:categories` and `e2e:detail`, which pass through changed screens.

## Not in this session

- Phone notifications: cards only until a notification library is approved (SRS §23.7, D-55).
- The quarterly "Still using it?" check of subscriptions (SRS §23.5.15) and the Plan section: H1.
- Aaj Koto?, pots, Beton Din 60 and Pocket Check, which read the bills and the income cycle: H1 (session 4).
