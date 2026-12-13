import { ACTION } from '@/theme/motion';

/**
 * What the caller says about its action (docs/ui-rules.md §8):
 * - `idle`: nothing running, or the user changed something after a result.
 * - `busy`: the work is running.
 * - `done`: it worked and the button stays on screen to say so (patterns B and E).
 * - `failed`: it did not work; nothing was lost and the button is the retry.
 */
export type ActionStatus = 'idle' | 'busy' | 'done' | 'failed';

/**
 * The five patterns (D-184). They decide the haptic and what a screen reader hears.
 * - `leave`: save, then the screen or sheet closes and a toast confirms (A).
 * - `stay`: save and stay; the button says "Saved" (B).
 * - `remove`: remove at once, Undo in a toast (C).
 * - `confirm`: asked first, cannot be undone (D).
 * - `job`: a long job, maybe with progress (E).
 */
export type ActionKind = 'leave' | 'stay' | 'remove' | 'confirm' | 'job';

export type ActionHaptic = 'success' | 'selection' | 'light' | 'error';

/** One haptic per action (D-188): never when busy starts. */
export function hapticFor(kind: ActionKind, status: ActionStatus): ActionHaptic | null {
  if (status === 'failed') return 'error';
  if (status !== 'done') return null;
  if (kind === 'stay') return 'selection';
  if (kind === 'remove') return 'light';
  return 'success';
}

/**
 * What a screen reader is told when the button changes (D-189). Busy is spoken only for actions that
 * take a while (confirm, job); a result is spoken by the button only when no toast speaks for it
 * (stay, confirm, job). A failure is always spoken, with its reason.
 */
export function announcementFor(
  kind: ActionKind,
  view: ActionStatus,
  text: { readonly busy: string; readonly done?: string; readonly failed: string; readonly reason?: string },
): string | null {
  if (view === 'busy') return kind === 'confirm' || kind === 'job' ? text.busy : null;
  if (view === 'done') return kind === 'leave' || kind === 'remove' ? null : (text.done ?? null);
  if (view === 'failed') return text.reason ? `${text.reason} ${text.failed}` : text.failed;
  return null;
}

interface Timers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  now(): number;
}

const realTimers: Timers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
};

/**
 * Turns the caller's status into what the button shows (D-185): busy appears only after
 * `ACTION.busyAfter` ms, and once it has appeared it stays at least `ACTION.busyMin` ms before
 * the result replaces it. Work that ends inside the first 300 ms goes straight to its result.
 */
export class ActionGate {
  private view: ActionStatus = 'idle';
  private status: ActionStatus = 'idle';
  private shownAt = 0;
  private pending: unknown = null;

  constructor(
    private readonly onView: (view: ActionStatus) => void,
    private readonly timers: Timers = realTimers,
  ) {}

  current(): ActionStatus {
    return this.view;
  }

  set(status: ActionStatus): void {
    if (status === this.status) return;
    this.status = status;
    this.cancel();
    if (status === 'busy') {
      this.pending = this.timers.setTimeout(() => {
        this.pending = null;
        this.shownAt = this.timers.now();
        this.show('busy');
      }, ACTION.busyAfter);
      return;
    }
    if (this.view === 'busy') {
      const left = ACTION.busyMin - (this.timers.now() - this.shownAt);
      if (left > 0) {
        this.pending = this.timers.setTimeout(() => {
          this.pending = null;
          this.show(status);
        }, left);
        return;
      }
    }
    this.show(status);
  }

  dispose(): void {
    this.cancel();
  }

  private cancel(): void {
    if (this.pending !== null) this.timers.clearTimeout(this.pending);
    this.pending = null;
  }

  private show(view: ActionStatus): void {
    if (view === this.view) return;
    this.view = view;
    this.onView(view);
  }
}
