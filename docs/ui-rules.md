# React Native Paper (MD3) Expense Tracker — UI & Motion Rules

Owner's standing design rules for Pocket Ledger (given 2026-12-12). Every screen and component change follows them.

## 1. Core Stack & Component Rules
- **UI Library:** Use `react-native-paper` (Material Design 3 / `MD3LightTheme` & `MD3DarkTheme`).
- **Animations:** Exclusively use `react-native-reanimated` (v3+) on the UI thread. Wrap Paper primitives with `Animated.createAnimatedComponent()` when animating layout or transforms. NEVER use legacy `Animated` from `react-native`.
- **Lists:** Use `@shopify/flash-list` for transaction feeds. Use Paper's `<List.Item>` or lightweight custom rows inside FlashList with fixed/predictable heights.
- **Gestures:** Use `react-native-gesture-handler` (`Gesture.Pan()`, `Gesture.Tap()`) for swipeable rows and bottom sheets.

## 2. React Native Paper (MD3) Styling & Hierarchy
- **Theme Tokens Only:** Always pull colors via `const theme = useTheme<AppTheme>()` (`theme.colors.surface`, `theme.colors.onSurfaceVariant`, `theme.colors.outlineVariant`). NEVER hardcode hex codes inside screen files.
- **Flat Surfaces Over Shadows:** For financial clarity, prefer `mode="outlined"` on `<Card>` components or flat `<Surface elevation={0}>` with a `1px` border (`borderColor: theme.colors.outlineVariant`) instead of heavy drop shadows (`elevation={2+}`).
- **Semantic Financial Colors:** Extend the Paper theme with custom semantic tokens (`theme.colors.income`, `theme.colors.expense`, `theme.colors.pending`). Reserve emerald green strictly for income/under-budget, coral/rose for expenses/over-budget, and amber for uncategorized/pending receipts.
- **Native-Feeling Touch Feedback:** On iOS or custom keypad/row interactions, prefer Reanimated scale feedback (`scale: 0.97`) over heavy Material ripples. Keep `<TouchableRipple>` subtle (`rippleColor="rgba(0,0,0,0.06)"`).

## 3. Typography & Financial Formatting
- **Tabular Numerals:** Every `<Text>` displaying currency amounts, percentages, or timestamps MUST include `style={{ fontVariant: ['tabular-nums'] }}`.
- **Paper Typography Scale:**
  - Hero Balance: `variant="displaySmall"` or `variant="headlineLarge"` (bold, `tabular-nums`)
  - Section Headers: `variant="titleMedium"`
  - Transaction Title / Merchant: `variant="bodyLarge"`
  - Date / Category Subtitle: `variant="bodySmall"` using `theme.colors.onSurfaceVariant`
- **Currency Formatting:** Render the currency symbol (`৳` / `$`) slightly smaller or muted relative to the primary integer so numbers scan effortlessly. The symbol is the user's setting (D-204): take it from `useTranslation().moneyFormat`, never write ৳ in a screen or a text.

## 4. Motion Physics & Timing Tokens
- **Zero Bounce:** Never use bouncy or elastic springs. Use `Easing.out(Easing.cubic)` for timing, or `withSpring(val, { damping: 22, stiffness: 300, mass: 0.8 })` for gesture releases.
- **Durations:**
  - Keypad / `<Button>` / `<IconButton>` press: `100ms` (`scale: 0.96`)
  - `<SegmentedButtons>` / `<Chip>` filter switch: `180ms`
  - `<Portal>` + `<Modal>` / Bottom Sheet entry: `220ms`
  - List item add/remove (`LinearTransition`): `200ms`
- **GPU-Safe Properties:** Only animate `transform` (`translateX`, `translateY`, `scale`) and `opacity`. Never animate `height`, `width`, or `padding` directly unless handled by Reanimated Layout Animations.

## 5. Component-Specific Patterns
- **Swipe from Home to Settings (iOS only, owner's request 2026-12-25):** a left swipe on Home opens Settings, from the side its gear is on, and the usual right swipe goes back. Android keeps its system Back gesture.
- **Swipe and long tap on a list row (D-255):** wrap the row in `SwipeRow` (`src/components/swipe-row.tsx`), at most one action, always with Undo and never a question first. Give the row a `RowMenu` (`src/components/row-menu.tsx`) with the same action in it, and spread `rowActionProps` on the row's `Pressable`, so a screen reader reaches everything a gesture does. On a screen that already uses a sideways swipe (Home, Reports), offer the menu only.
- **Dialogs beside a card, not in it:** Paper pads the bottom of `Card.Content` only when it is the card's last child, so a dialog or `Portal` after it leaves the last button on the card's edge. Put them next to the card in a fragment (`tests/unit/card-layout.test.ts`).
- **Which wallet (D-263):** use `WalletPicker` with `useWalletChoice` (`src/features/wallets/`), `line` in sheets and dialogs. Never ask in a way that blocks Save: "Not set" is always allowed.
- **Chips that can be chosen:** use `SelectChip` (`src/components/select-chip.tsx`), never a Paper `Chip` with `selected`: Paper's tint is too faint in the dark theme.
- **Filters behind a button (D-280):** where filters take more than one row, keep the first row and put the rest behind an outlined `tune-variant` button at its end. A hidden filter that is on stays in view.
- **Tiles in columns (D-281):** build each row as its own `View` with `flex: 1` tiles. Never `flexBasis` in percent with `flexGrow` in a wrapping row: the tiles then grow from their text and the gap moves from row to row.
- **Amounts on the right:** `MoneyText` with `textAlign: 'right'`. It passes the alignment to its symbol, because iOS aligns a line by its first piece.
- **Dates (D-245):** use `DatePicker` (`src/components/date-picker.tsx`), and `DateRangeDialog` for a first and last day. Never a typed date, never the system picker directly. Render it beside a dialog's `Portal`, or after the dialog inside it, so it opens on top. Pass `shortcuts={false}` where neither today nor yesterday is a likely answer.
- **Bottom sheets with a system wheel or calendar:** pass `dragToClose={false}` to `BottomSheet`, or its drag takes the wheel's.
- **Dialogs with a text field:** use `FormDialog` (and `FormDialogScroll` when the content is long), so the buttons stay above the keyboard on iOS.
- **Filters & Time Ranges:** Use Paper's `<SegmentedButtons>` for *Daily / Weekly / Monthly* toggles and horizontal `<Chip mode="outlined">` pills for category filtering.
- **Quick-Add Expense Sheet:** Render inside a `<Portal>` with a custom Reanimated bottom sheet (`translateY` + backdrop `opacity`), paired with a custom numeric keypad and `expo-haptics` (`ImpactFeedbackStyle.Light`). Animate digit entry with a subtle vertical slide (`translateY: 6 -> 0`, `opacity: 0 -> 1`, `120ms`).
- **Receipt Scanner Review:** Present extracted merchant, total, and line items in a clean `<Card mode="outlined">` using `<TextInput mode="outlined" dense />` for quick inline edits, staggered in with `FadeInDown.duration(180)`.
- **Accessibility:** Respect `useReducedMotion()` from `react-native-reanimated` and disable non-essential transitions when enabled.

## 6. How this repo applies the rules

Notes that pin the rules to the installed versions and to earlier repo decisions (D-160 to D-165).

- **Home screen widgets (D-198):** drawn by Android, not by React Native, so their colours live in `modules/pocket-widgets/android/src/main/res/values*/pocket_widget_colors.xml` as copies of `theme.ts`; `tests/unit/widget-native.test.ts` fails when they differ. The Today bar goes `income` → `pending` → `expense` as spending nears the month's income (owner, D-200); limits stay never red (D-117). The iPhone widgets (D-267, `src/services/ios-widgets`) are SwiftUI views written in TypeScript; they get the same colours from `src/theme/widget-colors.ts`.
- **Tokens:** `src/theme/theme.ts` extends both Paper themes with `income`, `expense` and `pending`, each with `on…`, `…Container` and `on…Container`. Read them with `useAppColors()` or `useTheme<AppTheme>()`. Hex codes live only in `theme.ts`.
- **Motion tokens:** `src/theme/motion.ts` (`DURATION`, `PRESS_SCALE`, `GESTURE_SPRING`, `SUBTLE_RIPPLE`) and `src/theme/easing.ts` (`EASE_OUT`). Use them instead of typing numbers. `PressableScale` (`src/features/dashboard/motion.tsx`) gives the 100 ms, 0.96 press.
- **Reduced motion:** views with `entering`, `exiting` or `layout` go through `MotionView`, which drops them when reduced motion is on (it also avoids a Reanimated 4.7 bug that left rows invisible). Timed animations check `useReducedMotion()`.
- **Gestures:** react-native-gesture-handler is 3.3, where `Gesture.Pan()` and `Gesture.Tap()` are deprecated. Use the hook API (`usePanGesture`, `useTapGesture`) with `GestureDetector`. The app root is wrapped in `GestureHandlerRootView`.
- **Bottom sheets:** `src/components/bottom-sheet.tsx` (Portal, translateY plus backdrop opacity, drag down to close, Android Back closes).
- **Toasts:** `src/components/toaster.tsx` with `useToastStore`. One at a time, one action (usually Undo), 8 s with an action. sileo-native was considered and not adopted (D-164).
- **Amounts:** `MoneyText` (`src/components/money-text.tsx`) draws tabular digits and a smaller, muted currency symbol, and keeps the amount one string for screen readers and tests.
- **Fonts:** system fonts only (AGENTS.md §6), for Bangla shaping.
- **Lists:** the entries feed is a FlashList (`@shopify/flash-list` 2.x) of day headers and rows (`toFeedRows`), headers sticky.
- **Colour is never the only signal:** a word says the direction (Spent, Received, Expense, Income, Bill, Borrowed); where no word does, a negative figure keeps its `−` (net, negative balance, day-header outflow, discount lines). Positive amounts never carry `+` (owner, 2026-12-18).
- **Ambient motion (D-176):** the only looping animation is Home's "Money tide" card (`src/features/dashboard/money-tide.tsx`). It uses `TIDE` from `motion.ts`, not `DURATION`: slow linear drifts and one eased level change, transform only, stopped with reduced motion and while Home is out of view. Don't add other looping backgrounds without the owner's say.
- **SVG:** react-native-svg draws static shapes (the money card's waves and pattern). Animate the `Animated.View` around an `Svg`, never the SVG's own props.

## 7. UX rules (owner, 2026-12-13)

Eight more standing rules from the owner. They sit on top of §1 to §6.

1. **Visual hierarchy:** make the key number the focal point and demote the rest. One display-size figure per card (on Home, the balance). Labels and secondary figures are smaller and muted.
2. **Proximity:** use tight spacing inside a group and more space between groups. A label sits close to its own number, and groups are separated by clear gaps, not by lines.
3. **Optical alignment:** centre icons by eye, not by bounding box. Arrows and wallet glyphs carry uneven weight, so nudge them where the box centre looks off, and check on screen.
4. **Tabular numbers:** use equal-width digits for amounts, prices, dates, timers and tables (`MoneyText`, or `fontVariant: ['tabular-nums']`).
5. **Skeleton loader:** while a screen loads, show placeholders shaped like the layout. Never a spinner (Home: `home-skeleton.tsx`).
6. **Empty state:** say what shows up here, plus one next step (a single button).
7. **Optimistic UI:** update instantly and roll back only on error. This rule does **not** override AGENTS.md "services persist first, then update the store", so it applies only where the write is local and fast. The UI moves at once (press, sheet closing, row appearing), and the saved row replaces it. If the write fails, the change is undone and an error toast says so. Never show a receipt or a model result as saved before it is.
8. **Progressive disclosure:** put the essentials first and keep advanced options collapsed. Each screen has one primary path, and the rest sits behind "More" or a section that expands.

Where this repo stands (2026-12-13):
- **Loading screens:** no screen draws a spinner. `StateView loading` shows a breathing, layout-shaped `PageSkeleton` (cards, or `skeleton="list"` for the entries list). Home, the entries list and its "load more" footer, the entry screen's category chips, the camera start, the model card's check and Ask's answer each have their own skeleton (`src/components/skeleton.tsx`, timing `SKELETON` in `motion.ts`). `tests/unit/no-spinners.test.ts` fails if an `ActivityIndicator` comes back.
- **Busy buttons:** an action in progress is not a loading layout, so a busy button keeps a spinner (owner, 2026-12-13). It is `ActionButton`'s own ring, not Paper's `loading` prop, which the same test now bans. See §8.

## 8. Action buttons: busy, done, failed (D-183 to D-193)

Every button that saves, removes or runs a job is an `ActionButton` (`src/components/action-button.tsx`). The screen keeps its own state and passes `status` (`idle`, `busy`, `done`, `failed`) and a `kind`. The button does the rest: labels, colour, spinner, haptic, screen reader.

- **Kinds (D-184):** `leave` (A, save and the screen closes; the next screen's toast confirms), `stay` (B, the button itself reads "Saved" until something changes), `remove` (C, a toast offers Undo), `confirm` (D, asked first, no undo), `job` (E, long work such as backup or export).
- **Spinner (D-183):** an 18 dp ring drawn by the button, 16 dp from its right edge, turning once every 800 ms (`ACTION.spin`). The busy label ("Saving…") stays centred; buttons keep 44 dp side padding so the label never runs under the ring. With `progress` (0 to 1) the ring fills instead and the label shows the percent.
- **Timing (D-185):** nothing changes for the first 300 ms (`ACTION.busyAfter`). Once shown, busy stays at least 500 ms (`ACTION.busyMin`). Labels swap in 120 ms with a 6 px slide. Colour is a layer fading in over 180 ms. Width never animates: all labels sit in one cell, so the widest sets the width. Only transform and opacity move.
- **Done (D-186, D-193):** the primary container colour with a check, never income emerald. `leave` closes at once and the next screen's toast says what was saved; `stay` keeps "Saved" until the next change; a finished card should leave 600 ms after its check (`ACTION.doneHold`; not wired yet: the Home bill card still leaves when Home reloads).
- **Failed (D-187):** the error container colour, an alert icon and words: "Couldn't save · Try again", or just "Try again" on a narrow button, with an optional reason line under it. The button stays pressable because it is the retry, and nudges once (4 px, 180 ms, no spring).
- **Haptics (D-188):** success notification for `leave`, `confirm` and `job`; a selection tick for `stay`; a light impact for `remove` and Undo; an error notification for any failure. Nothing when busy starts. Do not also call the haptics helpers for the same press.
- **Screen readers (D-189):** the button reports busy. `confirm` and `job` announce when they start; `stay`, `confirm` and `job` announce when done; every failure announces its reason. `leave` and `remove` leave the news to the toast.
- **Reduced motion (D-190):** no press scale, slide or nudge; labels and colours switch at once. The spinner keeps turning, slowly (2400 ms a turn), because it is the only sign the work is going on.
- **Toasts (D-191):** no screen draws a Paper `Snackbar`. Every message goes through the one `Toaster`, from a store (`useToastStore`) or from screen state with `useStateToast`. One at a time, one action, 8 s with an action, 4 s without. `tests/unit/no-spinners.test.ts` fails on `<Snackbar`.
- **Wording (D-192):** Bangla buttons say "সেভ", not "সংরক্ষণ". Undo is "ফিরিয়ে আনুন". Labels live under `action.*` in both language files.
- **Persist first** (AGENTS.md) still holds: `done` shows only after the write returns.

