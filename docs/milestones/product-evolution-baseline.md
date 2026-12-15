# Product evolution — P0 baseline and parallel P1/P2 start

**Updated:** 2026-12-15 · **Status:** P0 in progress; P1 and P2 research started in parallel · **Scope:** repository and documentation audit only; no feature implementation.

## P0 first-pass findings

| Check | Result |
|---|---|
| Branch and working tree before this plan update | `main`, clean, at `26b1835` (2026-12-13) |
| Repo status | M0–M8 and current acceptance blockers summarized in `AGENTS.md` and `docs/plan.md`; the supplied roadmap’s baseline needs those newer facts carried forward |
| Database schema | Migrations 001–012 are registered in `src/db/migrations/index.ts` |
| Incomplete marker scan | No actionable TODO/FIXME/XXX/NotImplemented markers found in `app`, `src`, `tests`, or `docs`; the two text matches were a fixture and a data comment |
| Navigation | D-160 is implemented: Home, Transactions, Reports and Plan in the pill bar, with a separate + Capture action. Voice and Scan remain routes opened from Capture. Confirmed in `app/(tabs)/_layout.tsx` and `src/features/navigation/pill-tab-bar.tsx` |
| Dependency install | `npm ci` completed; lockfile-pinned dependencies and the two local patches installed. npm reported 25 moderate audit findings; no audit remediation was attempted |
| `npm run verify` | **Passed on the commit check.** The earlier run failed because Expo Router’s generated route types were stale. `npx expo run:android` regenerated them; the final verify passed typecheck, lint, and Jest |
| `npm run lint` | Passed |
| Jest baseline | `npm test -- --runInBand` passed: 92 suites, 2,300 tests; 2 suites and 24 tests skipped |
| Emulator/native builds and Maestro | `Medium_Phone_API_36.1` was started and is connected as `emulator-5554`. A debug dev-client build installed. The smoke flow reached Home, Transactions, Voice, Scan and Reports, then failed at the Settings encryption selector because the Expo developer menu interfered. It is not a passing release smoke run |
| Android build environment | The emulator build used JDK 17, SDK `/mnt/data/projects/Android/Sdk`, and SDK CMake 3.22.1. The multi-ABI release build was stopped after extended llama.rn native compilation; an x86_64-only retry reached late app packaging but was stopped before an APK was produced |
| Screen review in English/Bangla | An English Home screen was captured on the emulator. It is a debug build with a small developer tools overlay near Settings; the dashboard body is visible for hierarchy and layout critique. Bangla, large text, and a clean release screen remain open |

The checkout has no uncommitted product changes before the plan update. The repository audit does not close M0–M8 acceptance gates. Emulator, real-receipt, and physical-device evidence remain necessary where the milestone reports require it.

## P0 Home/dashboard UI critique — first pass

The Home screenshot is from the installed debug client. Its body is visible, with a small developer tools overlay near the Settings button. It is adequate for hierarchy and spacing critique; release contrast and locale behavior still need review.

- **The hero card carries too many jobs and dominates the first view.** It puts the overall balance/Net, explanatory copy, selected-period date, income-share status, a bar, three spent/received/left tiles with their own labels and captions, today's total, and an opening-balance action inside one rounded card. On this emulator viewport the card takes close to half the screen before the capture actions appear. The main figure loses focus among the supporting rows.
- **The time labels compete and the row alignment feels awkward.** The range selector says “Today” while the card repeats a date; the summary row pairs that date on the left with “No income in this period yet” on the right. Those are different kinds of information, but their shared baseline makes them look like a matched pair. The long status is visually heavy and pulls the eye away from the number.
- **The Taka symbol appears to have the wrong color in the hero amount.** In the captured image, the sign and digits are light but the smaller currency mark is dark against the teal surface, making the amount look split and slightly misaligned. Check nested `MoneyText` color inheritance on-device; this is a concrete visual defect to resolve in the dashboard pass.
- **The card looks layered and heavy.** A dark gradient, ripple motif, internal divider, three inset tiles, progress bars, a “nothing spent today” pill, and CTA all compete inside one surface. The motif crosses behind text and tiles, adding texture where the card already has several information layers.
- **Primary actions are visually subordinate and over-labeled.** The large header, three-way range control, and tall hero push Quick Actions below the first major block. Four equal-height tiles then repeat an icon, title, and subtitle; “Add / Keypad” overlaps the permanent + Capture affordance, and the subtitles add little to recognition.
- **The next card is partially covered by the fixed navigation in the captured viewport.** “Today’s number” begins below the four action tiles, but its supporting lines continue behind the bottom tab bar. The scroll content needs enough bottom clearance and the first-screen stack should be shorter so the next card does not read as cut off.
- **Text fit deserves a Bangla check.** Each quick-action title and subtitle is forced to one line inside four narrow columns. The current artifact does not prove truncation, but this is a likely place to check in Bangla and at large text sizes.

**Recommended direction for the next UX pass:** keep a compact balance/Net card with one clear focal figure and one short explanation. Put period figures in a separate, flatter summary with a single range label; remove the repeated date and empty-income sentence from the same row. Simplify the hero to one background treatment and fewer nested surfaces, align the Taka mark with the amount color, and reduce Quick Actions to one or two compact, clearly tappable shortcuts while retaining the established + Capture sheet for the full set. Keep the next card clear of the fixed navigation. Recheck English, Bangla, and large text before implementation.

No UI code was changed in this pass.

## P1 receipt research — started in parallel

The existing scanner is already a substantial implementation. `docs/milestones/m3.md` records live Android scanning, manual/gallery multi-photo capture, overlap reconstruction, a deterministic English/Latin parser, arithmetic reconciliation, and review before save. `src/domain/receipt/stitch.ts` requires at least two matching informative rows and reports unmatched joins; `src/ai/receipt/ocr-provider.ts` selects bundled ML Kit Latin on Android and has no approved iOS OCR provider. No rewrite is planned.

**P1 work completed in this pass:** repository/code-path inventory and identification of the existing evaluation gap.

**P1 blocked inputs and work:**

- The held-out real-receipt benchmark, parser/error attribution, curated lists, and accuracy thresholds require the owner’s consented receipt set (the existing plan calls for about 30, including at least 10 long receipts).
- Real camera movement, blur, capture timing, memory, and physical-device OCR behavior require the reference Android phone. iOS engine choice remains gated on the iOS spike and privacy requirements.
- Until those measurements exist, P1 will produce an evaluation protocol and baseline inventory only. It will not change scanner capture, OCR, stitching, reconciliation, or parser rules.

## P2 AI and voice research — started in parallel

**Existing architecture findings:**

- The app already imports user-selected GGUF files, checks capacity and file integrity, and runs llama.rn locally. `docs/models.md` says the LLM is off by default and currently used only by the category suggester.
- Helpers are declared in `src/ai/helpers/manifests.ts`; the tool gateway only permits manifest-listed reads. Workflows are fixed in `src/ai/workflows/definitions.ts`; the model cannot select steps, write records, calculate money, or access the network.
- The current resource rules load only one model at a time, never load Whisper and the LLM together, and explicitly exclude the LLM from the voice path.
- The Voice route currently renders a placeholder (`app/(tabs)/voice.tsx`); this checkout has no `src/ai/speech` implementation. M2 remains gated on the native spike and real device evidence.

**P2 work completed in this pass:** first-pass helper, workflow, model import, OCR boundary, and voice-route inventory; existing constraints captured for the research design.

**P2 blocked inputs and work:**

- The P2 runtime comparison must start from current imported-GGUF measurements and must test the Whisper/LLM memory constraint before any voice-agent architecture decision.
- Representative Bangla/English/Banglish voice samples and the M0-S-A reference phone are needed for voice accuracy, latency, battery, and memory claims. Desktop results are not device acceptance.
- No speech engine, assistant interaction model, built-in provider, or change to the LLM/voice constraint is selected by this audit.

## Cross-plan decisions carried forward

- P0, P1, and P2 research proceed in parallel. P0 remains the gate for feature implementation; P1/P2 research does not approve a new migration or feature.
- P1 measures and improves the existing scanner only where evidence identifies a repeatable gap. P4 adds the specialised long-invoice user experience; it does not replace working capture, overlap, or reconciliation.
- P2 research precedes voice-agent implementation. The current no-simultaneous-Whisper/LLM rule stays in force unless a measured, explicit decision changes it.
- Shopping recommendations will use deterministic purchase intervals and unit prices, not an LLM.
- Savings work will reuse pots, targets, salary allocation, and Aaj Koto? before adding new foundations.
- Camera, OCR, speech, and memory-sensitive release claims require physical-device validation in addition to emulator coverage.
- The supplied P0–P8 labels are roadmap phases, not new SRS milestone IDs. Work beyond accepted MVP scope remains deferred until separately approved.

## Next actions

| Track | Next action | Gate or required input |
|---|---|---|
| P0 | Rerun smoke flow on a release APK; review Home in Bangla and large text; then continue planned screen/flow review | Release build time; emulator available, reference physical device still required for relevant gates |
| P1 | Prepare annotation schema and held-out evaluation protocol without editing scanner rules | Owner’s receipt set and retention consent for measured results |
| P2 | Write capability/use-case and resource comparison from existing code and model evidence | Reference phone, representative voice samples, and preserved one-model-at-a-time constraint |
| Acceptance | Continue existing M1–M8 device/emulator acceptance work independently of the new roadmap | Relevant devices, real receipt inputs, and signing-key decision where applicable |

## Commands and results

- `git status --short --branch` — clean on `main` before documentation changes.
- `npm ci` — passed; installed 1,389 packages, applied the ML Kit and llama.rn patches; npm reported 25 moderate audit findings.
- `npm run verify` — initially failed on stale Expo Router route types; after `npx expo run:android` regenerated them, the commit-check run passed typecheck, lint, and Jest (92 suites; 2,300 tests; 24 skipped).
- `npm run lint` — passed.
- `npm test -- --runInBand` — passed (92 suites; 2,300 tests; 24 tests skipped across 2 suites).
- `adb devices -l` — passed after requesting host access; `emulator-5554` connected (`Medium_Phone_API_36.1`).
- `npx expo run:android` — debug dev-client build compiled and installed on the emulator with JDK 17 and CMake 3.22.1.
- `npm run e2e:smoke` — partial debug-client run only; navigation checks reached Home, Transactions, Voice, Scan, and Reports, then the Settings encryption selector failed because the Expo developer menu was present. Not a release acceptance pass.
- `./gradlew assembleRelease -PreactNativeArchitectures=x86_64` — stopped during late release packaging after extended native compilation; no new release APK was confirmed.
- Emulator screenshot — captured English Home for hierarchy/layout critique. No financial figures are reproduced here.

**Not verified:** Release-build installation or smoke pass, Bangla/large-text Home, iOS native build, physical-device behavior, real receipts, and voice recognition. No new dependency was added and no app implementation was changed.
