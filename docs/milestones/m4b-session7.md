# M4b session 7 — Spending Memory, Ask Your Money, helpers and workflows on rules (2026-12-10)

Session 7 of the phased plan (D-140): the rest of M4b (Spending Memory, Reports › By group, ideas 1 to 4, Ask Your Money, hardening) and the helper foundation on rules only (D-124 to D-128, D-130, D-133 to D-137, D-139). Built on branch `claude/project-thread-1q3rip` from `main` after session 6 (PR 19). No model provider exists yet: that is Phase C (session 9). Owner decisions applied: built-in workflows only (D-129), phone details off by default (D-132), battery cut-off as a setting, default 15%, 5% to 50% in steps of 5 (D-131).

## What was built

- **Spending Memory** (SRS §9.3 A, B, E; `src/domain/insights/spending-memory.ts`): weekday and time-of-day patterns, weekly spend against the usual of the last weeks, category changes against earlier months, unusual expenses (median and MAD, essentials skipped), all from confirmed entries over the last 125 days. Each insight has a stable key, so it can be dismissed and stays dismissed for its period.
- **Ideas 1 to 4** (D-111; `src/domain/insights/ideas.ts`): pace against your usual, a budget from your usual (for categories without a limit), what is hidden inside one receipt entry, and an item kind that is growing. Ideas 5 to 7 (price or more, pack size and shop, weekly story line) need the receipts or H2 and wait. Item-level figures appear only on "inside your receipts" cards; totals come from entries only.
- **Traceable working** (`src/domain/insights/working.ts`, `app/insight/working.tsx`): every insight, idea, Ask answer and group row opens one working screen through a Zod-checked route parameter (type, period, categories, shop, or the exact entry ids). The screen shows the figure, the rule in words and the entries it used, at most 50, with the count. One tap from any card.
- **Reports**: the Ask box at the top (D-15), a Categories / Groups toggle on the category card (groups open the working screen), and a Spending Memory section with insights and ideas before Largest. `ReportSnapshot.groups` comes from the same totals as the categories; `DERIVED_CACHE_FORMAT` is now 2 so old cached reports are recomputed.
- **Home**: one card in the Spending Memory slot (D-143). The limit card has priority; when none shows, the top insight shows, with Dismiss.
- **Ask Your Money** (SRS §10; `src/domain/ask/`, `src/services/ask-service.ts`): a typed question in English, Banglish or Bangla is parsed by rules into one of seven intents (total spending, category spending, shop spending, total income, largest expenses up to 10, compare two periods, biggest category increase) checked by a Zod union. Dates: today, yesterday, this or last week, month or year, last N days, month names, Bengali digits. Unclear questions get a clarification with an assumed period; others get "I can answer these" chips. Every answer runs a fixed repository query (no SQL from text) and opens its working. The question text is never logged or stored.
- **Helpers on rules** (`src/ai/helpers/`): ten helper manifests (purpose, reads, suggests, never, languages, status), a typed tool gateway that throws `ToolNotAllowedError` for any read a manifest does not list, a router that only answers "skip" (helpers off, helper off, not built) or "rules" (rules only, Bangla, no model), `runHelper` with Zod-checked output, and 30-day counts per helper (`helper_stats`: runs, kept, fell back, time). The category suggester is now a helper read through the gateway; with helpers off it returns nothing and the picker works by hand as before. Four helpers are marked "later" (limit from words, note to drafts, same item, pasted message).
- **Workflows** (`src/ai/workflows/`): six built-in definitions; four run now (Receipt to entry, Salary day, Bills check, New month), two are "later" (Quick note needs M2, Weekly story needs H2). The runner checkpoints each step in `workflow_runs` (ids and photo file names only, validated), sweeps runs left `running` to `interrupted` at start, and prunes ended runs after 7 days, keeping the newest done run per workflow.
- **Start-up queue** (`startup-queue.ts`, `src/features/startup/workflow-host.tsx`): after the database opens, rules only, no model: sweep the journal, Bills check once a day, New month once a month, then prune. Its own budget is 250 ms; anything left runs after the first frame.
- **Resume card** (`src/features/insights/home-resume-card.tsx`): an interrupted Receipt to entry run shows Continue (re-runs the scan from the kept photos) or Discard.
- **Settings › AI on this phone** (`src/features/settings/ai-screen.tsx`, D-137): master "Use AI helpers", each helper with on/off, Model when ready / Rules only and its 30-day counts, the "reads / suggests / never" lists, each workflow with on/off and its last run, the battery cut-off stepper (default 15%), and "Show phone details" (off by default). The AI settings are device-only and not in backups.
- **Migration 011** (schema v11): `workflow_runs` and `helper_stats`, STRICT, on the backup exclusion list, no `ledger_version` triggers (they describe this phone, not the ledger).
- **Hardening**:
  - Clean-up in Settings › Backup & export (purge policy): shows how many deleted entries, unlinked receipt links and history rows are older than 90 days, and removes them only after the user confirms. Receipts and photos are never purged. Nothing is deleted automatically.
  - `SYSTEM_ALERT_WINDOW`, `READ_EXTERNAL_STORAGE` and `WRITE_EXTERNAL_STORAGE` are now in `blockedPermissions` (`app.json`), checked by `app-config.test.ts`.
  - An offline guard test fails if source code calls `fetch`, `XMLHttpRequest`, `WebSocket` or imports a network library.
  - The encrypted backup round trip now includes limits, groups, aliases and the AI tables, and checks that `workflow_runs`, `helper_stats` and the `ai` setting stay out.
- **Maestro flows**: `e2e:insights`, `e2e:ask` and `e2e:resume` (`.maestro/insights.yaml`, `ask.yaml`, `resume.yaml`); each ends in Bangla.
- **Copy** in English and Bangla for every new string.

## Checks run

- `npm run verify` passes: typecheck (app and tests), lint, Jest 78 suites, 1,610 tests (the host SQLCipher build was present, so none were skipped).
- New tests: `tests/unit/spending-memory.test.ts`, `ideas.test.ts`, `ask-parser.test.ts` (37 questions in three languages), `helpers.test.ts` (gateway refusal, router reasons, manifests), `receipt-journal.test.ts`, `offline-guard.test.ts`; `tests/integration/insight-service.test.ts`, `ask-service.test.ts`, `workflows.test.ts` (journal, sweep, resume, prune, start-up queue), `cleanup-service.test.ts`; the migration, settings, suggester, app-config and encrypted-backup tests were extended.

## Acceptance (SRS §17 M4b) — where it stands

| Item | State |
|---|---|
| Spending Memory from confirmed entries, deterministic | Built and tested |
| Every insight traces to its entries in one tap | Built: one working screen for insights, ideas, Ask answers and groups |
| Ask Your Money answers from fixed queries only | Built and tested; parser coverage is rules, not a model |
| With every helper off, the app works by hand as before | Tested for the suggester (returns nothing) and the workflows (not started); the screens were not checked by hand |
| Unused Android permissions removed | In config; not yet confirmed in a release build's merged manifest |
| Backup still restores | Round trip tested on host SQLCipher; not on a phone |

## Not verified

- Nothing ran on an emulator or phone. `e2e:insights`, `e2e:ask` and `e2e:resume` are written, not run. The new Reports section, Home slot, working screen, Ask box, resume card and the AI screen have not been seen on a screen.
- The merged release manifest was not checked with `aapt2`. `READ_EXTERNAL_STORAGE` is blocked on the basis that the scanner uses the system photo picker; on Android 12 and older this needs a check on a device.
- The start-up queue's 250 ms budget is measured in tests, not on the reference phone.

## Deviations and open questions for the owner

- **D-135 "Discard keeps photos and drafts"** (amended by D-146): the photos of an interrupted scan are temporary copies in the app's cache, so Discard deletes them; the user's own photos in the gallery are untouched. Scans that attach to an existing entry are not resumable (the entry already exists).
- **`helper_stats`** (D-145) is a second table in migration 011, not named in the plan: D-136's counts need somewhere to live, and it is excluded from backups like the journal.
- **Purge after 90 days** (D-144, proposed): user-confirmed only.
- **Reports default tab** (Categories or Groups) is still open from session 6; the toggle starts on Categories.
- Phone profile, governor and model paths in the router wait for session 9 (D-139); the AI screen shows the battery cut-off setting and the phone details switch, but nothing reads them until a model exists.

## Next

- Run `e2e:insights`, `e2e:ask`, `e2e:resume` (and the earlier unrun flows) on the emulator in both languages; check the release manifest.
- Session 8 (D-140): H3 then H2.
