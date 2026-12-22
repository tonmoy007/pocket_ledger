# PocketLedger — UX Audit & Improvement Specification

**Baseline:** P0 Product Evolution Baseline (15 December 2026)  
**Scope:** Existing screens, navigation, task flows and future feature integration  
**Design system:** Existing React Native Paper / Material Design 3 implementation

## 1. Objectives

Improve usability without compromising existing product architecture:

1. Reduce cognitive load on frequently used screens.
2. Make the primary task on every screen immediately apparent.
3. Improve navigation consistency and feature discoverability.
4. Reduce unnecessary input and repeated user effort.
5. Make financial information easier to understand.
6. Introduce progressive disclosure for complex workflows.
7. Improve feedback, confidence and error recovery.
8. Establish consistent UX requirements for upcoming features.
9. Preserve offline-first behaviour and accessibility.

## 2. UX principles and implementation rules

| Principle | Application rule |
|---|---|
| Hick's Law | Limit competing primary actions; group secondary actions |
| Fitts's Law | Make frequently used actions easy to reach and tap |
| Jakob's Law | Preserve familiar mobile navigation and form conventions |
| Tesler's Law | Let the application handle complexity whenever possible |
| Progressive Disclosure | Show essential information first; expose advanced information on demand |
| Law of Proximity | Group related information and controls |
| Law of Similarity | Use consistent visual treatment for equivalent actions |
| Peak-End Rule | Make completion, confirmation and recovery experiences reassuring |
| Goal-Gradient Effect | Show meaningful progress towards user-defined goals |
| Occam's Razor | Remove redundant controls and information |
| Cognitive Load | Avoid displaying unrelated decision contexts simultaneously |

These are heuristics, not universal laws. Validate them through actual task testing.

## 3. Severity and priority

### Severity
- **S0 — Critical:** Data loss, incorrect financial information, inaccessible critical workflow or serious privacy issue.
- **S1 — High:** Core task is blocked, misleading or materially difficult.
- **S2 — Medium:** Significant friction, inconsistency or cognitive burden.
- **S3 — Low:** Visual polish or minor interaction improvement.

### Delivery priority
- **P0:** Required for core application acceptance.
- **P1:** Important usability improvement.
- **P2:** Enhancement or future-feature preparation.

Preserve existing P0 baseline defect IDs; do not replace them with unrelated identifiers. Two baseline rows share one defect: D3 and N1 are the Plan navigation issue, and D6 and N2 are the cut "Transactions" label. The backlog uses N1 and N2 as canonical; D3 and D6 are aliases, not separate defects.

Baseline categories map to severity as: Defect → S1 or S2, UX → S2, Polish → S3 unless evidence raises an item. Priority is separate from the roadmap phase.

---

## 4. Screen-by-screen audit

### UX-01 — Home and Balance

**Existing baseline:** D1, D2, U1, U2, U3, U4, P1, P2 and P3.

**Observed problems**
- Balance hero contains repeated financial information.
- Date and income-share details compete with the primary balance.
- Spent-today information repeats the spent tile.
- Period selection changes supporting figures but not the main balance.
- Salary-arrival card uses a colour associated with negative financial states.
- Empty and sparse-ledger states occupy too much visual space.
- Unavailable Voice functionality occupies prominent space.

**Target hierarchy**
1. Header: greeting/date, privacy toggle, settings.
2. Financial position: one primary balance and a clear explanation of what it represents.
3. Period summary: Today / This week / This month, with consistent period-specific figures.
4. One contextual next action: upcoming bill, salary allocation, Pocket Check, incomplete receipt, savings contribution or shopping recommendation.
5. Compact active savings-goal progress.
6. Three to five recent transactions and See all.

**Tasks**
- [ ] Fix D1 currency typography and colour inheritance.
- [ ] Fix D2 status-bar safe-area handling.
- [ ] Resolve U3 semantic card colour.
- [ ] Fix P1 currency display consistency.
- [x] Implement consistent period-based financial summary (UX-01a: the range switch sits above the figures it changes).
- [x] Remove redundant spent-today presentation.
- [x] Introduce compact contextual action selection (UX-021: `pickContextualAction` in `src/domain/dashboard/next-action.ts`; Home shows one of resume scan, due bill, salary split or habit card).
- [ ] Introduce compact savings snapshot when savings goals are implemented (UX-022: no savings goals yet, P6).
- [ ] Keep detailed analytics in Reports.
- [ ] Test empty, sparse and populated ledgers.

**Acceptance**
- One dominant financial figure per selected period.
- No duplicated spending values.
- No content beneath the status bar.
- Ledger balance and available cash are not presented as equivalent unless they are.
- Only one primary recommendation is visible at a time.
- All amounts use consistent currency formatting.

**Priority:** S1, then P1 refinements.

#### UX-01a — Home top section: less text, icon-led (owner, 2026-12-17)

Applies UX-009, UX-010 and UX-011 to the header, money card and quick actions. Goal: at most 12 visible words in the money card on an empty English ledger, one focal figure, one next step.

```
Wed, 17 Dec
Good afternoon                                (gear)

┌─ money card (tide) ─────────────────────────────┐
│ Net (i)                                    (eye)│
│ ⁺৳44,970.⁰⁰                                     │
│ (wallet+ Set opening balance)  (until it is set)│
│ [ Today | Week | Month ]                        │
│ ┌───────────┐ ┌───────────┐ ┌───────────┐       │
│ │↘ Spent    │ │↗ Received │ │▣ Left     │       │
│ │−৳0.00     │ │+৳0.00     │ │৳0.00      │       │
│ └───────────┘ └───────────┘ └───────────┘       │
│ ▬▬▬▬▬▬▬▬▬░░░░░░░  10% spent    (income > 0 only)│
└─────────────────────────────────────────────────┘
   (+) Add        (scan) Scan       (calendar) Bills
```

| Element | Rule | Icon (MaterialCommunityIcons) |
|---|---|---|
| Header date | Short weekday and date, e.g. `Wed, 17 Dec`; small, muted | — |
| Settings | Plain icon button, `onSurfaceVariant`, no outlined container; stays on Home (the only entry to Settings); keeps `home-open-settings` | `cog-outline` |
| Hide amounts | Moves from the header into the money card's top row, beside the label it hides; keeps `home-toggle-amounts`; not saved (as before) | `eye-outline` / `eye-off-outline` |
| Card label | `Net` until an opening balance is set, then `Balance` (SRS §6.1). An info icon opens a sheet with the explanation and the opening-balance action; the two-line explanation is no longer on the card | `information-outline` |
| Focal figure | The only display-size number. Sign and `৳` small (about 55%), muted and aligned on the baseline with the digits (owner, 2026-12-22); whole taka bold; paisa (`.00`) smaller and muted. Read aloud as one string | — |
| Range switch | Inside the card, directly above the tiles, so it visibly scopes only them: `Today` / `Week` / `Month` (bn: আজ / সপ্তাহ / মাস) | — |
| Date row, "No income in this period yet" | Removed (the date is in the header) | — |
| Tiles | Icon and short label, then the amount. No per-tile bar and no caption. The spoken label keeps the range ("Spent today, ৳0.00") | `arrow-bottom-right`, `arrow-top-right`, `wallet-outline` |
| Share bar | One bar under the tiles with `{n}% spent`, only when the range has income | — |
| "Spent today" pill | Removed: it repeated the Spent tile | — |
| Opening-balance chip | Directly under the figure it turns from Net into Balance. A ghost chip: transparent, thin `onSurface` outline at 35%, 32 dp tall, so it never outshines the figure. Hidden once a balance is set (then changed from the info sheet) | `wallet-plus-outline` |
| Quick actions | Three tiles, icon plus one word, no subtitles | `plus`, `line-scan`, `calendar-clock` |
| Voice tile | Removed from Home until voice ships; still reachable from the Capture sheet | — |

**States**
- Empty ledger: tiles show muted zero amounts, no captions, no bar; the only next step is the opening-balance chip.
- With entries: spent in the expense colour with `−`, received in the income colour with `+`, left neutral; bar once the range has income.
- Balance set: label `Balance`, chip gone, info icon stays.
- Amounts hidden: every amount `৳ ••••`; icons and labels stay.

**Rules**
- Colour is never the only signal: each tile keeps its icon, label and sign. Amounts use `MoneyText` (tabular).
- Every icon-only control has a 48 dp target and a localized `accessibilityLabel`; each tile is one accessible element.
- No domain or database change; the figures and their rules stay the same.

**Acceptance**
1. Empty English ledger: at most 12 visible words in the money card.
2. 1080×2400 at 100% font: header, money card and quick actions fit without scrolling, in both languages.
3. No figure or message repeats on screen.
4. The range switch changes only the figures below it.
5. Bangla at 130%: no tile or quick-action label is cut.

### UX-02 — Bottom Navigation and Capture Hub

**Existing baseline:** N1, N2 and U5.

**Target navigation**
- Home
- Transactions
- Reports
- Plan
- Central Capture (+)

Voice and Scan remain accessible through Capture.

**Capture groups**
- Record: Expense, Income.
- Capture: Quick receipt scan, Guided long invoice.
- Assist: Voice assistant.
- Manage: Paid bill, Pocket Check, Baki Khata.

**Tasks**
- [ ] Fix Plan selected-state and navigation behaviour.
- [ ] Resolve English Transactions label truncation.
- [ ] Maintain consistent bottom navigation visibility.
- [x] Remove redundant Add FAB from Transactions if it duplicates global Capture.
- [x] Remove unavailable Voice actions from prominent locations until implemented.
- [x] Group Capture actions by task.
- [ ] Maintain accessible labels and test IDs.
- [ ] Verify back navigation and Android system back behaviour.

**Acceptance**
- All four destinations have consistent selected states.
- Plan does not unexpectedly disappear from navigation.
- Central Capture remains visually distinct.
- No duplicate primary Add actions.
- No clipped labels in English or Bangla.
- Capture can be dismissed without losing current screen context.

**Priority:** S1.

### UX-03 — Manual Expense and Income Entry

**Existing baseline:** U6, P5.

**Target interaction**
1. Expense / Income selector.
2. Large amount input.
3. Frequently used categories.
4. Date.
5. Merchant / Paid to.
6. Optional notes and additional details.
7. Persistent Save action.

Optional actions such as Paste a Message, lending and wishes should not compete with the amount field.

**Tasks**
- [ ] Move amount input to the first interaction position.
- [ ] Preserve numeric keypad behaviour.
- [ ] Make Expense / Income immediately visible.
- [ ] Make category selection clear.
- [ ] Reuse recent merchant and category history.
- [ ] Keep advanced fields behind More details.
- [ ] Keep Save visible without hiding required inputs.
- [x] Support date picker and localized date display.
- [ ] Preserve draft values when opening secondary details.
- [ ] Preserve validation and undo behaviour.

**Acceptance**
- User can start entering an amount immediately.
- No required field is hidden below optional actions.
- Amount formatting is consistent.
- Suggestions never silently change a saved transaction.
- Save is disabled until required information is valid.
- Existing transaction semantics remain unchanged.

**Priority:** S1.

### UX-04 — Transactions and Filters

**Target hierarchy**
1. Search.
2. Expense / Income selector.
3. Period filter.
4. Source and category filters.
5. Compact period summary.
6. Grouped transaction list.
7. One global Capture entry point.

**Tasks**
- [ ] Remove competing Add actions.
- [ ] Improve active-filter visibility.
- [ ] Show active filters in a compact summary.
- [ ] Provide one-tap Clear filters.
- [ ] Preserve filter state when opening and returning from transaction details.
- [ ] Ensure FAB does not cover the final list item.
- [ ] Review list density and row height.
- [ ] Keep transaction source information understandable.
- [ ] Provide meaningful no-results and empty-ledger states.

**Acceptance**
- Filters are understandable and reversible.
- List content is not hidden by floating controls.
- Search and filtering work together.
- Returning from transaction details preserves expected list context.

**Priority:** P1.

### UX-05 — Transaction Detail

**Target hierarchy**
1. Amount and transaction type.
2. Category and merchant.
3. Date.
4. Source.
5. Linked receipt information.
6. Notes and optional metadata.
7. Edit and Delete actions.

**Tasks**
- [ ] Make receipt availability obvious.
- [ ] Make linked receipts accessible without overwhelming the screen.
- [ ] Distinguish manually entered, scanned and voice-created entries.
- [ ] Provide clear delete confirmation.
- [ ] Keep undo feedback visible.
- [ ] Preserve source and receipt associations during editing.

**Acceptance**
- User can identify how a transaction was recorded.
- Linked receipts can be opened and managed.
- Editing does not accidentally unlink receipts.
- Delete and undo preserve data integrity.

**Priority:** P1.

### UX-06 — Reports

**Existing baseline:** U7.

**Target hierarchy**
1. Period selector.
2. Financial summary.
3. Spending and income comparison.
4. Category breakdown.
5. Day-by-day or month-by-month trends.
6. Ask Your Money.
7. Export and secondary actions.

**Tasks**
- [ ] Move Ask Your Money below the main financial summary.
- [ ] Keep reporting period selection consistent.
- [ ] Improve insight descriptions.
- [ ] Explain unusual spending with actual comparison values.
- [ ] Provide clear chart labels and empty states.
- [ ] Keep chart-to-filter navigation.
- [ ] Distinguish estimated from confirmed figures.

**Acceptance**
- Selected period and all displayed figures agree.
- User can understand the summary without interpreting charts.
- Every insight is traceable to confirmed ledger data.
- Chart interactions lead to the expected filtered list.

**Priority:** P1.

### UX-07 — Bills and Recurring Payments

**Target hierarchy**
1. Upcoming and due payments.
2. Next income.
3. Tracked bills.
4. Payment history.
5. Add bill.

**Tasks**
- [ ] Make overdue, due and upcoming states visually distinct.
- [ ] Keep Paid and Paid with a different amount clearly separated.
- [ ] Explain what happens when a bill is marked paid.
- [ ] Preserve a recovery path for incorrect payment confirmation.
- [ ] Keep one important bill reminder on Home.
- [ ] Avoid redundant reminders across sections.

**Acceptance**
- Every bill has a clear status and next action.
- Marking a bill paid produces the correct ledger effect.
- Incorrect payment can be corrected.
- Recurring schedules remain understandable.

**Priority:** P1.

### UX-08 — Plan and Money Habits

**Target groups**

**Financial commitments:** Bills, Baki Khata, Pocket Check.  
**Money planning:** Salary allocation, Pots, Income cycle, Occasions.  
**Personal financial habits:** My Rule, Worth it?, Weekly story, How am I doing.  
**Future:** Shopping Plan, Savings Goals.

**Tasks**
- [ ] Group related features.
- [ ] Avoid adding more permanent navigation destinations.
- [ ] Preserve existing feature names and language.
- [ ] Keep one recommended next action.
- [ ] Use progressive disclosure for detailed settings.
- [ ] Preserve positive, non-judgmental copy.

**Acceptance**
- Users can distinguish planning from transaction history.
- Related functions are grouped.
- No existing feature becomes inaccessible.
- Plan remains usable without AI.

**Priority:** P1.

### UX-09 — Receipt Scanner and Invoice Review

**Current foundation**
- Live camera capture.
- Device-stability checks.
- Multi-photo capture.
- Overlap reconstruction.
- Receipt parsing.
- Arithmetic reconciliation.
- User review.

Do not rebuild these capabilities.

**Target review hierarchy**

**Summary:** Merchant, date, total, tax, discount, reconciliation status.  
**Items:** Description, quantity, unit price, line total, category.  
**Verification:** Uncertain OCR fields, duplicate candidates, missing sections, arithmetic discrepancies, capture and extraction status.

**Tasks**
- [ ] Introduce separate Guided Long Invoice entry mode.
- [ ] Keep Quick Receipt Scan intact.
- [ ] Provide clear camera positioning guidance.
- [ ] Show coverage independently of OCR confidence.
- [ ] Make uncertain values visually identifiable.
- [ ] Avoid exposing raw OCR diagnostics by default.
- [ ] Make corrections possible at line level.
- [ ] Keep invoice total visible during review.
- [ ] Explain unresolved discrepancies.
- [ ] Preserve original receipt images.
- [ ] Require confirmation before ledger creation.

**Acceptance**
- User understands whether the invoice was fully captured.
- Capture coverage and extraction accuracy are not conflated.
- Uncertain financial fields are never silently accepted as verified.
- Corrections are reversible where practical.
- Saving a verified invoice does not duplicate a transaction.

**Priority:** P1, after receipt research.

### UX-10 — Shopping List

**Target layout**

**My List:** Item, quantity, unit, optional brand, optional expected price, purchased state.  
**Suggestions:** Recommended items, last purchase, typical interval, evidence-based explanation.

**Tasks**
- [ ] Keep the main shopping list simple.
- [ ] Use large checkboxes and touch targets.
- [ ] Support fast item entry.
- [ ] Provide voice input when available.
- [ ] Make item matching and purchase confirmation explicit.
- [ ] Separate confirmed price from estimated price.
- [ ] Avoid stock or pantry claims.
- [ ] Keep charts out of shopping mode.

**Acceptance**
- User can add and check off items quickly.
- Recommendations explain their evidence.
- Purchase history updates only after confirmation.
- Essential groceries are not treated as discretionary waste.

**Priority:** P2.

### UX-11 — Savings Goals

**Target layout**
1. Active goal.
2. Progress and target.
3. Next milestone.
4. Suggested contribution.
5. Contribution history.
6. Other goals.

**Tasks**
- [ ] Reuse existing pots and target functionality where appropriate.
- [ ] Present goals as progress, not obligations.
- [ ] Distinguish planned and confirmed contributions.
- [ ] Explain suggested contribution calculations.
- [ ] Allow flexible targets and dates.
- [ ] Support pausing and restarting goals.
- [ ] Avoid punitive streaks and notifications.
- [ ] Celebrate genuine milestones.

**Acceptance**
- A contribution is never counted twice in financial summaries.
- Users can adjust goals without losing contribution history.
- Recommendations protect essential expenses and upcoming bills.
- Missed goals do not produce guilt-based messaging.

**Priority:** P2.

### UX-12 — Voice Assistant

**Target interaction**
- Large microphone control.
- Clear listening state.
- Transcript.
- Interpreted intent.
- Action preview.
- Explicit confirmation.
- Response and undo.

**Tasks**
- [ ] Use push-to-talk initially.
- [ ] Show interpreted values before a financial write.
- [ ] Provide text fallback.
- [ ] Make cancellation easy.
- [ ] Preserve a visible transcript.
- [ ] Avoid exposing model internals.
- [ ] Use concise responses.
- [ ] Handle unsupported language and recognition failures.
- [ ] Avoid unexpectedly speaking sensitive financial information aloud.

**Acceptance**
- User can inspect and correct a transcript.
- No financial write happens without confirmation.
- Failure never appears as successful execution.
- App remains functional without an installed model.

**Priority:** P2, after AI research.

---

## 5. Cross-screen design-system requirements

### Typography
- Use a consistent type scale.
- Reserve large typography for primary financial values.
- Use compact labels for secondary metadata.
- Avoid clipping and truncation where full labels matter.
- Verify Bangla font metrics at 100%, 130% and larger accessibility settings.

### Colour semantics
Follow `docs/ui-rules.md`.
- Income: emerald.
- Expense: coral/rose.
- Pending and uncategorized: amber.
- Primary actions: theme primary.
- Neutral surfaces: theme surface tokens.

Do not communicate status by colour alone.

### Surfaces
- Prefer flat outlined cards.
- Avoid heavy shadows.
- Use spacing and hierarchy rather than decorative containers.
- Maintain consistent corner radii.
- Avoid unnecessary nested cards.

### Interaction
- Touch targets should be comfortably usable.
- Important actions need visible feedback.
- Long-running operations need progress.
- Destructive actions need confirmation or reversible recovery.
- Forms must preserve user input through navigation.
- Loading states must not block unrelated navigation.

### Accessibility and localization
- Screen-reader labels.
- Adequate contrast.
- No colour-only status indicators.
- English and Bangla text expansion testing.
- Localized currency and dates.
- Reduced-motion support.
- Dynamic font scaling.
- Keyboard and focus behaviour.

---

## 6. UX implementation backlog

| ID | Task | Severity | Origin | Suggested phase |
|---|---|---|---|---|
| UX-001 | Fix balance currency symbol | S1 | Existing D1 | P3.1 |
| UX-002 | Fix Home safe area | S1 | Existing D2 | P3.1 |
| UX-003 | Fix Plan selected state | S1 | Existing N1 | P3.1 |
| UX-004 | Fix Transactions label truncation | S2 | Existing N2 | P3.1 |
| UX-005 | Fix singular category count | S2 | Existing D4 | P3.1 |
| UX-006 | Remove settings card shadows | S2 | Existing D5 | P3.6 |
| UX-007 | Correct salary card semantics | S2 | Existing U3 | P3.1 |
| UX-008 | Move amount field to first position | S1 | Existing U6 | P3.1 |
| UX-009 | Remove duplicate Home spending value | S2 | Existing U1 | P8.1 |
| UX-010 | Align period selector with figures | S1 | Existing U2 | P8.1 |
| UX-011 | Remove unavailable Voice promotion | S2 | Existing U4 | P8.3 |
| UX-012 | Remove duplicate Transactions Add action | S2 | Existing U5 | P8.3 |
| UX-013 | Reorder Reports summary | S2 | Existing U7 | P8.1 |
| UX-014 | Standardize currency in summary tiles | S3 | Existing P1 | P3.1 |
| UX-015 | Improve source text truncation | S3 | Existing P2 | P8.1 |
| UX-016 | Fix Bangla quick-action truncation | S2 | Existing P3 | P8.5 |
| UX-017 | Improve bill reminder wrapping | S3 | Existing P6 | P8.1 |
| UX-018 | Improve AI settings information padding | S3 | Existing P7 | P8.1 |
| UX-019 | Improve Learned Items empty state | S3 | Existing P8 | P8.1 |
| UX-020 | Fix category list bottom obstruction | S2 | Existing P9 | P8.1 |
| UX-021 | Add Home contextual action slot | S2 | New | P8.1 |
| UX-022 | Add compact savings snapshot | S2 | New | P8.1 |
| UX-023 | Introduce grouped Capture hub | S2 | New | P8.3 |
| UX-024 | Improve invoice review hierarchy | S1 | New | P4 |
| UX-025 | Add Shopping interaction patterns | S2 | New | P5 |
| UX-026 | Add Savings progress interaction patterns | S2 | New | P6 |
| UX-027 | Add voice action preview and confirmation | S1 | New | P7 |
| UX-028 | Fix "Bills and due da…" label truncation in the Capture sheet | S3 | Existing P4 | P8.5 |
| UX-029 | Add a date picker and localized date display in entry | S2 | Existing P5 | P8.5 |
| UX-030 | Drop redundant `+` / `−` where a word says the direction; no `+` on positive amounts | S3 | Owner, 2026-12-18 | P8.1 |

All 22 baseline findings (6 defects, 7 UX issues, 9 polish items) have a backlog row; the nine polish items must remain traceable in the P0 baseline report.

UX-021 and UX-022 sit in P8.1, which may start after P3.1, but their shopping and savings parts need P5 and P6. Ship the slot and snapshot without those inputs, then add them.

---

## 7. User testing protocol

Test with 5–8 representative users initially, including technically confident and less experienced smartphone users.

Tasks:
1. Check how much money is available.
2. Record an expense.
3. Find a previous transaction.
4. Change a transaction category.
5. Scan a receipt.
6. Find an upcoming bill.
7. Understand monthly spending.
8. Create a savings goal.
9. Add an item to the shopping list.

Record, by hand in observed sessions (paper or notes), not through app instrumentation — the app has no analytics and must not log usage, amounts or merchants (AGENTS.md invariants 1 and 10):
- Completion rate.
- Time to completion.
- Number of taps.
- Number of errors.
- Backtracking.
- Requests for assistance.
- User confidence after completion.

Do not optimize only for fewer taps. Extra steps can be justified when they prevent financial mistakes.

## 8. UX release acceptance

- No S0 or S1 usability defects in critical financial flows.
- No text clipping in supported languages and font sizes.
- No hidden primary actions.
- All financial values are understandable.
- Proposed financial actions are distinguishable from confirmed records.
- Existing automated tests remain green.
- Relevant Maestro flows pass.
- Screens are reviewed in light and dark themes.
- At least one physical-device usability review is completed for camera and voice experiences.

## 9. Coding-agent instructions

Before modifying a screen:
1. Inspect its existing component and data dependencies.
2. Read `docs/ui-rules.md`.
3. Read the corresponding P0 baseline finding.
4. Identify existing route and state-management patterns.
5. Reuse existing components and tokens.
6. Avoid changing domain behaviour unless explicitly required.
7. Add or update UI tests.
8. Run the affected Maestro flow.
9. Capture before-and-after screenshots.
10. Update the relevant milestone report.

Do not:
- Replace the design system.
- Rebuild existing functionality.
- Add unnecessary navigation destinations.
- Introduce database migrations for purely visual changes.
- Add model dependencies to deterministic financial flows.
- Hide important financial information to make screens appear minimal.
- Combine unrelated feature work in one PR.

## 10. Recommended PR sequence

**PR 1 — P3.1 usability defects**
- Balance hero.
- Safe area.
- Plan navigation.
- Transactions label.
- Category count.
- Salary card semantics.
- Manual-entry order.
- Summary tile currency (UX-014).

**PR 2 — P3.6 surface consistency**
- Backup and AI settings cards.
- Theme token compliance.
- Backup-screen visual regressions.

**PR 3 — P8.1 Home and Reports refinement**
- Information hierarchy.
- Period semantics.
- Contextual action.
- Reports ordering.
- Redundant information removal.

**PR 4 — P8.3 Capture and Transactions refinement**
- Capture grouping.
- Duplicate Add action.
- Unavailable Voice removal.
- Consistent navigation and action placement.

**PR 5 — P8.5 accessibility and localization**
- Bangla layout.
- Dynamic font sizing.
- Truncation.
- Focus and screen-reader improvements.

## 11. Definition of done

Every UX PR must include:
- Problem statement and baseline reference.
- Before/after screenshots.
- Explicit design principle applied.
- Affected screens and routes.
- Behavioural acceptance criteria.
- Regression test results.
- English and Bangla verification.
- Dark and light theme verification.
- Accessibility considerations.
- No unrelated domain or database changes.

**Final design objective:** PocketLedger should become more capable without becoming more difficult to use. The application should absorb complexity, present trustworthy information and help users make better financial decisions with less effort.
