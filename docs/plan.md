# PocketLedger — development plan

**Updated:** 2026-12-10 · **Requirements:** [`srs.md`](../srs.md) v1.4 · **Rules for agents:** [`AGENTS.md`](../AGENTS.md)

This file holds the plan, the decision log and the open items. Milestone evidence goes in `docs/milestones/`.

## 1. Status

| Milestone | State | Blocking item |
|---|---|---|
| M0 foundation | Android accepted (debug and release builds, emulator). iOS open | iOS build on the Mac |
| M0-S native spike | Not started. Deferred by the owner until the receipt scanner works | Mac, one physical Android phone, one iPhone, voice recordings |
| M3 receipt scanner | **Built on Android for English receipts, long receipts included. Not accepted** | Real receipts and a physical phone (see [`milestones/m3.md`](./milestones/m3.md)) |
| M1 core ledger + backup | Partly built: what the scanner needed, manual entry, the transaction list, transaction detail with edit, delete and undo, opening balance and the Home dashboard (2026-12-09). Rest not started | None |
| M2 voice | Blocked | M0 and M0-S accepted |
| M4 intelligence + hardening | Blocked | M1 to M3 |
| Local models (LLM) | Planned (`models.md`), nothing built | A physical Android phone for the spike |
| M5 to M8 Money Habit Loop (SRS §23) | Specified in SRS v1.4, nothing built | Phase 1 MVP; see the dependency note below |

The owner changed the order on 2026-12-08: the receipt scanner comes first (D-26).

## 2. Milestones

Tasks and acceptance criteria are in SRS §17. This table adds what the SRS does not say: order inside a milestone and how each is proven.

### M0 — foundation

Done on Android: see [`milestones/m0.md`](./milestones/m0.md).

Left: on the Mac, `npm ci && npx expo prebuild -p ios && npx expo run:ios --device`, then check the database file header the same way as on Android.

### M0-S — native spike (may run alongside M1)

1. One development build per platform with a hidden spike screen. No product code depends on it.
2. Speech: `whisper.rn` on a bundled 16 kHz WAV, then on a live recording from the expo-audio `AudioStream` API. Record the real sample rate the phone delivers.
3. Models: tiny, base and small, each quantized. Measure per language on each phone.
4. OCR on Android: ML Kit on a Latin-script receipt **in the release build** (no network permission). Confirm it neither crashes nor hangs when it cannot reach Google.
5. OCR on iOS: try Apple's on-device text recognition; capture network traffic while ML Kit runs.
6. iOS: confirm the database file is encrypted.
7. Bengali receipts: the Android APK contains an ML Kit model named `Beng_ctc`, although ML Kit does not list Bengali as supported. Run the Devanagari recognizer on one Bengali receipt and record what comes back. No product claim follows from this until it is measured.

Output: `docs/milestones/m0-s.md` plus the JSON in section 4.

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

Order for the rest:

1. ~~Money and date domain: poisha parsing and formatting (SRS §15), calendar-date utilities, week start.~~ Built.
2. ~~Transaction domain, validation (BDT only), repository (writes `merchant_key`), service.~~ Built.
3. ~~Manual entry, list, search and filters, edit, delete, undo.~~ Built.
4. ~~Categories management.~~ Built 2026-12-09: screen, quick picker and on-device suggestions (see above).
5. ~~Opening balance and dashboard summaries (SRS §6.1).~~ Built 2026-12-09, see above.
6. Weekly and monthly reports.
7. CSV export.
8. Encrypted backup and restore (SRS §16.4). First step is a device check that the SQLCipher export works; if it does not, stop and redesign before building UI. A feasibility prototype is on draft PR 3 (`npm run test:sqlcipher`); the device check is still open.

New dependencies expected: `expo-sharing`, `expo-document-picker`.

### M3 — receipt scanner (brought forward)

Built: see [`milestones/m3.md`](./milestones/m3.md) for what was built, what was checked and how.

Left before acceptance:

1. Real English supershop receipts, short and long, photographed on a physical phone. Measure against SRS §18.4 and fix what the parser gets wrong; real layouts will differ from the generated ones.
2. The camera on a physical phone: focus, lighting, the overlap guide, eight photos in a row, memory on a low-end phone.
3. ML Kit telemetry on a phone with Google Play services (M0-S). On the emulator the upload attempt is blocked by the missing network permission.
4. iOS: build, and the OCR engine decision.
5. A receipt detail screen (items and photos of a saved receipt), edit and delete with undo. These arrive with M1's transaction detail.

### Local models (LLM) — planned 2026-12-10

Plan: [`models.md`](./models.md). Order: device spike, then catalog + install screen, then the LLM provider. The spike needs a physical Android phone.

### Money Habit Loop (SRS §23) — specified 2026-12-10, nothing built

Fifteen small habit features in four phases after the MVP: H1 / M5 (today's number, Pocket Check, salary-day pots, bill reminders with one-tap Paid), H2 / M6 (Worth it?, weekly story, own rule, occasion funds, family and giving pots), H3 / M7 (Baki Khata, paste-a-message, 48-hour list, business / household), H4 / M8 (Bazaar Memory, hours of work). H1 needs the M1 ledger plus recurring entries (SRS §23.10). Recurring entries, recurring-payment detection (§9.3 C) and upcoming payments (§9.3 D) are M4 tasks today, and the subscription review screen (§12) is Phase 1.5, so H1 cannot start before those parts of M4 exist. Starting H1 earlier means moving those parts forward: see the architecture review of 2026-12-10.

Rules every habit feature follows: SRS §23.2 and AGENTS.md invariant 11. Model calls come last in each phase (SRS §23.4, §23.10). Reminders are in-app cards until a notification library is approved (SRS §23.7).

### M2 — voice, M4 — intelligence and hardening

As in SRS §17, using the decisions from M0-S.

Added to M4 hardening from the M0 release check: remove permissions the product does not need from the Android release build (`SYSTEM_ALERT_WINDOW`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`) and confirm with a release build that nothing breaks.

## 3. Decision log

"Owner" = chosen by the product owner. "Owner (delegated)" = the owner asked the development team to decide. "Default" = proposed by the development team and not yet confirmed. Change a decision by editing its row and the SRS.

| # | Date | Decision | By |
|---|---|---|---|
| D-01 | 2026-12-08 | Expo SDK 58 (React Native 0.88). Fall back to SDK 57 if the spike shows `whisper.rn` or OCR cannot work on 58 | Owner |
| D-02 | 2026-12-08 | npm is the package manager | Owner |
| D-03 | 2026-12-08 | iOS builds run on the owner's Mac. No cloud build service | Owner |
| D-04 | 2026-12-08 | All tables created in M0 | Owner |
| D-05 | 2026-12-08 | SQLCipher encryption is required, not optional. The app refuses to open without it | Default |
| D-06 | 2026-12-08 | M1 may start while M0 (iOS) and M0-S are open. M2 and M3 wait for both | Owner |
| D-07 | 2026-12-08 | Balance = opening balance + all income − all expenses to date. Labelled "Net" until an opening balance is set | Owner |
| D-08 | 2026-12-08 | Passphrase-encrypted backup and restore, built in M1. CSV export stays, with a plaintext warning | Owner |
| D-09 | 2026-12-08 | Android release builds declare no `INTERNET` permission. iOS OCR engine is evaluated in M0-S | Owner |
| D-10 | 2026-12-08 | The speech model is bundled or imported from a file, never downloaded (follows from D-09). Which model: after M0-S | Owner |
| D-11 | 2026-12-08 | Monthly per-category budgets in M4. Cash-flow forecast moves to Phase 1.5 | Owner |
| D-12 | 2026-12-08 | Amounts use South Asian grouping. Latin digits in English, Bengali digits in Bangla | Owner |
| D-13 | 2026-12-08 | Phase 1 is BDT only. Services reject other currencies | Owner (delegated) |
| D-14 | 2026-12-08 | Week start follows the device calendar and can be changed in Settings | Owner (delegated) |
| D-15 | 2026-12-08 | Ask Your Money: typed Ask box at the top of the Reports tab | Owner (delegated) |
| D-16 | 2026-12-08 | Undo covers delete and edit. No purge of soft-deleted rows or logs until the M4 policy | Owner (delegated) |
| D-17 | 2026-12-08 | No receipt drafts. A receipt row is written only on confirmation | Owner (delegated) |
| D-18 | 2026-12-08 | Parser confidence is `high` / `medium` / `low`, set by rules. Insights carry evidence, not a confidence score | Owner (delegated) |
| D-19 | 2026-12-08 | "Banglish" covers mixed speech and Latin-script Bangla. Voice language mode: Auto / Bangla / English, default set by M0-S | Owner (delegated) |
| D-20 | 2026-12-08 | Manual recurring entries and basic suggestions in M4. The review screen of SRS §12 is Phase 1.5 | Owner (delegated) |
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
| Users overlap too little between photos | "Photos did not overlap" warnings | The on-screen guide; if it is common, lower the bar to one long matching row plus the arithmetic check |

## 6. Open items for the product owner

Needed now, to accept the receipt scanner:

1. Real English supershop receipts to test with: at least 30, at least 10 of them long. Photos are enough; say whether they may be kept in the repository.
2. One physical Android phone to run the scanner on.

Deferred by the owner until the receipt scanner works:

3. Run the iOS build on the Mac (closes M0).
4. One iPhone, and the voice recordings (Bangla, English, Banglish) for M0-S.

Whenever convenient:

5. Confirm the application ID `com.tonmoy007.pocketledger` before any store submission.
6. D-29 to D-31 are defaults; change any of them.
7. Habit loop: should H1 start before M4, and which local notification library (if any) may be added (SRS §23.7)?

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
