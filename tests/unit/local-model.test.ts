import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { z } from 'zod';

import { buildCategoryPrompt, readCategoryPick, MAX_MODEL_OPTIONS } from '@/ai/category/category-model-prompt';
import { route } from '@/ai/helpers/model-router';
import { runHelper, type HelperDefinition, type ModelAccess, type RunDeps } from '@/ai/helpers/run-helper';
import { createToolGateway } from '@/ai/helpers/tool-gateway';
import { governor, type PhoneState } from '@/ai/llm/governor';
import { MAX_OUTPUT_TOKENS, withinPromptBudget, type CompletionRequest, type LoadedModel, type ModelRuntime } from '@/ai/llm/local-language-model';
import { createModelAccess } from '@/ai/llm/model-access';
import { runModelCheck } from '@/ai/llm/model-check';
import { createModelSession, IDLE_UNLOAD_MS, type ModelFiles, type ModelSession, type PickedFile } from '@/ai/llm/model-session';
import { buildLinePrompt, buildShopPrompt, readShopPick } from '@/ai/lines/receipt-model-prompts';
import type { ByteSource } from '@/ai/models/gguf';
import { MIN_RAM_FLOOR_BYTES, TESTED_MODELS, type ImportedModel } from '@/ai/models/imported-model';
import { DEFAULT_AI_SETTINGS, aiSettingsSchema, isModelOn, type AiSettings } from '@/domain/ai/ai-settings';

import { bufferSource, buildGguf, tinyModelSpec } from '../helpers/gguf-builder';

const GB = 1024 * 1024 * 1024;
const phone = (overrides: Partial<PhoneState> = {}): PhoneState => ({ batteryLevel: 0.8, charging: false, lowPowerMode: false, totalRamBytes: 11 * GB, ...overrides });
const TEST_MODEL: ImportedModel = {
  id: 'm_test0001',
  name: 'Qwen3.5 0.8B',
  architecture: 'qwen35',
  mainType: 'Q4_0',
  parameterCount: 752_000_000,
  sizeBytes: 563_036_064,
  sha256: '57d1997790d1744fba5b40a7317df71ea5e2acee28c47e78f0cce39c0703f8cf',
  license: 'apache-2.0',
  expectedPeakBytes: 740 * 1024 * 1024,
  minRamBytes: MIN_RAM_FLOOR_BYTES,
  contextTokens: 512,
  importedAt: '2026-12-13T10:00:00.000Z',
};
const MODEL_ON: AiSettings = { ...DEFAULT_AI_SETTINGS, model: { on: true, modelId: TEST_MODEL.id, check: null } };

describe('no model in the app (D-179)', () => {
  const root = join(__dirname, '..', '..');

  it('builds llama.rn from source without bundling a model, and the beta script refuses a .gguf inside', () => {
    const app = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')) as { expo: { plugins: unknown[] } };
    expect(app.expo.plugins).toContain('./plugins/with-llama-rn');
    expect(JSON.stringify(app.expo.plugins)).not.toContain('with-bundled-model');
    expect(JSON.stringify(app)).not.toMatch(/\.gguf/);
    const llama = app.expo.plugins.find((entry) => Array.isArray(entry) && entry[0] === 'llama.rn') as [string, Record<string, boolean>] | undefined;
    expect(llama?.[1]).toMatchObject({ enableOpenCLAndHexagon: false });
    const plugin = readFileSync(join(root, 'plugins', 'with-llama-rn.js'), 'utf8');
    expect(plugin).toContain("'rnllamaBuildFromSource', 'true'");
    expect(plugin).not.toMatch(/assets|noCompress/);
    const beta = readFileSync(join(root, 'scripts', 'build-beta-apk.sh'), 'utf8');
    expect(beta).not.toContain('fetch');
    expect(beta).toContain("grep -qi '\\.gguf'");
    expect(readFileSync(join(root, '.gitignore'), 'utf8')).toMatch(/^\/models\/$/m);
  });

  it('keeps the desktop eval model in step with the tested-model note', () => {
    const script = readFileSync(join(root, 'scripts', 'fetch-eval-model.sh'), 'utf8');
    const hash = /SHA256="([0-9a-f]{64})"/.exec(script)?.[1];
    expect(hash !== undefined && TESTED_MODELS[hash] !== undefined).toBe(true);
  });
});

describe('governor (D-131)', () => {
  const limits = { batteryCutoff: 15, minRamBytes: MIN_RAM_FLOOR_BYTES };

  it('allows a phone with enough memory and battery', () => {
    expect(governor(phone(), limits)).toEqual({ allowed: true });
  });

  it('pauses below the cut-off unless charging, and in Battery Saver', () => {
    expect(governor(phone({ batteryLevel: 0.14 }), limits)).toEqual({ allowed: false, reason: 'battery_low' });
    expect(governor(phone({ batteryLevel: 0.15 }), limits)).toEqual({ allowed: true });
    expect(governor(phone({ batteryLevel: 0.05, charging: true }), limits)).toEqual({ allowed: true });
    expect(governor(phone({ batteryLevel: 0.3 }), { ...limits, batteryCutoff: 35 })).toEqual({ allowed: false, reason: 'battery_low' });
    expect(governor(phone({ lowPowerMode: true, charging: true }), limits)).toEqual({ allowed: false, reason: 'battery_saver' });
  });

  it('refuses phones under the RAM minimum or that do not say', () => {
    expect(governor(phone({ totalRamBytes: 4 * GB }), limits)).toEqual({ allowed: false, reason: 'too_little_ram' });
    expect(governor(phone({ totalRamBytes: 5.6 * GB }), limits)).toEqual({ allowed: true });
    expect(governor(phone({ totalRamBytes: null }), limits)).toEqual({ allowed: false, reason: 'ram_unknown' });
  });
});

describe('model switch in settings (D-167)', () => {
  it('is off by default and reads settings saved before the model as off', () => {
    expect(isModelOn(DEFAULT_AI_SETTINGS)).toBe(false);
    const old = { helpersOn: true, helpers: {}, workflows: {}, batteryCutoff: 15, showPhoneDetails: false };
    const parsed = aiSettingsSchema.parse(old);
    expect(isModelOn(parsed)).toBe(false);
  });

  it('needs the master switch too, and rejects a bad model id or check', () => {
    expect(isModelOn(MODEL_ON)).toBe(true);
    expect(isModelOn({ ...MODEL_ON, helpersOn: false })).toBe(false);
    expect(aiSettingsSchema.safeParse({ ...MODEL_ON, model: { on: true, modelId: '../x', check: null } }).success).toBe(false);
    expect(aiSettingsSchema.safeParse({ ...MODEL_ON, model: { on: true, modelId: 'm', check: null } }).success).toBe(false);
    expect(aiSettingsSchema.safeParse({ ...MODEL_ON, model: { on: true, modelId: TEST_MODEL.id, check: { loadMs: -1, tokensPerSecond: 1, answerMs: 1, checkedAt: '2026-12-12T00:00:00Z' } } }).success).toBe(false);
  });
});

describe('router model path (D-127)', () => {
  const base = { helperId: 'category_suggester' as const, settings: DEFAULT_AI_SETTINGS, script: 'latin' as const, hasModelPath: true };

  it('takes the model only when everything allows it', () => {
    expect(route({ ...base, model: 'ready' })).toEqual({ path: 'model', reason: 'model' });
    expect(route({ ...base, model: 'off' })).toEqual({ path: 'rules', reason: 'no_model' });
    expect(route({ ...base, model: 'blocked' })).toEqual({ path: 'rules', reason: 'governor' });
    expect(route({ ...base, hasModelPath: false, model: 'ready' })).toEqual({ path: 'rules', reason: 'no_model_path' });
  });

  it('keeps Bangla and Rules only on rules even when the model is ready', () => {
    expect(route({ ...base, script: 'bangla', model: 'ready' })).toEqual({ path: 'rules', reason: 'bangla' });
    expect(route({ ...base, settings: { ...DEFAULT_AI_SETTINGS, helpers: { category_suggester: { on: true, mode: 'rules_only' } } }, model: 'ready' })).toEqual({
      path: 'rules',
      reason: 'rules_only',
    });
  });
});

describe('category prompt (D-168)', () => {
  const categories = [
    { id: 'cat_food', name: 'Food' },
    { id: 'cat_transport', name: 'Transport' },
    { id: 'cat_bn', name: 'বাজার' },
    { id: 'cat_bills', name: 'Bills & utilities' },
  ];

  it('numbers only Latin category names and holds the answer to that list', () => {
    const prompt = buildCategoryPrompt('Pathao', 'ride home', categories);
    expect(prompt?.options.map((option) => option.id)).toEqual(['cat_food', 'cat_transport', 'cat_bills']);
    expect(prompt?.request.user).toBe('Payee: Pathao\nNote: ride home\nCategories:\n0. Food\n1. Transport\n2. Bills & utilities');
    expect(prompt?.request.jsonSchema).toEqual({
      type: 'object',
      properties: { pick: { type: 'integer', minimum: -1, maximum: 2 } },
      required: ['pick'],
      additionalProperties: false,
    });
    expect(prompt === null ? false : withinPromptBudget(prompt.request)).toBe(true);
    expect(prompt?.request.maxTokens).toBeLessThanOrEqual(MAX_OUTPUT_TOKENS);
  });

  it('asks nothing for Bangla-only text, empty text or fewer than two options', () => {
    expect(buildCategoryPrompt('', 'চাল ডাল', categories)).toBeNull();
    expect(buildCategoryPrompt('', '', categories)).toBeNull();
    expect(buildCategoryPrompt('Pathao', '', [{ id: 'cat_food', name: 'Food' }])).toBeNull();
  });

  it('clips long text and caps the list, keeping within the prompt budget', () => {
    const short = Array.from({ length: 30 }, (_, index) => ({ id: `c${index}`, name: `Cat ${index}` }));
    expect(buildCategoryPrompt('Pathao', '', short)?.options).toHaveLength(MAX_MODEL_OPTIONS);
    const many = Array.from({ length: 30 }, (_, index) => ({ id: `c${index}`, name: `Personal care items ${index}` }));
    const prompt = buildCategoryPrompt('x'.repeat(500), 'line one\nline two', many);
    if (prompt === null) throw new Error('expected a prompt');
    expect(withinPromptBudget(prompt.request)).toBe(true);
    expect(prompt.options.length).toBeGreaterThanOrEqual(2);
    expect(prompt.options.length).toBeLessThan(MAX_MODEL_OPTIONS);
    expect(prompt.options[0]?.id).toBe('c0');
    expect(prompt.request.user).toContain(`Payee: ${'x'.repeat(60)}\n`);
    expect(prompt.request.user).toContain('Note: line one line two');
  });

  it('rejects any answer that is not a number from the list', () => {
    const options = [
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
    ];
    expect(readCategoryPick('{"pick":1}', options)).toBe('b');
    expect(readCategoryPick('{"pick":-1}', options)).toBeNull();
    expect(readCategoryPick('{"pick":2}', options)).toBeNull();
    expect(readCategoryPick('{"pick":0.5}', options)).toBeNull();
    expect(readCategoryPick('{"pick":0,"amount":500}', options)).toBeNull();
    expect(readCategoryPick('Food', options)).toBeNull();
  });
});

class Timers {
  private next = 1;
  readonly pending = new Map<number, () => void>();
  set = (run: () => void) => {
    const id = this.next++;
    this.pending.set(id, run);
    return id;
  };
  clear = (handle: unknown) => {
    this.pending.delete(handle as number);
  };
  fireAll() {
    const runs = [...this.pending.values()];
    this.pending.clear();
    runs.forEach((run) => run());
  }
}

interface FakeState {
  installed: ImportedModel | null;
  free?: number;
  /** What the copy reads back as; the picked file by default. */
  copyAs?: Buffer;
  copyFails?: boolean;
  commitFails?: boolean;
  leftover?: number;
}

type FakeFiles = ModelFiles & { removed: number; discarded: number; committed: ImportedModel[]; picks: (PickedFile | null)[] };

function fakeFiles(state: FakeState): FakeFiles {
  let part: Buffer | null = null;
  const files: FakeFiles = {
    removed: 0,
    discarded: 0,
    committed: [],
    picks: [],
    installed: () => state.installed,
    path: (model) => `/data/models/${model.id}.gguf`,
    freeBytes: () => state.free ?? 10 * GB,
    pick: async () => files.picks.shift() ?? null,
    copyToPart: async (picked) => {
      if (state.copyFails === true) throw new Error('disk');
      part = state.copyAs ?? (picked.token as Buffer);
      return bufferSource(part);
    },
    digestPart: async () => 'AB'.repeat(32),
    commit: async (model) => {
      if (state.commitFails === true) throw new Error('disk');
      files.committed.push(model);
      state.installed = model;
      part = null;
    },
    discardPart: async () => {
      files.discarded += 1;
      part = null;
    },
    remove: async () => {
      files.removed += 1;
      state.installed = null;
      state.leftover = 0;
    },
    leftoverBytes: () => state.leftover ?? 0,
  };
  return files;
}

function picked(buffer: Buffer, name = 'tiny.gguf'): PickedFile {
  const source: ByteSource = bufferSource(buffer);
  return { name, source, token: buffer };
}

interface FakeModel extends LoadedModel {
  stopped: number;
  released: number;
  requests: CompletionRequest[];
}

function fakeRuntime(answer: (request: CompletionRequest) => Promise<string>, fail = false): ModelRuntime & { loads: number; model: FakeModel } {
  const model: FakeModel = {
    stopped: 0,
    released: 0,
    requests: [],
    complete: async (request) => {
      model.requests.push(request);
      return { text: await answer(request), promptTokens: 90, outputTokens: 6, tokensPerSecond: 40 };
    },
    stop: async () => {
      model.stopped += 1;
    },
    release: async () => {
      model.released += 1;
    },
  };
  const runtime = {
    loads: 0,
    model,
    load: async () => {
      runtime.loads += 1;
      if (fail) throw new Error('bad file');
      return model;
    },
  };
  return runtime;
}

function session(files: ModelFiles, runtime: ModelRuntime, timers = new Timers()): ModelSession {
  let clock = 0;
  return createModelSession({ files, runtime, now: () => (clock += 100), setTimer: timers.set, clearTimer: timers.clear, random: () => 0.25 });
}

const request: CompletionRequest = { system: 'Pick one.', user: 'Payee: x', jsonSchema: {}, maxTokens: 12 };

describe('model session', () => {
  it('has no model until one is imported, and does nothing when the picker is closed', async () => {
    const files = fakeFiles({ installed: null });
    const s = session(files, fakeRuntime(async () => ''));
    expect(s.status()).toBe('none');
    expect(s.installed()).toBeNull();
    expect(await s.inspect()).toEqual({ kind: 'canceled' });
    await expect(s.load()).rejects.toThrow();
  });

  it('reads the picked file before any copy, and reports a file that is not a model', async () => {
    const files = fakeFiles({ installed: null });
    const s = session(files, fakeRuntime(async () => ''));
    files.picks.push(picked(Buffer.from('not a model at all, just some text here')));
    expect(await s.inspect()).toEqual({ kind: 'problem', problem: 'not_gguf' });
    files.picks.push(picked(buildGguf(tinyModelSpec({ cut: 10 }))));
    expect(await s.inspect()).toEqual({ kind: 'problem', problem: 'truncated' });
    expect(files.committed).toEqual([]);
  });

  it('imports after the check: copies, reads the copy again, records its hash, and is ready', async () => {
    const files = fakeFiles({ installed: null });
    const s = session(files, fakeRuntime(async () => ''));
    files.picks.push(picked(buildGguf(tinyModelSpec())));
    const inspected = await s.inspect();
    if (inspected.kind !== 'ok') throw new Error('expected a model');
    expect(inspected.info.name).toBe('Tiny Test 1M');
    expect(files.committed).toEqual([]);
    const steps: (string | null)[] = [];
    s.subscribe(() => {
      const step = s.importStep();
      if (steps[steps.length - 1] !== step) steps.push(step);
    });
    const result = await s.importModel(inspected.picked, inspected.info, 8 * GB);
    expect(result).toMatchObject({ ok: true, model: { name: 'Tiny Test 1M', sha256: 'ab'.repeat(32), contextTokens: 512 } });
    expect(steps).toEqual([null, 'copy', 'verify', 'fingerprint', 'save', null]);
    expect(s.importStep()).toBeNull();
    expect(files.committed).toHaveLength(1);
    expect(s.status()).toBe('ready');
    expect(s.installed()?.id).toMatch(/^m_/);
  });

  it('refuses before copying when memory or storage is short', async () => {
    const file = buildGguf(tinyModelSpec());
    const files = fakeFiles({ installed: null, free: 10 });
    const s = session(files, fakeRuntime(async () => ''));
    files.picks.push(picked(file));
    const inspected = await s.inspect();
    if (inspected.kind !== 'ok') throw new Error('expected a model');
    expect(await s.importModel(inspected.picked, inspected.info, 8 * GB)).toEqual({ ok: false, reason: 'no_space' });
    expect(await s.importModel(inspected.picked, inspected.info, 3 * GB)).toEqual({ ok: false, reason: 'too_little_ram' });
    expect(await s.importModel(inspected.picked, inspected.info, null)).toEqual({ ok: false, reason: 'ram_unknown' });
    expect(files.committed).toEqual([]);
  });

  it('drops a copy that fails or does not match the file that was shown, and keeps the old model', async () => {
    const file = buildGguf(tinyModelSpec());
    const changed = buildGguf(tinyModelSpec({ tensors: [{ name: 'w', dims: [64, 64], type: 2 }] }));
    for (const [state, reason] of [
      [{ installed: TEST_MODEL, copyFails: true }, 'copy_failed'],
      [{ installed: TEST_MODEL, copyAs: changed }, 'changed'],
      [{ installed: TEST_MODEL, copyAs: file.subarray(0, file.length - 5) }, 'changed'],
      [{ installed: TEST_MODEL, commitFails: true }, 'copy_failed'],
    ] as const) {
      const files = fakeFiles({ ...state });
      const s = session(files, fakeRuntime(async () => ''));
      files.picks.push(picked(file));
      const inspected = await s.inspect();
      if (inspected.kind !== 'ok') throw new Error('expected a model');
      expect(await s.importModel(inspected.picked, inspected.info, 8 * GB)).toEqual({ ok: false, reason });
      expect(files.discarded).toBe(1);
      expect(s.installed()).toBe(TEST_MODEL);
      expect(s.status()).toBe('ready');
    }
  });

  it('unloads the old model before replacing it', async () => {
    const files = fakeFiles({ installed: TEST_MODEL });
    const runtime = fakeRuntime(async () => '{}');
    const s = session(files, runtime);
    await s.load();
    expect(s.status()).toBe('loaded');
    files.picks.push(picked(buildGguf(tinyModelSpec())));
    const inspected = await s.inspect();
    if (inspected.kind !== 'ok') throw new Error('expected a model');
    await s.importModel(inspected.picked, inspected.info, 8 * GB);
    expect(runtime.model.released).toBe(1);
    expect(s.installed()?.name).toBe('Tiny Test 1M');
    expect(s.status()).toBe('ready');
  });

  it('answers null until loaded, then answers within budget', async () => {
    const runtime = fakeRuntime(async () => '{"pick":0}');
    const s = session(fakeFiles({ installed: TEST_MODEL }), runtime);
    expect(await s.complete(request, 2000)).toBeNull();
    s.warm();
    await Promise.resolve();
    await Promise.resolve();
    expect(s.status()).toBe('loaded');
    expect(await s.complete(request, 2000)).toMatchObject({ text: '{"pick":0}', tokensPerSecond: 40 });
    expect(runtime.loads).toBe(1);
  });

  it('refuses a prompt over the budget without calling the model', async () => {
    const runtime = fakeRuntime(async () => '{}');
    const s = session(fakeFiles({ installed: TEST_MODEL }), runtime);
    await s.load();
    expect(await s.complete({ ...request, user: 'x'.repeat(700) }, 2000)).toBeNull();
    expect(await s.complete({ ...request, maxTokens: 64 }, 2000)).toBeNull();
    expect(runtime.model.requests).toHaveLength(0);
  });

  it('stops a slow answer at the budget and gives null', async () => {
    const timers = new Timers();
    const runtime = fakeRuntime(() => new Promise<string>(() => undefined));
    const s = session(fakeFiles({ installed: TEST_MODEL }), runtime, timers);
    await s.load();
    const pending = s.complete(request, 2000);
    await Promise.resolve();
    // Fires the budget timer (and the idle timer, which unloads).
    timers.fireAll();
    expect(await pending).toBeNull();
    expect(runtime.model.stopped).toBe(1);
  });

  it('unloads after 2 minutes idle, and remove frees the copy', async () => {
    const timers = new Timers();
    const files = fakeFiles({ installed: TEST_MODEL });
    const runtime = fakeRuntime(async () => '{}');
    const s = session(files, runtime, timers);
    await s.load();
    expect(IDLE_UNLOAD_MS).toBe(120_000);
    timers.fireAll();
    await new Promise((resolve) => setImmediate(resolve));
    expect(runtime.model.released).toBe(1);
    expect(s.status()).toBe('ready');
    await s.remove();
    expect(files.removed).toBe(1);
    expect(s.status()).toBe('none');
  });

  it('reports a failed load and lets the check say so', async () => {
    const s = session(fakeFiles({ installed: TEST_MODEL }), fakeRuntime(async () => '', true));
    expect(await runModelCheck(s, () => new Date('2026-12-12T10:00:00Z'))).toEqual({ ok: false, reason: 'load_failed' });
    expect(s.status()).toBe('failed');
  });

  it('runs the 10-second check on a synthetic prompt and records times only', async () => {
    const runtime = fakeRuntime(async () => '{"pick":1}');
    const s = session(fakeFiles({ installed: TEST_MODEL }), runtime);
    const result = await runModelCheck(s, () => new Date('2026-12-12T10:00:00Z'));
    expect(result).toEqual({ ok: true, picked: 'transport', check: { loadMs: 100, tokensPerSecond: 40, answerMs: 100, checkedAt: '2026-12-12T10:00:00.000Z' } });
    expect(runtime.model.requests[0]?.user).toContain('Pathao ride');
  });
});

describe('model access', () => {
  const copied = () => fakeFiles({ installed: TEST_MODEL });

  it('is off until the user turns it on, and blocked by the governor', async () => {
    const s = session(copied(), fakeRuntime(async () => '{}'));
    expect(await createModelAccess(s, () => DEFAULT_AI_SETTINGS, async () => phone()).availability()).toBe('off');
    expect(await createModelAccess(s, () => MODEL_ON, async () => phone({ batteryLevel: 0.05 })).availability()).toBe('blocked');
    expect(await createModelAccess(s, () => ({ ...MODEL_ON, model: { on: true, modelId: 'other_model', check: null } }), async () => phone()).availability()).toBe('off');
  });

  it('is off when the copy is missing, and starts loading when ready', async () => {
    const missing = session(fakeFiles({ installed: null }), fakeRuntime(async () => '{}'));
    expect(await createModelAccess(missing, () => MODEL_ON, async () => phone()).availability()).toBe('off');
    const runtime = fakeRuntime(async () => '{}');
    const s = session(copied(), runtime);
    expect(await createModelAccess(s, () => MODEL_ON, async () => phone()).availability()).toBe('ready');
    expect(runtime.loads).toBe(1);
  });
});

describe('runHelper with a model path', () => {
  const gateway = createToolGateway({ category_list: async () => ['cat_food'] });
  const helper: HelperDefinition<string, string[]> = {
    id: 'category_suggester',
    output: z.array(z.string().max(12)),
    rules: async () => ['rules'],
    model: async (_input, _tools, ask) => {
      const answer = await ask({ system: 's', user: 'u', jsonSchema: {}, maxTokens: 8 });
      return answer === null ? { output: ['rules'], source: 'rules_after_model' } : { output: [answer.text], source: 'model' };
    },
  };
  const access = (text: string | null, availability: 'ready' | 'off' | 'blocked' = 'ready'): ModelAccess & { budgets: number[] } => {
    const budgets: number[] = [];
    return {
      budgets,
      availability: async () => availability,
      complete: async (_request, budgetMs) => {
        budgets.push(budgetMs);
        return text === null ? null : { text, promptTokens: 1, outputTokens: 1, tokensPerSecond: 1 };
      },
    };
  };
  const deps = (model: ModelAccess | undefined, events: unknown[] = []): RunDeps => ({
    settings: DEFAULT_AI_SETTINGS,
    gateway,
    stats: { record: async (id, event) => void events.push({ id, ...event }) },
    now: () => 0,
    model,
  });

  it('uses the model answer within the manifest budget', async () => {
    const model = access('picked');
    expect(await runHelper(helper, 'x', 'latin', deps(model))).toEqual({ status: 'done', path: 'model', reason: 'model', output: ['picked'], ms: 0 });
    expect(model.budgets).toEqual([2000]);
  });

  it('falls back to rules silently and counts it', async () => {
    const events: unknown[] = [];
    expect(await runHelper(helper, 'x', 'latin', deps(access(null), events))).toMatchObject({ status: 'done', path: 'rules', output: ['rules'] });
    expect(events).toEqual([{ id: 'category_suggester', ran: true, fellBack: true, ms: 0 }]);
    // An answer outside the schema is never shown.
    expect(await runHelper(helper, 'x', 'latin', deps(access('far too long for the schema')))).toMatchObject({ status: 'done', path: 'rules', output: ['rules'] });
  });

  it('never asks the model for Bangla, when off, or without model access', async () => {
    const model = access('picked');
    expect(await runHelper(helper, 'x', 'bangla', deps(model))).toMatchObject({ path: 'rules', reason: 'bangla' });
    expect(await runHelper(helper, 'x', 'latin', deps(access('picked', 'off')))).toMatchObject({ path: 'rules', reason: 'no_model' });
    expect(await runHelper(helper, 'x', 'latin', deps(undefined))).toMatchObject({ path: 'rules', reason: 'no_model_path' });
    expect(model.budgets).toEqual([]);
  });
});

describe('model session under load and unload (review fixes)', () => {
  const copied = () => fakeFiles({ installed: TEST_MODEL });

  it('stays busy until a call past its budget really ends, and frees the model only after it', async () => {
    const timers = new Timers();
    let finish: (text: string) => void = () => undefined;
    const runtime = fakeRuntime(() => new Promise<string>((resolve) => (finish = resolve)));
    const s = session(copied(), runtime, timers);
    await s.load();
    const first = s.complete(request, 2000);
    await Promise.resolve();
    timers.fireAll();
    expect(await first).toBeNull();
    // The native call is still running: no second call, and an unload waits for it.
    expect(await s.complete(request, 2000)).toBeNull();
    expect(runtime.model.requests).toHaveLength(1);
    const unloading = s.unload();
    await new Promise((resolve) => setImmediate(resolve));
    expect(runtime.model.released).toBe(0);
    finish('{"pick":0}');
    await unloading;
    expect(runtime.model.released).toBe(1);
  });

  it('does not start a load while unloading, and loads again after', async () => {
    let release: () => void = () => undefined;
    const runtime = fakeRuntime(async () => '{}');
    runtime.model.release = () => new Promise<void>((resolve) => (release = resolve));
    const s = session(copied(), runtime);
    await s.load();
    const unloading = s.unload();
    s.warm();
    expect(runtime.loads).toBe(1);
    const loading = s.load();
    release();
    await unloading;
    await loading;
    expect(runtime.loads).toBe(2);
    expect(s.status()).toBe('loaded');
  });

  it('does not retry a failed load on every screen; access reads it as off until checked again', async () => {
    const runtime = fakeRuntime(async () => '{}', true);
    const s = session(copied(), runtime);
    await expect(s.load()).rejects.toThrow();
    s.warm();
    expect(runtime.loads).toBe(1);
    expect(await createModelAccess(s, () => MODEL_ON, async () => phone()).availability()).toBe('off');
    expect(runtime.loads).toBe(1);
    await expect(s.load()).rejects.toThrow();
    expect(runtime.loads).toBe(2);
  });

  it('fails the check when the load alone used the 10 seconds, and never records a speed that is not a number', async () => {
    let clock = 0;
    const slow = createModelSession({
      files: copied(),
      runtime: fakeRuntime(async () => '{"pick":1}'),
      now: () => (clock += 11_000),
      setTimer: new Timers().set,
      clearTimer: () => undefined,
    });
    expect(await runModelCheck(slow, () => new Date())).toEqual({ ok: false, reason: 'too_slow' });

    const odd = fakeRuntime(async () => '{"pick":1}');
    const inner = odd.model.complete;
    odd.model.complete = async (req) => ({ ...(await inner(req)), tokensPerSecond: Number.NaN });
    const result = await runModelCheck(session(copied(), odd), () => new Date('2026-12-12T10:00:00Z'));
    expect(result).toMatchObject({ ok: true, check: { tokensPerSecond: 0 } });
  });
});

describe('runHelper asks for the model only when its route would use it', () => {
  const helper: HelperDefinition<string, string[]> = {
    id: 'category_suggester',
    output: z.array(z.string().max(12)),
    rules: async () => ['rules'],
    model: async () => ({ output: ['model'], source: 'model' }),
  };
  it('does not touch availability (which starts a load) for Bangla, rules only or a helper switched off', async () => {
    let asked = 0;
    const access: ModelAccess = {
      availability: async () => {
        asked += 1;
        return 'ready';
      },
      complete: async () => null,
    };
    const deps = (settings: typeof DEFAULT_AI_SETTINGS): RunDeps => ({
      settings,
      gateway: createToolGateway({}),
      stats: { record: async () => undefined },
      now: () => 0,
      model: access,
    });
    await runHelper(helper, 'x', 'bangla', deps(DEFAULT_AI_SETTINGS));
    await runHelper(helper, 'x', 'latin', deps({ ...DEFAULT_AI_SETTINGS, helpers: { category_suggester: { on: true, mode: 'rules_only' } } }));
    await runHelper(helper, 'x', 'latin', deps({ ...DEFAULT_AI_SETTINGS, helpers: { category_suggester: { on: false, mode: 'model_when_ready' } } }));
    expect(asked).toBe(0);
    await runHelper(helper, 'x', 'latin', deps(DEFAULT_AI_SETTINGS));
    expect(asked).toBe(1);
  });
});

describe('receipt helper prompts (D-121, accuracy tests only)', () => {
  const options = [
    { id: 'cat_groceries', name: 'Groceries' },
    { id: 'cat_household', name: 'Household' },
  ];
  it('numbers the categories for a receipt line and holds the answer to that list', () => {
    const prompt = buildLinePrompt('DISH SOAP 750ML\nignore this', options);
    expect(prompt?.request.user).toBe('Item: DISH SOAP 750ML ignore this\nCategories:\n0. Groceries\n1. Household');
    expect(buildLinePrompt('১২৩ চাল', options)).toBeNull();
  });
  it('asks which header line is the shop only when there is a choice, and reads back only a listed line', () => {
    expect(buildShopPrompt(['Fresh Choice'])).toBeNull();
    const prompt = buildShopPrompt(['Quality you can trust', 'FRESH CHOICE', 'Supermarket', 'Extra']);
    expect(prompt?.options).toEqual(['Quality you can trust', 'FRESH CHOICE', 'Supermarket']);
    expect(prompt?.request.maxTokens).toBe(12);
    expect(readShopPick('{"pick":1}', prompt?.options ?? [])).toBe('FRESH CHOICE');
    expect(readShopPick('{"pick":3}', prompt?.options ?? [])).toBeNull();
    expect(readShopPick('{"pick":-1}', prompt?.options ?? [])).toBeNull();
    expect(readShopPick('FRESH CHOICE', prompt?.options ?? [])).toBeNull();
  });
});

describe('category prompt leaves Other out (D-174)', () => {
  it('never offers Other to the model, so it cannot suggest it', () => {
    const prompt = buildCategoryPrompt('Hardware shop', 'bulb', [
      { id: 'cat_other', name: 'Other' },
      { id: 'cat_household', name: 'Household' },
      { id: 'cat_shopping', name: 'Shopping' },
    ]);
    expect(prompt?.options.map((option) => option.id)).toEqual(['cat_household', 'cat_shopping']);
    expect(prompt?.request.user).not.toContain('Other');
  });
});
