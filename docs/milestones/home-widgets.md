# Home screen widgets (2026-12-23)

Owner request: a widget for the app, started ahead of P3's close ("start now"), with a progress bar that always shows monthly income vs expense, coloured success, warning, danger as it fills. Decisions D-198 to D-203. Android only. No schema change or migration.

**Status: built, not accepted. Not run on a phone or an emulator.** Checked with unit, integration and Kotlin tests, and by drawing the real layouts on a computer (below).

![Every size in light, dark and Bangla, drawn from the real layouts with sample text](./home-widgets-screens.png)

## What it does

- **Quick add** (2 × 1, 4 × 1, 4 × 2): Expense, Scan and Income; at 4 × 2 also the first three saved Quick add items. Never a figure.
- **Today** (2 × 2, 4 × 2): spent today and the income bar; at 4 × 2 also the month's spending and Scan. Amounts are hidden until Settings › Widgets › Show amounts is on; until then it shows the entry count and the bar.
- **Bar (D-200):** green below 70% of this month's income, amber from 70%, red from 90%, full and red past 100% with the true percent in words. Empty, with "No income this month", when there is none. It keeps its place at every size; on the shortest 2 × 2 the title moves under it.
- A tap opens the app at the right place and never saves anything.

## How it works

1. `src/services/widget-service.ts` reads the figures with the same code Home uses, at start, after a quick add, when a setting changes and when the app leaves the screen.
2. `src/services/widget-snapshot.ts` turns them into finished text for seven days, in the app's language. With amounts hidden, no amount is in it.
3. `modules/pocket-widgets` stores that text encrypted (AES-GCM, key in the Android Keystore) and draws it. It never opens the database.
4. An alarm that does not wake the phone moves to the next day; a clock, time zone or app update redraws. After seven days unopened, or if the file cannot be read, the widget says "Open PocketLedger to update" and its buttons keep working.
5. `app/+native-intent.ts` opens the keypad sheet for `pocketledger://quick-add` links.

## Verification

| Check | Result |
|---|---|
| Type check, ESLint | Passed |
| Jest, with the host SQLCipher built | 110 suites passed; 2,447 tests passed, 1 skipped |
| `./gradlew :pocket-widgets:testDebugUnitTest` | 16 passed: the ৳ of a hidden amount level with its dots; encryption round trip, wrong key, damaged file, a failed write clears the old text; the bar's four states; the bar uncut at every small size with 130% text; a day that was not prepared; links; the midnight alarm; month end and clock change |
| Drawn in 13 sizes and states, in light, dark, Bangla and 130% text | Looked at; found and fixed overlapping buttons on a short 4 × 2 and a bar squeezed out of the smallest 2 × 2 |
| `./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a` | BUILD SUCCESSFUL. `aapt2`: no `INTERNET`; the widgets module declares no permission; all three of its receivers are `exported=false`; the shrinker kept the module and its constructor |

## Still to check on a phone (OnePlus 8T)

- [ ] `npm run e2e:widgets`
- [ ] Add both widgets from Settings › Widgets and from the launcher; resize each
- [ ] Today matches Home after adding, editing, deleting, undoing and restoring
- [ ] The new day appears after midnight, after a restart and after a time zone change; OxygenOS battery saving does not stop it
- [ ] A tap from a closed app reaches the keypad in 3 seconds or less
- [ ] A half-typed entry survives a widget tap
- [ ] TalkBack reads both widgets; neither is offered on the lock screen

The midnight change is the main unknown: how soon after the screen turns on the new day appears can only be seen on a phone.
