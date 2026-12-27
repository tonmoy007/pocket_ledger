# Swipe, long tap and repeating entries (2026-12-27)

Second batch from the owner's iPhone feedback of 2026-12-26: "swap to delete and long tap menu" and the recurring part of "plan date picker and recurring". Also the space in the app's name. Decisions D-255 to D-257. No schema change, no migration, no new permission or library.

**Status: built, not accepted. Not run on an iPhone, an Android phone or an emulator.**

## What changed

- **Swipe left:** Delete on Entries, the shopping list and Baki Khata records; Stop on bills. Short shows the action, long does it. Undo every time.
- **Long tap:** on an entry: Edit, Add again today, Repeat this, Change category, Attach a receipt, Delete. Also on Home, Reports, the shopping list, bills and Baki Khata records.
- **Repeat this:** from the menu or the entry's page, the repeat form opens filled in, with the next date worked out from the entry's own date.
- **Income that repeats:** beside bills, with Received in place of Paid. Its date becomes the next income date.
- **Occasions** can be for one year only.
- **Name:** Pocket Ledger, with a space.

## Verification

| Check | Result |
|---|---|
| Type check, ESLint | Passed |
| Jest | 136 suites and 2,849 tests passed; 2 suites and 2 more tests (38 in all) skipped because the host SQLCipher was not built here |
| `expo export --platform ios` | The app's JavaScript bundles |
| Entry rows, short and long swipe with a mouse, the menu and an income reminder, drawn in a browser at 360 dp, English light and Bangla dark | Looked at. The other rows and the repeat form were not drawn |

## First emulator run (2026-12-27, API 36, beta 0.5.4)

- `e2e:rows` stopped at the long swipe: the row only opened. The flow was wrong, not the app. Maestro swiped 40% of the screen, and only a swipe past 60% of the row deletes. The flow now starts at the amount. Not run again yet.
- A swipe by hand across the full width ended on Home. The app has no page swipe on Entries. On Android with gesture navigation, a swipe that starts at the very edge is the system's Back, and Back from Entries is Home; that is the likely cause, not confirmed. The row itself starts 16 dp in, and a swipe from the amount stays clear of the edge.

## To check on the phones

- [ ] iPhone, over the installed app (it holds real data): the name under the icon is "Pocket Ledger" and the entries are all there
- [ ] Entries: short swipe, tap Delete, Undo; long swipe, Undo; the row does not open when a swipe ends
- [ ] Entries: scrolling up and down never opens a row; opening a second row closes the first
- [ ] iPhone: the swipe back from the left edge still works on Entries, bills and Baki Khata; Home's left swipe still opens Settings
- [ ] Long tap menu on every screen above, and each choice in it
- [ ] VoiceOver and TalkBack: the actions are offered on a row and work
- [ ] Repeat this on an expense and on an income; Received, Undo; the next income date on Home and Plan
- [ ] Bangla and large text: the swipe's label and the reminder's buttons fit
- [ ] `npm run e2e:rows`, `e2e:list`, `e2e:bills`, `e2e:shopping`, `e2e:baki`, `e2e:h2`
