# Better shopping, with the list on Home (2026-12-27)

Third batch from the owner's iPhone feedback of 2026-12-26: "improve shopping experience" and "reflect shopping items in dashboard". Decisions D-259 to D-261. No schema change, no migration, no new permission or library.

**Status: built, not accepted. Not run on an iPhone, an Android phone or an emulator.**

## What changed

- **Home** shows the list while something is on it, and items can be ticked there.
- **The list** is grouped by kind, with ticked items at the bottom. "eggs 12, milk, rice 5 kg" adds three items at once. Usual items are one-tap buttons while the box is empty.
- **Finish shopping** asks for the shop and the day too, fills in the total when every item has a price, and names the items on the entry.
- **Home** leaves out "Spending so far" when there is nothing to compare with. The owner circled that card without a comment, so this is a guess.

Asking which wallet paid comes with the wallets batch.

## Verification

| Check | Result |
|---|---|
| Type check, ESLint | Passed |
| Jest | 141 suites, 2,926 tests passed, 1 skipped, with the scanner work merged in and the host SQLCipher built |
| `expo export --platform ios` | The app's JavaScript bundles |
| The list, the Home card and the finish sheet with made-up items, drawn in a browser at 360 dp, English light and Bangla dark | Looked at |

## To check on the phones

- [ ] Home: the card appears after adding an item, ticks and Undo work, and it goes when the list is finished
- [ ] Type or paste several items with commas; the offered names complete the last one
- [ ] The groups, with long Bangla names and large text
- [ ] Finish: the shop's buttons, another day, the total filled in; the keyboard leaves Add expense in view on a small iPhone; Undo
- [ ] The calendar opens on top of the finish sheet
- [ ] `npm run e2e:shopping`
