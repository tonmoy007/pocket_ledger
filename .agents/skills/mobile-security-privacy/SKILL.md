---
name: mobile-security-privacy
description: Review and implement PocketLedger mobile privacy, local database encryption, SecureStore key handling, permissions, private files, and secure backup/restore.
---

# Mobile Security and Privacy

## Mission
Protect highly sensitive personal financial data while preserving PocketLedger's local-only product promise.

## Threat model
Consider:
- lost or stolen unlocked/locked device
- malicious or over-permissioned apps
- accidental exposure through logs, screenshots, backups, or exports
- insecure temporary files
- database file extraction
- corrupted or malicious backup imports
- key loss or app reinstall

Document assumptions and residual risks. Do not claim protection against a compromised/rooted/jailbroken device unless specifically tested.

## Data minimization
- Store only data needed for product functionality.
- Keep receipt images and temporary audio in app-private storage.
- Delete temporary audio after processing.
- Do not log amounts, merchants, transcripts, OCR text, receipt images, or query content.
- Do not add analytics/telemetry that captures financial behavior.
- Request microphone/camera/media permissions only when needed.

## Database encryption
Evaluate SQLCipher through the selected expo-sqlite native configuration. Verify the actual database file is encrypted on Android and iOS; configuration alone is not proof.

- Generate cryptographically secure key material.
- Store secrets using platform-backed SecureStore/Keychain/Keystore mechanisms.
- Never hardcode or commit keys.
- Define key rotation, restore, reinstall, and key-loss behavior.
- Do not silently fall back to plaintext if encryption is a required security control.
- Test database open, migration, backup, and restore with encryption enabled.

## Backup and export
- Make exports user-initiated and clearly explain that exported files may be unencrypted.
- Prefer encrypted backup format with authenticated encryption and versioned schema.
- Validate size, structure, schema version, and integrity before import.
- Prevent path traversal and unsafe file handling.
- Restore transactionally; preserve existing data if restore fails.
- Do not overwrite current data without explicit confirmation and a recovery strategy.

## Platform permissions and storage
- Use least-privilege permissions.
- Handle permission denial without blocking manual transaction entry.
- Keep files in private app storage unless user explicitly exports them.
- Avoid exposing sensitive content in notifications or app-switcher previews where practical.
- Review Android backup configuration and iOS backup behavior for sensitive files.

## Dependencies and supply chain
Check package maintenance, license, native permissions, transitive dependencies, and known vulnerabilities. Avoid unnecessary packages. Keep lockfiles committed.

## Security testing
Test database encryption at rest, key retrieval failure, backup tampering, malformed import, permission denial, log redaction, temporary-file cleanup, and restore rollback.

## Definition of done
The actual data-at-rest behavior is verified, secrets are not hardcoded, sensitive content is excluded from logs, and backup/import risks are documented.
