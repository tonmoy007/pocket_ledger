---
name: mobile-testing
description: Create and run PocketLedger unit, integration, and Android/iOS end-to-end tests, with special coverage for offline operation, voice, OCR, money correctness, and data persistence.
---

# Mobile Testing and Quality Engineering

## Mission
Prove that PocketLedger's core workflows are correct, reliable, and usable on real Android and iOS devices.

## Test layers

### Unit tests
Cover pure functions:
- money/poisha conversion
- Bangla numeral normalization
- multilingual intent parsing
- date resolution
- category mapping
- receipt line parsing and reconciliation
- query-intent validation
- anomaly and recurring detection
- budget calculations

### Integration tests
Cover:
- SQLite repositories and migrations
- transaction CRUD
- atomic receipt + items + transaction writes
- rollback behavior
- undo
- backup/restore
- reports and query engine
- cache invalidation after edits/deletes/imports

### End-to-end tests
Use Maestro or the project's established E2E tool to cover:
- first launch and onboarding
- manual expense/income
- transaction edit/delete/undo
- voice capture/review/save
- receipt capture/review/save
- reports and Spending Memory
- language switching
- permission denial/recovery
- app restart and persistence

## Device matrix
Test at least one representative Android and one iOS physical device. Include lower-memory hardware where feasible. Simulators are useful but do not replace physical-device testing for microphone, camera, performance, and model memory.

## Offline testing
Run core workflows with network disabled. Confirm no hidden remote dependencies. Test missing/corrupt speech model, OCR failure, low storage, app backgrounding, and interrupted processing.

## Financial invariants
- No floating-point money arithmetic.
- Totals reconcile with transaction records.
- Deleted records are excluded from summaries.
- Failed multi-record writes leave no partial state.
- Retry does not create duplicates.
- Uncertain voice/OCR candidates are not persisted as confirmed transactions.
- Forecasts and hypothetical scenarios are not mixed with actual ledger values.

## Evaluation datasets
Maintain versioned, consented test fixtures:
- at least 100 Bangla/English/Banglish voice utterances
- at least 30 varied receipt images
- synthetic transaction histories with known analytics outputs

Track extraction accuracy and false-save rate separately. Do not report only an aggregate score that hides poor Bangla or Banglish performance.

## CI and reporting
Run formatting, lint, typecheck, unit tests, and integration tests in CI. Run native builds and device tests in the appropriate platform environment. Report skipped tests and environment limitations explicitly.

## Definition of done
Every P0 workflow has repeatable tests, financial invariants are protected, and Android/iOS device results are recorded.
