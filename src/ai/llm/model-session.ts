import type { CatalogModel } from '@/ai/models/catalog';

import { withinPromptBudget, type CompletionRequest, type CompletionResult, type LoadedModel, type ModelRuntime } from './local-language-model';

/**
 * Where the bundled model file is and how it gets out of the APK (D-166). The app's adapter uses
 * expo-file-system; tests use a fake.
 */
export interface ModelFiles {
  /** True when this build carries the model as an APK asset. */
  bundled(model: CatalogModel): boolean;
  /** Size of the copy in private storage, or null when there is none. */
  copiedSize(model: CatalogModel): number | null;
  /** Path of the copy, for the runtime. */
  path(model: CatalogModel): string;
  freeBytes(): number;
  copy(model: CatalogModel): Promise<void>;
  remove(model: CatalogModel): Promise<void>;
}

export type ModelStatus = 'not_in_build' | 'not_copied' | 'copying' | 'ready' | 'loading' | 'loaded' | 'failed';

export type CopyResult = { readonly ok: true } | { readonly ok: false; readonly reason: 'not_in_build' | 'no_space' | 'copy_failed' | 'size_mismatch' };

export interface ModelSession {
  readonly model: CatalogModel;
  status(): ModelStatus;
  /** Copies the model out of the APK into private storage, once, after the user confirmed. */
  copyIn(): Promise<CopyResult>;
  /** Frees the copy (the APK keeps its own). Unloads first. */
  remove(): Promise<void>;
  /** Starts loading when the screen that may need the model opens (docs/models.md rule 4). Never waits. */
  warm(): void;
  /** Loads and waits; for the 10-second check only. Returns the load time in ms. */
  load(): Promise<number>;
  /**
   * One call within `budgetMs`. Null when the model is not loaded yet, busy, over the prompt
   * budget, slow or failing: the caller then takes its rules path.
   */
  complete(request: CompletionRequest, budgetMs: number): Promise<(CompletionResult & { readonly ms: number }) | null>;
  unload(): Promise<void>;
  subscribe(listener: () => void): () => void;
}

/** docs/models.md rule 5: unload after 2 minutes idle. */
export const IDLE_UNLOAD_MS = 2 * 60 * 1000;

export interface SessionDeps {
  readonly model: CatalogModel;
  readonly files: ModelFiles;
  readonly runtime: ModelRuntime;
  readonly now: () => number;
  readonly setTimer: (run: () => void, ms: number) => unknown;
  readonly clearTimer: (handle: unknown) => void;
}

export function createModelSession(deps: SessionDeps): ModelSession {
  const { model, files, runtime } = deps;
  let loaded: LoadedModel | null = null;
  let loading: Promise<LoadedModel> | null = null;
  let copying = false;
  let failed = false;
  /** The native call still running, even after its caller gave up at the budget. */
  let inflight: Promise<unknown> | null = null;
  let unloading: Promise<void> | null = null;
  let idle: unknown = null;
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((listener) => listener());

  const copied = () => files.copiedSize(model) === model.sizeBytes;

  const armIdle = () => {
    if (idle !== null) deps.clearTimer(idle);
    idle = deps.setTimer(() => {
      idle = null;
      void session.unload();
    }, IDLE_UNLOAD_MS);
  };

  const startLoad = (): Promise<LoadedModel> => {
    if (loaded !== null) return Promise.resolve(loaded);
    if (loading !== null) return loading;
    // A load asked for while the old context is being freed waits for that first.
    if (unloading !== null) return unloading.then(startLoad);
    failed = false;
    loading = runtime
      .load(files.path(model), model.contextTokens)
      .then((context) => {
        loaded = context;
        armIdle();
        return context;
      })
      .catch((error: unknown) => {
        failed = true;
        throw error;
      })
      .finally(() => {
        loading = null;
        changed();
      });
    changed();
    return loading;
  };

  const session: ModelSession = {
    model,
    status() {
      if (!files.bundled(model) && !copied()) return 'not_in_build';
      if (copying) return 'copying';
      if (!copied()) return 'not_copied';
      if (loaded !== null) return 'loaded';
      if (loading !== null) return 'loading';
      return failed ? 'failed' : 'ready';
    },
    async copyIn() {
      if (copied()) return { ok: true };
      if (!files.bundled(model)) return { ok: false, reason: 'not_in_build' };
      if (files.freeBytes() < model.minFreeBytes) return { ok: false, reason: 'no_space' };
      copying = true;
      changed();
      try {
        await files.copy(model);
      } catch {
        await files.remove(model).catch(() => undefined);
        return { ok: false, reason: 'copy_failed' };
      } finally {
        copying = false;
        changed();
      }
      if (!copied()) {
        await files.remove(model).catch(() => undefined);
        return { ok: false, reason: 'size_mismatch' };
      }
      return { ok: true };
    },
    async remove() {
      await session.unload();
      await files.remove(model);
      changed();
    },
    warm() {
      // A load that failed is not retried on every screen; Check again (load) tries once more.
      if (copied() && !failed && loaded === null && loading === null && unloading === null) startLoad().catch(() => undefined);
    },
    async load() {
      if (!copied()) throw new Error('Model not copied');
      failed = false;
      const started = deps.now();
      await startLoad();
      return Math.max(0, deps.now() - started);
    },
    async complete(request, budgetMs) {
      if (loaded === null || inflight !== null || unloading !== null || !withinPromptBudget(request)) return null;
      const context = loaded;
      armIdle();
      const started = deps.now();
      let timer: unknown = null;
      const call = context.complete(request);
      // Busy until the native call itself ends, not when the budget runs out: llama.rn takes one call at a time.
      const running = call.then(
        () => undefined,
        () => undefined,
      );
      inflight = running;
      void running.then(() => {
        if (inflight === running) inflight = null;
      });
      try {
        const timeout = new Promise<null>((resolve) => {
          timer = deps.setTimer(() => {
            context.stop().catch(() => undefined);
            resolve(null);
          }, budgetMs);
        });
        const result = await Promise.race([call, timeout]);
        if (result === null) return null;
        return { ...result, ms: Math.max(0, deps.now() - started) };
      } catch {
        return null;
      } finally {
        if (timer !== null) deps.clearTimer(timer);
      }
    },
    unload() {
      if (idle !== null) {
        deps.clearTimer(idle);
        idle = null;
      }
      if (unloading !== null) return unloading;
      const run = (async () => {
        const pending = loading;
        if (pending !== null) await pending.catch(() => undefined);
        // Never free a context while a call is still running in it.
        const running = inflight;
        if (running !== null) await running;
        const context = loaded;
        loaded = null;
        if (context !== null) await context.release().catch(() => undefined);
      })();
      unloading = run.finally(() => {
        unloading = null;
        changed();
      });
      return unloading;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return session;
}
