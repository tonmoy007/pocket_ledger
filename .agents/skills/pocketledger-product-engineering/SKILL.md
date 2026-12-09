---
name: pocketledger-product-engineering
description: Enforce PocketLedger's product requirements, domain invariants, local-only architecture, milestone delivery, and acceptance criteria across coding agents and features. Use for all cross-cutting implementation decisions and milestone planning.
---

# PocketLedger Product Engineering

## Product definition
PocketLedger is an offline-first personal finance application for Android and iOS. It supports manual expense/income entry, Bangla/English/Banglish voice entry, receipt scanning, reports, and Spending Memory. All financial data and inference remain on-device in Phase 1.

Product principle: **Don't just track where your money went. Understand where it's going next.**

Habit principle (SRS v1.4): **the app earns its place by changing what the user does next, in seconds, without shame.**

## Non-negotiable product invariants
1. Local-only: no backend, cloud sync, cloud inference, external AI API, or telemetry in Phase 1.
2. SQLite is the source of truth for confirmed financial records.
3. Store BDT as integer poisha; no floating-point currency calculations.
4. Speech and OCR produce candidates, never direct ledger writes.
5. User confirmation is required before uncertain extracted data is saved.
6. Financial calculations are deterministic and reproducible.
7. LLM output is untrusted and may only map to validated, allowlisted intents.
8. No arbitrary LLM-generated SQL.
9. Receipt totals are never silently changed to force reconciliation.
10. Core manual entry and transaction history remain usable if AI modules fail.
11. Support Bangla and English UI; Bangla, English, and Banglish voice input.
12. Clearly distinguish actual transactions, recurring estimates, forecasts, and hypothetical scenarios.

## Scope discipline
### Phase 1 P0
- dashboard
- manual income/expense entry
- transaction history/search/filter/edit/delete/undo
- categories
- voice entry and review
- receipt capture/import, OCR, editable review
- weekly/monthly reports
- local storage and backup/export
- localization
- privacy and offline operation

### Phase 1 P1 / follow-on
- basic Spending Memory
- basic Ask Your Money queries
- manual recurring entries and recurring payment suggestions
- monthly category budgets
- Settings → AI models: optional local LLM, off by default, built-in or imported from a file (`docs/models.md`)

### Phase 1.5
- richer anomaly detection
- recurring/subscription detection
- cash-flow estimates
- expanded insight cards

### After the MVP: Money Habit Loop (SRS §23)
- H1 / M5: Aaj Koto? (today's number), Pocket Check, Beton Din 60 (salary-day pots), Bill Diyechi? (bill reminders, one-tap Paid)
- H2 / M6: Worth it?, Shaptahik Golpo (weekly story), Nijer Niyom (own rule), Eid Tohobil, family and giving pots, How am I doing
- H3 / M7: Baki Khata, Paste-a-Message, 48-Ghonta List, Dokan / Ghor
- H4 / M8: Bazaar Memory, Koto Ghonta?

### Phase 2
- what-if spending simulator (entered from the 48-Ghonta List)
- advanced forecasting

Never in any phase: SMS inbox reading, contacts access, sending messages for the user, peer comparison, streaks or badges.

Do not pull post-MVP or Phase 2 scope into the MVP without explicit approval.

## UX requirements
Primary navigation: Home, Transactions, Voice, Scan, Reports.
Minimize taps, prioritize amount entry, show clear review states, provide undo, and avoid noisy insights. All user-facing strings must be localized.

## Architecture boundaries
- UI screens call feature services.
- Domain services enforce business rules.
- Repositories own SQL.
- Speech/OCR adapters return typed candidates.
- Intelligence reads confirmed records only.
- Financial query engine executes allowlisted deterministic queries.
- AI providers are replaceable and optional.

## Delivery workflow
For each milestone:
1. Inspect repository and current state.
2. List exact tasks and acceptance criteria.
3. Identify dependencies and risks.
4. Implement the smallest coherent slice.
5. Add tests.
6. Run typecheck, lint, tests, and relevant builds.
7. Update docs.
8. Report changed files, commands/results, known limitations, and next step.

Do not claim a milestone complete when its acceptance criteria are not met. Do not start dependent milestones before prerequisite integration is proven.

## Initial milestones
- M0: Expo foundation, dev builds, navigation, theme/i18n, SQLite, migrations, categories.
- M1: CRUD, dashboard, history, search/filter, reports, undo.
- M2: prove whisper.rn on both platforms; then offline voice entry.
- M3: receipt capture, OCR, parsing, review, atomic persistence.
- M4a: recurring entries, recurring detection and review, upcoming payments, income cycle, essentials flag.
- M4b: Spending Memory, budgets, basic financial queries, security, testing, release hardening.
- M5 to M8: Money Habit Loop phases H1 to H4 (SRS §17, §23.10). H1 may start after M4a, on Android; H3 comes before H2.

The current order of work and its decisions are in `docs/plan.md` (D-43 to D-61).

The speech integration spike is a schedule risk and should be proven early. Bengali-script receipt OCR is out of Phase 1 unless a suitable on-device engine is validated.

## Definition of done
A feature is complete only when acceptance criteria, tests, error states, offline behavior, localization, and documentation are addressed. Report any deliberate deferral.
