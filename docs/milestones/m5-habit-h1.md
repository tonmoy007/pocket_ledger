# M5 session 4 — Money Habit Loop H1 (2026-12-10)

Session 4 of the batched order (D-62): the first phase of the Money Habit Loop (SRS §23): money places and Pocket Check with "Lent / gave on credit", Aaj Koto? (today's number), pots and Beton Din 60 (salary-day split), the quarterly "Still using it?" check for Bill Diyechi? (its cards came in session 3, D-79), and the preparation for a sideloaded beta of about five people. Decisions D-86 to D-90 in [`plan.md`](../plan.md).

**Status: built and tested off-device. Not yet run on an emulator or a phone.** M5 is not accepted until `e2e:habit` has run on a release build and the screens have been looked at in both languages, and the beta has run (plan risk table).

## What was built

| Area | What | Where |
|---|---|---|
| Migration 008 | `money_places`, `pocket_checks`, `balance_snapshots`, `reconcile_links`, `parties`, `iou_entries` (early, D-86), `pots`, `pot_allocations`, `pot_links`, `loop_card_state`. All STRICT, backed up, with `ledger_version` triggers. `cat_untracked` seeded | `src/db/migrations/008-habit-loop-h1.ts`, `src/db/backup-tables.ts` |
| Money on hand | Latest count plus moves after it; before any count, opening balance plus income minus expenses (D-49). Lent money lowers it, repaid money raises it | `src/domain/habit/money-on-hand.ts` |
| Pocket Check | Count per place (Cash and bKash offered first, add or rename places in place). The first count is the starting point. Then: "Matches", or the gap with up to 4 chips of the user's most used everyday categories, "Lent / gave on credit" (person's name), and the rest as Untracked; extra money as income or "not counted before". One "Count again?" when the gap is large (D-88). Saved in one transaction as one undo group; the saved screen has Undo | `src/domain/habit/pocket-check.ts`, `src/features/habit/pocket-check-screen.tsx`, `app/pocket-check.tsx` |
| Backdated entries | An entry saved after a count but dated inside its week is offered against that week's Untracked entry: reduce it or remove it. Undoable | `backdatedOffers`, `applyOffer` |
| Aaj Koto? | Card at the top of Home: today's number, "until <date>", what is set aside; tap for the working (money on hand, today's spending, set aside per pot and bill, days, the result, the pace range when the history is short). Plain "Not enough data yet" with what is missing, and "Income late?" when the date passes. Never red (D-87) | `src/domain/habit/today-number.ts`, `src/features/habit/today-card.tsx`, `today-working-screen.tsx`, `app/today.tsx` |
| Next income date | Set or change it from the card or the working; "Use the estimate" returns to the income cycle | `src/features/habit/next-income-picker.tsx` |
| Beton Din 60 | When a large enough income arrives, Home offers "Plan this income"; the split screen prefills pots (bills due first, then last time's amounts, the rest to For me), with ± ৳500 steppers, typed amounts, "Same as last time", and a live total that must equal the income. Starter pots are created only on confirm. Smaller incomes get a quiet "Plan this?" link. An edited income makes the split stale and offers it again (D-89) | `src/domain/habit/pots.ts`, `src/features/habit/split-screen.tsx`, `app/plan/split.tsx` |
| Plan screen | Settings → Plan, or the Plan button on the today card: pots with planned and spent this cycle; add, rename, archive; link categories or bills to a pot; Pocket Check day (Saturday first) and "Count now"; money lent with "Got it back"; the quarterly "Still using it?" list of tracked subscriptions (No stops tracking the bill) | `src/features/habit/plan-screen.tsx`, `app/plan/index.tsx` |
| Home cards | Priority: a bill card (session 3) > split > Pocket Check (chosen weekday from 16:00, not within 3 days of a count). "Not now" dismisses for the day or for that income; dismissing writes no ledger data | `src/features/habit/home-loop-card.tsx`, `src/services/habit-service.ts` (`home`) |
| Untracked and reconcile entries | Source "Pocket Check" in the list, detail, filter and CSV; type locked. Left out of category usage, the payee suggestions, the duplicate warning and recurring detection (D-51). `cat_untracked` never offered in pickers, never merged, hidden or edited | `category-repository.ts`, `transaction-repository.ts`, `category-service.ts` |
| Beta feedback | Settings → Beta feedback: what to try, notes, the full report shown before the phone's share sheet. Counts only (D-90) | `src/domain/beta/report.ts`, `src/features/habit/beta-screen.tsx` |
| Beta build | Release signing from an owner key in `~/.gradle/gradle.properties`, otherwise the debug key; `npm run beta:apk` (verify, prebuild, `assembleRelease`, INTERNET check, SHA-256). Version 0.2.0, `versionCode` 2. Tester guide and weekly checklist | `plugins/with-release-signing.js`, `scripts/build-beta-apk.sh`, [`../beta/README.md`](../beta/README.md) |
| Copy | 201 new keys in `en` and `bn`. A test scans every habit string for shame words, streak words and "money moved / saved / locked" | `tests/unit/habit-wording.test.ts` |

Motion: Pocket Check rows, the result card and the split's pots slide in with layout transitions; the Home loop card and the Plan sections reveal in order; all follow the system reduce-motion setting. Split steppers give a selection haptic and confirm gives a success haptic.

## Checks run

| Command | Result |
|---|---|
| `npm run verify` (typecheck app and tests, eslint, jest) | Pass: 1,390 of 1,390 tests (with the host SQLCipher library built; without it 22 SQLCipher tests are skipped) |
| `npm run test:sqlcipher` | Pass: 15 of 15 encrypted backup tests, with the new tables in the backup |
| `npx expo prebuild --platform android --no-install --clean` | Pass; the generated `app/build.gradle` has the signing switch, version 0.2.0 |
| New tests | `tests/integration/habit-service.test.ts` (16, real SQL: baseline, gaps, chips, Lent and repaid, recheck, idempotent save, undo, backdated offers, splits and stale splits, today's number, reserved pots and bills, cards, beta counts); `tests/unit/habit-domain.test.ts`; `tests/unit/habit-wording.test.ts`; `tests/unit/release-signing-plugin.test.ts`; migration, backup coverage and settings tests updated |

## Not verified

- No emulator or phone run: no screen has been seen, in either language. `.maestro/habit.yaml` (`npm run e2e:habit`) is written, not run.
- No Gradle build here (no Android SDK in the cloud container): the signed release APK and `npm run beta:apk` are untested.
- The cached today number on Home with 20,000 entries is not timed (`perf:home` does not cover the habit queries yet).

## Known limits

- Borrowing and shop credit (H3) have no screen; only "Lent" and "Got it back".
- Cards only, no notifications (SRS §23.7, D-55).
- Aaj Koto? counts non-essential spending, not only "Optional" categories (D-87, a deviation from SRS §23.5.1, confirmed by the owner).
- Pot actuals for a pot without links show nothing spent.

## Next

1. The owner creates their signing key on the Mac (`docs/beta/README.md` §1); the beta is never signed with the debug key (D-90).
2. On the Mac emulator: `npm run beta:apk` with `BETA_ABI=x86_64`, then `npm run e2e:smoke`, `npm run e2e:habit`, and a look at Home, Pocket Check, the split and Plan in Bangla.
3. Send the APK to the testers; read the reports after week 3 against the plan's risk table before H2/H3.
