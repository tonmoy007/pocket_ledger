# Reports redesign, and no greeting on Home (2026-12-29)

Owner request: "redesign the report page and remove the goodmorning text in home page". Decisions D-284 to D-289. No migration, no new dependency, no change to any figure.

**Status: built, with unit tests. Looked at in a browser preview: the app's own screens on a real SQLite database with made-up entries, in light and dark, English and Bangla, at 360 and 390 wide. Nothing was run on a phone or an emulator.**

| Before | Now |
|---|---|
| A teal slab with a sentence for the comparison | Spent leads, three tiles, and two bars with dates and amounts |
| Ask Your Money took a third of the first view | One line; it opens when tapped |
| Two chart cards | One, with a switch; received has its own colour |
| Every category listed, two rows of switches | The five largest, one switch, "Show more" for the rest |
| Every idea listed | One, with "Show more" |
| Greeting and date on Home | The date alone at its small size, beside the settings button |

## To check on the phone

1. Reports, Month: amounts in the three tiles are whole, also for a large income.
2. Tap a day bar, then "See entries". Switch to "Last 6 months" and tap a month.
3. Tap Ask, type a question: the keyboard does not cover the box. The cross folds it again.
4. Swipe sideways on the figures: the period changes and the page does not jump.
5. `npm run e2e:reports`, `npm run e2e:ask` and `npm run e2e:insights`.
