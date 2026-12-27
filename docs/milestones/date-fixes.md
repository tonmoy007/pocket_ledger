# Date fixes (2026-12-26)

First batch from the owner's iPhone feedback of 2026-12-26: "date picker and recurring" and "report date select". Decisions D-245 to D-247. No schema change, no migration, no new permission or library.

**Status: built, not accepted. Not run on an iPhone, an Android phone or an emulator.**

## What was wrong

- Six screens opened the system date picker without saying how it should look, and closed it at the first change. That suits Android's dialog. On iPhone the picker stays on the page and reports every change, so it closed before the user was done.
- Occasions and the opening balance asked for a date typed as `YYYY-MM-DD`. Baki Khata offered only today and yesterday.
- Reports moved one period at a time, with no way to jump and no range of the user's own.
- Bills could be reached from Home, Settings and Capture, but not from Plan.

The iPhone cause was found by reading the code and the picker library, not by watching it on the phone.

## What changed

- **One date control** on nine places: the entry form, receipt review, the bill editor, next income (two places), both ends of a range, Occasions, Baki Khata and the opening balance.
- **Reports:** tap the title to jump; **Range** for any first and last day; swipe the figures sideways to move one period.
- **Plan:** Bills and repeating.

## Verification

| Check | Result |
|---|---|
| Type check, ESLint | Passed |
| Jest | 129 suites and 2,677 tests passed; 2 suites (38 tests) skipped because the host SQLCipher was not built here |
| `expo export --platform ios` | The app's JavaScript bundles |
| The month and year grids, the four report choices and the sheet around the calendar, drawn in a browser at 360 dp, English light and Bangla dark | Looked at; found and fixed "Custom" cut off in English (now "Range") and labels off centre in the grid. The calendar itself is Apple's and was not drawn |

## To check on the phones

- [ ] iPhone, English and Bangla, light and dark: open the date on each screen above, look through months, use the month and year wheel, Today, Yesterday, Done, Cancel
- [ ] iPhone: the calendar opens on top of the range dialog and of the occasion dialog, and the keyboard gives way to it
- [ ] iPhone SE size or large text: Done stays on the screen
- [ ] OnePlus: the same screens with the system dialog; Cancel changes nothing
- [ ] Reports: jump to a week, month and year; a custom range within a month, across months and across years; swipe both ways; scrolling still works from the figures
- [ ] The four choices above the report fit in Bangla
- [ ] The new icon (D-248) on the iPhone in light, dark and tinted, on Android also as a themed icon, and the opening screen
- [ ] `npm run e2e:reports`, `e2e:filters`, `e2e:h2`, `e2e:baki`, `e2e:bills`

Making an entry repeat ("Repeat this"), repeating income and one-time occasions are not part of this batch.
