# Product evolution — P0 baseline report

**Updated:** 2026-12-15 · **Status:** P0 complete. The exit gate's four documents (repository audit, build and test baseline, screen review, dependency map) are below. P1 and P2 research continue in parallel. · **Scope:** verification and review only; no app code was changed. Everything below was observed on the `Medium_Phone_API_36.1` emulator (Android 16, x86_64) and this computer. Nothing was run on a physical phone or on iOS.

## 1. Summary

- `npm run verify` passes: 94 suites, 2,323 tests passed, 1 skipped (the model accuracy test, which needs a GGUF file). The encrypted-backup suites only run after `npm run test:sqlcipher` has built the host SQLCipher; without it they are skipped silently.
- The release APK builds and installs: 0.3.0, version code 4, 109.9 MB for x86_64 alone. It declares no `INTERNET` permission and carries no model file. A clean native build takes 21 minutes here.
- The native Android project had drifted from `app.json`: the first release build came out as 0.1.0, version code 1. `npx expo prebuild` fixed it (§5, T1).
- Cold start to first frame on the emulator: 730–764 ms (median 748 ms) with an empty ledger, 1,615 ms on the very first run. 152 MB PSS on Home with a small ledger.
- `npm run e2e:smoke` passes on the release build: 17 of 17 steps. The earlier P0 pass could not finish it on the debug client.
- 27 screens (25 routes plus the Capture and quick-add sheets) were captured in English, in Bangla, and in Bangla at 130% font size: 32 screenshots each, 96 in all, with the new `npm run e2e:baseline`. The review found **6 defects**, 7 UX issues and 9 polish items (§4). Most are on Home.
- Navigation follows D-160, except that **Plan opens as a pushed screen**, not a tab (§3).

## 2. Build and test baseline (P0.2)

| Check | Result |
|---|---|
| Branch | `main`, 1 commit ahead of `origin/main` (the roadmap docs, `4712cbd`) |
| `npm ci` | Passed (earlier pass); ML Kit and llama.rn patches applied |
| `npm audit` | 25 moderate, 0 high, 0 critical |
| `npm run lint` | Passed |
| `npm run verify` (typecheck, lint, Jest) | **Passed**: 94 suites, 2,323 passed, 1 skipped, 57 s. Run after `npm run test:sqlcipher`; without the host SQLCipher, 2 backup suites skip (earlier pass: 92 suites, 2,300 passed, 24 skipped) |
| `npm run test:sqlcipher` | Passed: 16 of 16 encrypted-backup tests, against the SQLCipher source the app ships |
| Debug dev client | Built and installed (earlier pass) |
| Native project | **Stale**: generated from an older `app.json` (0.1.0, version code 1). Regenerated with `npx expo prebuild --platform android --no-install`, which cleared `android/` |
| Release build, x86_64 only | `./gradlew assembleRelease -PreactNativeArchitectures=x86_64`: 21 min from a cleared `android/` (llama.rn compiles from source, D-173), 7.5 min before the prebuild. All four ABIs not built |
| Release APK | 109.9 MB, `com.tonmoy007.pocketledger` 0.3.0 (4), min SDK 24, target SDK 36, compile SDK 37, signed with the debug key (no owner key on this computer) |
| Permissions (`aapt2`) | `CAMERA`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `VIBRATE`, `USE_BIOMETRIC`, `USE_FINGERPRINT`, `ACCESS_NETWORK_STATE`, `WAKE_LOCK`. **No `INTERNET`** |
| Model file in the APK | None (no `.gguf`) |
| `npm run e2e:smoke` on the release build | **17 of 17 passed** |
| `npm run e2e:baseline` (new) | Seed, then 27 screens (32 screenshots) in English, Bangla and Bangla at 130% (§4) |

### Size

| Part of the x86_64 APK | Size |
|---|---|
| Native libraries (`lib/x86_64`) | 82.9 MB |
| `librnllama.so` and `librnllama_x86_64.so` (two CPU variants) | 15.2 MB each |
| `libmlkit_google_ocr_pipeline.so` (text recognition) | 11.1 MB |
| `libbarhopper_v3.so` (ML Kit barcode, though barcode scanning is off) | 5.6 MB |
| `librnwhisper.so` and `librnwhisper_x86_64.so` (voice is not built yet) | 2.0 MB each |
| `assets/` (JS bundle 6.4 MB, `ggml-hexagon` NPU libraries, fonts) | 19.3 MB |
| `classes.dex` | 9.8 MB |

The arm64 APK a phone would install was not built; its size is not known.

### Startup and memory (emulator, release build)

| Measure | Result |
|---|---|
| First run after clearing data (key generation, migrations to 012), `am start -W` | 1,615 ms to first frame |
| Cold start, empty ledger, five runs | 748, 731, 753, 730, 764 ms (median 748) |
| Cold start with the five-entry seed, one run | 969 ms |
| Launch to Home's quick actions visible, from the Maestro log | 5.2 s, an upper bound (it includes Maestro's polling) |
| Memory on Home, `dumpsys meminfo` | 152 MB PSS, 232 MB RSS, 58 MB native heap |

These are emulator figures on a fast computer. The SRS §3 targets are judged on the 4 GB reference phone (D-44), not here.

## 3. Navigation (P0.4)

D-160 is implemented: a pill bar with Home, Transactions, Reports and Plan, and a separate + that opens the Capture sheet (quick add, scan, paid a bill, income, Baki, Pocket Check, full form, Talk to add). Voice and Scan open from Capture; the smoke flow reaches both.

Found in the visual check:

- **Defect N1.** Plan is not a tab. `pill-tab-bar.tsx` calls `router.push('/plan')`, so Plan opens as a stack screen with a back arrow, the pill bar disappears and no item shows as selected. The other three items switch tabs. Either make Plan a tab route or show it as the selected item on a screen that keeps the bar.
- **Defect N2.** In English, "Transactions" is cut to "Transactio…" in the pill bar on a 1080 px wide phone. Bangla fits.
- The Capture sheet's first and largest tile is "Talk to add", which is "coming soon" (see U4).

## 4. Screen-by-screen review (P0.3)

Seeded with one income (৳50,000) and four expenses, then captured on the release build by `npm run e2e:baseline` (`.maestro/baseline-seed.yaml`, `baseline-tour.yaml`, `baseline-language.yaml`, `scripts/baseline-screens.sh`). Screenshots are written to `dist/baseline-screens/` (git-ignored); they contain only made-up figures.

**Severity:** *Defect*, something is wrong. *UX*, it works but costs clarity or effort. *Polish*, small. Each has a suggested owner phase.

### Home and balance

| # | Severity | Finding | Phase |
|---|---|---|---|
| D1 | Defect | The ৳ in the hero amount is drawn dark on the teal card and collides with the + sign ("+৳44,970.00" reads as "+ 44,970.00" with a ghost mark). Same in Bangla and at 130%. Likely the nested `MoneyText` colour not inheriting the card's text colour | P3.1 |
| D2 | Defect | Scrolled Home content runs under the transparent status bar: the clock and icons sit on top of cards. The pushed screens have an app bar and do not show it | P3.1 |
| U1 | UX | The hero card carries the focal figure, an explanation, a date row with an income share, three tiles, a "Spent today" pill that repeats the first tile, and the opening-balance button. With five entries it fills about half the screen before the actions (first-pass critique, still true) | P8.1 |
| U2 | UX | The Today / This week / This month switch sits above a card whose main figure is "Net up to today"; the switch changes the tiles, not that figure | P8.1 |
| U3 | UX | "৳50,000 arrived. Plan it?" uses the rose surface that `docs/ui-rules.md` §2 reserves for expenses and over-budget, for good news about income | P3.1 |
| U4 | UX | Unavailable voice takes prime space: the Voice tile ("Soon") among four quick actions, and the dark "Talk to add — coming soon" banner at the top of the Capture sheet | P8.3 |
| P1 | Polish | The hero tiles show amounts without ৳ ("− 5,030.00"); everything else shows it | P3.1 |
| P2 | Polish | Recent transactions cut the source: "Entered by h…" | P8.1 |
| P3 | Polish | At 130% in Bangla the first quick action reads "যোগ ক…" | P8.5 |

### Capture and quick add

Clear: keypad, type switch, categories, Save disabled until an amount is typed. P4: "Bills and due da…" is cut in the English Capture sheet (Polish, P8.5).

### Transactions and filters

| # | Severity | Finding | Phase |
|---|---|---|---|
| U5 | UX | Two add buttons sit side by side: the list's "+ Add" FAB and the global + for Capture. The FAB also covers the end-of-list line ("That is everything: 5 entries.") in Bangla and at 130% | P8.3 |

Search, the type, period, source and category chips, the totals card and the day groups read well in both languages.

### Manual entry and transaction detail

| # | Severity | Finding | Phase |
|---|---|---|---|
| U6 | UX | The amount, the only required field, comes after Paste a message, I lent, I borrowed and Thinking of buying. At 130% it starts mid-screen and the Expense / Income switch scrolls off. `mobile-ui-ux`: amount entry first and most prominent | P3.1 |
| P5 | Polish | The date field stays in Latin digits (2026-12-15) in Bangla; there is no date picker | P8.5 |

The detail screen is clear: amount, type badge, category, date, paid to, source, the Add-the-receipt panel, and Delete / Edit.

### Reports

| # | Severity | Finding | Phase |
|---|---|---|---|
| U7 | UX | Ask Your Money sits above the period's figures, so the month's Spent starts at the bottom of the first view | P8.1 |

The month card, day-by-day and six-month charts read well in both languages.

### Bills, Plan and habit features

| # | Severity | Finding | Phase |
|---|---|---|---|
| D3 | Defect | Plan's navigation (N1 above) | P3.1 |
| P6 | Polish | The Pocket Check reminder weekdays wrap with Friday alone on a second line (English and Bangla) | P8.1 |

Bills, Today's number, Pocket Check, Baki Khata, the 48-hour list, Occasions, How am I doing, Your week and My rule show clear empty states with one next step, no shame language, and "estimate" labels where needed.

### Scan, receipt camera and voice

The Scan tab and the camera screen are clear in both languages. The emulator camera shows its virtual room, so nothing was read; the camera's real behaviour needs the phone (P1). Voice is a placeholder ("This feature is under development", U4).

### Settings, AI, categories, backup and limits

| # | Severity | Finding | Phase |
|---|---|---|---|
| D4 | Defect | "1 entries" on the Categories screen in English (singular not handled) | P3.1 |
| D5 | Defect | The Backup & export cards and the AI-on-this-phone cards use drop shadows; `docs/ui-rules.md` §2 asks for flat outlined surfaces | P3.6 |
| D6 | Defect | Navigation N2 (pill label cut in English) | P3.1 |
| P7 | Polish | The info strip on AI on this phone has almost no inner padding; its text touches the edge | P8.1 |
| P8 | Polish | Learned items' empty state sets a three-line sentence in headline size | P8.1 |
| P9 | Polish | The "New category" button covers the last rows of the list; the list has no bottom padding | P8.1 |

Settings, the language and theme switches, the opening balance, Limits, Beta feedback (which shows exactly what would be shared) and Backup are otherwise clear in both languages.

## 5. Technical debt

| # | Item | Effect | Suggested action |
|---|---|---|---|
| T1 | The generated `android/` project drifts from `app.json` until `expo prebuild` runs again | A release APK can carry the wrong version and native config. The first build today came out as 0.1.0 (1) | Always prebuild before a release build (`beta:apk` already does `--clean`); consider a check that compares `android/app/build.gradle` with `app.json` |
| T2 | Clean native builds take 21 min for one ABI | llama.rn compiles from source (D-173); four ABIs take longer | Keep `-PreactNativeArchitectures` for emulator builds; build arm64 only for the phone |
| T3 | APK size: 110 MB for one ABI | Two llama.rn and two whisper variants, the ML Kit barcode library with barcode scanning off, the Hexagon NPU libraries in a CPU-only build, whisper libraries for voice not yet built | Measure the arm64 APK; check whether the barcode and Hexagon payloads and the duplicate variants can be dropped (P8.6) |
| T4 | Encrypted-backup tests skip without `npm run test:sqlcipher` | `npm run verify` passes with the backup suites silently skipped | Run `test:sqlcipher` once per machine, or report the skip in `verify` |
| T5 | 25 moderate `npm audit` findings | Build and test tooling (earlier analysis in `docs/dependencies.md`) | Re-check after the next Expo patch release |
| T6 | Expo Router route types go stale until Expo regenerates them | `npm run verify` can fail on a fresh checkout | Start Expo once, or regenerate types, before `verify` |
| T7 | Smoke and acceptance flows can't pass on the debug client: the Expo developer menu covers Settings | Debug-client runs are not evidence | Run acceptance flows on release builds only |
| T8 | Permissions not explained anywhere: `USE_BIOMETRIC`, `USE_FINGERPRINT`, `MODIFY_AUDIO_SETTINGS`, `WAKE_LOCK`, `ACCESS_NETWORK_STATE` | Unexplained permissions in the release manifest | Justify each in `docs/dependencies.md` or add it to `blockedPermissions` (P3.6) |
| T9 | Environment: this computer's system disk is 99% full (3.2 GB free) and the emulator's snapshot mode writes its whole RAM to it | The emulator stalls in quick-boot mode | Start it with `-no-snapshot`; move `~/.android/avd` to `/mnt/data` |
| T10 | Emulator keyboard: the stylus handwriting screen swallows typed text | Maestro types nothing | `adb shell settings put secure stylus_handwriting_enabled 0` (in `docs/architecture.md`) |

No TODO, FIXME or "not implemented" markers in `app`, `src`, `tests` or `docs` (earlier pass).

## 6. Screen inventory

36 routes. "Tour" means captured in English, Bangla and Bangla at 130% by `npm run e2e:baseline`. The rest need a record id or a state the tour does not create; their existing flows cover them and they are reviewed in P3.

| Route | Screen | Tour | Covered elsewhere |
|---|---|---|---|
| `/` | Home | ✓ (three scroll positions) | `e2e:home`, `e2e:quick-add` |
| Capture sheet, quick add | Bottom sheets | ✓ | `e2e:quick-add` |
| `/transactions` | Transactions | ✓ | `e2e:list`, `e2e:filters` |
| `/transaction/[id]` | Entry detail | ✓ | `e2e:detail` |
| `/transaction/[id]/edit` | Edit entry | — | `e2e:detail` |
| `/transaction/new` | Full entry form | ✓ | `e2e:entry` |
| `/reports` | Reports | ✓ | `e2e:reports` |
| `/plan`, `/plan/split` | Plan, split an income | Plan ✓ | `e2e:habit`, `e2e:h2` |
| `/bills`, `/bills/edit` | Bills, bill editor | Bills ✓ | `e2e:bills` |
| `/today` | Today's number | ✓ | `e2e:habit` |
| `/pocket-check` | Pocket Check | ✓ | `e2e:habit` |
| `/baki`, `/baki/new`, `/baki/[id]` | Baki Khata | List ✓ | `e2e:baki` |
| `/wishes` | 48-hour list | ✓ | `e2e:baki` |
| `/occasions`, `/occasions/fund` | Occasions, fund | List ✓ | `e2e:h2` |
| `/how` | How am I doing | ✓ | `e2e:h2` |
| `/story` | Your week | ✓ | `e2e:h2` |
| `/rule` | My rule | ✓ | `e2e:h2` |
| `/insight/working` | How a figure is worked out | — | `e2e:insights` |
| `/scan`, `/receipt/capture` | Scan, camera | ✓ | `e2e:camera`, `e2e:receipt` |
| `/receipt/review`, `/receipt/[id]`, `/receipt/split` | Receipt review, receipt, split | — | `e2e:receipt`, `e2e:attach`, `e2e:resume` |
| `/voice` | Voice (placeholder) | ✓ | `e2e:smoke` |
| `/settings` | Settings | ✓ (two scroll positions) | `e2e:smoke` |
| `/settings/ai` | AI on this phone | ✓ | `e2e:resume`, `e2e:model` |
| `/settings/categories` | Categories | ✓ | `e2e:categories`, `e2e:categories-groups` |
| `/settings/backup` | Backup & export | ✓ | `e2e:backup` |
| `/settings/limits`, `/settings/limit` | Limits, one limit | Limits ✓ | `e2e:limits` |
| `/settings/learned` | Learned items | ✓ | `e2e:categories-groups` |
| `/settings/beta` | Beta feedback | ✓ | `e2e:habit` |

## 7. Dependency map

**Confirmed by the owner on 2026-12-22 with three corrections (D-195), applied below:** what closes P3, what the shopping list MVP waits for, and where scanner v2 sits. Confirming the order does not authorize any feature work.

It joins the roadmap phases (P1 to P8) to the SRS milestones and to the inputs only the owner can supply (open items 1 to 4 in `docs/plan.md` §6). Rule from `product-evolution-plan.md` §17: never run two work packages at once that change the same schema, navigation or shared UI.

| Work | Needs first | Can start now | Waits for |
|---|---|---|---|
| P1 receipt research | P0 (done) | Annotation schema and evaluation protocol | ~30 real receipts, ≥10 long (open item 1); the 4 GB phone (open item 2) |
| P2 AI and voice research | P0 (done) | Capability and resource comparison from code and existing GGUF results | The 4 GB phone and voice samples (M0-S-A); a 6 GB phone for model limits |
| P3.1 ledger, navigation, Home | P0 | Yes: emulator, plus defects D1 to D6 and U3, U6 from §4 | — |
| P3.2 receipts and entries | P0 | Flows (`e2e:attach`, `e2e:receipt`, `e2e:resume`) | — (accuracy on real receipts is judged in P1 and P4, not here) |
| P3.3 bills, P3.4 intelligence, P3.5 habit loop | P0 | Yes: emulator (`e2e:bills`, `e2e:insights`, `e2e:ask`, `e2e:habit`, `e2e:baki`, `e2e:h2`) | — |
| P3.6 backup and release | P0 | Emulator: backup, CSV, permissions (T8), offline | Backup check on any physical Android phone. Speed and memory targets on the 4 GB phone (D-43) are measured when it arrives and do not hold P3 open |
| P4 Guided long invoice | P1 decision; P3.2 flows passing; P3 exit (no new migration before) | — | P1 |
| Scanner v2 ([`adaptive-guided-scanner-v2.md`](../adaptive-guided-scanner-v2.md), only the Android research step approved, D-196) | Part of P4: P1's measurements of the current scanner on real receipts; P3 exit for any migration | Research step on Android: the evaluation protocol and a throwaway camera-frame build | Real receipts for the measurements; the owner's decision on the rebuild after them |
| P5.2 Shopping list MVP | P3 exit; the P5.1 design | After P3 | — |
| P5.3 to P5.6 Matching, Bazaar Memory, recommendations, shopping budget | P5.2; P4.6; M3b line categories and Learned items accepted | — | Real receipts, through M3b and P4. Deterministic only, no model |
| P6 Savings journey | P3.5 accepted (pots, targets, salary split, Aaj Koto?); P3 exit | After P3 | — |
| P7 Voice agent | P2 decision; M0-S-A accepted; M2 voice on Android; P3.4 (allowlisted queries) | — | The phone and voice samples |
| P8 UX integration and release | P4 to P7 slices. P8.1 Home refinement may start after P3.1, using U1, U2, U7 | After P3.1 | — |
| iOS release | M0 iOS (Mac), M0-S-i (iPhone), the iOS OCR engine | — | Open items 3 and 4 |

## 8. Exit gate

| Exit gate item | State |
|---|---|
| Repository audit | Done (earlier pass; migrations 001 to 012, no markers, D-160 confirmed) |
| Build and test baseline | Done: verify (with SQLCipher), release build, install, size, startup, memory, smoke on release |
| Screen review | Done for 27 screens in three variants; 11 record- or state-dependent routes are left to their P3 flows (§6) |
| Dependency map | Done (§7), confirmed by the owner 2026-12-22 with three corrections (D-195) |
| Navigation decision (P0.4) | D-160 stands; defects N1 and N2 recorded, not reopened |

P0 is complete. New feature work may begin where §7 allows. Per the P3 exit gate, regressions and the defects above are fixed before any new migration.

**Not verified:** anything on a physical phone (camera, OCR, speech, memory, the SRS §3 timings); the arm64 and four-ABI APKs; iOS; restoring a backup by hand; the 11 routes in §6 not in the tour; dark theme; reduced motion.

## 9. P1 receipt research — started in parallel (unchanged)

The scanner is already a substantial implementation (`docs/milestones/m3.md`): live Android scanning, manual and gallery capture, overlap joining, a deterministic English parser, arithmetic checks and review before saving. `src/domain/receipt/stitch.ts` requires at least two matching informative rows. `src/ai/receipt/ocr-provider.ts` selects bundled ML Kit Latin on Android; iOS has no approved provider. No rewrite is planned.

Blocked: the held-out benchmark, error attribution, curated lists and thresholds need the owner's consented receipts (about 30, at least 10 long); camera movement, blur, timing and memory need the reference phone. Until then P1 prepares the evaluation protocol and does not change capture, OCR, joining, reconciliation or parser rules.

## 10. P2 AI and voice research — started in parallel (unchanged)

The app imports a user-chosen GGUF file, checks it and the phone, and runs llama.rn locally, off by default and only for the category suggester (`docs/models.md`). Helpers are declared in `src/ai/helpers/manifests.ts`; the tool gateway allows only listed reads; workflows are fixed in `src/ai/workflows/definitions.ts`. One model loads at a time; Whisper and the LLM never load together; the LLM is excluded from voice. The Voice route is a placeholder; there is no `src/ai/speech` yet.

Blocked: runtime comparison on the phone, the Whisper and LLM memory test, and voice accuracy need the reference phone and Bangla, English and Banglish recordings. No engine or provider is chosen by this audit.

## 11. Commands and results

- `npm run test:sqlcipher` — passed, 16 tests, 40 s.
- `npm run verify` — passed, 94 suites, 2,323 passed, 1 skipped, 57 s.
- `npm audit` — 25 moderate, 0 high, 0 critical.
- `npx expo prebuild --platform android --no-install` — regenerated `android/` (version 0.3.0, version code 4).
- `(cd android && ./gradlew assembleRelease -PreactNativeArchitectures=x86_64)` — APK in 21 min, 109.9 MB.
- `aapt2 dump badging | dump permissions` on the APK — version and permissions as in §2; no `INTERNET`. `unzip -l` — no `.gguf`.
- `adb install -r` — installed over the debug client (same debug key).
- `adb shell am start -W -n com.tonmoy007.pocketledger/.MainActivity` — six runs after `pm clear`, as in §2.
- `adb shell dumpsys meminfo com.tonmoy007.pocketledger` — as in §2.
- `npm run e2e:smoke` — 17 of 17 on the release build.
- `npm run e2e:baseline` (`sh scripts/baseline-screens.sh`) — the whole script in one go: 96 screenshots, 10 min 46 s, no failures.
