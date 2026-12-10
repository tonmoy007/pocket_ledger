# M1 — encrypted backup and restore: feasibility (2026-12-09)

Plan item M1.8 says the first step is to check that a passphrase-keyed SQLCipher export works through expo-sqlite, and to redesign if it does not. This report covers what was proven off-device, the prototype, and what is left for a real phone.

## Verdict

Feasible with SQLCipher alone. No crypto code of our own and no new native dependency. Proven against the SQLCipher source that expo-sqlite 58 vendors (SQLCipher 4.17.0 community, SQLite 3.53.3), built on the host with the Android codec flags (OpenSSL provider). **Not yet run on a phone.**

## Mechanism

Everything runs on the app's one keyed connection. A second file is reached with `ATTACH`, never with a second connection.

**Backup**

1. `ATTACH DATABASE ? AS pl_backup KEY ?` with the file path and the passphrase as bound parameters. The passphrase never appears in SQL text.
2. In one transaction: `SELECT sqlcipher_export('pl_backup')`; set `pl_backup.user_version` (the export does not copy it); add a `pocketledger_backup` table with format version, schema version, app version and time written; compare row counts of every table against the ledger.
3. `DETACH`. On any failure the partial file is deleted.

SQLCipher 4 derives the key from the passphrase with PBKDF2-HMAC-SHA512, 256,000 iterations and a random per-file salt, and authenticates every 4 KB page with HMAC-SHA512. That meets "authenticated encryption with a slow KDF" (SRS §16.4) without extra code. The passphrase is NFC-normalized first, so the same Bangla passphrase typed on two keyboards gives the same key.

**Restore**

1. Refuse a missing or empty file before `ATTACH`, because `ATTACH` creates an empty file for a path that does not exist.
2. `ATTACH ... KEY ?`. A wrong passphrase fails right here ("file is not a database"). A damaged first page fails the same way, and SQLCipher cannot tell these two apart, so the message says "wrong passphrase or damaged file".
3. Validate before anything changes: `cipher_integrity_check` (HMAC of every page), `integrity_check`, the metadata table, schema version not newer than the app, `foreign_key_check`.
4. An older schema is copied to a scratch file keyed with a random raw key (`sqlcipher_export('pl_scratch', 'pl_backup')`), migrated there on its own keyed connection, then used as the source.
5. One transaction on the main connection: `defer_foreign_keys`, delete every ledger table children-first (needed because `ON DELETE RESTRICT` is checked at once even when deferred), insert parents-first with explicit column lists, `foreign_key_check`, compare row counts. Any failure rolls back.

## Findings worth keeping

- `cipher_integrity_check` is required. With one byte changed on one page, a query that did not read that page still succeeded; only the HMAC check over every page caught it.
- `sqlcipher_export` works inside `BEGIN IMMEDIATE`, with the main database in WAL mode, and the attached file is written in rollback-journal mode, so the backup is one self-contained file.
- A raw key passed as the bound string `x'<64 hex>'` is read as a raw key. So a user passphrase in exactly that form would skip the KDF; the prototype refuses such passphrases.
- `PRAGMA kdf_iter` on the written file reads 256000 and `cipher_kdf_algorithm` reads `PBKDF2_HMAC_SHA512`.
- Host timing (x86, 20,000 rows): export 0.15 to 0.2 s, opening the backup about 0.13 s, almost all of it the KDF. The KDF runs once per `ATTACH`, so inspect and then restore pays it twice.

## Prototype in this branch

| File | What |
|---|---|
| `src/db/backup.ts` | `writeEncryptedBackup`, `inspectBackup` (the summary to show before confirming), `restoreBackup` |
| `src/domain/backup/passphrase.ts` | 8 code points minimum, entered twice, NFC |
| `src/db/errors.ts` | `BackupError` with typed codes |
| `scripts/sqlcipher-test/` | Builds the vendored SQLCipher for the host; a small bridge so Jest can drive it |
| `tests/helpers/sqlcipher-executor.ts` | A real SQLCipher `SqlExecutor` behind the same serialized executor as the app |
| `tests/integration/encrypted-backup.test.ts` | 13 tests on real SQLCipher |

`npm run test:sqlcipher` builds the library (needs `cc`, OpenSSL headers and a system Python whose `sqlite3` links dynamically) and runs those tests. Plain `npm test` skips them when the library is not built. Tests cover every case SRS §16.4 lists: round trip identical, replace not merge, restore into a fresh install with a different device key, wrong passphrase, one changed byte, truncated, empty and missing files, a newer schema, a non-backup SQLCipher file, broken references, a failure part way through the restore, an older schema migrated on a scratch copy, a short passphrase, and an existing target file.

Not built: the file layer on device (`BackupFiles` and `ScratchDatabaseOpener` with expo-file-system and expo-sqlite), `expo-sharing` and `expo-document-picker`, the Settings screens, strings, refreshing the stores after a restore, and offering a backup before restoring over a non-empty ledger.

## What must be verified on a real device

Android first (release build), then iOS on the Mac.

1. `ATTACH ... KEY ?` with bound parameters through `runAsync` works, and a wrong passphrase gives an error rather than a hang or crash.
2. The exported file is not plaintext (first 16 bytes) and opens on the same phone after the app is reinstalled.
3. **Cross-platform**: a backup written on Android restores on iOS and the other way round. iOS uses CommonCrypto, Android OpenSSL; the file format should be the same but this is the biggest unknown.
4. KDF and export time on a low-end Android phone with a realistic ledger (for example 5,000 transactions and a few receipts). If opening takes more than about 2 s, show progress and attach once for inspect and restore.
5. Paths: expo-sqlite gives plain paths; expo-file-system gives `file://` URIs. Strip the scheme before `ATTACH`. Write the export in the cache directory and check `expo-sharing` can hand that file to Files, Drive or Bluetooth.
6. Restore from a file picked with `expo-document-picker` (copied to cache), including from Google Drive and from iOS Files, and that the copy and the scratch file are deleted afterwards.
7. Kill the app during a restore (large ledger, force stop at the confirm step and part way): on the next launch the ledger is either the old one or the restored one, never a mix, and the app opens.
8. Low storage: an export or restore that runs out of space fails cleanly and leaves no partial file.
9. After a restore, the transaction list and dashboard show the restored data without a restart.
10. Logcat and the iOS console show no passphrase, paths with user data, or amounts. SQLCipher itself logs "hmac check failed" lines on a wrong passphrase; those carry no secrets but should be checked.
11. Restored receipts point at image files that are not in the backup (Phase 1 backups exclude images). The receipt screens must cope with a missing image.

## Open product questions

- After a restore, receipt rows whose images are missing: keep them with a "photo not in backup" state (assumed), or drop the image rows.
- Settings (language, delete-after-saving) are restored with the ledger. If some settings should stay per-device, they need to be excluded explicitly.
