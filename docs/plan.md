# PocketLedger — development plan

**Updated:** 2026-12-24 · **Requirements:** [`srs.md`](../srs.md) v1.9 · **Product evolution:** [`product-evolution-plan.md`](./product-evolution-plan.md) · **Phased plan:** [`execution-plan.md`](./execution-plan.md) · **Rules for agents:** [`AGENTS.md`](../AGENTS.md)

This file holds the plan, the decision log and the open items. Milestone evidence goes in `docs/milestones/`.

## Current work — product evolution research (2026-12-15)

**P0 baseline is complete (2026-12-15)**, report in [`milestones/product-evolution-baseline.md`](./milestones/product-evolution-baseline.md):
- `npm run verify` passes (94 suites, 2,323 tests, after `npm run test:sqlcipher`).
- The release APK builds and passes `e2e:smoke`. The native project had drifted from `app.json` and was regenerated.
- 27 screens were reviewed on the release build in English, Bangla and Bangla at 130%, with the new `npm run e2e:baseline`. The review found 6 defects, 7 UX issues and 9 polish items. The defects are the ৳ colour on Home's hero, content under the status bar, Plan opening as a pushed screen, the cut "Transactions" label, "1 entries", and shadowed cards.
- The owner confirmed the dependency map on 2026-12-22 with three corrections (D-195).

P1 receipt research and P2 on-device AI/voice research continue in parallel, blocked on the receipts, the reference phone and voice samples.

**P3 is closed (2026-12-24)** by the owner's decision (D-205), with these checks still open. They are follow-ups, not passes:
- `e2e:quick-add`, `e2e:home` and `e2e:entry` fail on the OnePlus 8T: the Undo or "saved" message closes before the test reaches it. They pass on the emulator with "Time to take action" at 20 seconds.
- Restoring a backup by hand on a phone has not been reported done.

Next: the shopping list (P5). Changing the currency of a ledger (D-206 to D-209) is built and tested off the phone; its phone checks are listed in [`milestones/currency-change.md`](./milestones/currency-change.md).

The product owner’s sequencing constraints are recorded in [`product-evolution-plan.md`](./product-evolution-plan.md): preserve the existing live scanner and overlap/reconciliation pipeline; research Whisper/LLM resource constraints before voice-agent work; keep grocery recommendations deterministic; reuse current savings foundations; require physical-device validation for camera, OCR, speech, and memory-sensitive release claims. P0–P8 are roadmap labels, not replacements for SRS milestones. Do not begin feature work beyond the accepted MVP scope through this research plan.

The older [`execution-plan.md`](./execution-plan.md) keeps the existing M3b/M4b/Habit Loop sequence. Its 2026-12-10 “where things stand” section is historical; use this file’s status table and `AGENTS.md` for current milestone state.

**Home screen widgets (2026-12-23):** the owner asked for these ahead of P3's close. Built, not accepted: [`milestones/home-widgets.md`](./milestones/home-widgets.md), D-198 to D-203. No migration.

## 1. Status

| Milestone | State | Blocking item |
|---|---|---|
| M0 foundation | Android accepted (debug and release builds, emulator). iOS: release build runs on an iPhone (2026-12-25), screens not reviewed | Review the screens on iOS |
| M0-S-A native spike, Android | Not started | One physical 4 GB Android phone (the reference phone, D-43), voice recordings |
| M0-S-i native spike, iOS | Not started | Mac, one iPhone, voice recordings |
| M3 receipt scanner | **Built on Android for English receipts, long receipts included; scanner polish session built (D-63 to D-68). Not accepted** | Real receipts and a physical phone (see [`milestones/m3.md`](./milestones/m3.md)) |
| M1 core ledger + backup | **Built, not accepted.** What the scanner needed, manual entry, the transaction list, transaction detail with edit, delete and undo, opening balance, the Home dashboard and category management (2026-12-09); session 1, safe ledger: migration 005, encrypted backup, restore and CSV export (2026-12-10, [`milestones/m1-safe-ledger.md`](./milestones/m1-safe-ledger.md)); session 2, close M1: reports, `derived_cache` and the 20,000-entry check, custom date range, source filter, tap-through to filtered lists, receipt photos on the detail screen (2026-12-10, [`milestones/m1-close.md`](./milestones/m1-close.md)) | Session 2's new flows (`e2e:reports`, `e2e:filters`) and screens on the emulator, in both languages; the backup checks and Home speed on the reference phone (D-44) |
| M2 voice | Blocked | Android: M0-S-A accepted (D-43). iOS: M0 iOS and M0-S-i |
| M4a recurring and bills foundation | **Built, not accepted** (session 3, 2026-12-10, [`milestones/m4a-recurring.md`](./milestones/m4a-recurring.md)): bills with one row per due date, detection and the review screen, upcoming payments, the income cycle, the essentials flag, and Bill Diyechi? cards with one-tap Paid (D-79) | `e2e:bills` and the new screens on the emulator, in both languages |
| M3b receipts and entries, line categories (new, D-91 to D-112) | **Session 5 built, not accepted** (2026-12-10, [`milestones/m3b-receipts-entries.md`](./milestones/m3b-receipts-entries.md)): migration 009, attach, link, unlink and split with grouped undo, "Already logged this?", receipts on the detail screen, the receipt screen and Shop sheet. Session 6 built, not accepted (2026-12-10, [`milestones/m3b-line-categories.md`](./milestones/m3b-line-categories.md)): migration 010, line detector with starter lists, shop reader, review grouping, learning and split offer, category groups, Learned items | `e2e:attach`, `e2e:categories-groups` and `e2e:limits` on the emulator in both languages; the curated lists and accuracy targets wait for the ~30 receipts (session R) |
| M4b intelligence + hardening | **Built, not accepted.** Limits in session 6 (D-113 to D-118). Session 7 (2026-12-10, [`milestones/m4b-session7.md`](./milestones/m4b-session7.md)): Spending Memory, ideas 1 to 4, one-tap working screen, Reports › By group, Ask Your Money, user-confirmed clean-up (D-144), blocked unused Android permissions, offline guard test, backup re-test | `e2e:insights`, `e2e:ask`, `e2e:resume` on the emulator in both languages; release manifest checked with `aapt2`; M1 to M3, M4a accepted before release |
| Local models (LLM) and helpers | **Rules-only foundation built in session 7** (migration 011: helper registry, tool gateway, router without model paths, helper stats, four of six built-in workflows, run journal, start-up queue, resume card, Settings › AI on this phone). No model provider, governor or phone profile yet (session 9, D-139) | A 6 GB Android phone for the spike; receipt evaluation sets (D-122) |
| M5 Money Habit Loop H1 (SRS §23) | **Built, not accepted** (session 4, 2026-12-10, [`milestones/m5-habit-h1.md`](./milestones/m5-habit-h1.md)): money places and Pocket Check with "Lent", Aaj Koto?, pots and Beton Din 60, the Plan screen, the quarterly "Still using it?" check, beta feedback and build script (D-86 to D-90) | `e2e:habit` and the new screens on the emulator, in both languages; the owner's signing-key choice, then the beta (`docs/beta/README.md`) |
| M7 (H3) and M6 (H2) Money Habit Loop | **Built, not accepted** (session 8, 2026-12-10, [`milestones/m7-m6-session8.md`](./milestones/m7-m6-session8.md)): Baki Khata with shop credit and reminder templates, Paste-a-Message, the 48-hour list, Dokan / Ghor; Worth it?, the weekly story, Nijer Niyom, occasions and Eid funds, family and giving pots with the Zakat helper, How am I doing. D-148 to D-159. Not run on a device | An emulator run of `e2e:baki` and `e2e:h2`; the beta |
| M8 Money Habit Loop H4 | Specified, nothing built | M6, M7 and the owner's receipts |

### Phased order from 2026-12-10 (D-140, proposed)

The ideas of 10 December (receipts and entries, line categories with groups and limits, helpers and workflows) are joined to the plan in [`execution-plan.md`](./execution-plan.md). It replaces sessions 5 to 7 of D-62 below; sessions 1 to 4 are built. Work that needs the owner's ~30 real receipts waits for them; everything else comes first.

| Phase | Sessions |
|---|---|
| A. Before the receipts | 5 receipts and entries (D-91 to D-102, migration 009) · 6 line categories, groups and limits = M4b budgets (D-103 to D-120, migration 010) · 7 rest of M4b with the rules-only helper foundation (D-111, D-124 to D-139, migration 011) · 8 H3 then H2 |
| B. When the receipts arrive | R receipt data session (test set, parser, curated brand and shop lists, measured targets, helper evaluation sets) · phone day · M2 on Android · Phase 1 Android release |
| C. After the 6 GB phone | 9 local models, governor, router, helper model paths behind their gates · 10 H4 · later: custom workflows (D-129) |

Conflicts found while joining the three designs to this plan, and how each is resolved, are in section 9.

The owner changed the order on 2026-12-08: the receipt scanner comes first (D-26). On 2026-12-10 the owner adopted the order below, from the architecture review (section 8); the same day it was grouped into sessions (D-62).

### Order of work (D-43 to D-46, D-59), batched into sessions (D-62). Sessions 1 to 4 built; 5 to 7 replaced by D-140

Later on 2026-12-10 the owner asked for fewer, larger working sessions. The order below is the same as the one adopted on 2026-12-10, grouped into seven build sessions and two hardware days. Each build session ships as one pull request, or a few stacked ones, and ends with its Maestro flows run on the emulator. The owner says which session starts next.

**Build sessions (no physical phone needed)**

| Session | Contains | Unblocks | Needs a device for |
|---|---|---|---|
| 1. Safe ledger (M1-B) | Migration 005 (D-47, D-48, D-52, `sphere`) with `ledger_version` (D-53) added in the same migration; encrypted backup and restore, built from the prototype on draft PR 3 (SRS §16.4, D-54); CSV export; the CI test that fails when a table is neither backed up nor on the exclusion list | Real ledger data on a device (D-44) | The `sqlcipher_export` check on the emulator; the reference phone repeats it on the phone day |
| 2. Close M1 (M1-C) | Weekly and monthly reports; `derived_cache` (D-53) with the Home budget checked on 20,000 generated entries; the M1 leftovers: custom date range, filter by source, tap a category to open the filtered list, receipt photos on the detail screen; run the unrun flows (`e2e:detail`, `e2e:home`, `e2e:categories`, picker) and look at the screens in Bangla | M4a | Emulator only |
| 3. Recurring and bills (M4a, D-45) | Manual recurring entries with `recurring_occurrences` (D-56); recurring detection and the SRS §12 review screen; upcoming payments; the income-cycle detector (SRS §23.3); the essentials flag in the category screens (D-52) | H1 | Emulator only |
| 4. Habit loop H1 (M5, D-46) | Money places, counts and Pocket Check (with "Lent / gave on credit"); Bill Diyechi?'s "Still using it?" check (the cards arrived in session 3, D-79); Aaj Koto?; pots and Beton Din 60; a sideloaded beta APK | The beta with about five people (open item 8), then H2 and H3 | A phone for the beta |
| 5. Phase 1 Android release (M4b) | Spending Memory, budgets, Ask Your Money, the purge policy, hardening (drop unused Android permissions) | Phase 1 release on Android | The reference phone for the SRS §3 targets |
| 6. Habit loop H3, then H2 (M7, M6) | H3 first (Baki Khata, paste-a-message, 48-hour list, business / household), then H2 (Worth it?, weekly story, own rule, occasion funds, family and giving pots). Two stacked pull requests | M8 | Emulator only |
| 7. Local LLM and H4 (D-59, M8) | llama.rn spike, catalog and import, first calls only if they pass the evaluation gate; then Bazaar Memory and hours of work | — | A 6 GB Android phone |

**Hardware days (the owner's hardware sets the date)**

| Day | Contains | When |
|---|---|---|
| Phone day | M0-S-A (Android spike), M3 acceptance with 30 real receipts, the backup check and Home speed on the 4 GB reference phone. Followed by a voice session: **M2 on Android**, which slots in before session 5 | When the 4 GB phone and the receipts arrive (open items 1 and 2); any time after session 1 |
| Mac and iPhone day | The iOS track: M0 iOS, M0-S-i, the iOS OCR engine, parity | Gates the iOS release only |

## 2. Milestones

Tasks and acceptance criteria are in SRS §17. This table adds what the SRS does not say: order inside a milestone and how each is proven.

### M0 — foundation

Done on Android: see [`milestones/m0.md`](./milestones/m0.md).

iOS, 2026-12-25: a signed release build of 0.5.2 was built on the Mac (Xcode 27.3) and installed on an iPhone 15 Pro Max (iOS 27.2.1). It opened and stayed running, and the first bytes of its database file are not the plain SQLite header. The screens have not been reviewed on the phone.

How to build it: `npm ci && npx expo prebuild -p ios`, then `npx expo run:ios --device --configuration Release`. CocoaPods must not be 1.15.0: it fails on `hermes-engine` with `Errno::EEXIST`; 1.16.2 works. With a free Apple ID (Personal Team) the app stops opening after 7 days and must be installed again.

### M0-S — native spike, split into M0-S-A (Android) and M0-S-i (iOS) (D-43)

1. One development build per platform with a hidden spike screen. No product code depends on it.
2. Speech: `whisper.rn` on a bundled 16 kHz WAV, then on a live recording from the expo-audio `AudioStream` API. Record the real sample rate the phone delivers.
3. Models: tiny, base and small, each quantized. Measure per language on each phone.
4. OCR on Android: ML Kit on a Latin-script receipt **in the release build** (no network permission). Confirm it neither crashes nor hangs when it cannot reach Google.
5. OCR on iOS: try Apple's on-device text recognition; capture network traffic while ML Kit runs.
6. iOS: confirm the database file is encrypted.
7. Bengali receipts: the Android APK contains an ML Kit model named `Beng_ctc`, although ML Kit does not list Bengali as supported. Run the Devanagari recognizer on one Bengali receipt and record what comes back. No product claim follows from this until it is measured.

Output: `docs/milestones/m0-s.md` plus the JSON in section 4.

M0-S-A also measures, on the 4 GB reference phone: the SQLCipher export (backup), Home with 20,000 generated entries against the SRS §3 Home budget, a quick llama.rn load (memory as PSS, D-58), battery per 10 voice entries, and APK size per CPU type. M0-S-i runs items 2, 3, 5 and 6 on the iPhone.

### M1 — core ledger and backup

Already built for the receipt scanner: poisha parsing and formatting, calendar dates, the transaction, category and receipt repositories, saving an expense with its action log, the duplicate check, and a read-only transaction list (latest 200).

Manual entry, built 2026-12-09 (SRS §6.2): the **Add** button on Home and on the Transactions tab opens `src/features/transactions/entry-screen.tsx`. Expense or income, a large amount field with quick amounts (৳50, ৳100, ৳500, ৳1,000) and a clear button, categories that fit the type (Food or Salary suggested), Today / Yesterday or a typed date (a future date is allowed and pointed out), paid to / received from, description and notes. Form rules in `src/domain/transaction/manual-entry.ts`; `TransactionService.addManual` validates with Zod and writes the entry and its action log in one transaction, safe to retry. Duplicate warning on the same date, amount and type, whatever the source. Leaving with something typed asks first. After saving, the Transactions tab shows the entry with "Expense saved" or "Income saved". Checked: unit and integration tests, and `npm run e2e:entry` (64 steps) on the release build on the emulator, plus Bangla in a debug build. Not built yet: the dashboard figures.

Transaction detail, edit, delete and undo, built 2026-12-09 (SRS §6.3, D-16): tapping a row in the list opens `src/features/transactions/detail-screen.tsx` with the amount, category, date, paid to / received from, description, notes and source, and for a receipt entry its item lines and figures. **Edit** opens the entry form filled in; **Delete** soft-deletes at once. Both offer **Undo** for 8 seconds, restored from the action log. A receipt entry's total, date and type cannot be edited (SRS §8: totals are never changed silently); its other fields can. Edits and deletes refuse to overwrite a newer change. Rules in `src/domain/transaction/transaction-edit.ts`, writes in `TransactionService.update / delete / undo`. Checked: unit and integration tests (including undo refused after a later change, an unreadable log entry, rollback when the restore log cannot be written, receipt delete and restore together) and an Android JavaScript bundle export. `.maestro/transaction-detail.yaml` (`npm run e2e:detail`) is written but **not yet run** on an emulator or phone; screens not yet looked at in Bangla. Not built: receipt photos on the detail screen.

Transaction list, built 2026-12-09 (SRS §6.3): search on merchant and description; filters for type, category and period (all time, last 7 days, this month, last month, this year); a totals card for everything the filter matches (spent, received, and "Net", never "Balance"); entries grouped by day with each day's totals; pages of 30 loaded as the user scrolls, keyset-paged on (date, created time, id) so nothing is skipped or repeated; pull to refresh. Query rules in `src/domain/transaction/transaction-query.ts`; SQL only in `transaction-repository.ts`, every value a parameter, `%` and `_` in the search matched literally. Development builds have Settings → Developer tools → "Add 150 sample entries" (`src/dev/sample-entries.ts`) for trying it. Checked: unit and integration tests (paging with page sizes 1 to 100, ties within a millisecond, filters against the expected rows and totals, Bangla search, deleted rows left out), `npm run e2e:list` on the release build (filters, then 33 entries scrolled to the end over two pages), and 151 sample entries on a debug build in English and Bangla. Not built yet: a custom date range, filtering by source, the dashboard.

Opening balance and Home dashboard, built 2026-12-09 (SRS §6.1, §14.2):

- **Opening balance** in Settings: a signed amount (a minus sign for money owed) and the date it was true on, default today, never after today. Stored as the `openingBalance` setting; can be changed or removed. Form rules in `src/domain/settings/opening-balance-form.ts`; `SettingsService.setOpeningBalance` validates, refuses a future date, writes, then updates the store.
- **Week start** in Settings: Phone (device calendar via `expo-localization`), Saturday, Sunday or Monday (D-14). Stored as `weekStart`.
- **Home** (`src/features/dashboard/`, data from `src/services/dashboard-service.ts`, rules in `src/domain/dashboard/dashboard.ts`): a balance card labelled "Balance" (opening balance + income − expenses from the opening date to today) or "Net" (income − expenses over every date to today) until an opening balance is set; future-dated entries never count in it. Under it, what was spent today, and an eye button that hides every amount on the screen (not saved). Then three large tiles for Add, Voice and Scan; a This week / This month switch with income, expenses and net for the whole period (future-dated entries included, as the SRS says) and a bar of how much of the income went out; "Spending so far" from the start of the period to today against the same days of the previous one (31 March is compared with 1–28 February); expenses by category (top 5, the rest summed, percentages written out); the 5 latest entries (tap one to open its detail) with "See all". Loading, error with retry, empty ledger, pull to refresh, reload on focus.
- **Motion** (`src/features/dashboard/motion.tsx`, Reanimated, already a dependency): sections slide in once, staggered; changed figures cross-fade; bars grow; tiles dip under the finger. All follow the system reduce-motion setting and carry nothing the text does not say.
- Checked: unit tests (week and month ranges for every week start, month ends and leap years, the comparison window, Balance versus Net, overflow, the breakdown, form and setting validation), integration tests on real SQL (opening date cut-off, future and deleted entries left out, period and category totals, today's totals, recent entries), `npm run verify`. Written but **not run** here: `npm run e2e:home` (`.maestro/home-dashboard.yaml`); no device or emulator build was made, so the screen has not been seen on a phone yet.
- Not built: Spending Memory insights on Home (M4), a custom period, tapping a category to open the filtered list.

Category management, built 2026-12-09 (SRS §5.2, D-32 to D-34): Settings → **Categories** (`src/features/categories/`, rules in `src/domain/category/category.ts`, writes in `src/services/category-service.ts`). Expense and Income tabs; each row shows the icon, the name and how many live entries use it. **New category** (name, used for expenses / income / both, one of 57 icons and 13 colours, live preview). Tap a row to rename, recolour, change the icon or type, **Hide** or **Merge into…**. Pin, and a Reorder mode with up and down buttons. Hidden categories are listed under "Hidden" with **Show again**. Edits, hides and merges offer **Undo** for 8 seconds from the action log. Refusals: a name another live category has (case and spacing ignored), a type change while entries of the dropped type use it (deleted entries count, since undoing their delete brings them back), hiding the last category for income or for expenses, merging into itself, a hidden category or one that cannot take the entries. A merge moves every entry, deleted ones too, bumps their `updated_at` so an edit opened earlier is refused, and its undo moves back only the entries still in the target. Migration 004 adds `sort_order` and `pinned`. Checked: unit and integration tests (26 for the service, including rollback of a merge when its log cannot be written) and `npm run verify`. `.maestro/categories.yaml` (`npm run e2e:categories`) is written but **not yet run**; the screen has not been seen on a phone or in Bangla. Quick picker on the entry form (`src/features/categories/category-picker.tsx`, ranking in `src/domain/category/category-ranking.ts`): "Paid to" now comes before the category. A smart row shows the 3 best categories for the type (pinned first in the user's order, then most used in the last 90 days with use in the last week counting 3 extra, then the user's order; future-dated and deleted entries left out), with the chosen one always visible, and **More (n)** opens a sheet: a search that matches word starts in the shown name, the stored name and a default's name in both languages; a 4-column grid; **Create "…"** from the search text with an icon guessed from English, Bangla or Banglish words; and Manage categories. The best category is pre-selected; an edit keeps a hidden category it already has. Checked: unit tests (ranking, search, icon guesses) and an integration test of the ranking on real SQL. The picker part of `.maestro/categories.yaml` is not yet run. On-device suggestions (slice 3; `src/ai/category/category-suggester.ts`, rules in `src/domain/category/category-suggestion.ts` and `category-keywords.ts`): 300 ms after the payee or description changes, the form asks for up to 3 suggestions, from (1) how this payee's live entries of the same type were filed (matched on `merchant_key`), (2) a naive Bayes word model trained on the newest 2,000 live entries with a payee or description (uniform priors, light smoothing, needs 5 entries and a 60% share), (3) a keyword list in English, Bangla and Banglish. Suggested categories move to the front of the smart row. Only a payee filed the same way at least twice, in 80% or more of its entries, is pre-selected, and only until the user taps a category; editing a saved entry never changes its category. A line under the row says why ("Agora: Groceries, 6 of 6 times before"). No model file, no network, nothing stored beyond the entries themselves. Checked: unit tests (tokenizing Bangla and Banglish, dictionary has each word once, classifier, confidence rules) and integration tests on real SQL (payee spellings, deleted entries and other types ignored, learning from descriptions). Not built: "Always put X in Y?" rules after corrections, weighting corrections more, and suggestions on the receipt review screen.

Order for the rest (D-44, D-47):

1. ~~Money and date domain: poisha parsing and formatting (SRS §15), calendar-date utilities, week start.~~ Built.
2. ~~Transaction domain, validation (BDT only), repository (writes `merchant_key`), service.~~ Built.
3. ~~Manual entry, list, search and filters, edit, delete, undo.~~ Built.
4. ~~Categories management.~~ Built 2026-12-09: screen, quick picker and on-device suggestions (see above).
5. ~~Opening balance and dashboard summaries (SRS §6.1).~~ Built 2026-12-09, see above.
6. ~~Migration 005~~ Built 2026-12-10 (session 1). Migration 005 (D-47): rebuild `transactions` with every planned `source` value and `action_logs` with no entity-type CHECK and a `group_id` (D-48); add `categories.spend_class` (D-52, seeded) and `transactions.sphere`. Keep `rowid` order. Tests: upgrades from versions 1 to 4 with data, `PRAGMA foreign_key_check` and `integrity_check`, row counts.
7. ~~Encrypted backup and restore~~ Built 2026-12-10 (session 1) from the prototype; the emulator and phone checks are open ([`milestones/m1-safe-ledger.md`](./milestones/m1-safe-ledger.md)). Encrypted backup and restore (SRS §16.4, D-54). A feasibility prototype is on draft PR 3 (`npm run test:sqlcipher`; report in [`milestones/m1-backup-feasibility.md`](./milestones/m1-backup-feasibility.md)); the `sqlcipher_export` check runs on the emulator first, then on the reference phone. If it fails, stop and redesign before building UI.
8. ~~CSV export.~~ Built 2026-12-10 (session 1).
9. ~~Weekly and monthly reports.~~ Built 2026-12-10 (session 2): week, month and year, see [`milestones/m1-close.md`](./milestones/m1-close.md). The M1 leftovers of session 2 (custom date range, source filter, tap a category or a day to open the filtered list, receipt photos on the detail screen) were built with it.

Dependency added in session 1: `expo-sharing` (D-72). `expo-document-picker` was not needed: expo-file-system 58 has `File.pickFileAsync`.

### M3 — receipt scanner (brought forward)

Built: see [`milestones/m3.md`](./milestones/m3.md) for what was built, what was checked and how.

Left before acceptance:

1. Real English supershop receipts, short and long, photographed on a physical phone. Measure against SRS §18.4 and fix what the parser gets wrong; real layouts will differ from the generated ones.
2. The camera on a physical phone: focus, lighting, the overlap guide, eight photos in a row, memory on a low-end phone.
3. ML Kit telemetry on a phone with Google Play services (M0-S). On the emulator the upload attempt is blocked by the missing network permission.
4. iOS: build, and the OCR engine decision.
5. ~~Receipt photos on the detail screen.~~ Built in session 2: a strip of the kept photos, tap for full size. Edit and delete with undo arrived with M1's transaction detail.
6. The scanner polish session (D-63 to D-68) on the phone day: time from opening the camera to the review, photos per receipt, how often a scan has to go back up, the APK size saved by dropping three ML Kit scripts, and a short test with about five people (open the scanner, scan, save) watching for where they hesitate.

### M3b — receipts and entries, line categories (new, designed 2026-12-10)

Sessions 5 and 6 of D-140; details in [`execution-plan.md`](./execution-plan.md) §5 and SRS §8.8, §8.9.

1. ~~Session 5~~ built 2026-12-10: migration 009 (`transaction_receipts`, line positions), attach, unlink and split with grouped undo, "Already logged this?", attach mode of the scan review, receipts on the detail screen, the receipt screen with stitched copy and Shop sheet (D-91 to D-102). Report: [`milestones/m3b-receipts-entries.md`](./milestones/m3b-receipts-entries.md).
2. ~~Session 6~~ built 2026-12-10: migration 010 (groups, three new categories, item kinds, `item_aliases`, `merchant_aliases`, `budgets` rebuilt), normaliser and starter list, detector layers 1 to 5 (model stub), shop reader rules path, review grouping and learning, limits and alerts (D-103 to D-120, D-141 to D-143). Report: [`milestones/m3b-line-categories.md`](./milestones/m3b-line-categories.md).
3. Session R, when the receipts arrive: curated lists and the measured targets (D-112, D-119, D-122).

### Local models (LLM) — planned 2026-12-10

Plan: [`models.md`](./models.md). Moved after M6 and limited to llama.rn for the first spike (D-59, step 11 above). A model call ships only if it beats the model-free path by 10 points on the repository's evaluation sets. The spike needs a 6 GB Android phone (D-58).

### M4a — recurring and bills foundation (new, D-45)

Everything the habit loop's first phase reads that is not in M1. Built before M5, ahead of the rest of M4 (M4b).

Built in session 3 (2026-12-10, [`milestones/m4a-recurring.md`](./milestones/m4a-recurring.md)); emulator checks open.

1. ~~Manual recurring entries (SRS §6.5) with one row per due date (D-56): `recurring_occurrences` with UNIQUE (recurring id, due date), states open / paid / skipped / lapsed.~~ Built: migration 007.
2. ~~Recurring-payment detection (SRS §9.3 C) and the review screen of SRS §12, which was Phase 1.5.~~ Built (D-80).
3. ~~Upcoming payments (SRS §9.3 D, the Phase 1 part) and the income-cycle detector (SRS §23.3), with the starting parameters in SRS §23.3.~~ Built (D-84).
4. ~~The essentials flag (`categories.spend_class`, D-52) in the category screens.~~ Built (D-85).
6. Added by the owner: Bill Diyechi? cards (SRS §23.5.15) with Paid, Paid with a different amount, Not this time and "Looks paid?", in the app only (D-79). The quarterly "Still using it?" check stays in H1.
5. ~~`ledger_version` and `derived_cache` (D-53), with the Home budget checked on 20,000 generated entries.~~ Built: `ledger_version` in session 1, `derived_cache` and the 20,000-entry check in session 2 (D-75, D-76). The reference phone repeats the timing on the phone day.

### Money Habit Loop (SRS §23) — specified 2026-12-10, H1 built 2026-12-10 (session 4)

Fifteen small habit features in four phases: H1 / M5 (today's number, Pocket Check, salary-day pots, bill reminders with one-tap Paid), H2 / M6 (Worth it?, weekly story, own rule, occasion funds, family and giving pots), H3 / M7 (Baki Khata, paste-a-message, 48-hour list, business / household), H4 / M8 (Bazaar Memory, hours of work).

- H1 starts after M4a, on Android, before M4b (D-46). Order inside H1: money places, counts and Pocket Check (with the "Lent / gave on credit" chip) → Bill Diyechi? as cards → Aaj Koto? → pots and Beton Din 60. Then a sideloaded beta with about five people before H2 (risk table).
- H3 comes before H2 (D-46), because Baki Khata makes money on hand correct for lending and shop credit.
- Rules every habit feature follows: SRS §23.2 and AGENTS.md invariant 11. Model calls come last in each phase (SRS §23.4, §23.10). Reminders are in-app cards until a notification library is approved (SRS §23.7, D-55).

### M2 — voice, M4b — intelligence and hardening

As in SRS §17, using the decisions from M0-S. M2 on Android may start after M0-S-A (D-43).

Added to M4b hardening from the M0 release check: remove permissions the product does not need from the Android release build (`SYSTEM_ALERT_WINDOW`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`) and confirm with a release build that nothing breaks. Session 7 added them to `blockedPermissions`; the release-build check is still open.

## 3. Decision log

"Owner" = chosen by the product owner. "Owner (delegated)" = the owner asked the development team to decide. "Default" = proposed by the development team and not yet confirmed. Change a decision by editing its row and the SRS.

| # | Date | Decision | By |
|---|---|---|---|
| D-01 | 2026-12-08 | Expo SDK 58 (React Native 0.88). Fall back to SDK 57 if the spike shows `whisper.rn` or OCR cannot work on 58 | Owner |
| D-02 | 2026-12-08 | npm is the package manager | Owner |
| D-03 | 2026-12-08 | iOS builds run on the owner's Mac. No cloud build service | Owner |
| D-04 | 2026-12-08 | All Phase 1 tables created in M0. Tables for later phases are added by migration in the phase that needs them (amended 2026-12-10, SRS §23.9) | Owner |
| D-05 | 2026-12-08 | SQLCipher encryption is required, not optional. The app refuses to open without it | Default |
| D-06 | 2026-12-08 | M1 may start while M0 (iOS) and M0-S are open. M2 and M3 wait for both. Amended by D-43: M2 on Android waits only for M0-S-A | Owner |
| D-07 | 2026-12-08 | Balance = opening balance + all income − all expenses to date. Labelled "Net" until an opening balance is set | Owner |
| D-08 | 2026-12-08 | Passphrase-encrypted backup and restore, built in M1. CSV export stays, with a plaintext warning | Owner |
| D-09 | 2026-12-08 | Android release builds declare no `INTERNET` permission. iOS OCR engine is evaluated in M0-S | Owner |
| D-10 | 2026-12-08 | The speech model is bundled or imported from a file, never downloaded (follows from D-09). Which model: after M0-S | Owner |
| D-11 | 2026-12-08 | Monthly per-category budgets in M4. Cash-flow forecast moves to Phase 1.5. Amended by D-45: budgets are in M4b; the forecast is replaced by upcoming payments in M4a and Aaj Koto? in M5. Proposed amendment D-113: budgets become category or group limits, monthly or weekly, with alert levels | Owner |
| D-12 | 2026-12-08 | Amounts use South Asian grouping. Latin digits in English, Bengali digits in Bangla | Owner |
| D-13 | 2026-12-08 | Phase 1 is BDT only. Services reject other currencies | Owner (delegated) |
| D-14 | 2026-12-08 | Week start follows the device calendar and can be changed in Settings | Owner (delegated) |
| D-15 | 2026-12-08 | Ask Your Money: typed Ask box at the top of the Reports tab | Owner (delegated) |
| D-16 | 2026-12-08 | Undo covers delete and edit. No purge of soft-deleted rows or logs until the M4 policy | Owner (delegated) |
| D-17 | 2026-12-08 | No receipt drafts. A receipt row is written only on confirmation | Owner (delegated) |
| D-18 | 2026-12-08 | Parser confidence is `high` / `medium` / `low`, set by rules. Insights carry evidence, not a confidence score | Owner (delegated) |
| D-19 | 2026-12-08 | "Banglish" covers mixed speech and Latin-script Bangla. Voice language mode: Auto / Bangla / English, default set by M0-S | Owner (delegated) |
| D-20 | 2026-12-08 | Manual recurring entries and basic suggestions in M4. The review screen of SRS §12 is Phase 1.5. Amended by D-45: all three are in M4a | Owner (delegated) |
| D-21 | 2026-12-08 | Receipt images stay unencrypted in private storage, with a "delete after saving" setting. Residual risk accepted for Phase 1 | Owner (delegated) |
| D-22 | 2026-12-08 | `merchant_key` (migration 002) is the only field used to match merchants | Owner (delegated) |
| D-23 | 2026-12-08 | Category totals come from `transactions.category_id` only. Receipt line totals are never recomputed | Owner (delegated) |
| D-24 | 2026-12-08 | Non-functional targets (SRS §3) and pass targets (SRS §18.4) are initial values, revised by the M0-S report | Owner (delegated) |
| D-25 | 2026-12-08 | The opening balance has a date (default: the day it is entered). Balance = opening balance + income − expenses from that date to today. Earlier transactions are history and do not move it | Owner (delegated) |
| D-26 | 2026-12-08 | The receipt scanner (M3) is built first, on Android, with the parts of M1 it needs. Hardware-dependent work (iOS build, M0-S, test recordings) waits until it works | Owner |
| D-27 | 2026-12-08 | Receipt reading targets receipts printed in English | Owner |
| D-28 | 2026-12-08 | Long receipts: several overlapping photos, read separately and joined on the printed rows they share (text, not images). Up to 8 photos. At least two matching text rows are needed to trust a join | Owner asked for the feature; design delegated |
| D-29 | 2026-12-08 | A receipt whose numbers do not add up can still be saved; a receipt without a total cannot. The saved amount is always the total as read or typed | Default |
| D-30 | 2026-12-08 | The duplicate warning covers any earlier expense with the same date and amount, not only ones from another source. Proposed amendment D-94: the warning becomes the "Already logged this?" card, which offers to attach the receipt | Default |
| D-31 | 2026-12-08 | Until the iOS OCR engine is decided, iOS lets the user photograph a receipt and type it in | Default |
| D-32 | 2026-12-09 | Categories are hidden (soft-deleted), never removed: their entries keep them and still count in totals. Defaults can be renamed, recoloured, hidden and merged; their ids never change | Owner (delegated) |
| D-33 | 2026-12-09 | A renamed default shows the user's name in both languages; one name per custom category, as typed | Owner (delegated) |
| D-34 | 2026-12-09 | Category suggestions run on the phone from the user's own entries (payee and keyword memory, then a small learned classifier). No bundled LLM for now | Owner (delegated) |
| D-35 | 2026-12-10 | The offline promise stays: model files reach the phone through the browser and a file import. The app keeps no `INTERNET` permission. In-app download and a separate installer app were rejected | Owner |
| D-36 | 2026-12-10 | Optional local LLM, built-in (Gemini Nano, Apple Foundation Models) or installed on demand from Settings → AI models: pinned catalog, exact size and SHA-256, device check, resource comparison, user confirmation, off by default (`models.md`). Proposed amendment D-137: the screen is renamed Settings › AI on this phone and also holds Helpers and Workflows | Owner (feature); default (checks) |
| D-37 | 2026-12-10 | No text-to-speech | Owner |
| D-38 | 2026-12-10 | Every AI part (suggester, voice parser, Ask Your Money, Spending Memory, LLM uses) follows the on-device rules in `models.md`: deterministic first, works with no model, one small structured call, latency and memory budgets, built-in phone models preferred | Owner (direction); default (rules) |
| D-39 | 2026-12-10 | The AI layer is reorganised around a Money Habit Loop (SRS §23): all fourteen researched ideas are specified, in phases H1 to H4 after the MVP | Owner |
| D-40 | 2026-12-10 | In the habit loop the model only picks, matches and orders among options the app supplies. It never calculates and never writes user-facing Bangla, because the phones' built-in models do not officially support Bangla; all copy is templated | Default, following D-38 |
| D-41 | 2026-12-10 | No streaks, badges, peer comparison, loss-framed alerts, SMS inbox reading or contacts access, in any phase (SRS §23.2, §23.11) | Default |
| D-42 | 2026-12-10 | Bill Diyechi? (SRS §23.5.15): confirmed recurring bills are reminded before they are due; the user's tap on Paid records the entry; the app never marks a bill paid by itself | Owner (feature); default (rules) |
| D-43 | 2026-12-10 | The native spike is split: M0-S-A (Android) and M0-S-i (iOS). M2 on Android may start after M0-S-A. One 4 GB Android phone is the reference "mid-range" phone for every target | Owner (adopted from the review) |
| D-44 | 2026-12-10 | Migration 005, encrypted backup and restore, and CSV export are the next M1 work, before reports. No real ledger data goes on any device before backup and restore pass their SRS §16.4 tests | Owner (adopted from the review) |
| D-45 | 2026-12-10 | New milestone M4a: manual recurring entries, recurring detection, the SRS §12 review screen, upcoming payments, the income-cycle detector, the essentials flag and the derived cache. "Phase 1.5" is retired. The rest of M4 is M4b | Owner (adopted from the review) |
| D-46 | 2026-12-10 | H1 (M5) starts after M4a and before M4b, on Android. Phase 1 is released on Android first; iOS follows on its own track. H3 (M7) comes before H2 (M6) | Owner (adopted from the review) |
| D-47 | 2026-12-10 | Migration 005 rebuilds `transactions` once with every planned `source` value (`manual`, `voice`, `receipt`, `reconcile`, `recurring`, `paste`) and `action_logs` with no entity-type CHECK (Zod guards it), before any table references `transactions`. CHECK lists on these tables are never widened one feature at a time | Owner (adopted from the review) |
| D-48 | 2026-12-10 | `action_logs.group_id`: an action that writes several rows is undone as a group, all or nothing, and only while every entity in it still has that group as its newest entry | Owner (adopted from the review) |
| D-49 | 2026-12-10 | Money on hand = latest count + income − expenses + borrowed + repayments received − lent − repayments made + unpaid shop credit, over the entries after the count (SRS §23.3). Reconcile entries belong to their count. With no count and no opening balance, features that need it say "not enough data yet" | Owner (adopted from the review) |
| D-50 | 2026-12-10 | Aaj Koto? reserves each bill once (per pot, the larger of its unspent allocation and its linked bills due); a category counts against one pot at most; days until income is at least 1, with an "income later than usual" state | Owner (adopted from the review) |
| D-51 | 2026-12-10 | Reconcile entries count in totals, balance and budgets, but not in patterns, anomalies, recurring and bill detection, Worth it?, duplicate warnings or the category suggester's training. "Untracked" is a seeded category (`cat_untracked`) that cannot be merged into and is not offered in the manual picker | Owner (adopted from the review) |
| D-52 | 2026-12-10 | `categories.spend_class`: essential, discretionary or neutral. Housing, Utilities, Healthcare, Education and Family are seeded essential; the user can change any category | Owner (adopted from the review) |
| D-53 | 2026-12-10 | `ledger_version` (bumped by every write, in the same transaction) and a `derived_cache` table: computed on demand, never on a timer, cleared on a write or a new day, excluded from backups. Home budget in SRS §3 | Owner (adopted from the review) |
| D-54 | 2026-12-10 | A backup holds every table except a named exclusion list (`installed_models`, `derived_cache`, device-only settings); a CI test fails when a table is in neither list. After a restore, caches and reminder schedules are rebuilt | Owner (adopted from the review) |
| D-55 | 2026-12-10 | Notification text never shows an amount, a payee or a category, for any bill (SRS §23.7 wins over §23.5.15). H1 ships with in-app cards only; a notification library is a separate dependency decision | Owner (adopted from the review) |
| D-56 | 2026-12-10 | Bills keep one row per due date (`recurring_occurrences`, unique per bill and date, open / paid / skipped / lapsed). Paid is one guarded update plus the entry, in one transaction; undo and deleting the entry reopen the due date. A matching entry already recorded is offered for linking ("Looks paid on the 4th? Yes / No"), never linked by the app alone. `amount_minor` stays the expected amount; the usual amount is derived | Owner (adopted from the review) |
| D-57 | 2026-12-10 | Worth it? tags live in a `transaction_tags` table, not on `transactions`, so tagging never conflicts with an open edit or an undo | Owner (adopted from the review) |
| D-58 | 2026-12-10 | Model memory is measured as PSS including mapped weights. Whisper and the LLM are never loaded together and the LLM is never on the voice path. Installed LLMs need 6 GB of RAM by default. The whole app peaks at 700 MB or less on the 4 GB reference phone (`models.md`) | Owner (adopted from the review) |
| D-59 | 2026-12-10 | The LLM spike, catalog and import move to after M6, with llama.rn only in the first spike; built-in providers are evaluated again after M6. A model call ships only if it beats the model-free path by 10 points on the repository's evaluation sets | Owner (adopted from the review) |
| D-60 | 2026-12-10 | An SRS section is frozen when its milestone starts. Later changes go through this decision log and a new SRS version | Owner (adopted from the review) |
| D-61 | 2026-12-10 | `fast-check` (dev dependency) for property tests, and these CI checks: three time zones, migration upgrades from every shipped version, backup table coverage, query plans without full scans of `transactions`, a wording check on habit-loop copy, and the JavaScript bundle size | Owner (adopted from the review) |
| D-62 | 2026-12-10 | The remaining work is grouped into seven build sessions and two hardware days (section 1). Each session ships as one pull request or a few stacked ones; `ledger_version` moves into migration 005. Sessions 5 to 7 replaced by D-140 (proposed) | Owner |
| D-63 | 2026-12-09 | Android builds set `expo.camera.document-scanner-enabled=false` (`plugins/with-no-document-scanner.js`), so the Play-services document scanner, which downloads at first use, is not linked. ML Kit text recognition is patched (`patch-package`) to bundle Latin and Devanagari only; Chinese, Japanese and Korean are removed | Owner (scanner polish session, option A) |
| D-64 | 2026-12-09 | The live scan starts when the camera is ready, with no Start step. A Home tile and an Android launcher shortcut (`pocketledger://receipt/capture`) open the camera directly | Owner (option A); default (detail) |
| D-65 | 2026-12-09 | Capture waits for the phone to be steady (`expo-sensors` gyroscope, 0.3 rad/s for 150 ms, at most 1.2 s) and uses a picture size with a short side of 1080 to 1600 pixels at quality 0.7, instead of full resolution. `ACTIVITY_RECOGNITION`, which `expo-sensors` would add, is blocked; the gyroscope needs no permission | Owner (option A); default (values, to be tuned on the phone day) |
| D-66 | 2026-12-09 | The review leads with a ready state, the lines that need a look and fixes proven from the numbers; fixes and saves are undoable and nothing is changed without a tap. After saving, the user stays where the scan started, with an 8-second Undo. Proposed amendment D-94: the inline duplicate notice and "Save anyway" dialog become the "Already logged this?" card | Owner (option A); default (detail) |
| D-67 | 2026-12-09 | Until Bengali OCR exists, item names that look like misread Bengali are marked for review | Owner (option A); default (rule) |
| D-68 | 2026-12-09 | New dependencies `expo-haptics`, `expo-sensors`, `@react-native-community/datetimepicker` (SDK 58 versions) and the development tool `patch-package` | Owner (option A) |
| D-69 | 2026-12-10 | `ledger_version` lives in a one-row `ledger_state` table and is bumped by `AFTER INSERT / UPDATE / DELETE` triggers on every backed-up table except `action_logs`, so no write path can forget it; a test checks every ledger table has the three triggers. `action_logs.action_type` keeps its CHECK (only the entity-type CHECK goes, as D-47 says) | Default (session 1, detail) |
| D-70 | 2026-12-10 | A restore keeps each row's `rowid` (undo orders by it) and leaves excluded tables and device-only settings as they are. Backup and restore refuse to run when the schema has a table in neither backup list | Default (session 1, detail) |
| D-71 | 2026-12-10 | Shared backup and CSV files wait in `cache/backup-outbox/` until the next backup or export, or until the backup screen opens, instead of being deleted when the share sheet closes: Bluetooth and some other targets read the file after that. The backup is encrypted; the CSV is the user's chosen unencrypted export | Default (session 1); owner may prefer immediate deletion |
| D-72 | 2026-12-10 | New dependency `expo-sharing` (SDK 58 version, MIT, no permissions; its share-extension plugin is not enabled). Files are picked with expo-file-system's `File.pickFileAsync`, so `expo-document-picker` is not added | Default (session 1) |
| D-73 | 2026-12-10 | CSV format: UTF-8 with a byte order mark, CRLF, RFC 4180 quoting, headers and labels in the app's language, decimal taka with two places, ISO dates, the entry id last. Formula cells (`=`, `+`, `-`, `@`, tab, CR) get a leading apostrophe | Default (session 1, detail) |
| D-74 | 2026-12-10 | CI builds the vendored SQLCipher and runs the backup tests with `REQUIRE_SQLCIPHER=1`, so they fail instead of being skipped there | Default (session 1) |
| D-75 | 2026-12-10 | `derived_cache` arrives in session 2 (migration 006), ahead of M4a, and holds Home and the reports. A row is valid only for its `ledger_version` and local day; a figure computed while the ledger changed is not stored; a cache that cannot be read or written never stops a screen. No triggers clear it: the version check makes stale rows invisible and the next store deletes them | Default (session 2) |
| D-76 | 2026-12-10 | Query plans are checked on 20,000 generated entries without `ANALYZE` (phones never run it): no Home, report or list query reads `transactions` row by row. Migration 006 adds a covering totals index and a live-rows list-order index, and drops the `deleted_at` index that SQLite picked over them. The SRS §3 timing on the reference phone uses Settings → Developer tools → Time Home and Reports (development builds) | Default (session 2) |
| D-77 | 2026-12-10 | Reports: week, month and year (the year shows month bars), stepping back through past periods but not past the current one; a running period is compared with the same days of the previous one, a finished one with the whole previous one; "Spent per day" divides spending to date by the days to date. Every category is listed; a category, a day or the summary opens the Transactions list filtered to it. "Exportable reports" is a CSV of the period's entries, after the same unencrypted-file warning as Settings | Default (session 2) |
| D-78 | 2026-12-10 | The Transactions list gains a custom date range (a reversed pick is swapped) and a source filter (typed, voice, receipt). Other screens open it filtered through route parameters, which are validated with Zod and dropped when they do not parse | Default (session 2) |
| D-79 | 2026-12-10 | Bill Diyechi? cards (SRS §23.5.15: reminder, Paid, Paid with a different amount, Not this time, "Looks paid?") are built in session 3 with M4a, because the owner asked for detect, remind and one-tap paid together. In-app cards only (D-55); the quarterly "Still using it?" check stays in H1 | Owner (feature); default (placement) |
| D-80 | 2026-12-10 | Recurring detection, method version 1: the last 400 days of confirmed expenses without reconcile entries; grouped by payee key, or by category with amounts within 10% of one another; at least 3 payments; three quarters of the gaps weekly (6–8 days), monthly (26–35), every 3 months (84–98) or yearly (350–380); a payee whose amount stays within 60% at a steady interval is a variable bill; not suggested once two periods and a week have passed since the last payment; confidence high (4 or more, every gap fits, steady amount), medium, or low (variable). "Not a bill" stores the key `recurring:<group>:<interval>` in `insight_dismissals` for good | Default (session 3) |
| D-81 | 2026-12-10 | A bill's Home card shows from its lead time (0 to 14 days, default 3) before the due date until 3 days after it; then the due date is only listed on the Bills screen with its age. Home shows at most one bill card, the oldest open due date in its window. An open due date lapses when a newer one has passed | Default (session 3), following SRS §23.5.15 and §23.6 |
| D-82 | 2026-12-10 | Changing a bill's frequency or next due date removes the open due dates nobody acted on (logged) and restarts the schedule from the new date; paid, skipped and lapsed ones stay. Stop tracking sets `ended_at`: no cards, history kept, Resume brings it back | Default (session 3) |
| D-83 | 2026-12-10 | A Paid entry has `source = recurring`; its type is locked, its amount and date may be edited like a typed entry. Deleting an entry that paid a due date reopens that due date in the same transaction (the delete is logged as a group); undoing the delete pays it again while it is still open | Default (session 3), following D-56 |
| D-84 | 2026-12-10 | Income cycle, method version 1: incomes on the same day count as one; the largest set within 10% of one another with at least 3 incomes at a monthly or weekly interval is regular (next date on the usual pay day); otherwise at least 4 gaps give the irregular estimate (75th percentile gap, 25th percentile amount); otherwise "not enough data" and the app asks. Setting `nextIncomeDate` (hand-set, today or later) wins until it passes. Shown on the Bills screen for now; Aaj Koto? reads it in H1 | Default (session 3), following SRS §23.3 |
| D-85 | 2026-12-10 | The essentials flag is edited in the category editor as Essential / Everyday / Optional (`essential` / `neutral` / `discretionary`), for expense categories. Like a pin it is saved on its own, outside the undo log, and does not change `updated_at` | Default (session 3) |
| D-86 | 2026-12-10 | `parties` and `iou_entries` (planned for H3) are created in H1's migration 008, because Pocket Check's "Lent / gave on credit" chip needs them (SRS §23.5.2). Every planned `kind` (lent, borrowed, shop_credit, repaid_to_me, repaid_by_me) is allowed now so the CHECK list is never widened (D-47). H1 writes only `lent` and `repaid_to_me` ("Got it back" on the Plan screen). Money lent lowers money on hand; money repaid raises it | Default (session 4) |
| D-87 | 2026-12-10 | Aaj Koto?, method version 1: base = money on hand now + today's counted spending; allowance = ((base − reserved) ÷ days until the next income, at least 1) rounded down to ৳10; today = allowance − today's counted spending, never shown in red. Counted spending is today's expenses that are not in an essential category, not a bill payment (`recurring`) and not a Pocket Check entry. **Deviation:** SRS §23.5.1 says "discretionary" only, but no default category is discretionary, so the number would never move; non-essential is used instead (owner confirmed 2026-12-10). Today's income is in money on hand, so it raises today's number at once. Reserved (D-50): per pot that is not `personal`, the larger of its unspent allocation and its linked bills due before the next income; plus bills linked to no pot. "Not enough data yet" below 14 days of history, without a next income date or without money on hand; a pace range (25th to 75th percentile daily everyday spend) is labelled an estimate below 60 days or with irregular income; a passed income date gives "Income late?" | Default (session 4) |
| D-88 | 2026-12-10 | Pocket Check: the first count is only the starting point. Gap = expected − counted. The screen asks "Count again?" once when the difference is more than half of the week's logged spending, or more than ৳500 when less than ৳1,000 was logged. Up to 4 chips: the most used non-essential, unhidden expense categories of the last 60 days (fallback Food, Transportation, Groceries), plus "Lent"; what is left goes to Untracked. Extra money is saved as income (Other) or as "not counted before" (no entry). The Home card shows on the chosen weekday (default Friday) from 16:00, not within 3 days of a count, and not after "Not now" that day. An entry saved later but dated inside a counted week is offered against that week's Untracked entry (reduce it, or remove it when fully covered), undoable | Default (session 4), following SRS §23.5.2 and §23.3 starting values |
| D-89 | 2026-12-10 | Beton Din 60: the split opens on Home for an income at least 0.8 × the median of the previous 3 incomes (the first income always); a smaller one gets a quiet "Plan this?" link. Prefill: the bills pot gets the bills due before the next income, other pots their last amount (scaled down with integers when the income is smaller), the rest goes to "For me". Allocations must add up to the income exactly. Starter pots (Rent and bills, Family, For me) are created only when the user confirms. An income edited after its split marks the split stale and offers it again; deleting the income hides the split, undo brings it back | Default (session 4), following SRS §23.5.3 |
| D-90 | 2026-12-10 | Beta (open item 8): the feedback path stays offline. Settings → Beta feedback builds a plain-text report (counts of entries, Pocket Checks, planned incomes and Paid bills over 21 days, the untracked share in bands, app and OS version, the tester's notes) shown in full before the phone's share sheet; no amounts, names, categories or entry dates. Release signing reads an owner key from `~/.gradle/gradle.properties` when present (`plugins/with-release-signing.js`), otherwise the debug key; `npm run beta:apk` builds and checks for `INTERNET`. Version 0.2.0, `versionCode` 2. See `docs/beta/README.md` | Default (session 4). Owner decided 2026-12-10: the beta is signed with the owner's own key, never the debug key |
| D-91 | 2026-12-10 | Receipts and entries are linked many to many through `transaction_receipts` (id, transaction_id, receipt_id, amount_minor, timestamps, soft delete; one live link per pair; ledger triggers), migration 009. `amount_minor` null means "the whole receipt" and is allowed only while the receipt has one live link. Every scanned entry is backfilled with a null-amount link. `transactions.receipt_id` and its CHECK stay and now mean only "made by scanning this receipt"; reads of an entry's receipts go through links. Amends SRS §5.3 | Owner asked for many-to-many; detail proposed, awaiting owner |
| D-92 | 2026-12-10 | Any live expense can take receipts, scanned ones included; not income, not Pocket Check (reconcile) entries. At most 10 receipts per entry and 10 entries per receipt | Proposed |
| D-93 | 2026-12-10 | Totals still come from entries only. Per receipt, live link amounts never add up to more than its total; a split equals it exactly. Every amount the app proposes is shown before saving | Proposed |
| D-94 | 2026-12-10 | Ways in: detail card and "+ Add another receipt", the scan review's "Already logged this?" card (up to 3 expenses within 2 days and 15% of the total, or the same shop), ⋯ on a receipt for Link and Split. Attach reuses the live capture and "Review receipt" screens in attach mode (chip, entry category kept, no duplicate warning, "Attach receipt"); the scanner's adds-up check still gates first. Replaces today's inline duplicate notice and "Save anyway" dialog (amends D-30, D-66) | Proposed |
| D-95 | 2026-12-10 | When the entry and what its receipts cover differ: one "Which is right?" sheet, receipts pre-selected, with the limit meter (D-115) for each choice. Date asked only for an entry's first receipt. Shop name fills in only when the entry has none; otherwise "Receipt says X · Use it" | Proposed |
| D-96 | 2026-12-10 | Split by category: parts start from item categories; VAT, discount, rounding and unsorted lines go to the largest part and move with a tap; parts equal the receipt total. The original entry becomes the first part (same id); other parts are new `receipt` entries on the same receipt, locked like scanned entries. A part can point at an entry already logged instead | Proposed |
| D-97 | 2026-12-10 | Attach, unlink and split are grouped log entries (D-48) with the 8-second Undo, only while newest and unchanged (D-16). Deleting an entry soft-deletes its links; a receipt is soft-deleted only when its last live link goes | Proposed |
| D-98 | 2026-12-10 | Typed, spoken and bill entries stay fully editable with receipts; scanned entries keep their locks. Lowering an amount below what its links cover asks to lower the link amounts too | Proposed |
| D-99 | 2026-12-10 | `transaction_receipts` joins the backup; photos stay out as today. CSV gains a receipts (count) column. "Delete receipt photos after saving" applies to attaching too | Proposed |
| D-100 | 2026-12-10 | Migration 009 adds `receipt_items.source_part` and `source_box` (line position on its photo, as fractions) for the stitched scanned copy; older receipts show it without tap-to-highlight | Proposed (owner asked for the stitched copy) |
| D-101 | 2026-12-10 | Receipt categories are a view, not money: the receipt's Categories tab and a shop's "what you buy" use item categories, labelled so; reports count entries only (D-23); VAT, discount and rounding shown apart | Proposed |
| D-102 | 2026-12-10 | Shop sheet: grouped by the shop of D-119 (`merchant_aliases`), falling back to `merchant_key` (and only that until migration 010 lands); money from entries, "what you buy" from the last 90 days of receipt items; checked in the 20,000-entry test | Proposed |
| D-103 | 2026-12-10 | Parent groups: `category_groups` (migration 010) seeded with seven expense groups (Food & bazaar, Home & bills, Health & care, Getting around, Family & learning, Lifestyle, Other) and Earnings; `categories.group_id`. Renamable, reorderable, up to 12; display only, a group total is the sum of its categories; in the backup | Owner (seven groups approved); detail proposed |
| D-104 | 2026-12-10 | Three new default categories with stable ids: Household, Personal care, Eating out (Eating out under Getting around). "Food" keeps its name | Owner |
| D-105 | 2026-12-10 | About 25 hidden item kinds in code, stored on `receipt_items.item_kind`, each mapped to a default category; never in pickers; used by ideas 4 to 6 and Bazaar Memory | Proposed |
| D-106 | 2026-12-10 | Line category detection order: your memory, built-in list, shop hint, learned 3-gram naive Bayes, optional model tie-break, then the entry's category. Layers 1 to 4 pure TypeScript, under 50 ms for 40 lines. `receipt_items.category_source` and a sure / unsure band | Proposed |
| D-107 | 2026-12-10 | Review groups items by category with a share bar and each line's reason; unsure lines get a "? Check" chip and count toward "needs a look"; saving is never blocked | Proposed |
| D-108 | 2026-12-10 | Learning: on save, changed and confirmed-unsure lines go to `item_aliases` (pulled forward from Bazaar Memory, see D-141) with a toast and Undo, no question; latest fix wins; Settings › Categories › Learned items can forget one | Proposed |
| D-109 | 2026-12-10 | Entry category = the largest item share (ties: your usual at that shop). With two or more categories each at least ৳100 and 15%, the share bar offers "Keep as one" or "Split into N" (opens D-96). Keep as one is the default | Owner (keep as one); thresholds proposed |
| D-110 | 2026-12-10 | Totals, budgets, Home and Aaj Koto? come only from entries; item-level figures only on cards labelled "inside your receipts"; the receipt Categories tab shows leaf categories | Proposed |
| D-111 | 2026-12-10 | Ideas engine: deterministic rules (pace against usual, budget from usual, hidden inside one entry, a kind growing, price or more, pack size and shop, weekly story line), minimum history each, never on essentials beyond plain numbers, at most three cards, "Not now" hides one for 30 days. Part of Spending Memory (M4b); ideas 5 and 6 with Bazaar Memory (H4). No model | Proposed |
| D-112 | 2026-12-10 | Built-in brand and word list: a versioned JSON asset with a test that no key maps to two categories; not Open Food Facts; never overrides your memory. A starter list ships first; the curated list and the accuracy targets (3 in 4 right on first scan, 9 in 10 after a month, at most 1 in 5 unsure) come from the owner's ~30 receipts (D-140, session R) | Owner (receipts to seed it); detail proposed |
| D-113 | 2026-12-10 | Limits are the M4b budgets: one `budgets` table, scope category or group, period month or week, amount, alert levels on. No second alert system; "left" is never called a balance; no rollover in the first version. Amends D-11 and SRS §6.6 (weekly and group limits now in Phase 1; an overall budget still out) | Proposed |
| D-114 | 2026-12-10 | Alert levels: Close 80% and Reached 100% on; Halfway 50% off; Pace from day 7 of a month (day 3 of a week) when the projection ends 10% or more above, at most once a week. Each fires once per period per limit; dropping below resets it | Built as proposed after the owner's "start" on session 6 (2026-12-10); "at most once a week" is met as once per period per limit |
| D-115 | 2026-12-10 | Where alerts show: live meter on the entry screen (manual, voice, scan review), one Home card at a time (D-143), ticks in Reports. Notifications wait for D-55 and never carry an amount or category. Checks run on save and app open only | Proposed |
| D-116 | 2026-12-10 | Set-limit screen starts at your usual (median of 3 months, rounded up to ৳500), ± ৳500 steps. No suggested limit for essentials; you can still set one | Proposed |
| D-117 | 2026-12-10 | No red, no "overspent" or "warning": teal below 80%, amber from 80%; past the limit "This takes you ৳150 past the limit you set" with Raise it, Keep it, Hide till next month; same rules in Bangla | Proposed |
| D-118 | 2026-12-10 | Limits count confirmed expense entries by entry date; Untracked counts only toward an Other limit; a split receipt counts per part. Single-purchase caps stay Nijer Niyom's job. Limits do not change Aaj Koto? | Proposed |
| D-119 | 2026-12-10 | Shop reader order: memory (BIN / VAT number, phone, then name) in a new `merchant_aliases` table, built-in shop list (JSON asset with shop types, about 300 chains), header parser (skips greetings and M/S, PROP), model picks a header line index, then ask with header chips | Proposed |
| D-120 | 2026-12-10 | Invoice category order: items, your usual at the shop, shop type, model pick, you | Proposed |
| D-121 | 2026-12-10 | Model contract for receipt calls: only when the parser is unsure and a model is available; at most 150 prompt tokens; output an index or id from what was supplied, schema-constrained; past 2 s the no-model answer stands silently; output is a suggestion | Proposed, following D-38 |
| D-122 | 2026-12-10 | Each helper's model path ships only after it beats its no-model path by 10 points on a test set built from the owner's real receipts (D-59 rule) | Proposed, following D-59 |
| D-123 | 2026-12-10 | Agent list: shop and category reader, unsure line labeller, "Already logged this?" matcher, limit from words, same-item matcher join the plan; messy note, pasted message and card order were already specified. All model paths wait for the local-model spike | Proposed |
| D-124 | 2026-12-10 | Every on-device "agent" is a helper registered in code with a manifest (purpose, reads, suggests, Zod output, rules path, budget, languages, gate), including today's category suggester and the SRS §23.4 calls. None can be added from a file or settings. UI word: Helpers | Proposed |
| D-125 | 2026-12-10 | Tool gateway: helpers reach app data only through narrow, listed read tools and suggest-only outputs (pick, spans, order); never records, SQL, sums, amounts, Bangla text, the whole ledger, the network. The model never chooses a tool or a step (D-38 rule 3) | Proposed |
| D-126 | 2026-12-10 | Switches: master "Use AI helpers", per helper on/off and "Model when ready / Rules only". Helpers on with rules by default; a model only when available and the helper passed its gate | Proposed |
| D-127 | 2026-12-10 | Model router per call: built-in model if available and the input is English or Latin text, else the active imported model, else rules; Bangla always rules (D-40). Until D-59's evaluation of built-in providers passes, the router uses imported models or rules only (D-140 conflict note C6) | Proposed |
| D-128 | 2026-12-10 | Six built-in workflows run by one workflow runner: Receipt to entry, Salary day, Bills check, Quick note, New month, Weekly story. They can be switched off, not edited | Proposed |
| D-129 | 2026-12-10 | Custom workflows (one trigger, at most one condition, up to 5 blocks, an ending, up to 10, "Ask me first" when they suggest a change; `workflows` table in the backup) come in a later version | Owner (built-in only first) |
| D-130 | 2026-12-10 | Triggers are foreground events only: after scan, after save, income logged, app open, first open of a week or month, Run. No timers, background work or notification triggers | Proposed, following SRS §3 |
| D-131 | 2026-12-10 | Resource governor before each model step: rules instead when battery is under the user's cut-off and not charging, Battery Saver is on, the phone is hot, or free memory is under the model's peak × 1.25. The cut-off is a setting in Settings › AI on this phone, 5% to 50% in steps of 5, default 15% | Owner (setting, default 15%); rest proposed |
| D-132 | 2026-12-10 | Phone profile (memory, battery, heat, model gauges) shown only when "Show phone details" is on, off by default; refreshed every 2 s only while that screen is open; never logged | Owner |
| D-133 | 2026-12-10 | Startup queue after unlock: settings, run journal, app-open workflows, card order; rules only; no model load at startup; its own work within 250 ms after unlock on the reference phone (added to SRS §3 alongside the existing Home targets, C7) | Proposed |
| D-134 | 2026-12-10 | Run journal `workflow_runs`: checkpoint after each step; ids, indices and status only; on the backup exclusion list (D-54); cleared after 7 days | Proposed |
| D-135 | 2026-12-10 | Resume: a run you started resumes from the first unfinished step after Continue on a Home card; app-open runs rerun silently; Discard keeps photos and drafts | Proposed |
| D-136 | 2026-12-10 | Helper stats per helper over 30 days, counts only (runs, kept, fell back, average time) | Proposed |
| D-137 | 2026-12-10 | Settings › **AI on this phone** (master switch, phone check, built-in, import, Compare), then Helpers, then Workflows. Replaces the "AI models" screen name of D-36 and `models.md`; the install flow is unchanged (D-35, D-36) | Proposed |
| D-138 | 2026-12-10 | Battery and device facts from Expo modules; heat and available memory from a small local native module, through the AGENTS.md §4 dependency check when built (session 9) | Proposed |
| D-139 | 2026-12-10 | Registry, gateway, runner and journal ship first with rules only, wrapping today's suggester, bills check and scan pipeline. Router, governor and the import screen follow the local-model spike | Proposed |
| D-140 | 2026-12-10 | Phased order replacing D-62's remaining sessions 5 to 7 (`execution-plan.md`). Phase A, before the receipts: session 5 receipts and entries; session 6 line categories, groups and limits (M4b budgets); session 7 rest of M4b with the rules-only helper foundation; session 8 H3 then H2. Phase B, when the receipts arrive: receipt data session (test set, parser, curated lists, measured targets, evaluation sets), phone day, M2 on Android, Phase 1 Android release. Phase C, after the 6 GB phone: local models and helper model paths, then H4. Work that needs the receipts waits for them; everything else comes first | Proposed (owner asked for phases and to keep receipt-dependent scope after the receipts) |
| D-141 | 2026-12-10 | `item_aliases` arrives in migration 010 (D-108), not H4: normalised name → category and item kind, with a use count and a nullable `item_id`, so H4 adds `items` and `price_points` and fills `item_id` without rebuilding it. Amends SRS §23.9 | Proposed |
| D-142 | 2026-12-10 | Migration 010 rebuilds `budgets` (created empty in migration 001, never written, nothing references it) for limits: category or group scope with exactly one set, alert levels, fired-level state per period. No data to carry | Proposed |
| D-143 | 2026-12-10 | The limit card on Home uses the Spending Memory insight slot of SRS §23.6 (at most one), not the loop card slot, so the loop card priority is unchanged | Proposed |
| D-144 | 2026-12-10 | Purge policy (M4b): Settings › Backup & export shows how many deleted entries, removed receipt links and history rows are older than 90 days and removes them only after the user confirms. Receipts and photos are never purged; nothing is deleted automatically | Proposed |
| D-145 | 2026-12-10 | Migration 011 also adds `helper_stats` (per helper and day: runs, kept, fell back, time) for D-136; like `workflow_runs` it describes the phone, so it is excluded from backups and has no `ledger_version` triggers. The `ai` setting (switches, battery cut-off, phone details) is device-only and not restored | Proposed |
| D-146 | 2026-12-10 | Resume (amends D-135): an interrupted scan keeps its prepared photo copies so Continue re-runs the scan; Discard deletes those temporary copies (the gallery photos are untouched). Scans attaching to an existing entry are not resumable | Proposed |
| D-147 | 2026-12-10 | Home shows one Spending Memory slot card: a limit card first, otherwise the top insight with Dismiss (extends D-143) | Proposed |
| D-148 | 2026-12-10 | Session 8 builds H3 (M7) and H2 (M6) in one PR off main, with one migration (012) for both: `wishes`, `transaction_tags`, `occasions`, `habit_rules`, `story_log` (backed up, `ledger_version` triggers), `transactions.external_ref_hash`, `iou_entries.transaction_id`, `pots.target_minor` and `target_date` | Proposed (owner prefers batched sessions) |
| D-149 | 2026-12-10 | Paste-a-Message uses `expo-clipboard` (MIT, no Android permissions). The clipboard is read only inside the Paste button's handler; the text is parsed, the `provider:REFERENCE` is hashed with SHA-256 (`expo-crypto`), and the text is dropped. Only the hash is stored, for "already noted on <date>". A read needs the amount to appear in the text exactly. Source `paste` locks no field | Proposed |
| D-150 | 2026-12-10 | Worth it? asks about non-essential expenses: no default category carries `discretionary`, so "discretionary" means not essential (as D-87). Bills (`recurring`), reconcile entries and Untracked are never asked. At most 3 a day, largest first; the card follows a setting (on by default) | Proposed |
| D-151 | 2026-12-10 | Dokan / Ghor: business mode is a setting, off by default; the entry form then shows Ghor / Dokan, starting at the last one used. Aaj Koto? counts household spending only. A Pocket Check still counts all money on hand (no business share of a count), and there is no "drawings" line yet | Proposed |
| D-152 | 2026-12-10 | Shop credit: "On credit at this shop" on a new expense saves the expense and a `shop_credit` IOU linked by `iou_entries.transaction_id`, in one group. Deleting the expense deletes the payable in the delete's group; undo restores both. Paying the shop later is "Paid back" in Baki Khata, not a second expense | Proposed |
| D-153 | 2026-12-10 | A pasted cash out fills only its fee as the expense (the rest is the user's own money moving). Any other fee is offered as a one-tap "Add the fee", never added silently. A date after today is dropped | Proposed |
| D-154 | 2026-12-10 | Occasions table v1, maintained by the owner: Eid ul-Fitr and Eid ul-Adha 2025 to 2036 from the Umm al-Qura estimate plus one day for Bangladesh, shown as estimates; Pohela Boishakh 14 April; school year 1 January. A user's date replaces the table date within 40 days; a fund matches its occasion within ±2 days. All four are off until the user turns one on | Proposed |
| D-155 | 2026-12-10 | The What-If simulator (SRS §11) is not built, so the 48-hour list shows the wish in the user's own numbers instead: days of today's number, and the pot it would take all or most (≥ 25%) of. Bills and personal pots are left out | Proposed |
| D-156 | 2026-12-10 | Weekly story: the `weekly_story` workflow is now ready. The card shows on the chosen day (Friday by default) from 14:00 once a week; facts score size + 30 for novelty against the last 4 stories + 15 when actionable, threshold 25, no story under 3. The card orderer helper may pick the order; any invalid order falls back to the score order silently. `story_log` keeps fact keys only | Proposed |
| D-157 | 2026-12-10 | Nijer Niyom: one active rule at a time, seven days, a rolling count of held days ("held on 4 of 6 days"), never a streak. At the end: Keep (a new week), Change (the old one is marked changed) or Drop. Essential categories are refused by the service, not only hidden in the picker | Proposed |
| D-158 | 2026-12-10 | Family and giving pots: one card a month, "Sent this month?", whose "Add it" opens a filled entry (Family category); it is quiet once a linked entry of at least half the plan exists. The Zakat helper only works out 2.5% of what the user types; it has no nisab table, gives no ruling and saves nothing | Proposed |
| D-159 | 2026-12-10 | Entry form shortcuts: "I lent this", "I borrowed this" and "Thinking of buying" move the typed amount to Baki Khata or the 48-hour list, so lending, borrowing and wishes never become an expense by mistake. A wish's "Bought it" opens a filled entry and marks the wish bought only after the entry is saved | Proposed |
| D-160 | 2026-12-12 | Navigation: a flat pill tab bar with Home, Transactions, Reports and Plan, and a separate + that opens a Capture sheet (quick add, scan, voice, paid a bill, income, Baki, Pocket Check, and a stopped scan to continue). Voice and Scan stay routes but leave the bar | Owner (mock approved 2026-12-12) |
| D-161 | 2026-12-12 | UI and motion rules in `docs/ui-rules.md` are the owner's standing rules: theme tokens only, semantic `income` / `expense` / `pending` colours, flat outlined surfaces, tabular numerals, zero-bounce timings (100 / 120 / 180 / 220 / 200 ms), FlashList, gesture-handler, reduced motion | Owner |
| D-162 | 2026-12-12 | Glassy references are borrowed flat: soft tonal fills and big stat numbers, no blur, glow or elevation 2+. Home leads with a dark hero (balance, then today / week / month spent, received and net), four quick actions, then Up next (bills and the expected income, marked as an estimate) | Owner (mock approved) |
| D-163 | 2026-12-12 | Quick add: a keypad sheet (amount, top six ranked categories, today) saves through `TransactionService.addManual`, checks same-day duplicates first, and offers Undo in a toast, which deletes the entry with its action log. More details opens the full form with the amount and category carried over | Owner (mock approved) |
| D-164 | 2026-12-12 | Toasts are built in (`Toaster`, Reanimated, no bounce), not sileo-native: 0.1.1 was its only release, it needs Skia, expo-glass-effect and the web `sileo` package with react-dom, and its default spring bounces | Recommended, owner chose the build |
| D-165 | 2026-12-12 | The entries feed moves from SectionList to FlashList 2 with sticky day headers (`toFeedRows`) | Owner's rules |
| D-166 | 2026-12-12 | Ship Qwen3.5 0.8B as the on-device model, inside the sideloaded beta APK: ggml-org's `Qwen3.5-0.8B-Q4_0.gguf` (563,036,064 bytes, SHA-256 `57d19977…f8cf`, Apache-2.0; Qwen publishes no GGUF of its own), stored uncompressed under `assets/models/` by `plugins/with-bundled-model.js` and fetched and checked on the build Mac by `scripts/fetch-model.sh`. It is copied once into private storage when the user first turns it on (about 1.1 GB on the phone with the APK's own copy). The build checks the SHA-256; the app checks the size, as the APK signature protects the file. Amends `models.md` ("nothing is bundled") and, for the beta only, the 200 MB store size target; a Play release needs an install-time asset pack (open). Pulls part of session 9 (D-140 Phase C) forward | Owner ("ship with qwen3.5 0.8 B", then "go ahead" to bundling); replaced by D-179 on 2026-12-13 |
| D-167 | 2026-12-12 | The model is off by default (switch in Settings › AI on this phone). Until the helper gates of D-121 to D-123 can be measured (session R), one helper may use it: the category suggester, for English and Latin Banglish, and only when its rules find nothing. Bangla stays on rules. Its 30-day counts (runs, kept, fell back) are the evidence until the evaluation sets exist; every other helper keeps "rules" | Owner ("go ahead" to the gate waiver as recommended) |
| D-168 | 2026-12-12 | The category suggester's model call: a numbered list of up to 16 of the user's category names in Latin letters, payee and note clipped to 60 characters each, a fixed instruction, output held by JSON schema to `{pick: -1 … n-1}`, at most 12 output tokens, thinking off, greedy sampling. A number outside the list, -1 or anything else gives no suggestion. Its pick shows as a medium suggestion "Suggested … by the on-device model". The suggester's budget goes from 800 ms to 2 s (D-58's limit), measured on the phone | Proposed |
| D-169 | 2026-12-12 | Runtime: `llama.rn` 0.13.0 pinned (MIT, New Architecture, llama.cpp b13151 which reads Qwen3.5), CPU only: its OpenCL and Hexagon libraries and manifest entries are switched off in its config plugin. Its npm `postinstall` fetches prebuilt native libraries from the matching GitHub release and checks them by SHA-256 (build time, never on the phone). `expo-device` (total RAM) and `expo-battery` (level, charging, Battery Saver) feed the governor; neither adds a permission. Free memory and heat still wait for D-138's native module, so the governor uses total RAM against the minimum (6 GB, read as at least 5.5 GB) instead of free memory | Proposed |
| D-170 | 2026-12-12 | Model state lives in the device-only `ai` setting (`model: {on, modelId, check}`, absent in older settings and read as off), not in an `installed_models` table: there is one bundled model, so no migration. The check stores load time, speed and answer time only. The copy is in private storage, outside the app's backups and Android backup (`allowBackup: false`) | Proposed |
| D-171 | 2026-12-12 | Model lifecycle: loads when the entry or receipt review screen opens and the model is on and allowed (never at start-up, D-133), unloads after 2 minutes idle or as soon as the app leaves the foreground, one model at a time. A call made before the load finishes takes rules. The governor runs before each call | Proposed |
| D-172 | 2026-12-12 | The model loads memory-mapped without weight repacking (`no_extra_bufts: true`). Measured on the OnePlus 8T: with repacking the app's PSS was 1.44 GB with the model loaded (weights twice: mapped file and repacked heap); without mmap 1.37 GB; mapped without repacking 0.87 GB (app without the model: 0.15 to 0.17 GB). The cost is a slower first answer (1.6 s against 1.1 s right after loading; 0.7 s warm), still inside the 2 s budget | Proposed (measured) |
| D-173 | 2026-12-12 | llama.rn is built from source with `patches/llama.rn+0.13.0.patch` (patch-package), not from its prebuilt libraries. The prebuilt release libraries write the prompt's token ids to logcat at INFO level on every call (`loadPrompt: prompt_tokens = …`, seen on the OnePlus 8T), and those ids decode back to the payee and note with the public tokenizer: against invariant 10. The patch removes that block and the prompt text in a decode-error line, and compiles every other INFO line out (`LOG_INFO` follows `LOG_VERBOSE`, which release builds leave out). `plugins/with-bundled-model.js` sets `rnllamaBuildFromSource=true` and builds only the generic, ARMv8, ARMv8.2+dotprod, ARMv8.2+dotprod+i8mm and x86-64 variants (no OpenCL/Hexagon variant). `npm run beta:apk` stops if any `librnllama*.so` in the APK still holds the logging string. Cost: a clean release build takes about 16 minutes longer. Re-measured on the 8T with the source build: warm answers 670 to 693 ms, 16 to 18 tokens/s, PSS 0.87 to 0.89 GB with the model loaded, first answer after a fresh copy 3.5 s (then 1.6 s, then warm); the only RNLlama log line left is a WARN without content | Proposed (measured) |
| D-174 | 2026-12-12 | Helper accuracy tests (owner asked 2026-12-12): made-up evaluation sets in `tests/fixtures/eval/` (58 typed expenses, 74 receipt lines on 10 receipts, 24 receipt headers; no personal data), scored by `tests/integration/helper-eval.test.ts`. The rules baseline is locked in the normal test run. `npm run eval:build` builds a host runner from the llama.cpp inside llama.rn (the model's chat template, a JSON-schema grammar and greedy decoding as llama.rn sets them up, CPU only; not compared prompt for prompt with the phone) and `npm run eval:helpers` scores each helper with the bundled model against the D-122 gate (+10 points). The first run showed the model choosing "Other" for most cases the rules could not place, which helps nobody, so "Other" is no longer offered to the model. Then, on the Mac: category suggester 70.7% rules, 75.9% with the model (+5.2, does not pass; 4 of its 15 suggestions right); line labeller 70.3% to 83.8% (+13.5, passes); shop reader 54.2% to 66.7% (+12.5, passes). The model leans to one category (Household) when unsure, which flatters the receipt-line score. The sets stand in for the session R sets, so no helper changes on these numbers alone: the category suggester keeps the D-167 waiver until the owner decides, and the line labeller and shop reader model paths stay unwired (their prompts exist for the tests only, `src/ai/lines/receipt-model-prompts.ts`) | Proposed (measured) |
| D-175 | 2026-12-12 | Model benchmark and agentic set (owner asked 2026-12-12): a router set of 46 Ask Your Money questions where the model picks the reviewed tool or none (`tests/fixtures/eval/ask-questions.ts`, prompt in `src/ai/ask/ask-model-prompt.ts`, not wired), and six Q4_0 models scored on all four sets on the Mac (`EVAL_MODEL_FILE`). Only Qwen3.5 2B clears +10 on the category suggester (+10.3); no model clears the router, and all of them route most "do something" questions to a tool, so a model never decides alone that a question is answerable. Results in `docs/milestones/local-model-qwen.md`. No model changed: switching to 2B needs the owner's decision and a phone measurement | Proposed (measured) |
| D-176 | 2026-12-12 | Home's money card is "Money tide" (owner's pick of four finishes, 2026-12-12): a deep teal gradient instead of the black inverse slab, with two slow waves whose water line stands at the share of income spent in the selected range. The waves drift linearly in opposite directions (9 s and 14 s loops), the level eases to its new height in 600 ms after a save or a range switch, and a save sends one sheen across (`TIDE` in `src/theme/motion.ts`). Transform only on the UI thread; the shapes are drawn once per layout (`tide-geometry.ts`). Still with reduced motion on and while Home is out of view. Colours in `tideColors(theme)`, checked at 4.5:1 against the lightest spot in both themes. Adds react-native-svg 15.16.0 (SDK 58 version, MIT, native: the dev client and beta APK must be rebuilt) | Owner's pick |
| D-177 | 2026-12-12 | Background patterns for the money card, drawn with react-native-svg under the waves (`motifShapes`): `kantha` (rows of running stitch after nakshi kantha quilts, the default), `ripples` (rings from the top-right corner, a coin dropped in water), `dots` (a halftone that thins towards the bottom-left) and `none`. One constant, `HERO_MOTIF` in `home-hero.tsx`, picks it; options shown to the owner on the design canvas (board 6) | Owner picked `ripples` (2026-12-13) |
| D-178 | 2026-12-13 | Local models are imported from a GGUF file the user already has on the phone (owner, 2026-12-13: "don't want to ship the model; create feature to load local models from gguf files"). Settings › AI on this phone › On-device model › Choose a .gguf file opens the system picker (expo-file-system `File.pickFileAsync`, no permission). The app reads the header in place (`src/ai/models/gguf.ts`: magic, version 2 or 3, every count, length and offset bounded, every tensor type known to llama.rn 0.13.0's ggml, offsets aligned, data inside the file, a text model with a tokenizer) before anything is copied. Any GGUF that passes may be imported: the compiled-in catalog and its SHA-256 gate are dropped, because a user's own file cannot be listed in advance. In their place: the header check, the device check and confirmation (D-180), a second header check on the copy, the 10-second check, and output held to a JSON schema and validated with Zod as before (invariant 3). One imported model at a time; importing another replaces it. The copy and its record (`models/<id>.gguf`, `models/model.json`) are in private storage, outside every backup. Metadata text from the file is cleaned and only shown | Owner (feature); detail proposed |
| D-179 | 2026-12-13 | No model ships with the app (owner). Removed: the Qwen asset in the APK, `plugins/with-bundled-model.js` (its llama.rn build-from-source settings and R8 keep rule stay, now `plugins/with-llama-rn.js`, D-173), `src/ai/models/catalog.ts`, and the model step of `npm run beta:apk`, which now stops if any `.gguf` is inside the APK. The APK drops by about 563 MB. `scripts/fetch-model.sh` becomes `scripts/fetch-eval-model.sh`, for the desktop accuracy tests only (D-174). The beta's earlier copy in private storage is not adopted: Settings offers to free it ("An older model copy still uses 537 MB"), never deleting it unasked. Replaces D-166; D-167 to D-175 stand for whichever model the user imports | Owner |
| D-180 | 2026-12-13 | Expected resource use, shown before the user confirms (`planModel`): memory while it runs = file size (weights memory-mapped, not repacked, D-172) + KV cache for 512 tokens from the file's own shape (f16; 64 MB when the file does not say) + 160 MB runtime, calibrated on the OnePlus 8T's measured Qwen3.5 0.8B (0.70 to 0.72 GB). Phone memory needed = the larger of 5.5 GB (D-58) and three times that estimate, rounded up to 256 MB; free storage needed = file size + 300 MB. Too little memory, unknown memory or too little storage disables Import and says why. The comparison shows name, parameters, main quantisation, architecture, storage before and after, memory estimate against the phone's, what it replaces, the licence the file states (or that it states none), the battery note, and what turns on after the check | Owner asked for the check; figures proposed |
| D-181 | 2026-12-13 | After import the copy's SHA-256 (expo-file-system's native digest) is kept in the record. A file whose hash is in `TESTED_MODELS` (today ggml-org's Qwen3.5 0.8B Q4_0, the D-172 to D-175 measurements) shows "Tested with Pocket Ledger"; it is a note, not a gate. The model is still off until its 10-second check passes, and helpers follow D-167 whatever the model | Proposed |
| D-182 | 2026-12-13 | The money card's three tiles are meters (owner's pick of four tile styles on canvas board 6): Spent, Received and Left, each with an icon (arrow out, arrow in, wallet, nudged to their optical centre), the amount, a thin bar and a caption with its percent of income in the range (`heroMeters`). With no income in the range the bars stay empty and say "No income yet". The net tile is now labelled Left. The Home skeleton draws the taller tiles | Owner's pick |
| D-183 | 2026-12-13 | One `ActionButton` replaces Paper's `loading` prop on all the buttons that used it. A busy button keeps a spinner (owner, 2026-12-13: "show spinner instead of progress bar"): an 18 dp ring at the button's right edge, 16 dp in, with the busy label centred (owner: "place the spinner right aligned and text centered"); buttons get 44 dp side padding. It turns with Reanimated (rotate only), 800 ms a turn. When the job knows how far along it is, the ring fills and the label shows the percent. Loading screens still use skeletons: `no-spinners.test.ts` keeps banning `ActivityIndicator` and now also bans `loading=` on a Paper Button | Owner (go 2026-12-13) |
| D-184 | 2026-12-13 | Five patterns, as `ActionButton` kinds: A save and leave, B save and stay, C remove then Undo, D confirm with no undo, E long job. The inventory is on the "Action button states" canvas | Owner (go 2026-12-13) |
| D-185 | 2026-12-13 | Timing: no change for the first 300 ms after a press; once shown, busy stays at least 500 ms. Labels swap in 120 ms with a 6 px slide, colour layers fade in over 180 ms. Width never animates (all labels share one cell). Only transform and opacity move (`ACTION` in `motion.ts`) | Owner (go 2026-12-13) |
| D-186 | 2026-12-13 | Success is the primary container colour with a check, never income emerald. Failure is the error container colour, an alert icon and words, never colour alone | Owner (go 2026-12-13) |
| D-187 | 2026-12-13 | Failure reads "Couldn't save · Try again" (narrow buttons: "Try again") with one reason line under it. The button stays pressable as the retry, inputs are kept, and it nudges once, 4 px in 180 ms, no spring | Owner (go 2026-12-13) |
| D-188 | 2026-12-13 | One haptic per action: success notification for A, D and E; selection for B; light impact for C and Undo; error notification for any failure; nothing when busy starts | Owner (go 2026-12-13) |
| D-189 | 2026-12-13 | Screen readers: the button reports busy and its label is the visible label. D and E announce their start, B, D and E their end; a toast speaks for A and C; a failure announces its reason | Owner (go 2026-12-13) |
| D-190 | 2026-12-13 | Reduced motion: no press scale, slide or nudge; labels and colours switch at once; the spinner keeps turning slowly (2400 ms a turn). Haptics and announcements unchanged | Owner (go 2026-12-13) |
| D-191 | 2026-12-13 | Every Paper Snackbar moves to the one Toaster (from the toast store, or from screen state with `useStateToast`). One at a time, one action, 8 s with an action, 4 s without. A test bans `<Snackbar` | Owner (go 2026-12-13) |
| D-192 | 2026-12-13 | Bangla buttons use "সেভ", not "সংরক্ষণ"; Undo is "ফিরিয়ে আনুন" everywhere; failures read "… হয়নি · আবার চেষ্টা" | Owner (go 2026-12-13) |
| D-193 | 2026-12-13 | How long success stays: A leaves at once (no artificial wait) and the next screen's toast confirms; B shows "Saved" until something changes; a finished card leaves 600 ms after its check; E stays done until the screen is left. Success shows only after the write returns (persist first) | Owner (go 2026-12-13) |
| D-194 | 2026-12-22 | Quick Add items are presets saved in the `quickAddItems` settings key (max 8, unique ids and names): name (saved as merchant), expense/income, category, default amount, optional description, notes and business-mode sphere. Entry time changes only the amount; a pencil icon opens the full entry form with every field pre-filled. The preset saves as a `manual` entry dated today, with the usual duplicate check and Undo. A preset whose category is gone or no longer fits is hidden from Capture and flagged in Settings; it is never deleted automatically. No migration; the key is in backups | Owner (go 2026-12-22) |
| D-195 | 2026-12-22 | The dependency map (`milestones/product-evolution-baseline.md` §7) is confirmed with three corrections: P3 closes when its flows pass, with receipt accuracy judged in P1 and P4 and the 4 GB phone needed only for speed and memory targets; the shopping list MVP (P5.2) needs only the P3 exit and its design, not M3b acceptance; scanner v2 sits in P4, after P1's measurements (see D-196) | Owner (2026-12-22) |
| D-196 | 2026-12-22 | Scanner v2: only the research step is approved, on Android. Measure the current scanner on real receipts and try live camera frames in a throwaway build; the owner decides on the rebuild from the results. Phases 1 to 7 and iOS are not approved, and the current scanner (including the review opening by itself, SRS §8.7) does not change | Owner (2026-12-22) |
| D-198 | 2026-12-23 | Two Android home screen widgets, **Quick add** (2 × 1, 4 × 1, 4 × 2) and **Today** (2 × 2, 4 × 2), built now, before P3 closes, at the owner's request. A small module of our own (`modules/pocket-widgets`, Kotlin, no new library in the app) draws finished text the app prepares: `expo-widgets` stores its data as plain text and has no scheduled updates on Android, and `react-native-android-widget` stores each widget as an unencrypted picture behind a provider open to other apps. Seven days are prepared ahead; an alarm that does not wake the phone moves to the next day. After that it says "Open PocketLedger to update". D-197 is set aside for message sync | Owner (go 2026-12-23) |
| D-199 | 2026-12-23 | Amounts on the Today widget are hidden until the user turns on Settings › Widgets › Show amounts. While hidden, no amount is handed to the widget, only the entry count and the percent of income spent. What the widget shows is stored encrypted (AES-GCM, key in the Android Keystore), never in plain text; if it cannot be encrypted, it is deleted. The switch (`widgetAmounts`) stays on the phone: it is not in backups, so a restored phone starts hidden | Default (in the plan the owner said to start) |
| D-200 | 2026-12-23 | The Today widget always shows a bar of this month's spending against this month's income, at every size: success (green) below 70%, warning (amber) from 70%, danger (red) from 90%, full and red past 100% with the true percent in words. The owner chose the bar and the colours; the 70% and 90% steps are defaults (`src/domain/widgets/income-bar.ts`). Without income this month the bar is empty and says so. This is the one place where red marks a level: limits and the habit loop stay never red (D-117, SRS §23.2) | Owner (2026-12-23); steps: default |
| D-201 | 2026-12-23 | A widget opens the app with a link: `pocketledger://quick-add?type=expense` or `income`, with `item` for a saved item, or the existing scanner route. The link carries no amount and saves nothing, so another app can only open the sheet, never fill it in. In a running app the sheet opens over the current screen and keeps a half-typed entry | Default (in the plan the owner said to start) |
| D-202 | 2026-12-23 | The widgets add no permission and no network use, and both opt out of the lock screen (`not_keyguard`, Android 16) | Default (in the plan the owner said to start) |
| D-203 | 2026-12-23 | A tap on a widget never saves. Quick add shows the first three saved items in their Settings order. Balance, bills and Baki stay off the home screen. iPhone widgets wait for the iOS build | Default (in the plan the owner said to start) |
| D-204 | 2026-12-23 | The currency symbol is a setting: ৳ (default), Tk, টাকা, BDT or up to 4 letters or currency signs of the user's own, with a no-break space after a word. It only changes how amounts look. The ledger stays in BDT (D-13), CSV keeps the BDT code, and the steps and thresholds stay in taka. Stored as `currency` `{code, symbol}`, no migration. Changing the currency itself, with convert, keep the same numbers or start fresh, waits for the close of P3 | Owner (2026-12-23: symbol now, conversion after P3); details default |
| D-205 | 2026-12-24 | P3 is closed, and new database migrations and P5 may start. The three phone flows that fail on message timing (`e2e:quick-add`, `e2e:home`, `e2e:entry`) and the restore by hand stay open as follow-ups; they are not recorded as passed | Owner |
| D-206 | 2026-12-24 | A ledger can be in one of 15 currencies: BDT, INR, PKR, NPR, USD, EUR, GBP, SAR, AED, QAR, MYR, SGD, CAD, AUD, JPY. Still one currency per ledger (D-13). The list decides symbols, grouping (lakh or thousands) and the size of steps and thresholds. Kuwaiti, Omani and Bahraini money is left out: it needs three decimals. New rows take the code from the setting in the same SQL statement; a missing or damaged setting is read from the newest entry, never guessed | Owner (change the currency); list and details default |
| D-207 | 2026-12-24 | Changing the currency of a ledger with amounts shows a warning first and offers three ways: convert at one rate the user types (the app is offline), keep the same numbers, or start fresh. Converting uses whole-number arithmetic, rounds half up to the smallest unit, never turns an amount into nothing, and moves leftover cents so receipts, shared receipts, settled debts, Pocket Checks and salary splits still add up. All of it is one database transaction; the undo history is cleared | Owner (warn, convert or reset); rules default |
| D-208 | 2026-12-24 | Before a change the app writes an encrypted copy into its private folder, with a random key in the phone's secure storage. "Go back" restores it for 7 days, then it is removed. One copy only; it never goes into a backup. Photos of receipts erased by "Start fresh" are removed with it | Default |
| D-209 | 2026-12-24 | Nothing is converted silently: a pasted bKash, Nagad or bank message fills nothing when the ledger is not in taka, a receipt with another currency's mark gets a notice, and restoring a backup names its currency when it differs | Default |
| D-216 | 2026-12-24 | The shopping list (P5) is built in this order: list and items, receipt matching, suggestions, item report, basket estimate and budget. Ticking a row records that the item was bought that day (`item_purchases`), so suggestions can later work without receipts. A tick never writes an entry and never changes spending | Owner (2026-12-23: suggestions after receipt matching; 2026-12-24: start); tick as purchase record: default |
| D-217 | 2026-12-24 | Every item exists once. A name belongs to one item (`item_names.name_key` is the primary key) and an item has at most one open row (partial unique index). Adding an item that is already on the list offers to add the amount instead. Likely duplicates are only asked about, one question at a time; Merge has Undo and Keep both is remembered. `item_aliases` keeps its own job (the category of a printed line) and its `item_id` stays unused, which replaces D-141's plan for it | Owner (items unique and deduplicated); details default |
| D-218 | 2026-12-24 | The app ships a list of 164 common items with their English, Bangla and Banglish names, so "dim", "ডিম" and "eggs" are one item. An item row is written only when the item is first used | Default (in the plan the owner said to start) |
| D-219 | 2026-12-24 | An item's picture is an icon from a fixed set, or a photo cut to a 256 px square of at most about 40 KB. The photo is stored in the encrypted database, so it is in backups. Without either, the first letter shows. No network | Owner (icon or image per item); details default |
| D-220 | 2026-12-24 | Amounts are stored as whole grams, millilitres, pieces, packs or bunches with the unit they were typed in (a hali is 4, a dozen 12), never as fractions. Only amounts of the same kind are added together | Default (in the plan the owner said to start) |
| D-221 | 2026-12-24 | Finish shopping offers three ways: add the total as an expense (Groceries, or Other when Groceries is hidden), scan the receipt, or finish without an expense. Each clears the ticked rows, and Undo brings them back and removes the entry | Default (in the plan the owner said to start) |
| D-222 | 2026-12-24 | A new row starts with the amount bought last time. An item that is ticked and added again gets a new row; unticking then joins the two | Default (in the plan the owner said to start) |
| D-223 | 2026-12-24 | The shopping list opens from Plan and from the + sheet. The five tabs stay | Default (in the plan the owner said to start) |
| D-224 | 2026-12-24 | A printed receipt name is matched by itself only when it is exactly a known name, after taking off a code the shop puts in front of its goods. Anything else is a guess that waits for a tap. The answer is remembered per printed name (`receipt_names`), including "Not an item to follow", and applies to every receipt with that name. Printed names never show among an item's own names | Default (receipt matching asked for by the owner 2026-12-23) |
| D-225 | 2026-12-24 | One receipt line is one purchase of its item. It joins the user's own tick of the same day or one day away, never a second purchase, and adds what was paid, the shop and the amount. What a deleted receipt added is hidden, and comes back with Undo. Matching never writes an entry and never changes a total | Default (receipt matching asked for by the owner 2026-12-23) |
| D-226 | 2026-12-24 | The amount is taken from a line only when the line makes it clear: a printed size times the count, or a weighed quantity. Otherwise only the date and the price are kept | Default (receipt matching asked for by the owner 2026-12-23) |
| D-227 | 2026-12-24 | Rows leave the shopping list only when the user taps Done on the match screen, and only rows added on or before the receipt date. Undo brings back the rows and the earlier answers | Default (receipt matching asked for by the owner 2026-12-23) |
| D-228 | 2026-12-24 | An item's rhythm is the median of its last 8 gaps between days it was bought, from at least 3 such days, and only when 60% of the gaps are within 35% (or 2 days) of it. With a known amount on every day, the gap follows the amount bought last. It is worked out when needed and never stored. No model | Default (in the plan the owner said to start) |
| D-229 | 2026-12-24 | An item is suggested from one usual shopping-trip gap (1 to 7 days) before it is due, never before 60% of the gap, and no longer after twice the gap. Most overdue first, 5 at first. Items bought about every day are quick buttons under "Often bought" instead | Default (in the plan the owner said to start) |
| D-230 | 2026-12-24 | "Not now" hides a suggestion for half its gap (at least 3 days); twice in a row hides it until it is bought again. The item page turns suggestions off, or sets "Buy every … days", which counts from the last purchase and needs only one | Default (in the plan the owner said to start) |
| D-231 | 2026-12-24 | A suggestion says how often an item is bought and when last, never what is left at home. It shows on the shopping list and as Home's last-priority next action. No notifications, and nothing is added without a tap | Default (in the plan the owner said to start) |
| D-232 | 2026-12-24 | An item's report covers the last 3 months or this year. Spent adds up its receipt lines as printed; a discount on the whole receipt is not spread over them. It says how many purchases have a price. Worked out when shown, never stored, never added to Reports | Default (in the plan the owner said to start) |
| D-233 | 2026-12-24 | Purchases on one day count as one. A day counts as priced only when every purchase that day has a price | Default (in the plan the owner said to start) |
| D-234 | 2026-12-24 | A price per kilo, litre, or counted unit is compared only with three priced days in the same kind of unit; the report then says how much more or less the last one was than the first. With fewer, only the last price shows. Pack and bunch prices are marked as a rough comparison | Default (in the plan the owner said to start) |
| D-235 | 2026-12-24 | All items lists the most expensive first and says how much of the spending in Groceries has item prices. An entry never counts beyond what was paid, a receipt never counts twice, and lines that went to an entry of another category are left out | Default (in the plan the owner said to start) |
| D-236 | 2026-12-24 | The shopping list says what it may cost, always as "about" and always with how many of its items have a price. A row takes its receipt price if it has one, then the price the user expects, then the latest price paid in the last year, scaled to the amount on the list | Default (in the plan the owner said to start) |
| D-237 | 2026-12-24 | Nothing is guessed across kinds of unit: 3 packs get no price from a price per kilo. The estimate is never stored and never counted as spending | Default (in the plan the owner said to start) |
| D-238 | 2026-12-24 | An optional budget for one shopping trip, kept as a setting. It says how much is left or how far above the estimate is, and never which item to drop. A currency change converts it; Start fresh clears it | Default (in the plan the owner said to start) |
| D-239 | 2026-12-24 | Narrows D-224: "Yes to all" on the match screen takes only clear guesses, where nothing but describing words (size, colour, origin, quality) follows the item's name and no word names another kind of product. "Egg Noodles" is still asked, with its own tick | Default (found on the emulator in beta 0.5.0) |
| D-240 | 2026-12-24 | Changes D-229: the stop after twice the gap applies only to a rhythm the app worked out. "Buy every … days" set by the user keeps suggesting. The item page says why an item with a rhythm is not suggested: stopped, or hidden by "Not now" and until when | Default (found on the emulator in beta 0.5.0) |
| D-241 | 2026-12-24 | Backup gets **Save to phone** (Android) as its main button, with **Share backup** beside it. It opens Android's own "save as" screen, so the user picks the folder and no storage permission is needed. `expo-file-system` only offers a folder picker, and Android 11+ refuses the Download folder there, so this is a small module of our own (`modules/pocket-files`). Cancelling keeps no backup and keeps the typed passphrase; a failed save removes the empty file it made, never a file that was there before. The private copy is deleted right after. On iOS the share sheet already has "Save to Files", so there the one button stays | Owner (asked for the option); design default |
| D-242 | 2026-12-24 | CSV export gets Save to phone too, in Settings and in Reports. The choice (Share or Save to phone) sits in the "not encrypted" warning, so the warning always comes first and the cards keep one button. The private copy is deleted right after a save | Owner |

## 4. M0-S report format

```json
{
  "expo_sdk": "58.1.1",
  "react_native": "0.88.1",
  "devices": [{ "id": "", "model": "", "os": "", "ram_gb": 0 }],
  "whisper_rn": { "version": "", "android_runs": false, "ios_runs": false },
  "audio": { "requested_hz": 16000, "actual_hz_android": 0, "actual_hz_ios": 0, "resample_needed": false },
  "models": [
    {
      "name": "",
      "quantization": "",
      "size_mb": 0,
      "device": "",
      "latency_ms_5s_utterance": 0,
      "peak_extra_memory_mb": 0,
      "amount_correct": { "en": "0/0", "bn": "0/0", "banglish": "0/0" }
    }
  ],
  "ocr_android": { "engine": "mlkit", "release_build_no_network": false, "total_correct": "0/0" },
  "ocr_ios": { "engines_tried": [], "mlkit_network_hosts_seen": [], "total_correct": "0/0" },
  "sqlcipher_ios_encrypted": false,
  "decision": {
    "sdk": "58 | 57",
    "model": "",
    "packaging": "bundled | install-time asset pack | file import",
    "default_language_mode": "auto | bn | en",
    "ios_ocr_engine": ""
  }
}
```

Go / no-go:

- **SDK:** stay on 58 if speech and OCR both run on both platforms. Otherwise repeat the spike on 57 before any M2 or M3 work.
- **Model:** the smallest model that meets the SRS §18.4 voice targets inside the SRS §3 latency, memory and size targets. If none does, the nearest one ships with the failing languages labelled beta, and the owner decides.
- **iOS OCR:** an engine that makes no network connections. ML Kit on iOS only with the owner's written acceptance.

## 5. Risks

| Risk | Signal | Fallback |
|---|---|---|
| `whisper.rn` or the ML Kit wrapper fails at run time on React Native 0.88 | Spike crashes or returns nothing | `whisper.rn` 0.8 release candidate, then SDK 57 |
| Small models transcribe Bangla badly | Voice targets missed | Larger quantized model; Bangla voice labelled beta; manual entry unaffected |
| Phones do not record at 16 kHz | `actual_hz` differs | Resample before transcription |
| ML Kit misbehaves without network permission | Crash, hang or long timeout in the release build. Not seen on the emulator: recognition ran normally | Replace the Android OCR engine behind the adapter |
| SQLCipher export does not work through expo-sqlite | First M1 backup device check fails | Table-by-table copy into a passphrase-keyed database on a second connection |
| App size exceeds 200 MB with a bundled model | Release size check | Android install-time asset pack; model import from a file |
| The SDK 57 fallback gets more expensive with every M1 feature | — | Run M0-S as early as the hardware allows; M1 adds no native code |
| The receipt parser was shaped on generated layouts and one OCR sample, not on real receipts | First real receipts misread | Collect real receipts early; each misread becomes a parser rule and a test. The review screen already lets the user correct everything |
| Thermal print, creases and low light make real photos much harder to read than the test photos | Low item or total accuracy on real receipts | Capture guidance, more overlap, retake; the items-against-subtotal check exposes what was missed |
| Backup is not built while the key lives only on the phone | Data lost after an uninstall, "clear data" or a Keystore fault | D-44: backup before any real data |
| Spending a schema change on a hot table after other tables reference it | A table rebuild with live foreign keys | D-47: widen once, in migration 005 |
| An installed LLM does not fit a 4 GB phone (about 560 MB at 512 tokens of context for a 0.6B model, estimated) | M0-S-A or LLM spike measurements | D-58: 6 GB minimum; a smaller model; the model-free path |
| Home slows down once habit figures are added | Home budget missed at 20,000 entries | D-53 cache, partial indexes, query-plan checks in CI |
| The habit features do not change behaviour for real users | Beta testers stop using Pocket Check within 3 weeks, or weekly untracked gaps stay above 30% | A sideloaded beta of about five people after H1; cut or redesign before H2 |
| Notification library brings network code or alarm limits | `aapt2` shows new permissions; reminders late under Doze | D-55: cards first; inexact alarms; a separate decision |
| The SRS keeps changing during a milestone | Several SRS versions within one milestone | D-60: freeze the section when its milestone starts |
| Users overlap too little between photos | "Photos did not overlap" warnings | The on-screen guide; if it is common, lower the bar to one long matching row plus the arithmetic check |

## 6. Open items for the product owner

Needed now, to accept the receipt scanner:

1. Real English supershop receipts to test with: at least 30, at least 10 of them long. Photos are enough; say whether they may be kept in the repository. Since 2026-12-10 they also start Phase B of D-140: the curated brand and shop lists, the line-category targets and the helper evaluation sets (session R).
2. One physical Android phone with 4 GB of RAM (Helio G85 / G99 or Snapdragon 680 class, Android 12 to 14). It runs the scanner, M0-S-A and every performance target (D-43).

Deferred by the owner until the receipt scanner works:

3. Run the iOS build on the Mac (closes M0).
4. One iPhone, and the voice recordings (Bangla, English, Banglish) for M0-S.

Whenever convenient:

5. Confirm the application ID `com.tonmoy007.pocketledger` before any store submission.
6. D-29 to D-31 are defaults; change any of them.
7. Which local notification library, if any, may be added for the habit loop (SRS §23.7, D-55)? Not needed before H1 ships with cards.
8. About five people for a sideloaded Android beta after H1.

Raised by the designs of 2026-12-10:

9. The phased order (D-140) and the proposed decisions D-91 to D-147 not yet answered (section 3 marks each "Proposed").
10. Limit alert levels (D-114): Close 80%, Reached 100%, Pace from day 7, Halfway off.
11. Should Reports open on By group?
12. D-71: keep shared backup and CSV files in private storage until the next export?

Raised by the P0 baseline (2026-12-15):

13. ~~Confirm the dependency map~~ Confirmed 2026-12-22 with three corrections (D-195): `milestones/product-evolution-baseline.md` §7 (which roadmap work waits for which milestone and which of your inputs).

## 7. Review of 2026-12-08: what happened to each item

| # | Item | Outcome |
|---|---|---|
| 1 | Mixed currencies could be summed | SRS header and §5: BDT only. Service check is an M1 task |
| 2 | "Banglish voice" undefined | SRS §2.1 definition, §7.8 language mode |
| 3 | Recurring detection: Phase 1 or 1.5 | SRS §6.5 and §12: basic in M4, review screen in 1.5 |
| 4 | Backup had no specification or build task | SRS §16.4 written; built in M1 (D-08) |
| 5 | No size, latency, memory or OS targets | SRS §3 "Non-functional targets" |
| 6 | ML Kit telemetry unverified | Confirmed from Google's disclosure pages. D-09: no network permission on Android; iOS engine open |
| 7 | Spike timing contradicted itself | SRS §3 item 2, §17 M0-S, §22 |
| 8 | Merchant had no normalized key | Migration 002, `toMerchantKey`, SRS §5.1 |
| 9 | Receipt item categories could double-count | SRS §5.3: one source for category totals |
| 10 | Receipt images unencrypted | SRS §8.6: residual risk stated, delete-after-saving setting, backup exclusion to verify in M3 |
| 11 | Receipt drafts unclear | SRS §5.3: no drafts; `ocr_status` meanings |
| 12 | `quantity REAL` × price is float money | SRS §5.4: line total never recomputed |
| 13 | Same purchase entered twice from different sources | SRS §5 requirements, §7.6: warning; built in M2 and M3 |
| 14 | Balance undefined | SRS §6.1 (D-07, D-25) |
| 15 | Undo scope and log retention | SRS §6.3 (D-16) |
| 16 | Week start undefined | SRS §6.4 (D-14) |
| 17 | Number words not covered | SRS §7.4; built in M2 |
| 18 | Numeric confidence was invented precision | SRS §7.5 tiers, §9.3 E evidence |
| 19 | Reconciliation formula too narrow | SRS §8.3 variants |
| 20 | Budgets and forecast in no scope | SRS §2.1, §6.6, §9.3 D (D-11) |
| 21 | Ask Your Money had no entry point | SRS §10.1, §14.1 (D-15) |
| 22 | Amount display format | SRS §15 (D-12) |
| 23 | Test data had no owner or pass marks | SRS §18.4 |
| 24 | M0 "offline" check used a development server | Redone on a release build with embedded JavaScript, no network permission and the emulator offline. Passed: see `milestones/m0.md` |
| 25 | Encryption bug was caught by hand only | Maestro smoke flow `.maestro/smoke.yaml`; passes on the release build (upgrade and fresh install) |
| 26 | `npm audit` not triaged | 22 moderate, all in test and build tooling; accepted with a re-check rule. `docs/dependencies.md`, "Security advisories" |
| 27 | Plan existed only in chat | This file |
| 28 | Gate versus hardware availability | D-06, SRS §17 gate exception |

## 8. Architecture review of 2026-12-10

An independent review, briefed as a local-first mobile and on-device AI architect, read SRS v1.4, this plan, `models.md` and the schema. The owner adopted all of it on 2026-12-10. Full write-up: [PocketLedger plan review](https://claude.ai/artifact/AmTz33m57jm8UjCdm49qR7).

| Finding | Outcome |
|---|---|
| H-1 Backup is last in M1 while the key lives only on the phone | D-44 |
| H-2 Hardware blocks four tracks | D-43; open item 2 |
| H-3 H1 depends on M4 and on "Phase 1.5" | D-45, D-46; SRS §17 M4a |
| H-4 CHECK constraints need a table rebuild | D-47 |
| H-5 Money on hand formula | D-49; SRS §23.3, §23.5.2 |
| H-6 Aaj Koto? reserves bills twice | D-50; SRS §23.5.1 |
| H-7 Bills: two sources of truth, Paid not idempotent, auto-link | D-56; SRS §23.5.15 |
| H-8 No essentials flag | D-52 |
| H-9 Undo is per entity | D-48 |
| M-1 Notification contradiction | D-55 |
| M-2 Model budgets | D-58; `models.md` |
| M-3 Home speed | D-53; SRS §3 |
| M-4 Reconcile entries skew analysis | D-51 |
| M-5 Backup coverage | D-54 |
| M-6 Worth it? on `transactions` | D-57 |
| M-7 Undefined parameters | SRS §23.3 starting values |
| M-8 Card state | SRS §23.9 `loop_card_state` and settings |
| M-9 Income edited after its split | SRS §23.5.3 |
| M-10 No users yet | Risk table; open item 8 |
| M-11 Built-in models reach few phones | D-59 |
| M-12 Spec churn | D-60 |
| M-13 LLM work too early | D-59 |
| L-1 Stale docs | Fixed |
| L-2 D-04 conflict | D-04 amended |
| L-3 Weekly budgets allowed by the schema | `database.md` |
| L-4 Spinner versus silent fallback | `models.md` rule 7 |
| L-5 Where habit code goes | `architecture.md` |
| L-6 Hijri dates need an owner and a window | SRS §23.5.4 |
| L-7 CI runs twice per PR push | `ci.yml`: push runs on `main` only |
| L-8 Time zones in tests | D-61 |

## 9. Joining the designs of 2026-12-10: conflicts and resolutions

Three designs were joined to this plan on 2026-12-10: receipts and entries (D-91 to D-102), auto categories, groups, limits and shop reader (D-103 to D-123), helpers and workflows (D-124 to D-139). Their numbers follow the log without gaps or duplicates (D-99 sits after D-102 on its canvas only). Each conflict with an earlier decision or SRS text, and its resolution:

| # | Conflict | Resolution |
|---|---|---|
| C1 | SRS §5.3 "one receipt creates one expense transaction with one category" vs many-to-many links and split (D-91, D-96) | SRS §5.3 amended in v1.7. `transactions.receipt_id` keeps its column and CHECK as "made by scanning"; it has no UNIQUE index, so split parts can share it |
| C2 | D-30 and D-66 (duplicate warning, inline notice, "Save anyway") vs D-94 "Already logged this?" | D-94 replaces both screens; the same-date, same-amount rule remains as the save dialog's fallback. D-30 and D-66 marked amended |
| C3 | SRS §6.6 and D-11: monthly per-category budgets only, weekly and overall out of Phase 1, vs D-113 limits on a category or a group, monthly or weekly, with alerts | D-113 amends D-11 and §6.6; an overall budget stays out. Levels (D-114) still need the owner |
| C4 | SRS §23.9 places `item_aliases` in H4 (Bazaar Memory), D-108 needs it in migration 010 | D-141: created in 010 with a nullable `item_id`, so H4 adds `items` and `price_points` without a rebuild (D-47 spirit) |
| C5 | The `budgets` table of migration 001 has no group scope or alert state | D-142: rebuilt in 010; it is empty and unreferenced |
| C6 | D-127 routes to the phone's built-in model first; D-59 limits the first spike to llama.rn and re-evaluates built-in providers after M6 | D-127 kept as the routing rule; built-in models join the router only once D-59's evaluation passes |
| C7 | D-133 "Home within 250 ms after unlock" vs SRS §3 (open and checks 600 ms, balance card within 1.5 s) | 250 ms is the startup queue's own budget after unlock, added to §3 as a new row; the existing targets stay |
| C8 | D-137 renames Settings → AI models (D-36, `models.md`, SRS §2.1, §3, §17 M6, §23.10) | Text updated to "AI on this phone"; the install flow and its checks are unchanged |
| C9 | New tables vs the backup coverage rule (D-54) | `transaction_receipts`, `category_groups`, `item_aliases`, `merchant_aliases`, new `budgets` and later `workflows` are backed up; `workflow_runs` goes on the exclusion list |
| C10 | D-138 adds a local native module; until now every native piece came from Expo or a vetted library | Built only in session 9, after the AGENTS.md §4 dependency check; nothing before the spike needs it |
| C11 | D-102 groups the Shop sheet by `merchant_aliases` (migration 010), but receipts and entries (009) are built first | Session 5 groups by `merchant_key`; session 6 switches it to `merchant_aliases` |
| C12 | §23.4 lists six model calls; D-123 adds five agents and D-124 wraps all of them as helpers; the same-item matcher is the §23.4 Bazaar Memory call | One registry; the Bazaar Memory call and agent 5 are the same helper. SRS §23.4 points to the new §24 |
| C13 | Ideas engine (D-111) vs Spending Memory insights (SRS §9.3 E, M4b) | The ideas engine is the category part of Spending Memory and is built with it in session 7 |
| C14 | One Home card for limits (D-115) vs "at most one loop card" (§23.6) | D-143: it uses the Spending Memory insight slot, so loop card priority is unchanged |
| C15 | D-115 puts the limit meter on the voice review, but M2 is not built | Added to the voice review when M2 lands (Phase B) |
| C16 | D-62 had M4b as session 5 | D-140 splits M4b: budgets as limits in session 6 (they need groups), the rest in session 7 |
