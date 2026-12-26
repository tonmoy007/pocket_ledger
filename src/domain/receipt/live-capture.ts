import type { ScanHint } from './scan-session';

/**
 * Pure rules for the live camera: which picture size to ask for, when the phone is steady
 * enough to take a frame, when a hint may change on screen, and when to suggest the light.
 * Kept free of React and native modules so they can be tested and tuned on real phones.
 */

/** A receipt that fills the frame width needs about 16 px per character; 1080 px gives about 22. */
export const MIN_SHORT_SIDE = 1080;
/** Above this, ML Kit gains nothing and every frame costs more to take, decode and read. */
export const MAX_SHORT_SIDE = 1600;

interface Size {
  readonly label: string;
  readonly long: number;
  readonly short: number;
}

function parseSize(label: string): Size | null {
  const match = /^(\d{2,5})x(\d{2,5})$/i.exec(label.trim());
  if (!match) return null;
  const a = Number(match[1]);
  const b = Number(match[2]);
  if (!(a > 0 && b > 0)) return null;
  return { label, long: Math.max(a, b), short: Math.min(a, b) };
}

/** Four by three is the sensor's own shape, so the photo shows what the preview showed. */
function isFourByThree(size: Size): boolean {
  return Math.abs(size.long * 3 - size.short * 4) <= size.short * 0.02;
}

/**
 * Picks the camera picture size for live scanning from the sizes the camera offers
 * ("4000x3000" and so on). Prefers the largest 4:3 size whose short side lies between
 * 1080 and 1600 px, then any size in that range, then the smallest size above it.
 * Returns null to keep the camera's default (full size) when nothing fits.
 */
export function choosePictureSize(available: readonly string[]): string | null {
  const sizes = available.map(parseSize).filter((size): size is Size => size !== null);
  const inRange = sizes.filter((size) => size.short >= MIN_SHORT_SIDE && size.short <= MAX_SHORT_SIDE);
  const byLargest = (a: Size, b: Size) => b.short - a.short || b.long - a.long;
  const best = [...inRange.filter(isFourByThree)].sort(byLargest)[0] ?? [...inRange].sort(byLargest)[0];
  if (best) return best.label;
  const above = sizes.filter((size) => size.short > MAX_SHORT_SIDE).sort((a, b) => a.short - b.short || a.long - b.long);
  return above[0]?.label ?? null;
}

/* ---------- Steadiness ---------- */

/** Angular speed (rad/s) under which a hand-held phone takes a sharp frame of small print. */
export const STEADY_RAD_PER_S = 0.3;
/** The phone must stay under that speed this long before a frame is taken. */
export const STEADY_FOR_MS = 150;
/** Moving for this long without a steady moment shows "Moving too fast". */
export const TOO_FAST_AFTER_MS = 1500;

/** Held still this long over a receipt, the scan starts by itself (D-252). */
export const START_STEADY_MS = 1000;

export interface MotionState {
  /** When the phone last became steady, or null while it is moving. */
  readonly steadySince: number | null;
  /** When the phone last started moving, or null while it is steady. */
  readonly movingSince: number | null;
}

export const INITIAL_MOTION: MotionState = { steadySince: null, movingSince: null };

/** Folds one gyroscope sample (rad/s on three axes) taken at `at` (ms) into the state. */
export function addMotionSample(state: MotionState, sample: { x: number; y: number; z: number }, at: number): MotionState {
  const speed = Math.hypot(sample.x, sample.y, sample.z);
  if (!Number.isFinite(speed)) return state;
  if (speed < STEADY_RAD_PER_S) {
    return { steadySince: state.steadySince ?? at, movingSince: null };
  }
  return { steadySince: null, movingSince: state.movingSince ?? at };
}

export function isSteady(state: MotionState, now: number): boolean {
  return state.steadySince !== null && now - state.steadySince >= STEADY_FOR_MS;
}

/**
 * True when the phone has been still long enough to start the scan without a tap. `since` is when
 * the wait began: opening the camera, or the last photo that showed nothing readable.
 */
export function isAimed(state: MotionState, since: number, now: number): boolean {
  return state.steadySince !== null && now - Math.max(state.steadySince, since) >= START_STEADY_MS;
}

export function isMovingTooFast(state: MotionState, now: number): boolean {
  return state.movingSince !== null && now - state.movingSince >= TOO_FAST_AFTER_MS;
}

/* ---------- Hints that do not flicker ---------- */

/** A calm hint replaces the one on screen only after this long, or two frames in a row. */
export const HINT_HOLD_MS = 800;
const HINT_CONFIRM_FRAMES = 2;
/** These matter at once: they ask the user to act, or say the scan is complete. */
const URGENT: ReadonlySet<ScanHint> = new Set<ScanHint>(['go_back_up', 'ready', 'full']);

export interface ShownHint {
  readonly shown: ScanHint;
  readonly candidate: ScanHint | null;
  readonly candidateFrames: number;
  readonly candidateSince: number;
}

export function showHint(initial: ScanHint, at: number): ShownHint {
  return { shown: initial, candidate: null, candidateFrames: 0, candidateSince: at };
}

/**
 * Decides which hint the screen shows after a frame suggested `next` at `at` (ms).
 * One unreadable frame should not flip "Move slowly down" to "Hold steady" and back.
 */
export function nextShownHint(state: ShownHint, next: ScanHint, at: number): ShownHint {
  if (next === state.shown) return { ...state, candidate: null, candidateFrames: 0 };
  if (URGENT.has(next) || state.shown === 'start_at_top') return showHint(next, at);
  const sameCandidate = state.candidate === next;
  const frames = sameCandidate ? state.candidateFrames + 1 : 1;
  const since = sameCandidate ? state.candidateSince : at;
  if (frames >= HINT_CONFIRM_FRAMES || at - since >= HINT_HOLD_MS) return showHint(next, at);
  return { ...state, candidate: next, candidateFrames: frames, candidateSince: since };
}

/* ---------- Light ---------- */

/** Frames in a row that read nothing, with the light off, before the light is suggested. */
export const DARK_FRAMES = 3;
/** EXIF BrightnessValue (APEX) below this is a dim scene for small thermal print. */
export const DIM_BRIGHTNESS = 0;

export interface LightState {
  readonly darkFrames: number;
}

export const INITIAL_LIGHT: LightState = { darkFrames: 0 };

/**
 * Counts frames that look too dark: EXIF brightness below the threshold when the camera
 * reports it, otherwise a frame in which nothing readable was found.
 */
export function addLightSample(state: LightState, frame: { readable: boolean; brightness: number | null }): LightState {
  const dark = frame.brightness !== null ? frame.brightness < DIM_BRIGHTNESS : !frame.readable;
  return { darkFrames: dark ? state.darkFrames + 1 : 0 };
}

export function shouldSuggestLight(state: LightState, torchOn: boolean): boolean {
  return !torchOn && state.darkFrames >= DARK_FRAMES;
}
