import { readGguf, type ByteSource, type GgufInfo, type GgufProblem } from '@/ai/models/gguf';
import { checkPlan, newModelId, planModel, sameModel, toImportedModel, type ImportedModel, type ModelPlan, type PlanVerdict } from '@/ai/models/imported-model';

import { withinPromptBudget, type CompletionRequest, type CompletionResult, type LoadedModel, type ModelRuntime } from './local-language-model';

/** A file the user picked in the system file picker. Nothing is copied yet. */
export interface PickedFile {
  /** The picker's display name, untrusted: only shown, after cleaning. */
  readonly name: string | null;
  readonly source: ByteSource;
  /** The adapter's own handle on the file, opaque here. */
  readonly token: unknown;
}

/**
 * Where the imported model lives (D-178): one GGUF copy and its record in private storage, outside
 * every backup. The app's adapter uses expo-file-system; tests use a fake.
 */
export interface ModelFiles {
  /** The imported model, when its record reads back and its copy has the recorded size. */
  installed(): ImportedModel | null;
  /** Path of the copy, for the runtime. */
  path(model: ImportedModel): string;
  freeBytes(): number;
  /** Opens the system file picker. Null when the user backed out. */
  pick(): Promise<PickedFile | null>;
  /** Copies the picked file into private storage under a temporary name and opens the copy for reading. */
  copyToPart(picked: PickedFile): Promise<ByteSource>;
  /** SHA-256 of the temporary copy, hex. Recorded and matched against the tested models. */
  digestPart(): Promise<string>;
  /** Keeps the temporary copy as this model: renames it, writes the record last, removes any older model. */
  commit(model: ImportedModel): Promise<void>;
  discardPart(): Promise<void>;
  /** Removes every model file and the record. */
  remove(): Promise<void>;
  /** Bytes held by model files that belong to no record (a copy from the old bundled beta, a cut-short import). */
  leftoverBytes(): number;
}

export type ModelStatus = 'none' | 'importing' | 'ready' | 'loading' | 'loaded' | 'failed';

/** Where an import is, shown on the card so a slow phone visibly moves on (emulator run, 2026-12-13). */
export type ImportStep = 'copy' | 'verify' | 'fingerprint' | 'save';

export type InspectResult =
  | { readonly kind: 'canceled' }
  | { readonly kind: 'problem'; readonly problem: GgufProblem }
  | { readonly kind: 'ok'; readonly picked: PickedFile; readonly info: GgufInfo; readonly plan: ModelPlan };

export type ImportResult =
  | { readonly ok: true; readonly model: ImportedModel }
  | { readonly ok: false; readonly reason: 'no_space' | 'too_little_ram' | 'ram_unknown' | 'copy_failed' | 'changed' };

export interface ModelSession {
  /** The imported model, or null. */
  installed(): ImportedModel | null;
  status(): ModelStatus;
  /** The import's current step, or null when no import runs. */
  importStep(): ImportStep | null;
  /** Opens the picker and checks the file's header. Copies nothing. */
  inspect(): Promise<InspectResult>;
  /**
   * After the user confirmed: copies the file in, checks the copy's header again (it must be the
   * file that was shown), and keeps it in place of any earlier model.
   */
  importModel(picked: PickedFile, info: GgufInfo, totalRamBytes: number | null): Promise<ImportResult>;
  /** Unloads and removes the model and any leftover copy. */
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
  readonly files: ModelFiles;
  readonly runtime: ModelRuntime;
  readonly now: () => number;
  readonly setTimer: (run: () => void, ms: number) => unknown;
  readonly clearTimer: (handle: unknown) => void;
  /** For new model ids. */
  readonly random?: () => number;
}

export function createModelSession(deps: SessionDeps): ModelSession {
  const { files, runtime } = deps;
  let loaded: LoadedModel | null = null;
  let loading: Promise<LoadedModel> | null = null;
  let importing = false;
  let step: ImportStep | null = null;
  const enter = (next: ImportStep | null) => {
    step = next;
    changed();
  };
  /** Read once and after each change: the record is a small file, but status() runs on every render. */
  let model: ImportedModel | null | undefined;
  const current = (): ImportedModel | null => {
    if (model === undefined) {
      try {
        model = files.installed();
      } catch {
        model = null;
      }
    }
    return model;
  };
  const reread = () => {
    model = undefined;
  };
  let failed = false;
  /** The native call still running, even after its caller gave up at the budget. */
  let inflight: Promise<unknown> | null = null;
  let unloading: Promise<void> | null = null;
  let idle: unknown = null;
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((listener) => listener());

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
    const target = current();
    if (target === null) return Promise.reject(new Error('No model imported'));
    failed = false;
    loading = runtime
      .load(files.path(target), target.contextTokens)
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
    installed: current,
    status() {
      if (importing) return 'importing';
      if (current() === null) return 'none';
      if (loaded !== null) return 'loaded';
      if (loading !== null) return 'loading';
      return failed ? 'failed' : 'ready';
    },
    importStep: () => step,
    async inspect() {
      const picked = await files.pick();
      if (picked === null) return { kind: 'canceled' };
      const read = await readGguf(picked.source);
      if (!read.ok) return { kind: 'problem', problem: read.problem };
      return { kind: 'ok', picked, info: read.info, plan: planModel(read.info) };
    },
    async importModel(picked, info, totalRamBytes) {
      const plan = planModel(info);
      const verdict: PlanVerdict = checkPlan(plan, { totalRamBytes, freeBytes: files.freeBytes() });
      if (!verdict.ok) return { ok: false, reason: verdict.reason };
      importing = true;
      changed();
      try {
        // The old model leaves memory first: one model at a time, and its file is about to go.
        await session.unload();
        let copy: ByteSource;
        enter('copy');
        try {
          copy = await files.copyToPart(picked);
        } catch {
          await files.discardPart().catch(() => undefined);
          return { ok: false, reason: 'copy_failed' };
        }
        enter('verify');
        const again = await readGguf(copy);
        if (!again.ok || !sameModel(info, again.info)) {
          await files.discardPart().catch(() => undefined);
          return { ok: false, reason: 'changed' };
        }
        let sha256: string;
        enter('fingerprint');
        try {
          sha256 = (await files.digestPart()).toLowerCase();
        } catch {
          await files.discardPart().catch(() => undefined);
          return { ok: false, reason: 'copy_failed' };
        }
        const now = deps.now();
        const next = toImportedModel(again.info, plan, {
          sha256,
          id: newModelId(now, deps.random ?? Math.random),
          fileName: picked.name,
          importedAt: new Date(now).toISOString(),
        });
        enter('save');
        try {
          await files.commit(next);
        } catch {
          await files.discardPart().catch(() => undefined);
          reread();
          return { ok: false, reason: 'copy_failed' };
        }
        failed = false;
        reread();
        return { ok: true, model: next };
      } finally {
        importing = false;
        enter(null);
      }
    },
    async remove() {
      await session.unload();
      try {
        await files.remove();
      } finally {
        failed = false;
        reread();
        changed();
      }
    },
    warm() {
      // A load that failed is not retried on every screen; Check again (load) tries once more.
      if (current() !== null && !importing && !failed && loaded === null && loading === null && unloading === null) startLoad().catch(() => undefined);
    },
    async load() {
      if (current() === null) throw new Error('No model imported');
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
