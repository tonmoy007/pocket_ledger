# PocketLedger — development plan

**Updated:** 2026-12-10 · **Requirements:** [`srs.md`](../srs.md) v1.6 · **Rules for agents:** [`AGENTS.md`](../AGENTS.md)

This file holds the plan, the decision log and the open items. Milestone evidence goes in `docs/milestones/`.

## 1. Status

| Milestone | State | Blocking item |
|---|---|---|
| M0 foundation | Android accepted (debug and release builds, emulator). iOS open | iOS build on the Mac |
| M0-S-A native spike, Android | Not started | One physical 4 GB Android phone (the reference phone, D-43), voice recordings |
| M0-S-i native spike, iOS | Not started | Mac, one iPhone, voice recordings |
| M3 receipt scanner | **Built on Android for English receipts, long receipts included; scanner polish session built (D-63 to D-68). Not accepted** | Real receipts and a physical phone (see [`milestones/m3.md`](./milestones/m3.md)) |
| M1 core ledger + backup | **Built, not accepted.** What the scanner needed, manual entry, the transaction list, transaction detail with edit, delete and undo, opening balance, the Home dashboard and category management (2026-12-09); session 1, safe ledger: migration 005, encrypted backup, restore and CSV export (2026-12-10, [`milestones/m1-safe-ledger.md`](./milestones/m1-safe-ledger.md)); session 2, close M1: reports, `derived_cache` and the 20,000-entry check, custom date range, source filter, tap-through to filtered lists, receipt photos on the detail screen (2026-12-10, [`milestones/m1-close.md`](./milestones/m1-close.md)) | Session 2's new flows (`e2e:reports`, `e2e:filters`) and screens on the emulator, in both languages; the backup checks and Home speed on the reference phone (D-44) |
| M2 voice | Blocked | Android: M0-S-A accepted (D-43). iOS: M0 iOS and M0-S-i |
| M4a recurring and bills foundation | **Built, not accepted** (session 3, 2026-12-10, [`milestones/m4a-recurring.md`](./milestones/m4a-recurring.md)): bills with one row per due date, detection and the review screen, upcoming payments, the income cycle, the essentials flag, and Bill Diyechi? cards with one-tap Paid (D-79) | `e2e:bills` and the new screens on the emulator, in both languages |
| M4b intelligence + hardening | Blocked | M1 to M3, M4a |
| Local models (LLM) | Planned (`models.md`), nothing built. Moved after M6 (D-59) | A 6 GB Android phone for the spike |
| M5 Money Habit Loop H1 (SRS §23) | **Built, not accepted** (session 4, 2026-12-10, [`milestones/m5-habit-h1.md`](./milestones/m5-habit-h1.md)): money places and Pocket Check with "Lent", Aaj Koto?, pots and Beton Din 60, the Plan screen, the quarterly "Still using it?" check, beta feedback and build script (D-86 to D-90) | `e2e:habit` and the new screens on the emulator, in both languages; the owner's signing-key choice, then the beta (`docs/beta/README.md`) |
| M6 to M8 Money Habit Loop | Specified, nothing built | M6: M4b |

The owner changed the order on 2026-12-08: the receipt scanner comes first (D-26). On 2026-12-10 the owner adopted the order below, from the architecture review (section 8); the same day it was grouped into sessions (D-62).

### Order of work (D-43 to D-46, D-59), batched into sessions (D-62)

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

Left: on the Mac, `npm ci && npx expo prebuild -p ios && npx expo run:ios --device`, then check the database file header the same way as on Android.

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

Added to M4b hardening from the M0 release check: remove permissions the product does not need from the Android release build (`SYSTEM_ALERT_WINDOW`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`) and confirm with a release build that nothing breaks.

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
| D-11 | 2026-12-08 | Monthly per-category budgets in M4. Cash-flow forecast moves to Phase 1.5. Amended by D-45: budgets are in M4b; the forecast is replaced by upcoming payments in M4a and Aaj Koto? in M5 | Owner |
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
| D-30 | 2026-12-08 | The duplicate warning covers any earlier expense with the same date and amount, not only ones from another source | Default |
| D-31 | 2026-12-08 | Until the iOS OCR engine is decided, iOS lets the user photograph a receipt and type it in | Default |
| D-32 | 2026-12-09 | Categories are hidden (soft-deleted), never removed: their entries keep them and still count in totals. Defaults can be renamed, recoloured, hidden and merged; their ids never change | Owner (delegated) |
| D-33 | 2026-12-09 | A renamed default shows the user's name in both languages; one name per custom category, as typed | Owner (delegated) |
| D-34 | 2026-12-09 | Category suggestions run on the phone from the user's own entries (payee and keyword memory, then a small learned classifier). No bundled LLM for now | Owner (delegated) |
| D-35 | 2026-12-10 | The offline promise stays: model files reach the phone through the browser and a file import. The app keeps no `INTERNET` permission. In-app download and a separate installer app were rejected | Owner |
| D-36 | 2026-12-10 | Optional local LLM, built-in (Gemini Nano, Apple Foundation Models) or installed on demand from Settings → AI models: pinned catalog, exact size and SHA-256, device check, resource comparison, user confirmation, off by default (`models.md`) | Owner (feature); default (checks) |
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
| D-62 | 2026-12-10 | The remaining work is grouped into seven build sessions and two hardware days (section 1). Each session ships as one pull request or a few stacked ones; `ledger_version` moves into migration 005 | Owner |
| D-63 | 2026-12-09 | Android builds set `expo.camera.document-scanner-enabled=false` (`plugins/with-no-document-scanner.js`), so the Play-services document scanner, which downloads at first use, is not linked. ML Kit text recognition is patched (`patch-package`) to bundle Latin and Devanagari only; Chinese, Japanese and Korean are removed | Owner (scanner polish session, option A) |
| D-64 | 2026-12-09 | The live scan starts when the camera is ready, with no Start step. A Home tile and an Android launcher shortcut (`pocketledger://receipt/capture`) open the camera directly | Owner (option A); default (detail) |
| D-65 | 2026-12-09 | Capture waits for the phone to be steady (`expo-sensors` gyroscope, 0.3 rad/s for 150 ms, at most 1.2 s) and uses a picture size with a short side of 1080 to 1600 pixels at quality 0.7, instead of full resolution. `ACTIVITY_RECOGNITION`, which `expo-sensors` would add, is blocked; the gyroscope needs no permission | Owner (option A); default (values, to be tuned on the phone day) |
| D-66 | 2026-12-09 | The review leads with a ready state, the lines that need a look and fixes proven from the numbers; fixes and saves are undoable and nothing is changed without a tap. After saving, the user stays where the scan started, with an 8-second Undo | Owner (option A); default (detail) |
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

1. Real English supershop receipts to test with: at least 30, at least 10 of them long. Photos are enough; say whether they may be kept in the repository.
2. One physical Android phone with 4 GB of RAM (Helio G85 / G99 or Snapdragon 680 class, Android 12 to 14). It runs the scanner, M0-S-A and every performance target (D-43).

Deferred by the owner until the receipt scanner works:

3. Run the iOS build on the Mac (closes M0).
4. One iPhone, and the voice recordings (Bangla, English, Banglish) for M0-S.

Whenever convenient:

5. Confirm the application ID `com.tonmoy007.pocketledger` before any store submission.
6. D-29 to D-31 are defaults; change any of them.
7. Which local notification library, if any, may be added for the habit loop (SRS §23.7, D-55)? Not needed before H1 ships with cards.
8. About five people for a sideloaded Android beta after H1.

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
