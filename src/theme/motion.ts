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

/** How far a pressed control dips. */
export const PRESS_SCALE = 0.96;

/** For a sheet or row let go after a drag. Damped so it does not overshoot. */
export const GESTURE_SPRING = { damping: 22, stiffness: 300, mass: 0.8 } as const;

/** A pressed ripple stays faint: the scale says "pressed" already. */
export const SUBTLE_RIPPLE = 'rgba(0,0,0,0.06)';
