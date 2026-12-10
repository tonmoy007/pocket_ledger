# Emulator check, 10 Dec 2026

First run of the release build and all Maestro flows on an Android emulator. Main at `b2dedfb` (PRs 11 to 14) plus the fixes on this branch.

**Environment:** macOS, Android emulator 36.2.12, AVD `LOS_Demo_API36` (Android 16, API 36, Google Play image, arm64, 4 GB RAM, 1080x2400). Release APK, arm64 only, built with `./gradlew assembleRelease` after a fresh `expo prebuild` (JDK 17, CMake 3.22.1). Test data only: no real ledger data.

## Results

| Check | Result |
|---|---|
| `aapt2 dump permissions` on the release APK | No `INTERNET`. Nothing new from `expo-sharing`. `SYSTEM_ALERT_WINDOW` and the storage permissions are still there (known, M4b) |
| `npm run verify` (jest with `--no-watchman`) | Typecheck, lint, 722 tests pass, 22 skipped (SQLCipher build not present locally) |
| e2e:smoke, e2e:entry, e2e:list, e2e:detail, e2e:home | Pass after the flow fixes below |
| e2e:reports, e2e:filters, e2e:bills | Pass (bills after a scroll fix) |
| e2e:backup | Pass: short passphrase refused, encrypted backup made, share sheet opens (Quick Share, Drive, Gmail), "Backup ready" shown, CSV export after its warning |
| e2e:camera, e2e:receipt | Pass (live scan UI; 3-photo long receipt from the gallery) |
| Logcat after all flows | No passphrase, merchant names, amounts or backup file names found (searched for the test values) |
| e2e:categories | Passes up to Hide; the Undo snackbar was gone before Maestro reached it on this emulator. Not an app failure as far as seen |

Device checks from `m1-safe-ledger.md`: 12 (permissions) and 9 (logcat, for the backup path only) done; 4 in part (the share sheet opens and lists Drive; saving to Drive not tried). Restore (1, 2, 3, 6, 8) was not run: it needs a backup file picked through the system picker, which the flows do not cover.

## Bugs found and fixed on this branch

- **Home "Spending so far" badge drawn as a solid dark blob, title squeezed to "Spend/ing so/far".** Paper's MD3 colours are `rgba(...)` strings; code appended a hex alpha (`color + '1F'`), which makes an invalid colour that Android draws opaque. The same pattern was in six places (Home today pill, period bar track, verdict badge, category icons; list and detail icons for uncategorised entries). New `withAlpha` in `src/theme/color.ts` handles hex and `rgb[a]()`. The badge now wraps under the title.
- **Category editor: Save and Cancel only reachable after scrolling past every icon and colour.** They now sit in a footer that stays in view.
- `tests/integration/receipt-service.test.ts` expected a UTC string from a local-time `Date`, so it failed outside UTC (the Mac is on UTC+6). Now uses `NOW.toISOString()`; checked in UTC, UTC−8 and UTC+14.
- Maestro flows written before the screens grew: smoke (encryption line below the Backup card), Home (category card below the fold), bills (recent list below the fold), categories (colours, Save, Merge, Hide below the fold), detail (typed "9" without focusing the amount, so nothing changed and Back left without asking).

## Found, not fixed

- **With the system "Remove animations" setting (animator duration scale 0), some Reanimated `entering` animations can leave items invisible.** Seen twice: Categories rows after an undo stayed blank (and absent from the accessibility tree) until animations were turned back on, and once the "Backup ready" line did not appear. Every animation uses `.reduceMotion(ReduceMotion.System)`, so this needs a closer look at how Reanimated 4 behaves at scale 0. It affects people who turn animations off for accessibility.
- The emulator itself became unresponsive after a long run (system server restarting, installs failing with "Broken pipe"); a cold boot fixed it. Earlier "System UI isn't responding" dialogs made the first flow runs fail at launch.
- Local tooling: watchman crashes (`libicudata.73.dylib` missing after a Homebrew icu4c update), so `npm test` without `--no-watchman` fails. `brew reinstall watchman` should fix it.

## Not verified

- Restore, kill-during-restore, low storage, CSV in Sheets/Excel.
- Bangla, dark mode, large text.
- Physical phone, iOS.
