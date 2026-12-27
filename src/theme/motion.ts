/**
 * Motion tokens (docs/ui-rules.md §4). No bounce anywhere: timings ease out on a cubic curve, and a
 * finger let go settles with a critically damped spring. Only `transform` and `opacity` move.
 * The easing curve itself is `EASE_OUT` in `./easing` (it needs Reanimated).
 */
export const DURATION = {
  /** Keypad keys, buttons and icon buttons while pressed. */
  press: 100,
  /** A digit sliding into the amount. */
  digit: 120,
  /** Segmented buttons and chips switching. */
  filter: 180,
  /** A bottom sheet or modal coming in. */
  sheet: 220,
  /** A row added to or removed from a list. */
  list: 200,
} as const;

/**
 * Home's "Money tide" card (D-176). Ambient motion is not one of the UI-response timings above:
 * the waves drift linearly in long loops, the level eases to a new height after a save or a range
 * switch, and a save sends one sheen across. All of it is transform only, and none of it runs with
 * reduced motion on or while Home is out of view.
 */
export const TIDE = {
  /** One loop of the front wave, then of the back wave (they drift opposite ways). */
  driftFront: 9000,
  driftBack: 14000,
  /** The water level moving to a new share of income spent. */
  level: 600,
  /** The one-off sheen after a save. */
  sheen: 900,
} as const;

/** Skeleton loaders (docs/ui-rules.md §7): the placeholders breathe between full and `dim` opacity, and rest at `still` with reduced motion. */
export const SKELETON = { breath: 900, dim: 0.5, still: 0.7 } as const;

/** How far a pressed control dips. */
export const PRESS_SCALE = 0.96;

/** For a sheet or row let go after a drag. Damped so it does not overshoot. */
export const GESTURE_SPRING = { damping: 22, stiffness: 300, mass: 0.8 } as const;

/**
 * A row swiped left (D-254): it starts to follow after `start` px, shows `open` px of its action,
 * and acts by itself past `runShare` of its width. A flick back (px a second) closes it.
 */
export const SWIPE = { start: 16, open: 88, runShare: 0.6, flick: 1200 } as const;

/** A pressed ripple stays faint: the scale says "pressed" already. */
export const SUBTLE_RIPPLE = 'rgba(0,0,0,0.06)';

/**
 * Action buttons (docs/ui-rules.md §8, D-183 to D-193). A button shows nothing new for the first
 * `busyAfter` ms of work, so quick local saves never flash; once shown, the busy state stays at
 * least `busyMin` ms so it never flickers. The spinner sits at the button's right edge and turns
 * once per `spin` ms (slower with reduced motion: it is the only sign the work is still going).
 * A failed button nudges `nudgePx` sideways once, over `nudge` ms. A finished card leaves `doneHold`
 * ms after its check appears.
 */
export const ACTION = {
  busyAfter: 300,
  busyMin: 500,
  spin: 800,
  spinReduced: 2400,
  nudge: 180,
  nudgePx: 4,
  doneHold: 600,
} as const;
