# PocketLedger — Product Evolution & Implementation Plan

**Scope:** Guided Long Invoice Scanner, Receipt Intelligence, On-device AI Assistance, Shopping Intelligence, Savings Journey, Voice Agent and UX Integration.

**Plan state (2026-12-24):** P0 is complete: repository audit, build and test baseline, screen review and dependency map are in [`milestones/product-evolution-baseline.md`](./milestones/product-evolution-baseline.md); the owner confirmed the dependency map on 2026-12-22 with three corrections (D-195). P1 receipt research and P2 AI/voice research continue in parallel as evaluation planning, blocked on the receipts, the reference phone and voice samples. P3 was closed by the owner on 2026-12-24 with open follow-ups (D-205). Next: changing the currency (D-204) and P5.

**Source of truth:** This roadmap adds future product work; it does not replace [`srs.md`](../srs.md), [`AGENTS.md`](../AGENTS.md), [`plan.md`](./plan.md), or [`execution-plan.md`](./execution-plan.md). Existing repo decisions, milestone acceptance gates, privacy rules, and explicit user instructions take precedence. P0–P8 are roadmap labels, not replacements for M0–M8. Future shopping, savings-coach, and conversational-agent implementation remains outside the current MVP until separately approved.

**Implementation principle:** Extend existing capabilities, validate unfinished milestones, and build new capabilities as small, independently testable vertical slices. Do not rewrite working features.

---

# 1. Product vision

PocketLedger evolves from an offline personal expense tracker into a private personal finance and purchasing companion.

The product loop:

**Capture → Understand → Remember → Recommend → Plan → Assist → Improve**

Five product pillars:

1. **Money Management:** Transactions, balances, bills, budgets, reports and financial habits.
2. **Smart Capture:** Receipt scanning, guided long invoice scanning, purchase extraction and verification.
3. **Purchase Intelligence:** Shopping lists, purchase history, item memory, merchant memory and grocery recommendations.
4. **Savings & Goals:** Savings goals, salary allocation, savings coach, progress and achievable challenges.
5. **On-device Personal Agent:** Voice interaction and contextual assistance across the other pillars.

The emotional centre of the product should be helping users make progress towards financial goals—not simply showing how much they spent.

## Product constraints

- Local-first and offline-capable.
- No mandatory cloud inference or remote financial-data processing.
- English invoice recognition for the first release of Guided Long Invoice.
- Existing ledger calculations remain deterministic.
- AI proposes; application services validate and decide.
- All financial writes require user confirmation.
- Every write must support appropriate undo and transaction integrity.
- Models load on demand and respect device memory limits.
- Existing features remain usable without an installed AI model.
- Do not rebuild the existing live long-receipt scanner, overlap reconstruction, or reconciliation. P1 measures and diagnoses it; P4 adds a specialised journey and fixes evidence-backed gaps.
- Research Whisper/LLM memory and lifecycle constraints before designing or implementing a voice agent. The current architecture does not load Whisper and an LLM together, and excludes the LLM from voice.
- Shopping restock and purchase recommendations use deterministic, explainable purchase intervals and unit prices; they do not need an LLM.
- Savings work reuses existing pots, target amounts, salary allocation, and the daily money number before proposing new foundations.
- Physical-device validation is a release gate for camera, OCR, speech, and memory-sensitive features; emulator evidence alone is insufficient.

---

# 2. Existing implementation baseline

The current repository already contains substantial functionality. The plan must account for it.

| Capability | Repository status | Implementation approach |
|---|---|---|
| Core ledger | Built, not fully accepted | Validate and harden |
| Dashboard | Implemented | UX refinement |
| Transactions and reports | Implemented | UX refinement |
| Receipt scanner | Android English, including long receipts; not accepted | Research, validate and extend |
| Receipt attachment and splitting | Built, not accepted | Emulator and device acceptance |
| Line categories and shop reader | Built, not accepted | Real-data evaluation |
| Spending Memory | Built, not accepted | Validate and extend |
| Bills and recurring payments | Built, not accepted | Device acceptance |
| Money Habit Loop | Substantial implementation | Validate existing journeys |
| Baki Khata and wishes | Built, not accepted | Validate |
| Rules-based AI helpers | Foundation built | Extend with measured model assistance |
| Imported local LLM | Implemented for limited use | Validate and expand selectively |
| Voice | Placeholder route; M2 blocked | Research and implement |
| Shopping list | No dedicated grocery shopping module | New capability |
| Full Bazaar Memory | Partially prepared | Extend |
| Savings goals | Pots and targets groundwork exists | Build a goal-oriented experience |

**Important:** The repository's existing development plan already includes receipt-data collection, device validation, model evaluation and a local-model spike. This plan incorporates those activities rather than duplicating them.

Relevant implementation references:

- `docs/plan.md`
- `docs/execution-plan.md`
- `docs/ui-rules.md`
- `docs/models.md`
- `docs/database.md`
- `docs/milestones/m3.md`
- `docs/milestones/m3b-receipts-entries.md`
- `docs/milestones/m5-habit-h1.md`
- `docs/milestones/m7-m6-session8.md`

---

# 3. Phase overview

| Phase | Name | Main outcome |
|---|---|---|
| P0 | Baseline verification and UX decisions | Reliable starting point; complete 2026-12-15 |
| P1 | Receipt and invoice intelligence research | Evidence-backed scanning architecture; parallel research underway |
| P2 | On-device AI assistance research | Approved AI and voice architecture; parallel research underway |
| P3 | Existing feature acceptance and foundation closure | Stable application foundation |
| P4 | Guided Long Invoice Scanner | Complete guided invoice-to-ledger experience |
| P5 | Shopping List and Purchase Intelligence | Purchase memory and grocery recommendations |
| P6 | Savings Journey and Intelligent Savings Coach | Goals, progress and savings motivation |
| P7 | On-device Voice Agent | Conversational finance and shopping assistant |
| P8 | Unified UX, integration and release hardening | Connected, production-ready product |

P0, P1 and P2 start in parallel. P0 establishes the repository and UX baseline; P1 and P2 may audit existing code and prepare evaluation plans at the same time. P1/P2 results that require owner receipts, voice samples, or physical devices remain blocked until those inputs exist. Feature implementation follows the P0 exit gate and relevant SRS milestone gates; research does not authorize new features or migrations.

---

# 4. P0 — Baseline verification and UX decisions

**Objective:** Establish the real implementation state before extending the product. **Status: complete (2026-12-15).** The baseline report is [`milestones/product-evolution-baseline.md`](./milestones/product-evolution-baseline.md).

## Tasks

### P0.1 — Repository and milestone audit
- [x] Inspect current `main` branch and working tree (first pass).
- [x] Review outstanding TODOs and incomplete feature paths (marker scan; no actionable markers found).
- [x] Compare SRS, execution plan, milestone reports and actual implementation (first pass; see baseline report).
- [x] Identify already implemented functionality that must not be rebuilt (scanner, model import, helpers/workflows, savings foundations).
- [x] Record migrations and database schema version (migrations registered through 012).
- [x] Identify unfinished migrations, test suites and acceptance gates (first pass; no new migration required by P0).

### P0.2 — Build and automated test baseline
- [x] Run the existing project verification command (`npm run verify`; 94 suites, 2,323 passed, 1 skipped once `npm run test:sqlcipher` has built the host SQLCipher).
- [x] Run unit and integration tests separately (`npm test -- --runInBand`; 92 suites and 2,300 tests passed, 2 suites and 24 tests skipped).
- [x] Run lint separately (`npm run lint`; passed).
- [x] Run the available `e2e:smoke` flow on the debug client (partial; it reached the main tab routes and failed at the Settings encryption selector because the Expo developer menu interfered).
- [x] Build and install the Android debug dev client on the configured emulator.
- [x] Build and install the Android release variant (x86_64 only, 0.3.0 version code 4, after regenerating the stale native project; `e2e:smoke` 17/17 on it).
- [x] Record build size and startup performance (109.9 MB x86_64 APK; cold start median 748 ms to first frame on the emulator; 152 MB PSS on Home).
- [x] Record the typecheck failure separately from the passing Jest baseline.
- [x] Check Expo route type generation; the earlier failure was stale generated types and cleared after `npx expo run:android` regenerated them.

### P0.3 — Screen-by-screen UX baseline
Review:
- [x] Home and balance.
- [x] Transactions and filters.
- [x] Manual expense/income entry.
- [x] Reports.
- [x] Bills.
- [x] Plan and existing habit features.
- [x] Capture sheet.
- [x] Receipt scan and camera (review needs a scanned receipt: left to `e2e:receipt` in P3).
- [x] Settings and AI settings.
- [x] Categories and backup.

### P0.4 — Navigation decision
The current implementation and repo decision D-160 settle the navigation discrepancy: the pill bar displays Home, Entries (the Transactions screen), Plan and Reports, with a separate + Capture action. Voice and Scan remain routes opened from Capture.

- [x] Establish the current implementation from `app/(tabs)/_layout.tsx` and `src/features/navigation/pill-tab-bar.tsx`.
- [x] Compare route registration with the rendered custom bar.
- [x] Record the adopted navigation architecture (D-160).
- [x] Define the Capture sheet as the entry point for Add, Scan and Voice.
- [x] Verify navigation visually on an emulator and review both languages (defects N1, Plan opens as a pushed screen, and N2, "Transactions" cut in English, recorded for P3.1).

Do not reopen this decision in P0 unless the visual audit finds a concrete defect or the owner changes D-160.

### P0 visible outcome

A verified baseline report containing current feature status, build and test status, technical debt, screen inventory, navigation decision, and the approved feature dependency map. Delivered 2026-12-15; the owner confirmed the dependency map on 2026-12-22 with three corrections (D-195). Screens were reviewed on the release build in English, Bangla and Bangla at 130% (`npm run e2e:baseline`).

**Exit gate:** No new feature implementation until the repository audit, build/test baseline, screen review, and dependency map are documented. P1/P2 research may continue in parallel.

---

# 5. P1 — Receipt and invoice intelligence research

**Objective:** Determine the most reliable and efficient approach for long English supermarket and grocery invoices on mobile devices. **Status: parallel research started (2026-12-15).** First pass is limited to existing code and evaluation planning; no scanner changes are authorized by this phase.

This is a research and evaluation phase, not an immediate OCR rewrite.

## P1.1 — Real-world receipt dataset

- [ ] Collect approximately 30 real receipts/invoices, following the existing repository plan.
- [ ] Include short, long and unusually dense receipts.
- [ ] Include multiple merchants and printing styles.
- [ ] Include faded, tilted, curved and low-contrast examples.
- [ ] Include different paper widths and font sizes.
- [ ] Include discounts, VAT, service charges, quantities and unit prices.
- [ ] Include repeated product names and multi-line descriptions.
- [ ] Include long receipts requiring multiple images.
- [ ] Create a privacy-safe evaluation copy.
- [ ] Remove or mask customer identifiers and payment references.
- [ ] Obtain ground-truth transcription for every receipt.

### Dataset annotation format

For each receipt, record:

- Merchant.
- Receipt date.
- Currency.
- Printed item description.
- Quantity.
- Unit price.
- Line total.
- Discount.
- Tax/VAT.
- Subtotal.
- Grand total.
- Image count.
- Capture conditions.
- Ground-truth confidence and ambiguity notes.

Create a versioned dataset with train/development and held-out evaluation partitions. Avoid evaluating a model on images used to tune its prompts or parser.

## P1.2 — Current OCR and parser assessment

First-pass repository and code-path inventory is complete. The current implementation already has Android live scanning, overlap reconstruction, parser/reconciliation, and user review. iOS has no approved OCR provider. Quantitative assessment remains blocked on the real receipt set and physical-device captures. See the baseline report; do not rebuild the existing pipeline.

Inspect and benchmark:

- `src/ai/receipt/ocr-provider.ts`
- `src/ai/receipt/mlkit-ocr-provider.ts`
- `src/ai/receipt/image-preparer.ts`
- `src/domain/receipt/`
- `src/features/receipt/capture-screen.tsx`
- `src/features/receipt/review-screen.tsx`

Tasks:

- [ ] Measure current OCR word and line accuracy.
- [ ] Measure amount extraction accuracy.
- [ ] Measure item-row reconstruction accuracy.
- [ ] Evaluate merchant and date extraction.
- [ ] Evaluate subtotal, tax, discount and total extraction.
- [ ] Identify common OCR substitutions.
- [ ] Measure multi-photo overlap and reconstruction failures.
- [ ] Separate OCR errors from parser errors.
- [ ] Identify failure cases that require user correction.

Do not change the deterministic parser until the failure analysis identifies a reproducible problem.

## P1.3 — OCR technology comparison

Evaluate candidate approaches against the existing ML Kit Latin implementation.

Research:

- Native ML Kit OCR.
- Alternative on-device OCR engines.
- Image enhancement and perspective correction.
- Text-region detection.
- Layout and column recognition.
- Local vision-language model fallback.

Evaluate:

| Dimension | Measurement |
|---|---|
| Text recognition | Character and word error rates |
| Item extraction | Exact item-row accuracy |
| Numeric extraction | Amount and quantity accuracy |
| Arithmetic | Reconciliation success |
| Performance | Processing latency |
| Memory | Peak RAM and model footprint |
| Device support | Android and iOS |
| Offline support | Fully local operation |
| Reliability | Failure and recovery rate |

A VLM should not automatically replace the current OCR/parser pipeline. Investigate whether it provides a measurable improvement on difficult receipts while preserving deterministic validation.

## P1.4 — Long invoice reconstruction research

The existing scanner already supports multi-part long receipt capture and text-overlap reconstruction.

Research how to improve it:

- [ ] Compare manual overlapping captures with automatic live scanning.
- [ ] Evaluate overlap matching under different camera angles.
- [ ] Investigate missing-section detection.
- [ ] Investigate duplicated line detection.
- [ ] Test page curvature and skew.
- [ ] Evaluate image quality before OCR.
- [ ] Investigate adaptive capture intervals.
- [ ] Investigate coverage estimation independent of OCR quality.
- [ ] Determine whether stitching images is necessary or whether joining OCR rows is more reliable.

Preserve the existing rule that a trusted join requires sufficient matching text.

## P1.5 — Receipt confidence and verification

Define separate confidence dimensions:

- Capture coverage.
- OCR confidence.
- Row reconstruction confidence.
- Numeric extraction confidence.
- Arithmetic reconciliation status.
- Merchant identification confidence.

Research how each dimension should affect the review interface.

No model should silently alter a printed total to make the arithmetic balance.

## P1.6 — Research report and technical decision

Produce:

1. Dataset and annotation report.
2. Current scanner benchmark.
3. OCR comparison matrix.
4. Long invoice failure analysis.
5. Device performance report.
6. Recommended pipeline.
7. Review-screen recommendations.
8. Accuracy and latency acceptance thresholds.
9. iOS compatibility decision.
10. Implementation backlog.

### P1 visible outcome

A reproducible receipt intelligence evaluation package and an approved architecture for Guided Long Invoice.

**Exit gate:** The chosen architecture must demonstrate improvement on the held-out dataset without compromising the existing arithmetic and user-confirmation rules.

---

# 6. P2 — On-device AI assistance research

**Objective:** Design a useful assistant that works privately and reliably on supported phones. **Status: parallel research started (2026-12-15).** First pass audits existing helpers, workflows, imported-model behavior, and voice gaps; device claims and architecture choices remain open.

This phase covers general financial assistance, receipt intelligence and the voice pipeline.

## P2.1 — Existing AI architecture audit

Inspect:

- `src/ai/helpers/`
- `src/ai/workflows/`
- `src/ai/llm/`
- `src/ai/models/`
- `src/ai/speech/`
- `docs/models.md`

Tasks:

- [ ] Document all available helpers and their permissions.
- [ ] Map each helper to its input/output schema.
- [ ] Review the tool gateway and read-only boundaries.
- [ ] Review workflow journaling and resume behaviour.
- [ ] Review model import and validation.
- [ ] Review memory governor and model lifecycle.
- [ ] Identify features that already have deterministic implementations.
- [ ] Identify model-dependent features and their fallback paths.
- [ ] Identify duplicated or conflicting assistant entry points.

The existing workflow system should remain application-controlled. The model should not select arbitrary workflow steps or execute arbitrary database operations.

## P2.2 — AI assistance use-case research

Build a prioritised use-case matrix.

| Use case | Preferred approach | Model requirement |
|---|---|---|
| Category suggestions | Existing deterministic suggester | Optional |
| Merchant matching | Rules and alias memory | Optional |
| Receipt parsing | OCR and deterministic parser | Optional fallback research |
| Financial questions | Approved query tools | Optional intent assistance |
| Natural-language expense entry | Rules and structured parser | Optional |
| Shopping list entry | Rules and structured parser | Optional |
| Purchase recommendations | Deterministic history analysis | No LLM required |
| Savings recommendations | Financial rules and verified data | Optional explanation |
| Voice interaction | Offline speech recognition and intent parsing | Research required |
| Weekly financial story | Verified financial facts | Optional language generation |

Prioritise tasks by user value, latency, accuracy, memory and implementation complexity.

## P2.3 — Model and runtime evaluation

Research:

- Android Gemini Nano availability and language support.
- iOS Foundation Models availability and language support.
- Imported GGUF models through the existing llama.rn integration.
- Structured output reliability.
- JSON-schema constrained generation.
- CPU latency.
- Memory and thermal behaviour.
- Model load/unload time.
- Cancellation and fallback.
- Bangla and English support.

Use the existing Qwen3.5 0.8B and 2B evaluation results as starting evidence, not as a blanket model-selection decision.

The current repository has an important runtime constraint: Whisper and LLM are not loaded simultaneously, and the existing specification excludes the LLM from the voice path. Do not silently overturn this decision. Evaluate alternative architectures and record an explicit decision before implementation.

## P2.4 — Voice technology research

Evaluate:

- `whisper.rn` for offline speech-to-text.
- Android native speech options and their offline behaviour.
- iOS native speech options and their offline behaviour.
- Local text-to-speech options.
- Push-to-talk versus wake-word interaction.
- Streaming versus completed-utterance recognition.
- Voice activity detection.
- English, Bangla and Banglish support.
- Model memory and audio-processing cost.

Test realistic spoken examples:

- "I spent 450 taka on lunch."
- "Add two litres of milk to my shopping list."
- "How much did I spend on groceries this month?"
- "When did I last buy cooking oil?"
- "I want to save ten thousand taka in three months."

Record recognition accuracy, intent accuracy, end-to-end latency and correction rate.

## P2.5 — Agent permission and safety design

Define explicit capabilities:

**Read**
- Financial summaries.
- Transaction history.
- Bills and budgets.
- Purchase history.
- Shopping lists.
- Savings goals.

**Prepare**
- Expense drafts.
- Income drafts.
- Shopping-list changes.
- Savings contribution proposals.
- Report navigation and filters.

**Confirm before write**
- Save transaction.
- Change budget.
- Mark bill paid.
- Change shopping list.
- Record a savings contribution.
- Delete or edit financial data.

**Never permit**
- Arbitrary SQL generated by a model.
- Unrestricted database writes.
- Unverified financial calculations.
- Hidden background model execution.
- Cloud transmission of private ledger data.

## P2.6 — AI research deliverables

Produce:

1. AI capability matrix.
2. Model/runtime comparison.
3. Voice architecture decision record.
4. Receipt AI fallback decision.
5. Intent and structured-output evaluation set.
6. Device performance benchmark.
7. Permission and safety specification.
8. Model-free fallback design.
9. Approved implementation backlog.

### P2 visible outcome

A working research prototype that can demonstrate representative AI and speech tasks on supported hardware, accompanied by benchmark results and an architecture decision record.

**Exit gate:** No model or speech engine is selected solely because it performs well on a desktop. It must satisfy real-device performance, language, accuracy and memory requirements.

---

# 7. P3 — Existing feature acceptance and foundation closure

**Objective:** Turn the substantial existing implementation into a dependable foundation for new features.

This phase closes existing unfinished acceptance work rather than rebuilding those capabilities.

## P3.1 — Core ledger and navigation
- [ ] Run transaction creation, editing and deletion tests.
- [x] Validate opening balance behaviour.
- [ ] Validate undo and grouped undo.
- [ ] Validate date and amount formatting.
- [x] Validate category management.
- [x] Resolve the navigation implementation discrepancy.
- [ ] Validate Home and transaction list on emulator.
- [ ] Review English and Bangla layouts.

PR 1 of the UX audit fixed this phase's usability defects on 2026-12-17: the balance hero currency, Home safe area, Plan tab navigation and selected state, the "Transactions" label, singular category count, salary-card colours, amount-first entry form and summary-tile currency ([report](./milestones/p3.1-ux-pr1.md)).

## P3.2 — Receipt and transaction integration
- [ ] Run `e2e:attach`.
- [ ] Run receipt linking and unlinking tests.
- [ ] Run receipt splitting tests.
- [ ] Validate receipt deletion and undo.
- [ ] Validate duplicate detection.
- [ ] Validate receipt detail and stitched copy.
- [ ] Validate line category review.
- [ ] Validate shop reader.
- [ ] Confirm totals are unchanged by receipt linking.

## P3.3 — Bills and recurring payments
- [ ] Run `e2e:bills`.
- [ ] Validate recurring occurrence handling.
- [ ] Validate due and overdue states.
- [ ] Validate paid and paid-different-amount flows.
- [ ] Verify bill payment creates the correct ledger entry.
- [ ] Validate reminders and snoozing.

## P3.4 — Spending intelligence
- [ ] Run `e2e:insights`.
- [ ] Run `e2e:ask`.
- [ ] Run `e2e:resume`.
- [ ] Validate deterministic spending insights.
- [ ] Validate approved query execution.
- [ ] Verify that all assistant answers derive from ledger data.
- [ ] Test empty and sparse-data states.

## P3.5 — Habit loop and existing planning
- [ ] Run `e2e:habit`.
- [ ] Run `e2e:baki`.
- [ ] Run `e2e:h2`.
- [ ] Validate salary-day allocation.
- [ ] Validate pots and target handling.
- [ ] Validate Pocket Check.
- [ ] Validate wishes and purchase decisions.
- [ ] Validate weekly story.
- [ ] Validate Baki Khata and repayment flows.

## P3.6 — Backup and release hardening
- [ ] Validate backup and restore.
- [ ] Confirm every new table is backed up or explicitly excluded.
- [ ] Validate CSV export.
- [ ] Verify offline behaviour.
- [ ] Verify Android release permissions.
- [ ] Recheck app startup and Home performance.

PR 2 of the UX audit fixed this phase's surface consistency on 2026-12-17: the Backup & export and AI-on-this-phone cards moved from shadows to flat outlined theme-token surfaces, and the Backup screen was rechecked ([report](./milestones/p3.6-surface-pr2.md)).

### P3 visible outcome

A stable, tested application baseline with existing feature journeys working on the emulator and documented device acceptance still outstanding.

**Exit gate:** Critical ledger, backup, receipt, bill and habit workflows pass their acceptance tests. Existing regressions are resolved before new database migrations are introduced. Receipt accuracy on real receipts is judged in P1 and P4, and speed and memory on the 4 GB reference phone are measured when it arrives; neither holds P3 open (D-195).

**Closed on 2026-12-24 by the owner (D-205).** Unticked boxes above were not confirmed one by one. Open follow-ups: `e2e:quick-add`, `e2e:home` and `e2e:entry` on the OnePlus 8T, where a message closes before the test reaches it (they pass on the emulator), and restoring a backup by hand on a phone.

---

# 8. P4 — Guided Long Invoice Scanner

**Objective:** Deliver a specialised, guided scanning experience for long English supermarket and grocery invoices.

This extends the existing receipt scanner; it does not replace it. The proposed [`adaptive-guided-scanner-v2.md`](./adaptive-guided-scanner-v2.md) belongs to this phase and waits for P1's measurements of the current scanner (D-195). Only its Android research step is approved (D-196).

## P4.1 — Scanner entry experience

- [ ] Preserve Quick Receipt Scan.
- [ ] Add Guided Long Invoice mode.
- [ ] Explain when to use each mode.
- [ ] Provide a short capture instruction before camera activation.
- [ ] Handle camera permissions and unavailable OCR providers.
- [ ] Preserve gallery import.

**Visible outcome:** Users can explicitly choose Quick Receipt or Long Invoice.

## P4.2 — Guided capture experience

- [ ] Create a dedicated long-invoice capture layout.
- [ ] Add top-of-invoice starting guidance.
- [ ] Add movement direction indicator.
- [ ] Display previous-section overlap guide.
- [ ] Display image capture progress.
- [ ] Display estimated invoice coverage.
- [ ] Add pause and resume.
- [ ] Add retake and undo-last-section.
- [ ] Add manual capture fallback.
- [ ] Add flashlight and low-light guidance.
- [ ] Add clear completion action.
- [ ] Preserve resumability where technically safe.

**Visible outcome:** A user can capture a long invoice through a guided camera flow without manually managing every image.

## P4.3 — Capture quality and reconstruction

- [ ] Integrate P1-approved image preprocessing.
- [ ] Improve image quality assessment.
- [ ] Improve text overlap matching.
- [ ] Identify missing sections.
- [ ] Identify duplicated sections.
- [ ] Improve reconstruction diagnostics.
- [ ] Preserve original image references.
- [ ] Separate capture coverage from OCR confidence.

**Visible outcome:** A reconstructed invoice with explicit coverage and extraction status.

## P4.4 — Invoice understanding

- [ ] Extract merchant and invoice date.
- [ ] Extract line descriptions.
- [ ] Extract quantity and unit price.
- [ ] Extract line totals.
- [ ] Extract discount and VAT.
- [ ] Extract subtotal and grand total.
- [ ] Handle unreadable fields as unknown.
- [ ] Run deterministic parser.
- [ ] Use only P1-approved optional fallback assistance.
- [ ] Reconcile line totals and invoice totals.
- [ ] Detect suspicious or repeated rows.

**Visible outcome:** A structured invoice preview with item-level details and financial reconciliation.

## P4.5 — Review and correction interface

Use three clear review sections:

**Summary**
- Merchant.
- Date.
- Total.
- Subtotal.
- Tax and discount.
- Verification status.

**Items**
- Product description.
- Quantity.
- Unit price.
- Line total.
- Category.
- Correction controls.

**Verification**
- Missing or unreadable lines.
- Duplicate candidates.
- Arithmetic differences.
- Uncertain values.
- Capture coverage and OCR confidence.

Tasks:
- [ ] Keep invoice total visible while editing.
- [ ] Highlight uncertain fields.
- [ ] Allow line-level corrections.
- [ ] Allow removal and restoration of detected lines.
- [ ] Allow manual addition of missing lines.
- [ ] Provide clear save and discard actions.
- [ ] Preserve original scanned data for audit and correction.

**Visible outcome:** The user can understand and correct the invoice before saving it.

## P4.6 — Ledger and purchase-memory integration

- [ ] Create expense from verified invoice.
- [ ] Support category splitting using existing functionality.
- [ ] Link receipt to the created transaction.
- [ ] Detect possible duplicate transaction.
- [ ] Preserve undo.
- [ ] Update merchant history.
- [ ] Update confirmed item history.
- [ ] Expose purchased items to Shopping.
- [ ] Record source as Long Invoice Scan.

**Visible outcome:** A confirmed invoice becomes a ledger transaction and a source of reusable purchase history.

## P4.7 — Scanner acceptance

- [ ] Run held-out receipt evaluation.
- [ ] Run synthetic long-invoice tests.
- [ ] Run real long-invoice tests.
- [ ] Test low-light and movement conditions.
- [ ] Test repeated and missing sections.
- [ ] Test the maximum supported number of image sections.
- [ ] Test low-memory devices.
- [ ] Validate Android physical device.
- [ ] Document iOS OCR-provider limitations separately.

**Exit gate:** Meet P1-approved accuracy and performance thresholds. No critical invoice value may be silently fabricated or adjusted.

---

# 9. P5 — Shopping List and Purchase Intelligence

**Objective:** Build a practical shopping companion using confirmed purchase history.

This is separate from the existing 48-hour discretionary wishes feature.

The list MVP (P5.2) needs only the P3 exit and the P5.1 design. Matching and everything built on purchase history (P5.3 to P5.6) also need P4.6 and accepted M3b line categories (D-195).

## P5.1 — Shopping domain design

Built 2026-12-24 with P5.2, not yet run on a phone (D-216 to D-223, [`milestones/p5.2-shopping-list.md`](./milestones/p5.2-shopping-list.md)).

Define entities and relationships for:

- Shopping lists.
- Shopping list items.
- Item identity.
- Item aliases.
- Quantity and unit.
- Optional preferred brand.
- Expected price.
- Priority.
- Purchase status.
- Purchase history.
- Merchant and price observations.

Tasks:
- [x] Inspect existing `item_aliases` and `receipt_items`.
- [x] Reuse compatible existing entities.
- [x] Define canonical item identity.
- [x] Define unit normalisation.
- [x] Define alias matching.
- [x] Define confirmed purchase semantics.
- [x] Define database migration and backup requirements.
- [x] Define undo and deletion behaviour.

Avoid creating duplicate item tables where existing data can be extended safely.

## P5.2 — Shopping list MVP

- [x] Create a dedicated My Shopping screen.
- [x] Add items manually.
- [x] Edit item names and quantities.
- [ ] Select or create categories. (An item gets its category from its kind; it cannot be changed yet.)
- [x] Add optional brand and expected price.
- [x] Mark items as purchased.
- [x] Remove and restore items.
- [x] Clear completed items.
- [ ] Support multiple lists only if justified by actual use cases.

**Visible outcome:** Users can create and maintain a grocery list without needing the assistant.

## P5.3 — Purchase matching

Built 2026-12-24, not yet run on a phone (D-224 to D-227, [`milestones/p5.3-receipt-matching.md`](./milestones/p5.3-receipt-matching.md)). A bought row leaves the list as a whole; a part of its amount cannot stay on it yet.

- [x] Match scanned invoice items to shopping items.
- [x] Suggest likely matches.
- [x] Handle aliases and spelling variations.
- [x] Handle pack-size and unit differences.
- [x] Allow the user to confirm matches.
- [x] Remove purchased quantities from the outstanding list only after confirmation.
- [x] Preserve unmatched products for later review.

**Visible outcome:** After scanning an invoice, users can confirm which shopping-list items they purchased.

## P5.4 — Bazaar Memory

- [x] Build item purchase history.
- [x] Store confirmed merchant and price observations.
- [x] Track quantity and unit.
- [x] Normalise comparable unit prices.
- [x] Track last purchase date.
- [x] Calculate median purchase intervals.
- [ ] Calculate typical purchase quantities.
- [ ] Track merchant preference.
- [x] Provide item purchase history.
- [x] Detect price changes only with sufficient comparable observations.

Reuse the existing repository's requirement of at least three comparable observations before presenting a price trend as meaningful.

Item report built 2026-12-24, not yet run on a phone (D-232 to D-235, [`milestones/p5.4-item-report.md`](./milestones/p5.4-item-report.md)). It compares average prices by shop; it does not learn a preferred shop or a typical amount yet.

**Visible outcome:** Users can open an item and see when they last purchased it, how much they bought and what it cost.

## P5.5 — Grocery recommendations

Built 2026-12-24, not yet run on a phone (D-228 to D-231, [`milestones/p5.5-shopping-suggestions.md`](./milestones/p5.5-shopping-suggestions.md)). Price comparisons are in the item report (P5.4).

Build recommendations from deterministic history.

Examples:

- "You usually buy cooking oil every 25–30 days."
- "Your last confirmed purchase was 28 days ago."
- "You usually buy milk weekly."
- "Your last comparable unit price was higher than the recent median."

Tasks:
- [x] Build purchase interval calculator.
- [x] Build recommendation eligibility rules.
- [x] Add minimum observation requirements.
- [x] Avoid recommendations based on insufficient history.
- [x] Avoid claiming pantry stock or remaining quantities.
- [x] Provide explanations for every suggestion.
- [x] Allow dismissing recommendations.
- [x] Allow adding recommendations to the list.

**Visible outcome:** A Suggestions section with explainable restocking recommendations.

## P5.6 — Shopping budget

Built 2026-12-24, not yet run on a phone (D-236 to D-238, [`milestones/p5.6-shopping-budget.md`](./milestones/p5.6-shopping-budget.md)). Items are not marked optional or essential yet.

- [x] Add optional shopping budget.
- [x] Estimate basket cost from purchase history.
- [x] Distinguish estimated and confirmed prices.
- [x] Show remaining budget.
- [ ] Identify optional items separately from essentials.
- [x] Never recommend removing necessities solely to meet a target.

**Visible outcome:** Users can plan an estimated grocery basket and understand its expected financial impact.

---

# 10. P6 — Savings Journey and Intelligent Savings Coach

**Objective:** Make savings progress visible, achievable and motivating.

Reuse existing salary allocation, pots, targets, daily money number, bills and weekly story functionality.

## P6.1 — Savings goal foundation

- [ ] Review existing pots and target fields.
- [ ] Define goal lifecycle.
- [ ] Define target amount.
- [ ] Define target date.
- [ ] Define contributions and withdrawals.
- [ ] Define completed, paused and archived states.
- [ ] Define multiple-goal allocation.
- [ ] Preserve historical contribution records.
- [ ] Add migration and backup support if required.

Example goals:

- Emergency fund.
- New phone or laptop.
- Family vacation.
- Education.
- Home improvement.
- Eid expenses.
- General savings.

**Visible outcome:** Users can create a savings goal and record progress.

## P6.2 — Savings progress UI

- [ ] Create a Savings Goals screen under Plan.
- [ ] Show target and accumulated contributions.
- [ ] Show percentage completion.
- [ ] Show next milestone.
- [ ] Show target date.
- [ ] Show required contribution estimate.
- [ ] Show contribution history.
- [ ] Support pausing or changing goals.
- [ ] Provide a clear contribution action.

Milestones: 25%, 50%, 75% and 100%.

**Visible outcome:** A user can see how close they are to each goal.

## P6.3 — Savings contribution flow

- [ ] Record manual contributions.
- [ ] Link contributions to financial records where appropriate.
- [ ] Support salary-day allocation proposals.
- [ ] Confirm contributions before saving.
- [ ] Support undo.
- [ ] Prevent double-counting a contribution as both an expense and an asset transfer.
- [ ] Clearly distinguish planned, proposed and confirmed contributions.

**Visible outcome:** Contributions update goal progress without distorting expense totals.

## P6.4 — Intelligent Savings Coach

Use:
- Income history.
- Essential expenses.
- Upcoming bills.
- Existing commitments.
- Historical spending.
- Current savings goals.
- Actual confirmed contributions.

Tasks:
- [ ] Build disposable-cash estimation rules.
- [ ] Protect upcoming bill commitments.
- [ ] Protect essential spending.
- [ ] Estimate achievable contribution ranges.
- [ ] Explain recommendation inputs.
- [ ] Distinguish estimates from actual available cash.
- [ ] Allow users to reject or modify proposals.
- [ ] Never pressure users to save when essential obligations are at risk.

**Visible outcome:** A user receives a transparent, adjustable savings suggestion.

## P6.5 — Motivation and challenges

- [ ] Add optional weekly savings challenges.
- [ ] Add optional no-spend challenges.
- [ ] Add progress streaks based on positive behaviour.
- [ ] Add milestone recognition.
- [ ] Add a monthly savings story.
- [ ] Explain spending improvements without shame.
- [ ] Allow challenges to be paused.
- [ ] Avoid punitive notifications and loss framing.

**Visible outcome:** Savings feels like achievable progress rather than an obligation.

## P6.6 — Spending opportunity insights

- [ ] Identify repeated discretionary purchases.
- [ ] Show cumulative spending.
- [ ] Offer optional savings alternatives.
- [ ] Compare a purchase with goal progress.
- [ ] Let users decide whether to redirect the amount.
- [ ] Avoid classifying essential expenses as waste.

Example:

"You spent ৳1,200 on this category more than your recent average. If you chose to save ৳500 of that difference, your emergency fund would move closer to its target."

The example must be based on actual user data before appearing in the application.

**Visible outcome:** The user can see practical opportunities to improve savings without being judged.

---

# 11. P7 — On-device Voice Agent

**Objective:** Build a useful conversational assistant across finance, invoices, shopping and savings.

This phase depends on P2 research decisions.

## P7.1 — Voice interface

- [ ] Replace the placeholder Voice route.
- [ ] Implement push-to-talk.
- [ ] Show microphone permission state.
- [ ] Show listening state.
- [ ] Show transcription state.
- [ ] Show understanding state.
- [ ] Show response state.
- [ ] Display transcript.
- [ ] Allow correction before execution.
- [ ] Add cancel and retry.
- [ ] Provide typed input fallback.

**Visible outcome:** Users can speak a request and see what the app understood.

## P7.2 — Offline speech recognition

- [ ] Integrate the P2-approved speech provider.
- [ ] Implement audio capture.
- [ ] Implement voice activity detection if supported.
- [ ] Handle silence and interruptions.
- [ ] Handle recognition failures.
- [ ] Handle model loading and unloading.
- [ ] Measure latency and memory.
- [ ] Test supported languages separately.
- [ ] Validate on physical devices.

**Visible outcome:** Voice requests are transcribed offline on supported devices.

## P7.3 — Intent and entity understanding

Initial intents:

- Add expense.
- Add income.
- Ask spending question.
- Find purchase history.
- Add shopping-list item.
- Mark shopping item purchased.
- Check upcoming bill.
- Query savings progress.
- Propose savings contribution.
- Open receipt scanner.

Tasks:
- [ ] Define intent schemas.
- [ ] Define required entities.
- [ ] Define missing-information handling.
- [ ] Implement deterministic intent patterns.
- [ ] Integrate optional approved model assistance.
- [ ] Validate structured output.
- [ ] Test ambiguity and correction.
- [ ] Add conversational context within bounded limits.

**Visible outcome:** Spoken requests become validated structured actions.

## P7.4 — Tool integration

Expose only approved application tools.

- [ ] Read transaction summary.
- [ ] Search transactions.
- [ ] Query bills.
- [ ] Query purchase history.
- [ ] Read shopping list.
- [ ] Prepare shopping-list changes.
- [ ] Read savings goals.
- [ ] Prepare contribution proposals.
- [ ] Prepare transaction drafts.
- [ ] Navigate to relevant screens.

**Visible outcome:** The assistant can answer questions and prepare actions using real application data.

## P7.5 — Confirmation and execution

- [ ] Display action preview.
- [ ] Show parsed values.
- [ ] Show the source of important information.
- [ ] Ask for confirmation before writes.
- [ ] Validate with application services.
- [ ] Save atomically.
- [ ] Provide undo where applicable.
- [ ] Report success or failure truthfully.

**Visible outcome:** A user can complete common finance and shopping tasks through voice without losing control of their data.

## P7.6 — Local spoken responses

Only if approved by P2 research:

- [ ] Evaluate offline TTS.
- [ ] Implement short spoken confirmations.
- [ ] Provide text-first fallback.
- [ ] Allow muting speech.
- [ ] Avoid reading sensitive financial information aloud unexpectedly.

**Visible outcome:** The assistant can provide optional spoken responses while preserving a complete visual transcript.

---

# 12. P8 — Unified UX, integration and release hardening

**Objective:** Make all the capabilities feel like one coherent product.

## P8.1 — Home dashboard refinement

- [x] Preserve balance-first information hierarchy.
- [ ] Separate ledger balance from available cash.
- [x] Simplify opening balance presentation.
- [x] Make empty states compact and useful.
- [x] Introduce one contextual recommendation slot.
- [ ] Add compact savings progress.
- [ ] Provide Quick Add, Scan and Voice entry points.
- [x] Avoid duplicate financial summaries.

PR 3a of the UX audit (2026-12-17) applied UX-01a to Home: a quiet header, the hide-amounts eye on the money card, the range switch above the tiles, the explanation behind an info icon, no repeated spent-today pill, and three one-word quick actions (Voice waits in the Capture sheet until it ships). Reports now shows the period's figures before Ask Your Money ([report](./milestones/p8.1-home-3a.md)). PR 3b polished entry rows, weekday chips, the AI note and the Learned empty state ([report](./milestones/p8.1-polish-3b.md)). PR 3c added the one contextual next action, picked by `pickContextualAction` (receipt > bill > salary split > Pocket Check > savings > shopping) ([report](./milestones/p8.1-next-action-3c.md)). Empty states were made compact and actionable on 2026-12-20: smaller shared `StateView`, a quick-add button on the empty Transactions list, and one-line explanations for Limits and the working list ([report](./milestones/p8.1-empty-states.md)). Still open here: ledger balance versus available cash (needs a cash model), and the savings snapshot (the slot's `savings` input is ready, but no savings goals exist until P6).

## P8.2 — Plan hub

Organise Plan around:

1. Savings Goals.
2. Salary Allocation.
3. Shopping Plan.
4. Financial Commitments.

- [x] Reorganise existing Plan navigation.
- [x] Reuse existing pot and bill components where possible.
- [ ] Add Shopping List entry.
- [ ] Add Savings Goals entry.
- [x] Preserve Baki Khata and existing habit features.
- [x] Avoid excessive dashboard cards.

The Plan hub was regrouped on 2026-12-20 (report: [`milestones/p8.2-plan-hub.md`](./milestones/p8.2-plan-hub.md)) into four labelled sections on one screen: **Savings goals** (pots with planned against actual, the zakat helper for a giving pot), **Salary allocation** (the split this income came from, re-plan when the income changed, the Pocket Check day), **Shopping plan** (the 48-hour list) and **Commitments** (Baki Khata, money lent, the "Still using it?" subscription check, the family pot suggestion). The remaining tools (Occasions, My rule, Your week, How am I doing) stay in "More ways to plan". Still open: a real shopping list (P5) and savings goals beyond pots (P6).

## P8.3 — Universal capture hub

- [x] Add Quick Expense.
- [x] Add Income.
- [x] Add Quick Receipt Scan.
- [ ] Add Guided Long Invoice.
- [ ] Add Voice Assistant.
- [x] Add Paid Bill.
- [ ] Add Shopping List.
- [ ] Preserve appropriate contextual navigation.

PR 4 of the UX audit (2026-12-18) grouped the Capture sheet into Record (Expense, Income, Full form), Capture (Scan receipt, Long invoice), Assist (Voice) and Manage (Paid bill, Pocket check, Baki), and removed the duplicate Add FAB from Transactions ([report](./milestones/p8.3-capture-4.md)). Ticked boxes are the tiles that record data today. Still open: Guided Long Invoice (its tile opens the existing guided receipt camera, not the P4 layout), Voice (placeholder screen, waits for M2), and Shopping List (no feature yet).

## P8.4 — Cross-feature integration

Implement these end-to-end journeys:

**Journey A — Invoice to shopping memory**
1. Scan invoice.
2. Verify merchant and items.
3. Reconcile totals.
4. Save expense.
5. Update confirmed purchase history.
6. Match shopping-list items.
7. Show price-history updates.

**Journey B — Shopping to savings**
1. Open shopping suggestions.
2. Build a grocery basket.
3. View estimated cost.
4. Compare with optional shopping budget.
5. Protect essential items.
6. Show optional savings opportunities.

**Journey C — Salary to savings**
1. Record income.
2. Check upcoming bills.
3. Prepare salary allocation.
4. Propose savings contributions.
5. Confirm the allocation.
6. Update goal progress.

**Journey D — Voice to verified action**
1. Speak a request.
2. Transcribe.
3. Understand intent.
4. Retrieve approved application data.
5. Prepare a draft.
6. Confirm.
7. Execute and provide undo.

**Journey E — Weekly financial progress**
1. Aggregate verified spending.
2. Compare against prior periods.
3. Review bills and goals.
4. Summarise savings progress.
5. Suggest one achievable next action.

## P8.5 — Accessibility and localization

- [x] Verify English and Bangla layouts.
- [x] Verify Bangla number and currency formatting.
- [x] Verify screen-reader labels.
- [ ] Verify keyboard navigation and input focus.
- [x] Verify touch-target sizes.
- [x] Verify dark and light themes.
- [x] Verify smaller screens.
- [x] Verify reduced-motion preferences.
- [ ] Verify camera and microphone permission explanations.

PR 5 of the UX audit (2026-12-19) fixed the clipped Bangla quick action and bill subtitle (UX-016, UX-028) and replaced the entry date text field with a localized date button and native picker (UX-029). Checked on the OnePlus 8T in English, Bangla, Bangla at 135% and in dark and light themes ([report](./milestones/p8.5-accessibility-5.md)). Emulator pass of 2026-12-21 ([report](./milestones/p8.5-accessibility-remaining.md)): labels (no unlabeled control), touch targets (Paper patch, pill tab bar fix), 360×640 dp screens and reduced motion checked. Still open: keyboard navigation and input focus (TAB order seen on the entry screen only; no Shift-TAB, Enter or focus-return checks), and the camera and microphone permission texts (camera rationale verified; microphone waits for voice, M2). TalkBack speech was not heard on the emulator (no audio). Owner-review follow-up 2026-12-22 ([report](./milestones/p8.5-nav-list-polish.md)): fixed the again-cut "Transactions" label (UX-004) and aligned the transaction row padding, hand-icon source with a category badge and the entry-type arrow on Home, Reports, Working and Ask.

Release acceptance ([report](./milestones/p8.7-release-acceptance.md)): the boxes below not ticked need the owner's phone: all Maestro flows, supported physical devices.

## P8.6 — Performance and reliability

- [x] Measure Home render performance.
- [x] Measure transaction-list performance.
- [ ] Measure receipt capture and OCR.
- [x] Measure model load and unload.
- [ ] Measure speech recognition latency.
- [ ] Test memory pressure.
- [x] Test app background/foreground transitions.
- [x] Test interrupted scans and workflows.
- [x] Test database migration from existing user data.
- [x] Test encrypted backup and restore.
- [x] Verify offline operation.
- [x] Verify no sensitive prompt or transcript logging.

Measured 2026-12-21 on the Android 16 x86_64 emulator with a release build and a seeded ledger, plus the off-device timing run and the existing suites: cold start median 1,344 ms, resume 159 ms, Home p95 4.0 ms over 20,000 rows in Node SQLite, PSS 207.7 MB on Home and 195.8 MB in background, encrypted backup/restore 16 tests, migrations from v1 with data, offline guard and release APK with no `INTERNET`, and a new guard test that keeps console output to the DEV-only database diagnostic and the llama.rn prompt-log patch ([report](./milestones/p8.6-performance-reliability.md)). Still open: receipt capture and OCR timing (needs a phone and real receipts), speech latency (no speech engine yet), and memory pressure (needs the 4 GB reference phone). Emulator frame times are recorded but the phone measurements stay in P8.7.

## P8.7 — Release acceptance

- [ ] Run all critical Maestro flows.
- [x] Run unit and integration suites.
- [x] Validate Android release build.
- [ ] Validate supported physical Android devices.
- [x] Record iOS feature parity and limitations.
- [x] Validate backup/restore.
- [x] Complete security and privacy review.
- [x] Prepare release notes.
- [x] Prepare migration and rollback instructions.
- [x] Prepare beta feedback process.

### P8 visible outcome

A connected, offline-first PocketLedger release with guided scanning, purchase intelligence, savings goals and on-device assistance.

---

# 13. Database and architecture guidelines

Before adding tables, inspect existing models and migrations. Reuse the current architecture.

## Expected domain additions

| Domain | Likely entities or extensions |
|---|---|
| Shopping | Shopping lists, shopping items, item state |
| Purchase intelligence | Purchase observations, normalized item/unit identity |
| Savings | Goals, contributions, goal state |
| AI assistance | Existing helper and workflow extensions |
| Voice | Speech session state, transient transcript handling |
| Receipt intelligence | Extend existing receipt records and evaluation metadata where appropriate |

These are domain concepts, not a mandate to create one table per concept. Existing `pots`, `receipt_items`, `item_aliases`, `transactions`, `workflow_runs` and related structures must be evaluated first.

## Data integrity rules

- Money remains integer minor units.
- Dates use existing local-date rules.
- Every new persistent table is included in encrypted backup or explicitly documented as excluded.
- Every relevant table participates in ledger versioning where required.
- Migrations must be reversible where practical and tested against existing backups.
- Financial totals are derived from confirmed ledger records.
- Proposed AI actions do not affect totals.
- Contributions and transfers must not be double-counted as expenses.
- Shopping purchases become financial entries only through the confirmed transaction flow.

---

# 14. AI and agent implementation rules

The assistant is an application capability, not an unrestricted autonomous agent.

Recommended flow:

1. Receive user input.
2. Resolve intent.
3. Validate required entities.
4. Call approved read-only tools.
5. Prepare a typed action proposal.
6. Display a confirmation interface.
7. Execute through an application service.
8. Persist audit/workflow state as appropriate.
9. Provide feedback and undo.

The application remains responsible for workflow order, financial calculations and database writes.

No model-generated SQL. No model-controlled migration. No arbitrary tool selection. No silent financial writes.

---

# 15. Testing strategy

Every phase must include tests at four levels.

| Test level | Purpose |
|---|---|
| Unit | Parsing, calculations, matching and business rules |
| Integration | Database services, migrations and transactions |
| UI automation | Complete user journeys through Maestro |
| Physical device | Camera, OCR, microphone, memory and performance |

## Essential acceptance scenarios

### Receipt
- Long invoice with multiple overlapping images.
- Low-light invoice.
- Repeated item descriptions.
- Missing image section.
- Incorrect OCR amount.
- Incorrect printed total.
- User correction before save.
- Duplicate transaction.
- Interrupted scanning.

### Shopping
- Add item manually.
- Add item through voice.
- Match invoice purchase.
- Confirm unmatched item.
- Unit conversion and pack-size differences.
- Insufficient purchase history.
- Price comparison with non-comparable units.

### Savings
- Create a goal.
- Record a contribution.
- Change target.
- Pause a goal.
- Complete a goal.
- Insufficient disposable funds.
- Upcoming bill conflicts with suggested savings.
- Undo a contribution.

### Voice
- Recognise expense entry.
- Recognise a financial question.
- Resolve missing information.
- Correct transcription.
- Reject a proposal.
- Confirm a write.
- Recover from speech/model failure.
- Operate without an installed LLM.

---

# 16. Definition of done for every phase

A phase is complete only when all of the following are delivered:

1. Working implementation or approved research result.
2. Unit and integration tests.
3. UI automation for affected journeys.
4. English and Bangla screen review where applicable.
5. Dark and light theme review.
6. Database migration and backup review where applicable.
7. Offline and model-free fallback verification.
8. Performance measurements where relevant.
9. Updated architecture and implementation documentation.
10. Milestone report under `docs/milestones/`.
11. Visible emulator or device demonstration.
12. Explicit acceptance decision.

A merged pull request is not equivalent to a completed milestone.

---

# 17. Recommended execution strategy

Do not hand the coding agent the entire roadmap as one implementation request.

Use the following execution sequence:

| Work package | Recommended delivery |
|---|---|
| P0 | One baseline and decision report |
| P1 | One receipt research report and benchmark suite |
| P2 | One AI research report and prototype |
| P3 | Several focused acceptance PRs |
| P4 | Scanner entry, capture, reconstruction, review and integration PRs |
| P5 | Shopping domain, list, matching and recommendations PRs |
| P6 | Goal foundation, contribution flow, coach and motivation PRs |
| P7 | Voice foundation, speech, intent, tools and confirmation PRs |
| P8 | UX integration and release PRs |

For each implementation work package, the coding agent should receive:

- The relevant feature scope.
- Existing files and architecture references.
- Explicit non-goals.
- Database and API contracts.
- UI acceptance criteria.
- Required tests.
- Visible demonstration requirements.
- The next dependency.

Avoid parallel implementation of multiple packages that modify the same database schema, navigation or shared UI components. Parallelize independent research, tests and documentation instead.

---

# 18. Final milestone map

| Milestone | Deliverable | User-visible result |
|---|---|---|
| M0 | Baseline accepted | Reliable current application |
| M1 | Receipt research accepted | Measured scanner architecture |
| M2 | AI research accepted | Approved on-device AI strategy |
| M3 | Existing features accepted | Stable ledger and habit foundation |
| M4 | Guided Long Invoice | Reliable long invoice capture and review |
| M5 | Shopping Intelligence | Personal grocery list and restock suggestions |
| M6 | Savings Journey | Goals, contributions and savings progress |
| M7 | Voice Agent | Offline conversational finance assistant |
| M8 | Unified product release | Connected financial companion |

## Product success indicators

Measure outcomes rather than counting features:

- Percentage of invoices saved without manual correction.
- Item-row and financial-total extraction accuracy.
- Duplicate and missing invoice-line detection.
- Time required to record a purchase.
- Percentage of shopping suggestions accepted.
- Purchase matching accuracy.
- Percentage of savings goals receiving confirmed contributions.
- Voice intent accuracy and action-confirmation rate.
- Assistant fallback rate.
- App crash-free sessions.
- Offline task completion rate.
- User retention and repeat use of financial workflows.

Do not optimize for the number of AI calls or recommendations. Optimize for fewer corrections, less effort and better financial decisions.

---

# 19. Immediate next actions

The first development cycle should be limited to:

1. ~~Complete P0 baseline and navigation audit.~~ Done 2026-12-15.
2. Start P1 receipt dataset collection and evaluation.
3. Start P2 AI/voice capability and hardware research.
4. Close existing P3 acceptance gaps that do not depend on the research.
5. Approve P1 and P2 architecture decisions before beginning the corresponding new implementations.

**Recommended first coding-agent assignment:** P0 repository verification and UX/navigation audit, with no feature changes. Its output becomes the implementation baseline for the rest of the roadmap.
