# PocketLedger — phased execution plan

**Written:** 2026-12-10 · **Status:** proposed, waiting for the owner (D-140) · **Requirements:** [`srs.md`](../srs.md) v1.7 · **Decision log:** [`plan.md`](./plan.md) §3

This plan joins the ideas of 10 December 2026 to the existing plan and orders all remaining work in phases. It replaces the remaining sessions 5 to 7 of D-62. Sessions 1 to 4 (D-62) are built and stay as they are.

Sources, each a clickable design with a plan page:

| Work | Design | Decisions | Migration |
|---|---|---|---|
| Attach a receipt to an entry (receipts and entries, many to many) | [canvas](https://claude.ai/artifact/5GSwG7928qU4F5VuXmPuxi) | D-91 to D-102 | 009 |
| Auto categories from receipts, parent groups, limits and threshold alerts, shop reader and agent ideas | [canvas](https://claude.ai/artifact/FT3q5dKEYxCthkJzpUMkC8) | D-103 to D-123 | 010 |
| Local models, helpers (agents) and workflows | [canvas](https://claude.ai/artifact/CLq56RqX41hoEj625ijjBh) | D-124 to D-139 | 011 |

## 1. The one rule behind the order

**Everything that needs the owner's ~30 real receipts waits for them; everything else is built first.** The receipts gate four kinds of work: the curated brand and shop lists, the labelled test set, the accuracy gates that decide whether a model helper may ship, and the acceptance of the scanner (M3). The code paths those things plug into (the list format, the detector, the shop reader, the helper registry) do not need the receipts and are built before them, with a small starter list and generated tests.

Two more gates are hardware: the **4 GB reference phone** (M0-S-A, M3 on a phone, Phase 1 performance targets) and a **6 GB phone** (the local-model spike). Nothing in Phase A needs either.

## 2. Where things stand (10 Dec 2026)

| Built, not accepted | Waiting on |
|---|---|
| M1 core ledger and backup (sessions 1, 2), M3 scanner (English, Android), M4a bills (session 3), M5 / H1 habit loop (session 4) | Maestro flows run on the emulator (`e2e:detail`, `e2e:home`, `e2e:categories`, `e2e:reports`, `e2e:filters`, `e2e:bills`, `e2e:habit`); the receipts and the 4 GB phone for M3 and the device checks; the owner's signing key for the beta |
| Nothing of M2, M4b, M6 to M8, the local LLM, or the ideas of 10 December | — |

Schema version is 8. The next migrations are 009 (receipt links), 010 (groups, line categories, limits), 011 (run journal).

## 3. Phases at a glance

| Phase | Session | What | Needs | Decisions |
|---|---|---|---|---|
| **A. Before the receipts** | 5 | Receipts and entries | Cloud + emulator | D-91 to D-102 |
| | 6 | Line categories, groups and limits | Cloud + emulator | D-103 to D-110, D-112 (starter list), D-113 to D-120, D-141, D-142 |
| | 7 | Phase 1 intelligence and hardening (rest of M4b) + helper foundation, rules only | Cloud + emulator | D-111, D-124 to D-128, D-130, D-133 to D-137, D-139 |
| | 8 | Habit loop H3, then H2 (unchanged from D-62 session 6) | Cloud + emulator | existing §23 |
| **B. When the receipts arrive** | R | Receipt data session: test set, parser fixes, curated lists, measured targets, evaluation sets | The ~30 receipts (photos are enough) | D-112, D-119 (lists), D-122 (sets), M3 item 1 |
| | Phone day | M0-S-A, M3 acceptance on a phone, scanner and backup checks, Home and startup timing | The 4 GB phone + the receipts | D-43, D-44, D-133 |
| | Voice | M2 on Android | M0-S-A accepted | existing §7 |
| | Release | Phase 1 Android release | M1, M2, M3, M4a, M4b accepted | D-46 |
| **C. After the 6 GB phone** | 9 | Local-model spike, governor, router, Settings › AI on this phone, helper model paths behind their gates | 6 GB phone; Phase B evaluation sets | D-121 to D-123, D-127, D-131, D-132, D-138, D-59 |
| | 10 | Habit loop H4: Bazaar Memory, same-item matcher, price ideas 5 and 6, Koto Ghonta? | Session 9 for the matcher's model path | §23.5.6, D-105, D-141 |
| | Later | Custom workflows | Owner's go | D-129 |
| **iOS track** | Mac day | M0 iOS, M0-S-i, iOS OCR engine, parity | Mac, iPhone | D-43 |

Phase A sessions 5 → 6 → 7 are ordered by data dependency (section 4). Session 8 depends only on H1, so it can move before session 7 or after Phase B without changing anything else. Phase B can start whenever the receipts arrive, even in the middle of Phase A: session R touches only the parser, the lists and test data.

## 4. Why this order inside Phase A

1. **Receipts and entries first (session 5).** Its migration 009 is the smallest, it changes how receipts relate to entries, and the split screen (D-96) is what the line categories' split nudge (D-109) opens. Building categories first would mean building the nudge against a screen that does not exist.
2. **Line categories, groups and limits next (session 6).** Limits are the M4b budgets (D-113) and can be set on a group (D-103), so groups must exist before budgets are built. Doing limits here also takes budgets out of the M4b session.
3. **Rest of M4b with the helper foundation (session 7).** The ideas engine (D-111) is the category part of Spending Memory and reads groups and item kinds from session 6. The helper registry and workflow runner (D-139) wrap code that exists after sessions 5 and 6: the scan pipeline, the category suggester, the bills check. Rules only: no model, no new native code.
4. **H3 then H2 (session 8)** as already decided (D-46). The weekly story's "card orderer" runs through the session 7 runner with its rules path.

The previous plan (D-62) had M4b next. The change: M4b is split, its budgets move into session 6 as limits, and its other parts come in session 7, after the two receipt sessions. M4b still finishes before the Phase 1 release.

## 5. Sessions in detail

Each session ships as one pull request or a few stacked ones, ends with its Maestro flows run on the emulator (Mac, Remote Control) in English and Bangla, and writes its report in `docs/milestones/`. Every session keeps the rules of AGENTS.md: totals from entries only, integer poisha, no network, undo on every write, every AI part with a no-model path.

### Session 5 — Receipts and entries (milestone M3b, part 1)

Design: [attach canvas](https://claude.ai/artifact/5GSwG7928qU4F5VuXmPuxi). Decisions D-91 to D-102.

1. Migration 009: `transaction_receipts` link table with backfill of every scanned entry (D-91); `receipt_items.source_part`, `source_box` (D-100); the table joins `BACKED_UP_TABLES` (D-99). Migration tests from v8 and from an old backup.
2. Pure rules: link amounts (D-93), the "Already logged this?" candidate matcher (D-94: up to 3 expenses within 2 days and 15% or same shop), the entry comparison (D-95), the split builder (D-96).
3. `ReceiptService.attach`, `unlink`, `split`, each one transaction with grouped undo (D-48, D-97); `CHANGED_ELSEWHERE` refusal; idempotent retry.
4. Scanner reuse: attach target in the scan store; "Review receipt" in attach mode (chip, entry category kept, no duplicate warning, "Attach receipt"). The adds-up check still gates first (D-94).
5. "Already logged this?" card replaces today's inline duplicate notice and the "Save anyway" dialog (amends D-30, D-66).
6. Detail screen: "Add the receipt" card, receipts bar, ⋯ menu (Link, Split, Remove), "+ Add another receipt"; list tags; split screen (Flow C); scanner icons.
7. Receipt screen (Flow D): stitched copy with seams, Items, Categories (leaf categories, labelled as items, D-101), Shop sheet grouped by `merchant_key` until session 6 adds `merchant_aliases` (D-102).
8. CSV receipts column (D-99), Bangla and English copy, `e2e:attach`.

Done when: unit, service and migration tests pass; `npm run verify` in CI; `e2e:attach` passes on the emulator; no total anywhere changes because of a link.

### Session 6 — Line categories, groups and limits (milestone M3b part 2, and M4b budgets)

Design: [auto-categories canvas](https://claude.ai/artifact/FT3q5dKEYxCthkJzpUMkC8), boards 1 to 5. Decisions D-103 to D-110, D-112 to D-120, D-141, D-142.

1. Migration 010: `category_groups` seeded with the seven approved groups and Earnings, `categories.group_id` (D-103); Household, Personal care, Eating out (Eating out under Getting around; Food keeps its name) (D-104); `receipt_items.item_kind`, `category_source`, confidence band (D-105, D-106); `item_aliases`, forward-compatible with Bazaar Memory (D-141); `merchant_aliases` (D-119); `budgets` rebuilt for category-or-group limits with alert levels (D-142). All new tables in the backup list.
2. Normaliser (sizes, codes, pack words) and a **starter** built-in list: common Bangladeshi brands and item words in English, Banglish and Bangla from public product names, plus a starter shop list of the big chains with their shop type, without BIN or phone numbers. Shipped as versioned JSON with the no-key-in-two-categories test. Curation from real receipts is session R (D-112).
3. Detector layers 1 to 4 (memory, list, shop hint, learned 3-gram model) under 50 ms for 40 lines (D-106); layer 5 (model) is a stub that always falls through until session 9.
4. Shop reader rules path: memory by BIN / phone / name, shop list, header parser with the greeting and prefix fixes, ask with header chips (D-119); invoice category order (D-120). Model steps are stubs.
5. Review screen: items grouped by category with the share bar, reasons, "? Check" chips, picker grouped by parent group, learning toast with Undo (D-107, D-108); split nudge, keep as one by default (D-109) opening session 5's split screen.
6. Settings › Categories in groups (rename, reorder, move, up to 12), Learned items.
7. Limits and alerts (D-113 to D-118): set-limit screen starting from your usual, live meter on the entry screen and scan review, one Home card (in the Spending Memory slot of SRS §23.6, D-143), ticks in Reports. Levels and colours as proposed in D-114 and D-117, **pending the owner's confirmation**; they are constants in one file so a change is one line.
8. `e2e:categories-groups`, `e2e:limits`; screens in Bangla.

Done when: detector, normaliser, list and limit rules have unit tests including "not enough data" and essentials; migration test from v9; flows pass on the emulator. The line-accuracy targets of D-112 are **not** measured here: they need real receipts (session R).

### Session 7 — Phase 1 intelligence and hardening, and the helper foundation (rest of M4b)

Decisions D-111, D-124 to D-128, D-130, D-133 to D-137, D-139, and SRS §17 M4b.

1. Spending Memory: patterns, weekly insights, basic anomaly detection (SRS §9.3 A, B, E).
2. Reports › By group and the ideas engine, ideas 1 to 4 (D-111); ideas 5 and 6 wait for Bazaar Memory (session 10). Whether Reports opens on By group is an open owner question.
3. Ask Your Money: typed Ask box, basic intents, deterministic SQL (SRS §10, D-15).
4. Helper foundation, rules only (D-139): helper registry with manifests (D-124), tool gateway with the test that a helper cannot reach an unlisted tool (D-125), switches (D-126), model router that answers "rules" for now (D-127), the six built-in workflows (D-128) wrapping the scan pipeline, the category suggester, the bills check, salary day, new month and (stub until H2) weekly story; foreground triggers only (D-130).
5. Migration 011: `workflow_runs` run journal, on the backup exclusion list (D-134); startup queue with the 250 ms budget measured on the emulator (D-133); resume card (D-135); helper stats, counts only (D-136); Settings › Helpers and Workflows under the renamed "AI on this phone" (D-137).
6. M4b hardening: purge policy for soft-deleted rows and logs, drop unused Android permissions, offline verification, backup and restore re-tested with receipts, links, limits and groups present.
7. `e2e:insights`, `e2e:ask`, `e2e:resume` (scan, leave mid-run, reopen, Continue).

Done when: SRS §17 M4b acceptance holds on the emulator; every insight and idea traces to its entries in one tap; with every helper switched off the app works by hand exactly as before.

### Session 8 — Habit loop H3, then H2

As in D-62 session 6 and SRS §17 M7, M6: Baki Khata, Paste-a-Message, 48-Ghonta List, Dokan / Ghor; then Worth it?, Shaptahik Golpo (with the ideas engine's one group sentence, idea 7, and the card orderer's rules path), Nijer Niyom (a limit's "Want a weekly cap?" idea hands its numbers to Nijer Niyom, D-111), occasion funds, family and giving pots, How am I doing. Two stacked pull requests.

### Phase B — when the receipts arrive

**Session R — receipt data session (cloud; photos are enough, no phone needed).** The owner shares the ~30 receipts (at least 10 long) and says whether they may be kept in the repository (plan.md open item 1).

1. Build the labelled test set: for each receipt, the expected total, items, line categories, item kinds, shop and invoice category.
2. Fix the parser against it (M3 item 1); each misread becomes a rule and a test.
3. Curate the built-in brand and word list (D-112) and the shop list with BIN, VAT and phone numbers (D-119) from the receipts.
4. Measure the line-category targets of D-112 (at least 3 in 4 right on first scan, at most 1 in 5 unsure) and the shop reader's hit rate; record them in `docs/milestones/`.
5. Tune on real data: the "Already logged this?" window (D-94), the split nudge thresholds (D-109), the header parser fixes (D-119).
6. Build the evaluation sets the helper gates need (D-122): shop and category reader, unsure line labeller, "Already logged this?" matcher, same-item matcher. Rules-only baselines recorded now, so session 9 only has to beat them by 10 points.
7. Check the stitched copy's tap-to-line positions (D-100) on real long receipts.

**Phone day (4 GB reference phone).** M0-S-A, M3 acceptance with the same receipts photographed on the phone, the scanner polish measurements (D-63 to D-68), the backup check (D-44), Home with 20,000 entries and the 250 ms startup budget (D-133), then the beta APK for about five people.

**Voice (M2 on Android)** after M0-S-A, including the limit meter on the voice review (D-115).

**Phase 1 Android release** when M1, M2, M3, M4a and M4b are accepted (D-46).

### Phase C — after the 6 GB phone

**Session 9 — local models and helper model paths.** llama.rn spike (D-59), memory as PSS (D-58); the governor with the battery cut-off setting, default 15% (D-131); the phone profile behind "Show phone details", off by default (D-132); the small native module for heat and free memory after the AGENTS.md §4 dependency check (D-138); the model router with imported models, and built-in models once D-59's evaluation passes (D-127); Settings › AI on this phone with import, compare and the 10-second test (D-36, D-137). Then each helper's model path, one at a time, only if it beats its rules path by 10 points on its session R set (D-121, D-122, D-123).

**Session 10 — H4.** Bazaar Memory (`items`, `price_points`, filling `item_aliases.item_id`, D-141), the same-item matcher (agent 5, the SRS §23.4 Bazaar Memory call), ideas 5 and 6, Koto Ghonta?.

**Later.** Custom workflows (D-129), with the `workflows` table in the backup.

## 6. What waits for the receipts, item by item

| Item | Built before (Phase A) | Finished after (session R) |
|---|---|---|
| Built-in brand and word list (D-112) | Format, loader, normaliser, tests, a starter list | Curated from the receipts, versioned |
| Shop list (D-119) | Starter chain list with shop types; memory by BIN / phone | BIN, VAT and phone numbers; fuzzy-match tuning |
| Line-category accuracy (D-112 targets) | — | Measured on the labelled set |
| Header parser fixes (D-119) | Greeting and prefix rules from known patterns | Checked and extended on real headers |
| "Already logged this?" window, split nudge thresholds (D-94, D-109) | Proposed values as constants | Tuned on real receipts |
| Helper gates (D-122) | Registry, manifests, rules paths | Evaluation sets and rules baselines |
| M3 acceptance (SRS §17, §18.4) | — | Parser on the set (R), camera on the phone (phone day) |
| Stitched copy positions (D-100) | Saved from OCR rows | Checked on real long receipts |

## 7. Owner questions still open

1. Limit alert levels (D-114): Close 80%, Reached 100%, Pace from day 7, Halfway off. Proposed, not confirmed.
2. The new order itself (D-140): receipts and entries, then line categories with limits, then the rest of M4b with the helper foundation.
3. The remaining proposed decisions D-91 to D-139 that the owner has not answered (plan.md §3 marks each).
4. Reports opens on By group?
5. D-71: shared backup and CSV files wait in private storage until the next export?
6. Whether the receipts may be kept in the repository (open item 1).
