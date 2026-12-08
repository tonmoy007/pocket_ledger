---
name: offline-first-architecture
description: Preserve PocketLedger's local-only, offline-first product guarantees across features, storage, AI integrations, backups, and application lifecycle.
---

# Offline-First Architecture

## Mission
Keep core PocketLedger functionality available without network access. Local data is authoritative; no server or cloud service is required.

## Architectural rules
- SQLite is the source of truth for confirmed financial records.
- All core reads and writes operate locally.
- Do not introduce authentication, backend APIs, cloud synchronization, remote analytics, or cloud inference in Phase 1.
- Treat network availability as optional and irrelevant to core transaction workflows.
- Put platform capabilities behind interfaces so they can be tested and replaced.
- Make model availability explicit; a missing speech model must not break manual entry or receipt workflows.
- Avoid startup dependencies on downloads or remote configuration.

## Feature behavior
- Manual transactions must work offline.
- Voice recognition must use a locally available model and local inference.
- Receipt OCR must run on-device.
- Reports and Spending Memory must calculate from local confirmed records.
- Financial queries must execute against local data.
- Backup and restore must use a user-controlled local export/import flow.

## Model lifecycle
If speech models are bundled or imported:
- Document model size, supported languages, license, and source.
- Verify file integrity before loading.
- Store model files in app-private storage.
- Provide progress, cancellation, and insufficient-storage handling if downloads are ever supported.
- Do not silently fetch models over the network.
- Do not block the rest of the app if a model is unavailable.

## Data lifecycle
Define behavior for:
- app restart
- device reboot
- low storage
- database migration failure
- interrupted import/restore
- app uninstall
- device transfer
- encryption key loss

Never promise that local-only data survives uninstall unless a verified backup exists.

## Privacy
Do not send transactions, transcripts, receipt images, or financial queries to external services. Avoid telemetry containing personal or financial content. Any future network feature requires explicit product approval and a documented threat/privacy review.

## Testing
Disable network access during end-to-end tests. Verify transaction entry, history, reports, voice, and OCR behavior without connectivity. Test model missing/corrupt states and interrupted backup/restore.

## Definition of done
A user can complete core workflows in airplane mode, and no feature silently depends on a remote service.
