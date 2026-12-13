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
- **Currency Formatting:** Render the currency symbol (`৳` / `$`) slightly smaller or muted relative to the primary integer so numbers scan effortlessly.

## 4. Motion Physics & Timing Tokens
- **Zero Bounce:** Never use bouncy or elastic springs. Use `Easing.out(Easing.cubic)` for timing, or `withSpring(val, { damping: 22, stiffness: 300, mass: 0.8 })` for gesture releases.
- **Durations:**
  - Keypad / `<Button>` / `<IconButton>` press: `100ms` (`scale: 0.96`)
  - `<SegmentedButtons>` / `<Chip>` filter switch: `180ms`
  - `<Portal>` + `<Modal>` / Bottom Sheet entry: `220ms`
  - List item add/remove (`LinearTransition`): `200ms`
- **GPU-Safe Properties:** Only animate `transform` (`translateX`, `translateY`, `scale`) and `opacity`. Never animate `height`, `width`, or `padding` directly unless handled by Reanimated Layout Animations.

## 5. Component-Specific Patterns
- **Filters & Time Ranges:** Use Paper's `<SegmentedButtons>` for *Daily / Weekly / Monthly* toggles and horizontal `<Chip mode="outlined">` pills for category filtering.
- **Quick-Add Expense Sheet:** Render inside a `<Portal>` with a custom Reanimated bottom sheet (`translateY` + backdrop `opacity`), paired with a custom numeric keypad and `expo-haptics` (`ImpactFeedbackStyle.Light`). Animate digit entry with a subtle vertical slide (`translateY: 6 -> 0`, `opacity: 0 -> 1`, `120ms`).
- **Receipt Scanner Review:** Present extracted merchant, total, and line items in a clean `<Card mode="outlined">` using `<TextInput mode="outlined" dense />` for quick inline edits, staggered in with `FadeInDown.duration(180)`.
- **Accessibility:** Respect `useReducedMotion()` from `react-native-reanimated` and disable non-essential transitions when enabled.

## 6. How this repo applies the rules

Notes that pin the rules to the installed versions and to earlier repo decisions (D-160 to D-165).

- **Tokens:** `src/theme/theme.ts` extends both Paper themes with `income`, `expense` and `pending`, each with `on…`, `…Container` and `on…Container`. Read them with `useAppColors()` or `useTheme<AppTheme>()`. Hex codes live only in `theme.ts`.
- **Motion tokens:** `src/theme/motion.ts` (`DURATION`, `PRESS_SCALE`, `GESTURE_SPRING`, `SUBTLE_RIPPLE`) and `src/theme/easing.ts` (`EASE_OUT`). Use them instead of typing numbers. `PressableScale` (`src/features/dashboard/motion.tsx`) gives the 100 ms, 0.96 press.
- **Reduced motion:** views with `entering`, `exiting` or `layout` go through `MotionView`, which drops them when reduced motion is on (it also avoids a Reanimated 4.7 bug that left rows invisible). Timed animations check `useReducedMotion()`.
- **Gestures:** react-native-gesture-handler is 3.3, where `Gesture.Pan()` and `Gesture.Tap()` are deprecated. Use the hook API (`usePanGesture`, `useTapGesture`) with `GestureDetector`. The app root is wrapped in `GestureHandlerRootView`.
- **Bottom sheets:** `src/components/bottom-sheet.tsx` (Portal, translateY plus backdrop opacity, drag down to close, Android Back closes).
- **Toasts:** `src/components/toaster.tsx` with `useToastStore`. One at a time, one action (usually Undo), 8 s with an action. sileo-native was considered and not adopted (D-164).
- **Amounts:** `MoneyText` (`src/components/money-text.tsx`) draws tabular digits and a smaller, muted ৳, and keeps the amount one string for screen readers and tests.
- **Fonts:** system fonts only (AGENTS.md §6), for Bangla shaping.
- **Lists:** the entries feed is a FlashList (`@shopify/flash-list` 2.x) of day headers and rows (`toFeedRows`), headers sticky.
- **Colour is never the only signal:** amounts keep their `+` / `−`, and tiles keep their words.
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
- **Busy buttons:** a Paper button's `loading` prop (Save, Restore and similar) still shows its small in-button indicator while an action runs. That is an action in progress, not a loading layout, and it stays until the owner says otherwise.
