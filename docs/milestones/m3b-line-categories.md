# M3b session 6 — line categories, parent groups and limits (2026-12-10)

Session 6 of the phased plan (D-140): what each receipt line is, parent groups for categories, and limits with alerts (the M4b budgets). Built on branch `claude/project-thread-lzgju0` from `main` after session 5 (PR 18). The owner said "start" to the proposed alert levels (D-114), so they are built as proposed. Work that needs the owner's ~30 real receipts (curated brand and shop lists, BIN and phone entries, accuracy targets) stays in session R.

## What was built

- **Migration 010** (`src/db/migrations/010-line-categories.ts`, schema v10): `category_groups` with the seven approved groups and Earnings, `categories.group_id`; `receipt_items.item_kind`, `category_source`, `category_band`; `item_aliases` (with a null `item_id` for Bazaar Memory, D-141); `merchant_aliases`; `budgets` rebuilt for category or group limits (D-142) and `budget_alerts`. All backed up, all with `ledger_version` triggers. Household (Home & bills), Personal care (Health & care) and Eating out (Getting around, as the owner asked) are seeded at the end of the user's order.
- **Normaliser and starter lists** (`src/domain/lines/`): `lineKey()` drops sizes, codes and pack words and reads Bengali digits; `data/line-list.json` (version 1: 276 words, 21 phrases, 39 single-purpose brands, English, Banglish and Bangla) and `data/shop-list.json` (30 chains with a shop type, no BIN or phone yet). Both are checked with Zod; a test fails if a key is in two places. 28 hidden item kinds map to leaf categories.
- **Detector** (`detector.ts`): memory > list (phrase, then word, then brand; disagreeing words make it unsure) > shop type > learned character 3-gram naive Bayes on the user's fixes (silent below 5 examples) > model stub (picks by index only; none installed) > the receipt's category marked unsure. Hidden categories fall through. 40 lines take well under 50 ms in the test.
- **Shop reader** (`shop-reader.ts`): memory by BIN, phone or printed name > shop list > header parser that skips WELCOME TO, BISMILLAH, THANK YOU, address and meta lines and strips M/S and PROP: > header chips to tap. **Invoice category** (D-120): items > usual at this shop > shop type > model > the user.
- **Scan review**: "What's on this receipt" section with a share bar, each category with its lines and a one-line reason, "Check" on unsure lines, a picker grouped by parent group, a learning snackbar with Undo, the split offer in the share bar ("Split into N" when at least two categories each hold ৳100 and 15%), which saves and opens session 5's split screen. Keep as one stays the default. Shop chips under the shop field. Line categories are saved with the receipt; fixes and the shop's ids are learned after the save. In attach mode the entry keeps its category (D-94) and the split offer still shows.
- **Groups**: Settings › Categories has a Groups tab (rename, reorder, add up to 12, move a category). Settings › Learned items lists remembered lines (Forget with Undo) and shops.
- **Limits** (D-113 to D-118): Settings › Limits (spend this period, left or past, pace estimate), the set-limit screen (category or group, month or week, starts from the usual = median of the last 3 months or 4 weeks rounded up to ৳500, ± ৳500 steps, no suggested number for essentials, alert switches with Halfway off), a live meter on the entry screen and the scan review, one Home card in the Spending Memory slot (D-143) with Raise it, Keep it, Hide till next month, and limit ticks on the Reports category bars. Teal below 80%, amber from 80%, never red; past the limit the text is "This takes you ৳150 past the limit you set". Saving is never blocked. Constants live in `src/domain/limits/alert-levels.ts`.
- **Copy** in English and Bangla for every new string; Maestro flows `e2e:categories-groups` and `e2e:limits` (both end in Bangla).

## Checks run

- `npm run verify` passes: typecheck (app and tests), lint, Jest 1,481 passed, 22 skipped (the skipped ones need the host SQLCipher build).
- New tests: `tests/unit/line-categories.test.ts` (normaliser, list rules, detector order, learned model "not enough data", shares and split offer, invoice category, shop reader), `tests/unit/limits.test.ts` (levels, pace from day 7 and day 3, once per period, usual and "not enough data", meter text inputs), `tests/integration/migration-010.test.ts` (upgrade from v9, seeds, constraints, triggers), `tests/integration/line-groups-limits.test.ts` (groups, learning and forgetting, shop memory, limits with Untracked and groups, meters, Home card once per period and re-arming, essentials).

## Not verified

- Nothing ran on an emulator or phone. `e2e:categories-groups` and `e2e:limits` are written, not run. The review screen's new section, the Home card and the Reports ticks have not been seen on a screen.
- Detection accuracy on real receipts: the lists are a starter set; the targets (D-122) wait for session R.

## Known limitations

- The "Which is right?" sheet in attach mode does not show the limit meter yet (D-95); the review screen shows no meter in attach mode.
- The voice review has no meter because M2 is not built (C15).
- Limit checks run when Home loads (app open, return to Home after a save), not in the background; no notifications (D-55).
- A meter while editing an entry leaves out the entry's own amount only when the date and category are unchanged.
- The model layer is a stub that returns nothing; no model is installed.

## Next

- Run `e2e:categories-groups`, `e2e:limits` and `e2e:attach` on the emulator in both languages.
- Session 7 (D-140): the rest of M4b with the rules-only helper foundation.
- Session R when the receipts arrive: curated lists, BIN and phone entries for chains, accuracy targets.
