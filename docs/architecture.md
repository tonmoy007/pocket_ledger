# Architecture

Modular monolith with strict boundaries (SRS §4).

```text
app/ (routes) ──► src/features (screens) ──► src/services ──► src/db/repositories ──► SqlExecutor ──► SQLite (SQLCipher)
                                   │                │
                                   ▼                ▼
                             src/stores       src/domain (types, Zod schemas, rules)
```

## Rules

- Route files in `app/` only import and render a feature screen.
- Business rules live in `src/domain` and `src/services`; SQL lives only in `src/db/repositories`, migrations, and seed.
- Repositories depend on the `SqlExecutor` port (`src/db/sql-executor.ts`), never on `expo-sqlite` directly. Device: `expo-sqlite-executor.ts`. Tests: `tests/helpers/node-sqlite-executor.ts`. Both wrap `serialized-executor.ts`.
- Transactions run on the single keyed connection (`BEGIN IMMEDIATE` … `COMMIT`) behind a mutex. **Never use `withExclusiveTransactionAsync`**: it opens a second connection without the SQLCipher key. Inside `transaction(task)`, only use the `tx` executor.
- Services **persist first, then update the Zustand store**, so the UI never shows an unsaved change as saved.
- Speech, OCR, and any future LLM output are untrusted candidates. They are validated with Zod and confirmed by the user before a service writes them.
- Intelligence modules (Spending Memory, Ask Your Money) and the habit loop read confirmed records only and use deterministic SQL/statistics.

## Layer roles (SRS §3, v1.4)

| Layer | Does | Where |
|---|---|---|
| Capture | Turns typing, speech, receipts and (H3) pasted messages into draft entries the user confirms | `src/features/*`, `src/ai/receipt`, `src/ai/speech` (M2) |
| Fact engine | Computes every figure from confirmed records with reviewed code | `src/domain`, `src/services`, SQL in `src/db/repositories` |
| Habit loop | Puts one verified fact or one small decision in front of the user at the right moment (SRS §23) | Bills (M4a, D-79): `src/domain/recurring`, `src/domain/income`, `src/services/recurring-service.ts`, `src/features/bills` (Home card, Bills screen). H1 (session 4): pure rules in `src/domain/habit` (money on hand, Pocket Check, pots, today's number), `src/services/habit-service.ts` with `src/db/repositories/habit-repository.ts`, screens in `src/features/habit` (today card and working, Pocket Check, split, Plan, beta feedback). The rest planned |
| Optional model | Picks, matches and orders among options the app supplies; never calculates, never writes user-facing Bangla | Helpers and workflows on rules (session 7): `src/ai/helpers`, `src/ai/workflows`; `src/ai/llm` (planned), rules in [`models.md`](./models.md) |

## Startup sequence

`app/_layout.tsx` → `DatabaseProvider` → `openAppDatabase()`:

1. `openDatabaseAsync('pocketledger.db')`.
2. `getOrCreateDatabaseKey` — 32 random bytes from `expo-crypto`, stored as hex in SecureStore (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`).
3. `applyDatabaseKey` — requires `PRAGMA cipher_version` (SQLCipher present), applies `PRAGMA key = "x'<hex>'"`, verifies by reading `sqlite_master`.
4. `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON` (verified).
5. `migrate()` then `seedDefaultCategories()`.
6. WAL checkpoint, then `verifyFileEncrypted()` rejects a plaintext SQLite header on disk.
7. `SettingsHydrator` loads language/theme before rendering navigation.
8. `WorkflowHost` runs the start-up queue (`src/ai/workflows/startup-queue.ts`): sweep the run journal, Bills check once a day, New month once a month, prune. Rules only, no model, 250 ms budget; the rest runs after the first frame.

Any failure renders a localized error screen with retry. There is no plaintext fallback and no automatic data deletion.

## Receipt scanning

```text
camera, by itself while the phone moves down the receipt or photo by photo
        │  one photo URI at a time
        ▼
ReceiptScanner.startLive → LiveScan (src/services/receipt-scanner.ts)
  ├─ ImagePreparer   src/ai/receipt/image-preparer.ts    upright, width ≤ 1600, JPEG
  ├─ OcrProvider     src/ai/receipt/ocr-provider.ts      ML Kit on Android, Apple Vision on iOS
  └─ ScanSession (src/domain/receipt/scan-session.ts, pure)
        ├─ groupRows      rows.ts          fragments → printed rows, tilt and bend corrected
        ├─ stitchRows     stitch.ts        join each frame to the rows so far
        ├─ rowsInCrop     photo-crop.ts    only what lies between the user's two lines
        ├─ placePhoto, removePhoto, cropPhoto   change one photo and join again
        ├─ verdict + hint                  started / extended / nothing_new / gap / unreadable / full
        ├─ cover                           fewest frames (≤ 12) that show every row
        └─ ready                           total read and reconcile says the numbers add up
        │  ScanOutcome (candidate + covering photos), held in memory only
        ▼

gallery selection (1 to 12 photos)
        │  photo URIs
        ▼
ReceiptScanner.scan
  └─ buildReceiptCandidate (src/domain/receipt, pure)
        ├─ groupRows, orderParts (gallery only), stitchRows
        └─ parseReceipt   parse-receipt.ts merchant, date, items, totals
        │  ScanOutcome
        ▼
Review screen (src/features/receipt/review-screen.tsx)
  ├─ review-form.ts   form text ⇄ integers, validation
  └─ reconcile.ts     items vs subtotal, total vs the rest; reports, never edits
        │  user confirms
        ▼
ReceiptService.save (src/services/receipt-service.ts)
  ├─ ReceiptImageStore  src/services/receipt-image-store.ts   private files
  └─ one SQLite transaction: receipt + items + images + expense + action log
```

- Everything under `src/domain/receipt` is pure and tested without a device. The three adapters (OCR, image preparation, image storage) are the only device-specific parts.
- A long receipt is joined as **text**, not as images: each photo is read on its own and consecutive photos are matched on the printed rows they share. See SRS §8.7 for the rules.
- `src/features/receipt/capture-screen.tsx` owns the camera view, `scan-capture.tsx` the scan. The live scan is the default where text can be read; it starts on Start or after a second of holding still. `LiveScan` reads one photo at a time and the pure `ScanSession` decides what each frame adds. In the live scan a frame that does not join is never appended silently: the hint asks the user to go back up, and "Skip it for now" appends it as a reported gap. Photos taken by hand go through the same session (`LiveScan.place`) and are always kept in their place. Each kept photo keeps everything read on it, so moving its lines needs no new reading. The review opens by itself once the total is read and the numbers add up; Done opens it at any time.
- `LiveScan` owns the photos it is given: originals are deleted once prepared, frames that are no longer needed as soon as the session drops them, and everything on abandon. Only the covering photos are handed to the review.
- The parser reads English receipts only. It never fills in a value it did not read: unread fields stay empty and rows with an amount that it could not read as an item are listed for the user.
- The scan lives in `useReceiptScanStore` (memory only). A session number makes a late result of an abandoned scan harmless. Nothing is written to the database before the user saves.
- Temporary files: the photos as taken are deleted once prepared; the prepared copies are deleted on save or discard.

## Ledger: manual entry and the transaction list

```text
Entry screen (src/features/transactions/entry-screen.tsx)
  └─ manual-entry.ts (pure)       form text → integers, checks, quick amounts, categories per type
        │  ManualEntryInput (id made when the screen opens)
        ▼
TransactionService.addManual (src/services/transaction-service.ts)
  └─ Zod check → one SQLite transaction: transactions row (source = 'manual') + action log

Transactions tab (src/features/transactions/transactions-screen.tsx, transaction-filters.tsx)
  └─ LedgerService.listTransactions / summarizeTransactions (src/services/ledger-service.ts)
        ├─ transaction-query.ts (pure)   filter → validated query: type, category, date range, search
        └─ transaction-repository.ts     listPage (keyset cursor), summarize (count, integer totals)
```

- The list is ordered by date, then save time, then id, all descending, and paged with a cursor on those three values (30 rows a page). A row saved between two pages cannot be skipped or repeated, which offset paging cannot promise.
- Filters become fixed SQL fragments chosen in code; every value is a parameter. The search uses `LIKE … ESCAPE '\'` on merchant and description with `%`, `_` and `\` escaped.
- The totals card sums all matching rows in SQL, not only the loaded pages, and is labelled "Net" (SRS §6.1: no "Balance" before an opening balance exists).
- After a save, the entry screen returns to the Transactions tab with the type and the new entry's id as route parameters. The tab shows "Expense saved" or "Income saved" once per id.

### Items on a typed entry (D-271 to D-273)

`EntryItemsCard` edits a plain list; nothing is written until Save. `TransactionService.addManual` and `update` hand the list to `src/services/entry-items-service.ts`, which stores it in the entry's own transaction as a `receipts` row with `typed = 1`, its items and one link. The migration 016 triggers then count it by category. Lists are never changed in place: an edit writes a new one and removes the old one under the same action group. The rules are pure: `entry-items.ts` (drafts, sum, amount) and `past-items.ts` (suggestions) in `src/domain/transaction`.

### Suggestions from earlier entries (D-274 to D-279)

All of it is read only and computed on the phone from the ledger; there is no table and no cache to keep right.

- `src/domain/suggest`: `name-match.ts` (how typed text matches a name, one rule for every list) and `recency.ts` (how fast old use fades).
- `src/domain/transaction/past-texts.ts` ranks payees and descriptions and finds the usual wallet. `EntryTextService` reads the entries, `useEntryTexts` holds them for a form, `PayeeOffers` and `DescriptionOffers` in `src/features/suggest` draw them.
- `src/domain/transaction/past-items.ts` ranks items. `src/domain/lines/history.ts` answers "where was this item filed before" for the line detector, for scanned and typed lines alike.
- The other names of an item come from `item_names`; both the item ranking and the category history use them, so a name added on the item page helps everywhere at once.

## Ledger: detail, edit, delete and undo

```text
List row ──tap──▶ Detail screen (app/transaction/[id]/index.tsx → detail-screen.tsx)
                    ├─ LedgerService.getTransaction   live row + category + receipt lines and figures
                    ├─ Edit ──▶ edit-screen.tsx → the entry form with `editing` (entry-screen.tsx)
                    │            └─ TransactionService.update(input with expectedUpdatedAt)
                    └─ Delete ─▶ TransactionService.delete(id, expectedUpdatedAt)
                                   │ returns undoId (the action log id)
                                   ▼
                    undo-store (Zustand) ─▶ UndoSnackbar on whichever screen is in front
                                   └─ TransactionService.undo(undoId)
```

- Edit and delete name the `updated_at` the screen loaded. If the row changed since, the service refuses (`CHANGED_ELSEWHERE`) rather than overwrite the newer state.
- A receipt entry keeps the total and type confirmed on the receipt (`lockedFields` in `transaction-edit.ts`); the date, category, paid to, description and notes stay editable. A corrected date also moves the receipt it was scanned from and the item purchases that receipt added, unless the receipt feeds other entries (D-269). The form shows the locked fields with a lock and a note; the service refuses a change to them (`LOCKED_FIELD`) whatever the screen sends.
- Deleting a receipt entry soft-deletes its receipt in the same transaction; undo restores both. Item lines and photos are never touched.
- Undo restores the state saved in the action log (`previous_data`), checked with `transactionSnapshotSchema` first. It is refused (`NOT_LATEST`) when anything happened to the transaction after the action, and (`CANNOT_UNDO`) when the row no longer matches the log, so an undo can never wipe out a later change. A successful undo marks the entry `undone_at` and writes a `restore` entry.
- The snackbar is offered only after the write succeeded, stays 8 seconds, and follows the user from the detail screen back to the list. Delete has no confirmation dialog: undo is the safety net (SRS §6.3, mobile-ui-ux "undo for supported deletion actions").

## Backup, restore and CSV export (SRS §16.4)

Settings → **Backup & export** (`src/features/backup/`). Layers: `src/db/backup.ts` (SQLCipher `ATTACH`, export, validation, one-transaction restore) and `src/db/backup-tables.ts` (what a file holds); `src/domain/export/transactions-csv.ts` (pure CSV); `src/services/backup-service.ts` (orchestration over a `BackupPlatform` port); `src/services/expo-backup-platform.ts` (files in the private cache, share sheet, file picker, scratch database). The restore card is a small state machine (`restore-flow.ts`): pick → passphrase → check → compare "in the backup" with "in this app now" → confirm in a dialog → restore. A non-empty ledger gets a "Back up this app first" button. Details and the open device checks: [`database.md`](./database.md#backup-and-restore-m1-srs-164), [`milestones/m1-safe-ledger.md`](./milestones/m1-safe-ledger.md).

## Network

The app makes no network requests. On Android this is enforced by the operating system in release builds:

- `plugins/with-release-network-block.js` writes `android/app/src/release/AndroidManifest.xml`, which removes `android.permission.INTERNET` from the merged release manifest (including any copy declared by a library).
- Debug builds keep the permission, because the dev client loads JavaScript from Metro. Never use a debug build to check privacy behaviour.
- Nothing may depend on a download at runtime. Models are bundled or imported from a file the user picked, after the checks in [`models.md`](./models.md). Opening a model's official page hands the link to the browser; the app itself still makes no request.
- iOS has no equivalent permission. There the rule holds only if no bundled SDK opens connections, which is why iOS reads receipts with Apple Vision and leaves ML Kit out (SRS §3, constraint 11; D-243).

## End-to-end tests

`.maestro/smoke.yaml` (run with `npm run e2e:smoke` against an installed **release** build) launches the app, opens every tab, opens Settings and checks that the database reports verified encryption. Elements are found by `testID`, so the flow works in both languages. Give every new screen and primary action a stable `testID`.

`.maestro/receipt-scan.yaml` (`npm run e2e:receipt`) pushes three synthetic photos of one long receipt to the device, selects them in the system photo picker, waits for the review to report that the numbers add up, saves, and finds the expense in the transaction list. It needs Android 13 or later and clears the app's data.

`.maestro/receipt-live-ui.yaml` (`npm run e2e:camera`) walks through the receipt camera without a receipt: live scan start, pause, switching to manual capture and back, and closing, with screenshots. It cannot check the joining; an emulator camera cannot be moved down a receipt.

`.maestro/manual-entry.yaml` (`npm run e2e:entry`) adds an expense from Home and an income from the Transactions tab, and checks validation, quick amounts, the duplicate warning and the discard question. `.maestro/transactions-list.yaml` (`npm run e2e:list`) checks search, type, category and period filters with their totals, then adds 30 more entries and scrolls to the end of the second page. Both clear the app's data. `.maestro/transaction-detail.yaml` (`npm run e2e:detail`) opens an entry, edits and undoes, checks the discard question, deletes and undoes from the list, then deletes for good. `.maestro/home-dashboard.yaml` (`npm run e2e:home`) checks the Home figures and the opening balance; `.maestro/categories.yaml` (`npm run e2e:categories`) checks category management and the quick picker. `.maestro/backup.yaml` (`npm run e2e:backup`) refuses a short passphrase, makes a backup (closing the system share sheet with Back) and exports the CSV after its warning; restoring goes through the system file picker and is checked by hand. `.maestro/reports.yaml` (`npm run e2e:reports`) checks the Reports tab (empty state, month, week, year, stepping back, a category opening the filtered list, the CSV warning) and `.maestro/transactions-filters.yaml` (`npm run e2e:filters`) the source and custom date filters; both are written but not yet run on a device.

Home and the reports read through `derived_cache` (`src/services/derived-cache.ts`, D-53, D-75): a computed figure is kept for one `ledger_version` and one local day, so any write or a new day recomputes it. `tests/integration/home-performance.test.ts` (`npm run perf:home`) checks the plans and timings of every Home, report and list query on 20,000 generated entries (D-76).

Emulator note: if Maestro "types" but nothing appears, the keyboard's stylus handwriting screen may be swallowing the input. `adb shell settings put secure stylus_handwriting_enabled 0` turns it off.

Slow devices: Maestro waits several seconds after each tap for the screen to settle, so an 8-second toast can close before the next step taps its Undo. Toasts honour Android's accessibility timeout ("Time to take action"), so before a run on a slow phone or a loaded emulator set it with `adb shell settings put secure accessibility_interactive_ui_timeout_ms 20000` and `adb shell settings put secure accessibility_non_interactive_ui_timeout_ms 20000`, and put it back afterwards (`settings delete secure ...`). Flows wait up to 30 s for a toast to close.

## Money Habit Loop (planned, SRS §23)

Nothing is built. How it fits the layers above:

- Every loop figure (today's number, money on hand, the Pocket Check gap, a bill's usual amount, pot actuals) is a pure function in `src/domain/habit` that takes the records and `today` from the injected `Clock`, returns integer poisha and the records it used, so the explain screen can show the working.
- Services write through the same pattern as the ledger: Zod check, one SQLite transaction, action log, then the store. A loop card's buttons (Paid, a chip in Pocket Check, confirming a split) are the user's confirmation; nothing is written before the tap.
- Home shows at most one loop card, chosen by the priority in SRS §23.6. Pots, Baki Khata, wishes and "How am I doing" live in a Plan section reached from Home; the five tabs stay.
- Reminders are in-app cards until a notification library is approved (SRS §23.7).
- Optional model calls follow SRS §23.4 and are added last in each phase, behind their helper switch in Settings › AI on this phone (SRS §24, proposed D-124 to D-139).

## State

- Zustand holds UI state only (`settings-store`). SQLite is the source of truth.
- Theme: Paper MD3 light/dark + matching navigation theme (`src/theme/theme.ts`), mode = system/light/dark.
- Localization: flat typed dictionaries (`en.ts` is the source; `bn.ts` must match exactly — enforced by the type system and tests).

## Replaceable adapters

| Capability | Interface | Phase 1 implementation |
|---|---|---|
| OCR | `OcrProvider` in `src/services/receipt-scanner.ts` | Android: ML Kit Text Recognition v2, Latin script (`src/ai/receipt/mlkit-ocr-provider.ts`). iOS: Apple Vision (`modules/receipt-text`, `src/ai/receipt/vision-ocr-provider.ts`). Vision's angles are rough line by line, so `src/domain/receipt/page-angle.ts` works out one angle for the photo |
| Image preparation | `ImagePreparer` in `src/services/receipt-scanner.ts` | expo-image-manipulator |
| Receipt photo storage | `ReceiptImageStore` in `src/services/receipt-service.ts` | expo-file-system, app document directory |
| Speech-to-text | `src/ai/speech` (M2) | whisper.rn |
| Local LLM | `LocalLanguageModel` in `src/ai/llm` (optional; `models.md`) | none yet; built-in Gemini Nano / Apple Foundation Models, else llama.rn with an imported file |
| Category suggestions | `CategorySuggester` in `src/ai/category` | Built: payee memory on `merchant_key`, a naive Bayes word model, then a keyword list (pure TypeScript, no model file) |

## Bills (M4a, session 3)

```text
Home (dashboard-screen.tsx) ── HomeBills (home-bills.tsx) ──┐
Bills screen (app/bills/index.tsx → bills-screen.tsx) ───────┤
                                                             ▼
RecurringService.overview(handSetIncomeDate)   (src/services/recurring-service.ts)
  ├─ writeDueDates: planOccurrences per tracked bill (src/domain/recurring/bill.ts), one transaction
  ├─ open due dates + usual amounts + "Looks paid?" (findLikelyPayment)
  ├─ derived_cache ▶ detectBillCandidates (src/domain/recurring/detection.ts)
  └─ derived_cache ▶ incomeCycle (src/domain/income/income-cycle.ts)

DueBillCard ──Paid──────────▶ markPaid  (entry + due date, one group, id made with the card)
            ──different─────▶ AmountSheet ▶ markPaid(amount)
            ──Not this time─▶ skip
            ──Looks paid? Yes▶ linkPayment
BillSnackbar (8 s) ──Undo──▶ RecurringService.undo(groupId)
"Track it" on a suggestion ──▶ app/bills/edit.tsx (prefilled, route params checked with Zod) ▶ addBill
```

- Nothing becomes a bill, a payment or a link without the user's tap (AGENTS.md invariant 11). Dismissing a suggestion only hides it.
- Home shows at most one bill card and nothing at all until there is a bill or a suggestion; it never stops Home from loading.

## Spending Memory and Ask Your Money (M4b, session 7)

```text
Reports ── AskBox ──▶ AskService.ask(text) ── parseQuestion (src/domain/ask) ── Zod AskSpec ──▶ fixed query ──▶ answer + Working
        ── InsightsSection ─┐
Home ── HomeMemorySlot ─────┴▶ InsightService.load/home ── computeMemory + findIdeas (src/domain/insights) ──▶ Traced{item, key, working}
any card / group row ──▶ app/insight/working.tsx?w=<workingParam> ── parseWorking (Zod) ──▶ listWorking (≤ 50 rows + count)
```

- Every figure is computed by pure domain code from confirmed, non-deleted entries and carries a `Working` that the working screen replays; nothing is shown that cannot be traced in one tap.
- Home shows one Spending Memory card: the limit card first, otherwise the top insight (D-143, D-147).

## Helpers and workflows (rules only, session 7)

- `src/ai/helpers/manifests.ts` lists every helper (reads, suggests, never, languages, status). `tool-gateway.ts` gives a helper only the reads its manifest lists (`ToolNotAllowedError` otherwise). `model-router.ts` returns `skip` (helpers off, helper off, not built) or `rules` (rules only, Bangla, no model); model routes arrive in session 9. `run-helper.ts` validates output with Zod and records counts in `helper_stats`.
- `src/ai/workflows/definitions.ts` holds the six built-in workflows; `workflow-runner.ts` checkpoints each step in `workflow_runs` (ids only), marks runs left running as interrupted at start, and prunes after 7 days. The Home resume card offers Continue or Discard for an interrupted Receipt to entry run.
- Settings › AI on this phone (`src/features/settings/ai-screen.tsx`) holds the switches, stats, battery cut-off and phone details setting (`settings.ai`, device-only).
- With every helper off, the category picker gets no suggestions and no workflow starts; manual entry and every screen work as before.
