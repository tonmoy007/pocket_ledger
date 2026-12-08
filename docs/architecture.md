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

## State

- Zustand holds UI state only (`settings-store`). SQLite is the source of truth.
- Theme: Paper MD3 light/dark + matching navigation theme (`src/theme/theme.ts`), mode = system/light/dark.
- Localization: flat typed dictionaries (`en.ts` is the source; `bn.ts` must match exactly — enforced by the type system and tests).

## Replaceable adapters (planned)

| Capability | Interface location | Phase 1 implementation |
|---|---|---|
| Speech-to-text | `src/ai/speech` (M2) | whisper.rn |
| OCR | `src/ai/receipt` (M3) | ML Kit Text Recognition v2 (Latin script) |
| Local LLM | `src/intelligence` (optional, later) | none |
