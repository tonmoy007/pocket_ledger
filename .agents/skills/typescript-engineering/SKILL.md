---
name: typescript-engineering
description: Apply strict TypeScript, domain modeling, validation, error handling, and maintainable module boundaries in PocketLedger. Use when implementing or refactoring application logic, types, services, parsers, or state.
---

# TypeScript Engineering

## Mission
Produce readable, strongly typed, testable TypeScript. Favor explicit domain types and validated boundaries over `any`, implicit coercion, and loosely structured objects.

## Rules
- Inspect the existing `tsconfig.json` and preserve strictness; do not weaken compiler settings to make code pass.
- Prefer `unknown` at untrusted boundaries, then narrow with type guards or Zod.
- Avoid `any`, non-null assertions, broad type casts, and `@ts-ignore`. If unavoidable, explain why and isolate the exception.
- Use discriminated unions for transaction types, parser outcomes, and state machines.
- Separate domain types from UI and database row types.
- Convert database rows to domain models in repositories; do not leak SQLite row shapes throughout the app.
- Use exhaustive `switch` statements with a `never` check for important unions.
- Keep functions small, deterministic, and side-effect boundaries explicit.
- Use dependency injection or interfaces for replaceable adapters such as speech recognition and OCR.
- Prefer named exports and consistent naming aligned with the repository.

## Validation boundaries
Validate all data entering from:
- speech transcription and intent extraction
- OCR output
- imported backups and CSV files
- user-entered forms
- persisted records when restoring or migrating data

Use Zod schemas for runtime validation where already selected. Validation must not be confused with semantic correctness: a structurally valid amount may still be ambiguous and require user confirmation.

## PocketLedger domain rules
- Monetary values are integer minor units (`amountMinor` / `amount_minor`) in poisha.
- Currency is explicit, defaulting to BDT.
- Never calculate money using binary floating-point arithmetic.
- Use explicit date-only values for transaction dates and UTC timestamps for audit fields.
- Distinguish `income` and `expense`; do not infer sign conventions inconsistently.
- Model uncertain extracted values and confidence separately from confirmed transactions.
- AI output must never be treated as trusted domain data.

## Error handling
- Use typed, actionable errors at service boundaries.
- Do not swallow exceptions or return fake success values.
- Keep user-facing messages localized and free of internal stack traces.
- Preserve diagnostic context without logging financial data, audio, or receipt contents.

## Tests
Add tests for boundary validation, edge cases, malformed inputs, date boundaries, large amounts, zero/negative amounts, and rounding. Run typecheck, lint, and relevant tests.

## Definition of done
Types express real invariants, untrusted data is validated, financial rules are centralized, and the implementation has tests for both normal and failure paths.
