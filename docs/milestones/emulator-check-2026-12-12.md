# Emulator check, 11 to 12 December 2026

Release build of `main` after session 8 (PR 21), plus the fixes below. Android 16 emulator (API 36, arm64), network off, release APK with no `INTERNET` permission. Emulator only: nothing here was run on a phone.

## Result

All 21 Maestro flows pass, each on its last run: smoke, habit, habit-h2, baki, reports, filters, home-dashboard, manual-entry, transactions-list, transaction-detail, categories, categories-groups, bills, backup, limits, insights, ask, receipt-live-ui, receipt-scan, receipt-attach, resume. e2e:baki, e2e:h2, e2e:ask, e2e:insights, e2e:limits, e2e:categories-groups and e2e:resume ran for the first time.

`npm run verify`: typecheck, lint and 2,154 tests pass (23 skipped, as before).

## App fixes

- **Remove animations.** With Android's "Remove animations" on, Reanimated could leave a view at the first frame of its entering animation (opacity 0), so list rows and result lines stayed invisible. Before the fix, a Categories hide-then-undo check failed 2 of 5 runs with animations off and 0 of 5 with them on. Every view with `entering`, `exiting` or `layout` now goes through `MotionView` (`src/components/motion-view.tsx`), which leaves those props out when the system asks for reduced motion. `tests/unit/motion-view.test.ts` fails on any raw use. After the fix, with all three animation scales at 0: categories passed 3 of 3 runs; habit and backup passed.
- **Reports › Ask.** With the keyboard open, the first tap on Ask only closed the keyboard. The Reports scroll view now has `keyboardShouldPersistTaps="handled"`.
- **Categories undo.** Paper's Snackbar starts its hide timer only when it first shows. A second change made while the first notice was up inherited the rest of the first one's 8 seconds, so its Undo could vanish early. Each notice now mounts its own Snackbar.
- **Settings.** The language buttons have test IDs (`settings-language-en`, `settings-language-bn`).

## Not app bugs

- **"Save needs two taps."** This was reported on 11 December and then withdrawn. The emulator had `hw.keyboard=yes`, so Gboard showed its small hardware-keyboard toolbar at the bottom centre of the screen, right over Save. The first tap went to the toolbar. Typing with `adb shell input text` also switches Gboard into that mode. The AVD now has `hw.keyboard=no`; the old `config.ini` is backed up. **Not verified:** whether a full soft keyboard covers the Save footer on a real phone (Android 15+ is edge-to-edge). Check this on the phone.
- **Flow failures.** Most came from new cards (Today's number, Plan it?, the Ask box) pushing targets off screen, and from Maestro's `hideKeyboard`, which on Android presses Back and can close a dialog. The flows now scroll to their targets. `pressKey: Enter` replaces `hideKeyboard` where a dialog or sheet is open. The receipt scan now accepts any "Other lines (n)" count, since line categories (session 6) mark some lines "Check".
