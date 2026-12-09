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
- Intelligence modules (Spending Memory, Ask Your Money) read confirmed records only and use deterministic SQL/statistics.

## Startup sequence

`app/_layout.tsx` → `DatabaseProvider` → `openAppDatabase()`:

1. `openDatabaseAsync('pocketledger.db')`.
2. `getOrCreateDatabaseKey` — 32 random bytes from `expo-crypto`, stored as hex in SecureStore (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`).
3. `applyDatabaseKey` — requires `PRAGMA cipher_version` (SQLCipher present), applies `PRAGMA key = "x'<hex>'"`, verifies by reading `sqlite_master`.
4. `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON` (verified).
5. `migrate()` then `seedDefaultCategories()`.
6. WAL checkpoint, then `verifyFileEncrypted()` rejects a plaintext SQLite header on disk.
7. `SettingsHydrator` loads language/theme before rendering navigation.

Any failure renders a localized error screen with retry. There is no plaintext fallback and no automatic data deletion.

## Receipt scanning

```text
live scan: camera captures by itself while the phone moves down the receipt
        │  one photo URI at a time
        ▼
ReceiptScanner.startLive → LiveScan (src/services/receipt-scanner.ts)
  ├─ ImagePreparer   src/ai/receipt/image-preparer.ts    upright, width ≤ 1600, JPEG
  ├─ OcrProvider     src/ai/receipt/ocr-provider.ts      ML Kit on Android; none on iOS yet
  └─ ScanSession (src/domain/receipt/scan-session.ts, pure)
        ├─ groupRows      rows.ts          fragments → printed rows, tilt corrected
        ├─ stitchRows     stitch.ts        join each frame to the rows so far
        ├─ verdict + hint                  started / extended / nothing_new / gap / unreadable / full
        ├─ cover                           fewest frames (≤ 8) that show every row
        └─ ready                           total read and reconcile says the numbers add up
        │  ScanOutcome (candidate + covering photos), held in memory only
        ▼

manual capture (1 to 8 photos) or gallery selection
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
- The live scan is the default where text can be read (Android). The camera screen (`src/features/receipt/capture-screen.tsx`) captures about once a second after the user taps Start; `LiveScan` reads one photo at a time and the pure `ScanSession` decides what each frame adds. A frame that does not join is never appended silently: the hint asks the user to go back up, and "Continue anyway" appends it as a reported gap. The review opens by itself once the total is read and the numbers add up; Done opens it at any time. Manual capture remains for iOS (no engine yet) and on request.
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

## Network

The app makes no network requests. On Android this is enforced by the operating system in release builds:

- `plugins/with-release-network-block.js` writes `android/app/src/release/AndroidManifest.xml`, which removes `android.permission.INTERNET` from the merged release manifest (including any copy declared by a library).
- Debug builds keep the permission, because the dev client loads JavaScript from Metro. Never use a debug build to check privacy behaviour.
- Nothing may depend on a download at runtime. The speech model is bundled or imported from a file.
- iOS has no equivalent permission. There the rule holds only if no bundled SDK opens connections, which is why the iOS OCR engine is still open (SRS §3, constraint 11).

## End-to-end tests

`.maestro/smoke.yaml` (run with `npm run e2e:smoke` against an installed **release** build) launches the app, opens every tab, opens Settings and checks that the database reports verified encryption. Elements are found by `testID`, so the flow works in both languages. Give every new screen and primary action a stable `testID`.

`.maestro/receipt-scan.yaml` (`npm run e2e:receipt`) pushes three synthetic photos of one long receipt to the device, selects them in the system photo picker, waits for the review to report that the numbers add up, saves, and finds the expense in the transaction list. It needs Android 13 or later and clears the app's data.

`.maestro/receipt-live-ui.yaml` (`npm run e2e:camera`) walks through the receipt camera without a receipt: live scan start, pause, switching to manual capture and back, and closing, with screenshots. It cannot check the joining; an emulator camera cannot be moved down a receipt.

`.maestro/manual-entry.yaml` (`npm run e2e:entry`) adds an expense from Home and an income from the Transactions tab, and checks validation, quick amounts, the duplicate warning and the discard question. `.maestro/transactions-list.yaml` (`npm run e2e:list`) checks search, type, category and period filters with their totals, then adds 30 more entries and scrolls to the end of the second page. Both clear the app's data.

Emulator note: if Maestro "types" but nothing appears, the keyboard's stylus handwriting screen may be swallowing the input. `adb shell settings put secure stylus_handwriting_enabled 0` turns it off.

## State

- Zustand holds UI state only (`settings-store`). SQLite is the source of truth.
- Theme: Paper MD3 light/dark + matching navigation theme (`src/theme/theme.ts`), mode = system/light/dark.
- Localization: flat typed dictionaries (`en.ts` is the source; `bn.ts` must match exactly — enforced by the type system and tests).

## Replaceable adapters

| Capability | Interface | Phase 1 implementation |
|---|---|---|
| OCR | `OcrProvider` in `src/services/receipt-scanner.ts` | Android: ML Kit Text Recognition v2, Latin script (`src/ai/receipt/mlkit-ocr-provider.ts`). iOS: none until the engine is decided; the user types the receipt in |
| Image preparation | `ImagePreparer` in `src/services/receipt-scanner.ts` | expo-image-manipulator |
| Receipt photo storage | `ReceiptImageStore` in `src/services/receipt-service.ts` | expo-file-system, app document directory |
| Speech-to-text | `src/ai/speech` (M2) | whisper.rn |
| Local LLM | `src/intelligence` (optional, later) | none |
