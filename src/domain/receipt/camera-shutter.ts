/**
 * Takes photos one at a time, and recovers when the camera does not answer.
 *
 * A camera view fails for a moment while it starts, changes its picture size or comes back to the
 * front, and a photo that was cut off can leave the view refusing every later one. So a failed
 * photo is tried again after a pause, and a camera that keeps failing, or never answers, is
 * replaced by a new one before the user is told. Kept free of React and native modules.
 */

export type CaptureFailure = 'busy' | 'not_ready' | 'timeout' | 'capture' | 'save' | 'closed' | 'unknown';

export type ShutterResult<Photo> = { readonly ok: true; readonly photo: Photo } | { readonly ok: false; readonly reason: CaptureFailure };

/** Pauses before the second, third and fourth tries. The camera is replaced before the third. */
export const RETRY_DELAYS_MS: readonly number[] = [250, 0, 600];
const RESTART_BEFORE_TRY = 2;
/** A photo normally takes well under two seconds. */
export const CAPTURE_TIMEOUT_MS = 6000;
export const READY_TIMEOUT_MS = 5000;

const REASON_BY_CODE: Readonly<Record<string, CaptureFailure>> = {
  ERR_CAMERA_NOT_READY: 'busy',
  ERR_CAMERA_OUTPUT_NOT_READY: 'not_ready',
  ERR_CAMERA_IMAGE_CAPTURE: 'capture',
  ERR_IMAGE_CAPTURE_FAILED: 'capture',
  ERR_CAMERA_SAVING_IMAGE: 'save',
  ERR_CAMERA_UNMOUNTED: 'closed',
};

export function captureFailureOf(error: unknown): CaptureFailure {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  return (typeof code === 'string' ? REASON_BY_CODE[code] : undefined) ?? 'unknown';
}

export interface ShutterCamera<Photo, Options> {
  takePictureAsync(options: Options): Promise<Photo | undefined>;
}

export interface ShutterDeps<Photo> {
  /** Replaces the camera view. `setReady(true)` must follow once the new one is ready. */
  readonly restart: () => void;
  /** Called with a photo that arrived after it was given up on, so its file can be deleted. */
  readonly discard: (photo: Photo) => void;
}

export interface Shutter<Photo, Options> {
  /** Waits for its turn and for the camera. `isWanted` is asked before every try. */
  take(options: Options, isWanted?: () => boolean): Promise<ShutterResult<Photo>>;
  /** The camera view now on screen, or null when there is none. */
  attach(camera: ShutterCamera<Photo, Options> | null): void;
  setReady(ready: boolean): void;
  /** The screen is gone: nothing more is taken and no wait is left behind. */
  close(): void;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createShutter<Photo, Options>(deps: ShutterDeps<Photo>): Shutter<Photo, Options> {
  let camera: ShutterCamera<Photo, Options> | null = null;
  let ready = false;
  let closed = false;
  let waiting: (() => void)[] = [];
  let last: Promise<unknown> = Promise.resolve();

  const wake = () => {
    const callbacks = waiting;
    waiting = [];
    callbacks.forEach((callback) => callback());
  };

  const untilReady = (): Promise<void> => {
    if (ready || closed) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, READY_TIMEOUT_MS);
      waiting.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  };

  const tryOnce = async (options: Options): Promise<ShutterResult<Photo>> => {
    if (!camera) return { ok: false, reason: 'not_ready' };
    const asked = camera.takePictureAsync(options);

    return new Promise((resolve) => {
      let givenUp = false;
      const timer = setTimeout(() => {
        givenUp = true;
        resolve({ ok: false, reason: 'timeout' });
      }, CAPTURE_TIMEOUT_MS);
      asked.then(
        (photo) => {
          clearTimeout(timer);
          if (photo === undefined) resolve({ ok: false, reason: 'not_ready' });
          else if (givenUp || closed) {
            deps.discard(photo);
            resolve({ ok: false, reason: 'closed' });
          }
          else resolve({ ok: true, photo });
        },
        (error: unknown) => {
          clearTimeout(timer);
          resolve({ ok: false, reason: captureFailureOf(error) });
        },
      );
    });
  };

  const restart = () => {
    ready = false;
    deps.restart();
  };

  const run = async (options: Options, isWanted: () => boolean): Promise<ShutterResult<Photo>> => {
    let reason: CaptureFailure = 'closed';
    let restarted = false;
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
      if (attempt > 0) await pause(RETRY_DELAYS_MS[attempt - 1] ?? 0);
      if (closed || !isWanted()) return { ok: false, reason: 'closed' };
      // A camera that never answered will not answer the next photo either.
      if (!restarted && (attempt >= RESTART_BEFORE_TRY || reason === 'timeout')) {
        restarted = true;
        restart();
      }
      await untilReady();
      if (closed || !isWanted()) return { ok: false, reason: 'closed' };
      if (!ready) {
        reason = 'not_ready';
        continue;
      }
      const result = await tryOnce(options);
      if (result.ok) return result;
      reason = result.reason;
      if (reason === 'timeout' && restarted) break;
    }
    // The next photo, asked for by hand, starts with a new camera too.
    if (!closed && reason === 'timeout') restart();
    return { ok: false, reason };
  };

  return {
    take(options, isWanted = () => true) {
      const result = last.then(() => run(options, isWanted));
      last = result;
      return result;
    },
    attach(next) {
      camera = next;
    },
    setReady(next) {
      ready = next;
      if (next) wake();
    },
    close() {
      closed = true;
      wake();
    },
  };
}
