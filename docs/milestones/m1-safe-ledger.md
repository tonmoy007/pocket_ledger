# M1 session 1 — safe ledger (2026-12-10)

Session 1 of the batched order (D-62): migration 005, encrypted backup and restore, CSV export, and the backup coverage test. Built on the prototype from draft PR 3 ([`m1-backup-feasibility.md`](./m1-backup-feasibility.md)).

**Status: built and tested off-device. Not run on an emulator or a phone.** D-44 still holds: no real ledger data on a device until the device checks below pass.

## What was built

| Area | What | Where |
|---|---|---|
| Migration 005 | `transactions` rebuilt with every planned `source` and `sphere`; `action_logs` rebuilt without the entity-type CHECK and with `group_id`; `categories.spend_class` with the five essentials; `ledger_state.ledger_version` bumped by triggers. `rowid` order kept | `src/db/migrations/005-safe-ledger.ts` |
| Group undo (D-48) | `group_id` on log entries, `listGroup`, `isGroupUndoable` (every entity's newest entry is in the group, none undone), `markGroupUndone`. Nothing writes groups yet; H1 is the first user | `src/db/repositories/action-log-repository.ts` |
| Backup contents (D-54) | Backed-up and excluded table lists, device-only settings; backup and restore refuse an unlisted table | `src/db/backup-tables.ts` |
| Backup and restore | The prototype, plus the exclusion list, `rowid` kept on restore, receipt count in the summary, and `summarizeLedger` for the "in this app now" column | `src/db/backup.ts` |
| CSV export | Pure builder (BOM, CRLF, quoting, formula escaping, decimal taka) and one export query | `src/domain/export/transactions-csv.ts`, `src/db/repositories/export-repository.ts` |
| Service and device layer | Passphrase rules, outbox and inbox in the private cache, share sheet, file picker, scratch database, reload after restore | `src/services/backup-service.ts`, `src/services/expo-backup-platform.ts` |
| Screen | Settings → Backup & export: three cards (Back up, Restore, Export to CSV), English and Bangla | `src/features/backup/`, `app/settings/backup.tsx` |
| CI | Builds the vendored SQLCipher and runs the backup tests; `REQUIRE_SQLCIPHER=1` makes a missing build fail instead of skip (D-74) | `.github/workflows/ci.yml` |

### The screen

- **Back up:** passphrase and "Enter it again" with show/hide, a hint that turns into the problem (too short, not the same), and a plain warning that a forgotten passphrase cannot be recovered. "Save to phone" (Android, added 2026-12-24, D-241) encrypts and asks where to keep the file; "Share backup" ("Create backup" on iOS) encrypts and opens the share sheet; the fields are cleared once the file exists; a success line gives the number of entries. Receipt photos are not included, and the card says so.
- **Restore:** "Choose backup file" opens the system picker; then the passphrase and "Open file". Nothing changes until the file has passed every check and the user has compared two columns, "In the backup" (entries, date range, receipts, date made) and "In this app now". When the app has entries, "Back up this app first" scrolls to the backup card and outlines it. "Replace my ledger" asks once more in a dialog with both counts. Every error says what happened in plain words and that the ledger did not change.
- **Export to CSV:** a dialog warns that the file is not encrypted before anything is written, and on Android offers Share or Save to phone (D-242).
- Motion: the cards slide in staggered, results fade in, the restore card's steps animate their height; all follow the system reduce-motion setting. A success or warning haptic marks the end of each action.

## Checks run

| Command | Result |
|---|---|
| `REQUIRE_SQLCIPHER=1 npm run verify` | Typecheck, lint, 46 suites, all tests pass (counts in the PR) |
| `npm run test:sqlcipher` (inside the above) | Backup and restore on the SQLCipher source expo-sqlite 58 vendors (4.17.0), built with the Android codec flags |

What the tests cover, by SRS §16.4's list: round trip identical (every backed-up table, `rowid` included); wrong passphrase; one changed byte, truncated, empty and missing files; a file from a newer schema; a non-backup SQLCipher file; broken references; a failure part way through the restore (ledger unchanged); restore over a non-empty ledger (replace, not merge); a backup from schema 2 migrated on a scratch copy; Bangla passphrases in composed and decomposed form. Also: migration 005 from versions 1, 2, 3 and 4 with data (row and `rowid` order, `foreign_key_check`, `integrity_check`); every planned `source` accepted and anything else refused; `ledger_version` moves with each write and rolls back with it; the backup table coverage test; group undo; the service (passphrase rules, picked and scratch copies deleted on success and failure, share failure, outbox sweep, CSV end to end); the CSV builder (formula escaping, quoting, decimals up to `MAX_SAFE_INTEGER`); the restore state machine.

## Not verified

- Nothing ran on an Android emulator or phone, and no native build was made. `expo-sharing` is a new native module, so the next build must be a fresh `npx expo prebuild`.
- iOS not built.
- `.maestro/backup.yaml` (`npm run e2e:backup`) is written but not run.
- The screen has not been seen in Bangla or with large text.

## Device checks (emulator first, then the reference phone on the phone day)

Carried over from the feasibility report, plus the new pieces:

1. `ATTACH ... KEY ?` with bound parameters through expo-sqlite works; a wrong passphrase gives the "wrong passphrase" message, not a hang.
2. The backup file's first 16 bytes are not `SQLite format 3`; it restores on the same phone after reinstalling the app (new device key).
3. `File.pickFileAsync` can copy a backup from Files, Downloads and Google Drive into the private cache (content URIs on Android).
   - Save to phone (D-241): "Save to phone" opens Android's "save as" screen on Downloads or the last folder; the saved file is listed there and restores; saving twice under one name gives a second file or a full replacement; cancel says nothing was saved.
4. The share sheet can save the backup to Files and Drive and send it by Bluetooth; the outbox is emptied next time the backup screen opens (D-71).
5. KDF and export time on the 4 GB phone with about 5,000 entries. If opening takes more than about 2 s, attach once for both the check and the restore.
6. Kill the app during a restore: on the next start the ledger is the old one or the new one, never a mix, and the app opens.
7. Low storage: an export or restore that runs out of space fails cleanly and leaves no partial file.
8. After a restore, Home and the transaction list show the restored data without a restart, and the language setting from the backup takes effect.
9. Logcat shows no passphrase, path with user data or amount (SQLCipher's own "hmac check failed" lines are expected on a wrong passphrase).
10. Cross-platform restore (Android ↔ iOS) on the Mac and iPhone day.
11. The CSV opens with Bangla intact in Google Sheets and in Excel.
12. `aapt2 dump permissions` on the release APK still shows no `INTERNET` and nothing new from `expo-sharing`.

## Open questions for the owner

- D-71: shared files wait in the private cache until the next backup, export or visit to the backup screen. Immediate deletion would break Bluetooth sends. Keep as is?
- Receipt photos are not in Phase 1 backups. After a restore on a new phone, receipt entries open without photos (the detail screen does not show photos yet; session 2 adds them and must handle a missing file).
