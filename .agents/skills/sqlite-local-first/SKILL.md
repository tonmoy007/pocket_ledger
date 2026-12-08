---
name: sqlite-local-first
description: Design and implement PocketLedger's SQLite persistence, schema migrations, repositories, transactions, indexes, and local data lifecycle. Use for any database or persistence change.
---

# SQLite and Local-First Persistence

## Mission
Make SQLite the authoritative local source of truth for PocketLedger. Preserve data integrity across restarts, migrations, partial failures, and offline use.

## Schema principles
Use `expo-sqlite` directly for the MVP unless the repository has already adopted another persistence layer.

Core entities:
- `transactions`
- `categories`
- `receipts`
- `receipt_items`
- `action_logs`

Recommended transaction fields include UUID, type, integer `amount_minor`, currency, category reference, merchant, description, local transaction date, source (`manual|voice|receipt`), receipt reference, UTC creation/update timestamps, and optional soft-delete timestamp.

## Money and dates
- Store BDT amounts as integer poisha.
- Never store monetary values as REAL or rely on JavaScript floating-point arithmetic.
- Keep transaction date (local calendar date) distinct from UTC audit timestamps.
- Define timezone conversion rules explicitly; do not shift a date-only transaction when displaying it.
- Validate amount bounds and currency codes at repository/service boundaries.

## Database implementation
- Enable and verify SQLite foreign keys on every connection.
- Use parameterized statements for all values.
- Never interpolate user-provided text into SQL.
- Add migrations with monotonically increasing versions.
- Make migrations deterministic, transactional where supported, and safe to retry.
- Add indexes based on real query patterns: date, category, merchant, and deletion status.
- Use atomic database transactions for receipt + receipt items + linked expense creation.
- Use soft deletion only where undo/recovery requires it; define purge policy separately.
- Avoid N+1 queries for transaction lists and reports.
- Keep SQL and row mapping inside repository modules.

## Repository contracts
Repositories should expose domain-oriented methods, not arbitrary SQL execution. Examples:
- create transaction
- update transaction
- find transaction by ID
- search/filter transactions
- aggregate income/expenses by period/category
- create receipt and its items atomically
- record and reverse supported actions

Services enforce business rules before repository calls.

## Local-first requirements
- Core screens and writes must work offline.
- No database request may depend on a server.
- Export/import must validate format and schema version.
- Restore must be transactional and reject malformed or unsupported backups.
- Prevent duplicate imports using stable IDs or explicit deduplication strategy.
- Do not log SQL parameters containing financial details.

## Security
SQLCipher is an optional hardening target, not something to assume is active. Verify the actual native build and database encryption on both platforms. Keep key material in SecureStore, define key-loss behavior, and do not silently fall back to plaintext if encryption is required but unavailable.

## Testing
Test migrations from every supported prior schema, foreign-key enforcement, rollback, duplicate prevention, atomic receipt writes, backup/restore, date boundaries, and large integer amounts.

## Definition of done
Schema and migrations are documented, repository methods are tested, writes are atomic where required, and the app remains fully functional offline.
