/**
 * Every number behind limits and their alerts (D-113 to D-118), in one place so they are tuned
 * together. Percentages are whole numbers; money is integer poisha.
 */

/** Off by default: the owner asked for fewer cards. */
export const HALF_PERCENT = 50;
/** On by default. The meter turns amber from here; nothing is ever red. */
export const CLOSE_PERCENT = 80;
/** On by default. */
export const REACHED_PERCENT = 100;

/** Pace is checked only from this day of the month (1-based)… */
export const PACE_FROM_DAY_OF_MONTH = 7;
/** …or of the week, so one early purchase does not set it off. */
export const PACE_FROM_DAY_OF_WEEK = 3;
/** Pace fires when the projected period total is at least this much above the limit. */
export const PACE_ABOVE_PERCENT = 10;

/** "Usual" is the median of this many past full periods. */
export const USUAL_PERIODS = { month: 3, week: 4 } as const;
/** Suggested limits are rounded up to this step (৳500), and the stepper moves by it. */
export const LIMIT_STEP_MINOR = 50_000;

/** Defaults for a new limit. */
export const DEFAULT_ALERTS = { half: false, close: true, reached: true, pace: true } as const;
