# iPhone home screen widgets (2026-12-27)

Fifth and last batch from the owner's iPhone feedback of 2026-12-26: "ios widget". The same two widgets as on Android. Decisions D-267 and D-268. No migration, permission or network use. Two new libraries, in the iPhone app only: `expo-widgets` and `@expo/ui`.

**Status: built, not accepted. Pocket Ledger with these widgets has not been compiled in Xcode or run on an iPhone.**

![Sketch of both widgets in both sizes: hidden amounts, dark, Bangla](./iphone-widgets-sketch.png)

*A sketch: the widgets' real code ran, but a browser drew the result, not an iPhone. Sample figures.*

## What it does

| | Small | Medium |
|---|---|---|
| **Today** | Spent today and the income bar. A tap opens the app | Also this month's spending, Add an expense and Scan |
| **Quick add** | One button: add an expense | Expense, Scan, Income and the first three saved items |

A small iPhone widget can only have one tap target, by Apple's rule. A tap never saves anything. Amounts are hidden until Settings › Widgets › Show amounts is on.

## How it works

1. `widget-service.ts` and `widget-snapshot.ts` prepare the text as for Android.
2. `widget-bridge.ios.ts` turns it into one entry per day, each starting at midnight (`ios-widgets/timeline.ts`). iOS changes the day itself. After seven days unopened, Today says "Open Pocket Ledger to update".
3. `ios-widgets/today-widget.tsx` and `quick-add-widget.tsx` draw it. iOS runs them outside the app.

**Privacy:** the text is plain in the storage the app shares with its widgets, and can be part of an iPhone backup. Android encrypts it. While amounts are hidden none is written there; Settings › Widgets says so on the iPhone.

## Building

The app now has a second bundle, `com.tonmoy007.pocketledger.widgets`, and an app group. A free Apple account accepted an app group for a separate test app on 2026-12-27, but only after automatic signing, the team and `REGISTER_APP_GROUPS=YES` were set in the project and the workspace was opened once in Xcode. The plugin sets the first and last; the team and opening Xcode once are still by hand. Install over the existing app: it holds real data.

## Verification

| Check | Result |
|---|---|
| Type check, ESLint | Passed |
| Jest | 2,999 tests passed, 1 skipped, with the host SQLCipher built; after the last change the widget and settings tests ran again |
| The separate test app on the owner's iPhone | Its widget showed the number the app sent, so shared storage works with a free Apple account |
| Both widgets, both sizes, run in the script `expo-widgets` puts in the iPhone app | Drew without an error |
| `expo prebuild` | Widget target, app group on both targets and signing settings are there; nothing of `expo-widgets` in the Android project |
| `expo export`, both platforms | Bundles; the Android bundle holds no `@expo/ui` |

## To check on the iPhone

- [ ] The app builds, installs over the old one and keeps every entry
- [ ] Both widgets are in the gallery, in both sizes, and match the app after adding, editing and deleting
- [ ] Hidden amounts by default; the switch shows and hides them
- [ ] Every button opens the right place, from a closed and from a running app
- [ ] The new day appears after midnight
- [ ] Dark, tinted and clear home screens, Bangla, large text, VoiceOver
