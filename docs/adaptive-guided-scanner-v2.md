# Adaptive Guided Receipt Scanner v2 — Implementation Plan

**Status:** Phase 0 (research) approved for Android only, 2026-12-22 (D-196). Phases 1 to 7 and iOS are proposed; the owner decides from the Phase 0 results.  
**Scope:** Planning/documentation only; this PR does not change scanner runtime behaviour.  
**Product constraints:** Android and iOS; English receipts for the first release; offline-only processing; mid-range devices; downloadable model assets must remain within 100 MB.

## 1. Executive decision

Replace the current guided-capture interaction with an **adaptive, coverage-aware scanner**. Do not merely retune the existing timer, overlap hint, or OCR-driven capture loop.

The scanner should capture a long receipt as a sequence of high-quality, geometrically linked segments. It must understand whether the camera is moving along the receipt, whether the next frame contains enough new content, whether continuity with the previous accepted segment is reliable, and whether any region needs recapture.

The design uses a hybrid of:

1. Receipt boundary and geometry cues.
2. Lightweight visual tracking between preview frames.
3. OCR line anchors as a complementary continuity signal.
4. Image-quality gates.
5. An explicit capture state machine and recovery workflow.

No single signal should be treated as authoritative. Thermal paper may have little visual texture; OCR may be imperfect; camera motion estimates may drift. The scanner must combine independent evidence and fail safely when confidence is insufficient.

## 2. Goals and non-goals

### Goals

- Guide a user through capturing a long supermarket receipt without manually composing images.
- Capture each physical region at least once, with enough overlap to establish continuity.
- Reject blurred, clipped, over/under-exposed, too-small, or poorly aligned frames.
- Detect likely gaps, duplicate regions, tracking loss, and uncertain joins.
- Let users recover, replace, remove, or manually capture a segment without restarting the entire scan.
- Preserve original image segments and capture metadata.
- Run fully offline on Android and iOS.
- Feed the existing OCR, row reconstruction, receipt parser, financial reconciliation, review, and persistence pipeline.
- Keep the first invoice family English supermarket receipts while preserving future invoice-profile extensibility.

### Non-goals for this milestone

- Replacing the existing receipt parser or financial reconciliation engine.
- Introducing a cloud OCR/VLM service or network-dependent model download.
- Building a generic document scanner for arbitrary A4 documents.
- Requiring a stitched full-length bitmap as the canonical document.
- Choosing a new OCR model before measuring current and candidate runtimes on real devices.
- Claiming a precise percentage of total receipt completion when the total physical length is unknown.

## 3. Current implementation and redesign boundary

The current repository already has a guided capture path, scan-session logic, OCR provider abstraction, text-row grouping, text-based overlap/stitching, parsing, reconciliation, review, and persistence.

The v2 effort should preserve the working downstream pipeline and focus the redesign on capture orchestration, tracking, quality, coverage, and recovery.

### Existing modules to inspect and evolve

- `src/features/receipt/capture-screen.tsx` — guided camera experience.
- `src/features/receipt/use-scan-flow.ts` — feature-level scan state integration.
- `src/domain/receipt/scan-session.ts` — scan session model and transitions.
- `src/domain/receipt/live-capture.ts` — current live capture decisions/hints.
- `src/services/receipt-scanner.ts` — capture/OCR orchestration.
- `src/ai/receipt/ocr-provider.ts` — OCR contract.
- `src/ai/receipt/mlkit-ocr-provider.ts` — current Android OCR adapter.
- `src/domain/receipt/rows.ts` — OCR row geometry and grouping.
- `src/domain/receipt/stitch.ts` — text-level overlap and duplicate detection.
- `src/domain/receipt/parse-receipt.ts` and `reconcile.ts` — downstream extraction and financial validation.

Treat this list as a starting map, not a mandate to create every proposed file. Follow the repository's existing naming, dependency, testing, and module conventions after inspecting the complete call graph.

### Preserve

- Existing receipt review and correction flow.
- Deterministic parsing and integer-poisha financial calculations.
- Reconciliation as a separate domain concern.
- Explicit user confirmation before creating or modifying an expense.
- Existing receipt attachment, expense-linking, split, and undo behaviour.
- Original receipt text and source-image references.

### Replace or substantially redesign

- Timer-dominant or periodic capture decisions.
- Fixed overlap guidance as the primary continuity mechanism.
- OCR text matching as the sole/primary evidence of physical continuity.
- Item-count-based progress presented as physical receipt coverage.
- Recovery that only appears after repeated failed joins.

## 4. Target user experience

### 4.1 Capture flow

1. **Find receipt:** detect the receipt in the camera view and explain framing.
2. **Align top:** establish the starting region and avoid clipping the first printed line.
3. **Track:** estimate vertical movement and receipt position from preview frames.
4. **Guide:** show a concise directional instruction based on the current tracking state.
5. **Wait for capture window:** detect sufficient new content, overlap, stable focus, and acceptable image quality.
6. **Capture and verify:** persist the segment, then validate that it links to the previous accepted segment.
7. **Update coverage:** show accepted, uncertain, and missing regions without implying total-length percentage.
8. **Continue or recover:** guide the user to move down, move back, pause, or manually capture.
9. **Detect possible end:** identify likely receipt footer/bottom evidence, but ask the user to confirm completion.
10. **Review coverage:** provide a compact segment map and allow segment replacement/removal.
11. **Process:** run the existing OCR/extraction/reconciliation/review flow.

### 4.2 Interaction principles

- One primary instruction at a time: e.g. “Move down slowly”, “Hold still”, “Move slightly back up”, “Move closer”.
- Never capture silently when continuity or quality is uncertain.
- Always provide a manual capture fallback.
- Allow pause/resume and segment-level recapture.
- Show the difference between physical coverage, OCR readability, and financial extraction.
- Do not expose raw technical confidence values to users; map them to clear instructions.
- Do not show a completion percentage until total receipt length can be estimated reliably.

### 4.3 Coverage visualization

Represent the receipt as an ordered sequence of segment regions:

- **Captured and linked:** accepted segment with continuity evidence.
- **Overlap:** shared region between adjacent segments.
- **Uncertain:** segment exists but its link/quality is not sufficiently established.
- **Gap suspected:** expected continuity is missing.
- **Needs recapture:** region is unreadable or clipped.

The visualization is a coverage/continuity aid, not a claim of exact physical measurement. A simple vertical strip with segment markers is sufficient for v1; do not block the project on sophisticated mapping.

## 5. Capture and tracking architecture

### 5.1 Separation of responsibilities

Keep domain policy independent from native camera and CV implementations.

Suggested responsibility boundaries:

- **Camera frame source:** provides preview frames, timestamps, dimensions, orientation, and lifecycle events.
- **Receipt detector:** estimates receipt bounds/quad and detection confidence.
- **Visual tracker:** estimates frame-to-frame transform/displacement and tracking quality.
- **OCR anchor provider:** supplies sparse text-line anchors when available; it must not block the preview loop.
- **Quality assessor:** evaluates sharpness, exposure, contrast, perspective, clipping, and effective text size.
- **Overlap estimator:** estimates shared content between candidate and last accepted segment.
- **Capture policy:** decides whether to capture, wait, guide, or enter recovery.
- **Segment manager:** persists accepted images and metadata; owns replacement/removal.
- **Coverage service:** maintains ordered segment relationships and coverage status.
- **Capture controller:** orchestrates the state machine and sends presentation-friendly guidance.

### 5.2 Hybrid tracking

Use independent signals and combine them conservatively:

1. Receipt boundary/edge geometry where available.
2. Lightweight feature tracking or optical-flow-like displacement estimation between preview frames.
3. Geometric transform estimation and plausibility checks.
4. OCR text-line anchors to validate correspondence between accepted segments.
5. Camera motion/sensor information only as supporting evidence, not as a substitute for image-space alignment.

Pure feature tracking may fail on blank or low-texture thermal paper. Pure OCR matching may fail due to recognition errors, repeated item names, or repeated prices. Neither is sufficient alone.

The tracking contract should expose normalized estimates, timestamps, transform/overlap metadata, and confidence/validity flags. Avoid leaking OpenCV or native implementation types into domain contracts.

### 5.3 Adaptive overlap policy

Use an initial engineering target of approximately 25–30% shared content in normal conditions, then tune from real-device data.

- High tracking confidence: normal movement/capture progression.
- Medium confidence: slow movement and request a little more overlap.
- Low confidence: do not accept a new segment; ask for realignment.
- Tracking lost: enter recovery and match against the last accepted segment.

These percentages are starting hypotheses, not fixed product truths. The algorithm should reason about estimated shared content and uncertainty rather than render a static 20% guide.

A candidate segment is acceptable only when:
- It contains enough new receipt content.
- The shared region with the previous segment is sufficient.
- The geometric/text evidence is mutually plausible.
- Image quality passes required gates.
- The transform is physically plausible and not an outlier.

### 5.4 Capture quality gates

Evaluate at minimum:

- Motion blur/sharpness.
- Focus stability where the platform exposes it.
- Exposure and local contrast.
- Receipt boundary visibility and clipping.
- Perspective/rotation severity.
- Effective text height/resolution.
- Frame stability.
- Glare or shadow where detectable.

Do not rely on one global sharpness score. Small printed text and low-contrast thermal paper require region-aware checks. Quality thresholds should be calibrated against annotated real receipts and target phones.

If a frame fails, do not mark the region captured. Explain the corrective action and preserve the previous accepted segment.

### 5.5 Capture scheduling

Do not capture solely every N seconds. Capture when the policy sees a valid window: sufficient new content, adequate overlap, stable frame, and passing quality.

The preview/tracking path must remain responsive. OCR should be asynchronous and bounded; it must not block camera frame processing. Apply frame throttling/backpressure and discard stale preview frames when processing falls behind.

## 6. State machine

Proposed states:

- `INITIALIZING`
- `FIND_RECEIPT`
- `ALIGN_TOP`
- `TRACKING`
- `WAIT_STEADY`
- `QUALITY_CHECK`
- `OVERLAP_CHECK`
- `CAPTURE`
- `VERIFY_SEGMENT`
- `UPDATE_COVERAGE`
- `RECOVERY`
- `REVIEW_COVERAGE`
- `PROCESSING`
- `PAUSED`
- `MANUAL_RECOVERY`
- `COMPLETED`
- `FAILED`

Transitions must be explicit and testable. Every state needs defined entry conditions, exit conditions, user guidance, timeout/cancellation behaviour, and interruption handling.

Important transition rules:

- A quality failure returns to tracking/steady state without persisting an accepted segment.
- An overlap failure enters recovery; it must not silently append a disconnected segment.
- A duplicate segment is rejected or offered as a replacement, never counted as new coverage.
- Tracking loss does not erase accepted segments.
- Camera interruption pauses the session and retains recoverable state.
- Possible receipt end leads to user confirmation, not automatic completion.
- User can always choose manual capture or finish with a clearly disclosed uncertainty state.

## 7. Segment data and persistence

Each accepted segment should preserve:

- Stable segment ID and scan-session ID.
- Original image URI/path and integrity metadata.
- Capture timestamp, dimensions, orientation, and camera metadata where useful.
- Receipt boundary/quad and transform metadata.
- Quality measurements and quality verdict.
- Tracking/overlap evidence relative to adjacent segment(s).
- OCR status and references to OCR output.
- Segment status: candidate, accepted, uncertain, needs-recapture, replaced, removed.
- User action/audit metadata where required for recovery.

Keep original images immutable. Derived/preprocessed images should be disposable or reproducible. Avoid retaining full-resolution preview frames.

A persistent scan journal should be evaluated for process-death recovery. Do not assume in-memory Zustand state is sufficient for a long scan. Persist accepted segments and essential session state incrementally; make writes atomic and recoverable. Do not persist every preview frame.

Image encryption at rest is a separate privacy hardening requirement and must be resolved before claiming complete local-data protection. Coordinate with the existing receipt image store and secure-key conventions rather than inventing a second storage system.

## 8. Proposed module boundaries

Adapt these to existing repository conventions; avoid unnecessary directory proliferation.

```text
src/domain/receipt/capture/
  capture-state.ts
  capture-policy.ts
  tracking-contracts.ts
  quality-policy.ts
  overlap-policy.ts
  coverage-map.ts
  recovery-policy.ts

src/services/receipt-capture/
  capture-controller.ts
  segment-manager.ts
  coverage-service.ts
  capture-session-store.ts

src/ai/receipt/tracking/
  receipt-detector.ts
  visual-tracker.ts
  transform-estimator.ts

src/ai/receipt/quality/
  frame-quality-assessor.ts
  blur-assessor.ts
  exposure-assessor.ts
  text-scale-assessor.ts
```

The exact native integration mechanism is an open research decision. Expo Camera's standard capture API may not expose the low-latency frame processing needed for continuous tracking. Evaluate a supported native frame-processing path for both Android and iOS before choosing a library. Do not add a native dependency until compatibility with the current Expo SDK/New Architecture and build pipeline is verified.

## 9. Platform and performance requirements

- Android and iOS feature parity for capture guidance and recovery.
- Fully offline; no camera frame, receipt image, OCR result, or tracking metadata sent to a remote service.
- Mid-range device support; avoid processing every full-resolution preview frame.
- Preview target: maintain smooth camera rendering; tracking may run on a throttled frame stream.
- Bounded memory; process and persist one accepted segment at a time.
- No UI-thread blocking for CV/OCR work.
- Deterministic lifecycle handling for permission denial, app backgrounding, camera interruption, orientation changes, and low storage.
- Model asset budget remains <=100 MB; capture tracking should prefer classical CV/native algorithms before adding neural models.
- No silent data loss; show storage failures and preserve the last accepted segment.

All performance targets must be measured on physical mid-range devices, not inferred from emulator behaviour.

## 10. Implementation phases and visible outcomes

### Phase 0 — Baseline and feasibility research

**Approved scope (D-196):** Android only. Measure the current scanner on real receipts first, then try live camera frames in a throwaway build. The iOS tasks and the "both platforms" exit criterion below do not apply to this step. The report must also answer three points this plan leaves open: the 8-photo limit (SRS §8.7), the review that opens by itself when the numbers add up (SRS §8.7), and whether extending the current scanner is enough.

**Tasks**
- Map the current camera lifecycle and capture call graph.
- Record existing capture cadence, overlap decisions, OCR latency, image sizes, memory, and failure modes.
- Build a labelled test set of long English supermarket receipts with segment boundaries, repeated rows, blur, glare, curvature, low light, and varying movement speeds.
- Select representative mid-range Android and iOS devices.
- Prototype frame acquisition and visual tracking with the current Expo/native stack.
- Compare geometry, feature tracking/optical flow, OCR anchors, and hybrid tracking.
- Verify native frame-processing options against current Expo SDK and build setup.

**Visible outcome:** a short technical report, recorded demo, baseline metrics, and a justified platform implementation choice.

**Exit criteria**
- Continuous frame acquisition is proven on both platforms.
- Tracking latency and frame-drop impact are measured.
- Tracking reliability is measured on real thermal receipts.
- No unverified native dependency is selected.

### Phase 1 — Pure capture domain model

**Tasks**
- Define state machine and typed events.
- Define tracking, quality, overlap, and segment contracts.
- Implement capture policy as pure deterministic functions.
- Implement coverage model and recovery decisions.
- Add exhaustive transition and boundary tests.

**Visible outcome:** deterministic scanner policy that can be tested without a camera.

**Exit criteria**
- Every state transition has tests.
- Uncertain tracking never results in automatic acceptance.
- Duplicate, gap, and low-quality cases produce explicit outcomes.

### Phase 2 — Camera tracking prototype

**Tasks**
- Implement platform frame-source adapters.
- Implement receipt boundary/geometry detection.
- Implement visual displacement/transform estimation.
- Add confidence and outlier rejection.
- Add OCR anchor integration as an asynchronous supporting signal.
- Add preview throttling/backpressure and lifecycle handling.

**Visible outcome:** live receipt position and movement guidance on Android and iOS.

**Exit criteria**
- Tracking remains responsive on target devices.
- Tracking loss is detected rather than extrapolated indefinitely.
- Low-texture and repeated-content cases are covered in the test corpus.

### Phase 3 — Quality and adaptive overlap

**Tasks**
- Implement blur, exposure, contrast, perspective, clipping, and text-scale assessment.
- Calibrate quality gates on the annotated receipt set.
- Implement confidence-dependent overlap policy.
- Implement capture-window detection and rejection reasons.
- Add diagnostic overlays for development builds.

**Visible outcome:** scanner captures only when new content, overlap, and image quality are acceptable.

**Exit criteria**
- Bad frames are rejected with actionable guidance.
- Overlap policy adapts to tracking confidence.
- False acceptance and false rejection are measured separately.

### Phase 4 — Segment management and coverage

**Tasks**
- Persist accepted segments and metadata atomically.
- Implement segment ordering and adjacency evidence.
- Implement coverage visualization.
- Detect likely gaps, duplicates, and uncertain joins.
- Support remove, replace, and recapture.
- Add persistent session journal and interruption recovery.

**Visible outcome:** users can see which sections are captured and recover individual sections.

**Exit criteria**
- Intentional skipped regions are detected.
- Duplicate regions are not counted as new coverage.
- App interruption does not lose accepted segments.

### Phase 5 — Guided UX and completion

**Tasks**
- Replace the existing capture screen interaction with the new state-driven guidance.
- Add pause/resume/manual capture.
- Add top alignment and directional movement prompts.
- Add quality feedback and segment status.
- Add possible-end detection and explicit completion confirmation.
- Add coverage review before OCR processing.

**Visible outcome:** a coherent guided long-receipt capture experience.

**Exit criteria**
- Users can complete a long scan without understanding technical concepts.
- Recovery does not require restarting the scan.
- End-of-receipt is not inferred from grand total alone.

### Phase 6 — Existing OCR and ledger integration

**Tasks**
- Feed ordered accepted segments into the existing OCR pipeline.
- Preserve image coordinate transforms and segment provenance.
- Retain text-level stitching as a secondary continuity/duplicate check.
- Preserve parser, reconciliation, review, transaction, attachment, and undo behaviour.
- Add regression tests using existing and new receipt fixtures.

**Visible outcome:** captured receipts continue through the current review and save workflow without financial regressions.

**Exit criteria**
- Existing receipt flows remain functional.
- No transaction is saved without explicit confirmation.
- Source region references remain available for corrections.
- Reconciliation never silently alters printed financial values.

### Phase 7 — Device validation and release hardening

**Tasks**
- Test on physical Android and iOS devices.
- Test low light, glare, curved paper, narrow/wide receipts, tiny print, repeated rows, multiple columns, fast movement, slow movement, and interruption.
- Measure preview FPS, tracking latency, capture success, memory, battery, image storage, and scan completion time.
- Verify offline operation and secure image storage.
- Add Maestro/device-level scenarios where feasible.

**Visible outcome:** release candidate backed by real-device evidence.

**Exit criteria**
- No known silent coverage gaps in the acceptance corpus.
- Recovery and manual fallback work on both platforms.
- Performance and privacy gates pass.
- Any remaining limitations are documented.

## 11. Evaluation metrics

Report per-device and per-condition results; do not rely on a single aggregate score.

| Metric | Definition |
|---|---|
| Coverage recall | Ground-truth receipt area/lines represented in accepted segments |
| Gap miss rate | Missing regions not detected by scanner |
| Duplicate acceptance rate | Repeated regions incorrectly accepted as new |
| Join precision | Accepted adjacent-segment links that are truly continuous |
| Join recall | True continuous links correctly recognized |
| Quality false-accept rate | Unusable frames accepted |
| Quality false-reject rate | Usable frames rejected |
| Recovery success | Failed scans recovered without restarting |
| Tracking latency | Frame timestamp to movement estimate |
| Preview smoothness | Camera preview frame rate and dropped-frame rate |
| Scan completion time | Time from first alignment to coverage confirmation |
| Memory/battery | Peak memory and energy cost on target phones |

Suggested initial engineering gates, to be calibrated after Phase 0:

- Zero known unflagged gaps in the release acceptance corpus.
- No silent acceptance when tracking confidence is low.
- >=95% successful recovery on intentionally injected recoverable failures.
- >=98% precision for accepted segment joins on the held-out test set.
- No material preview stutter attributable to tracking on target devices.
- All critical capture and recovery flows pass on Android and iOS.

These are proposed targets, not measured current performance. A failed target should trigger investigation rather than weakening the metric without evidence.

## 12. Test strategy

### Unit tests

- State transition validity and illegal transition rejection.
- Capture-policy decisions across tracking/quality/overlap combinations.
- Overlap thresholds and confidence adaptation.
- Transform plausibility and outlier rejection.
- Coverage map updates and segment ordering.
- Duplicate/gap detection outcomes.
- Recovery decision logic.
- Session journal serialization and recovery.

### Integration tests

- Frame source -> tracker -> policy -> capture controller.
- Segment persistence and atomic replacement.
- OCR anchors supplementing visual alignment.
- Ordered segments into current OCR/stitch/parser pipeline.
- App background/foreground and camera interruption.
- Low-storage and failed image writes.

### Device scenarios

- Long receipt with slow, steady movement.
- Fast movement causing missed content.
- Repeated product rows and repeated prices.
- Curved or folded receipt.
- Low-contrast thermal paper.
- Glare and shadow.
- Tilted camera and changing distance.
- Camera tracking loss and re-acquisition.
- Intentional gap and segment recapture.
- Duplicate segment.
- User pauses, resumes, or manually captures.
- App killed and reopened during a scan.
- Airplane-mode scan from start to confirmed receipt.

## 13. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Thermal paper has low visual texture | Hybrid geometry + OCR anchors; explicit tracking-loss state |
| OCR text is repetitive or inaccurate | Never use text similarity as the sole physical continuity signal |
| Native frame processing is difficult in Expo | Prove both-platform feasibility in Phase 0 before architecture commitment |
| Tracking drains battery | Throttle frame analysis, reduce resolution, stop tracking when paused |
| CV blocks preview | Separate processing path, bounded queues, stale-frame dropping |
| False sense of complete coverage | No percentage without known total length; require gap checks and end confirmation |
| Persistent session becomes complex | Persist accepted segments only; keep preview frames transient |
| New implementation breaks existing receipt flows | Preserve downstream services and add regression suite before cutover |
| Image privacy is overstated | Audit encryption at rest, logs, backups, and network isolation independently |

## 14. Open decisions to resolve in Phase 0

1. Which cross-platform camera frame-processing approach is compatible with the current Expo SDK and native build setup?
2. Is a shared native CV implementation feasible, or should Android/iOS use platform adapters behind one contract?
3. Which tracking combination provides reliable alignment on low-texture thermal receipts?
4. What overlap range is optimal across device distance, receipt width, and movement speed?
5. What quality thresholds correlate with successful OCR of small receipt print?
6. What session state must survive process death, and how should storage cleanup work?
7. How should the new scanner coexist with gallery import and manual capture?

Do not resolve these by assumption. Record prototypes, measurements, and trade-offs.

## 15. Definition of done

The adaptive scanner is ready when:

- Android and iOS provide equivalent guided capture capabilities.
- The scanner tracks movement and segment continuity using more than OCR text matching alone.
- Capture decisions are based on new content, overlap, stability, and image quality—not a fixed timer.
- Gaps, duplicates, and uncertain regions are surfaced.
- Users can pause, resume, manually capture, replace, and recapture segments.
- Possible receipt end requires confirmation.
- Accepted segments and essential session state survive interruption.
- The existing OCR, parser, reconciliation, review, and expense workflows remain intact.
- All processing remains offline.
- Physical-device test evidence meets the agreed quality/performance gates.
- Privacy claims match actual image encryption, logging, backup, and network behaviour.

## 16. Delivery strategy

Ship behind a feature flag or controlled internal build until the new scanner passes the device acceptance suite. Keep the current scanner available as a temporary fallback during validation. Do not remove the fallback until the new flow demonstrates better coverage, recovery, and usability on real devices.

**Recommended first implementation PR after this planning PR:** Phase 0 research harness and baseline report. It should not yet replace the production scanner.
