import { z } from 'zod';

import { HELPER_IDS, HELPER_MANIFESTS, TOOL_IDS, manifestFor, type HelperId, type ToolId } from '@/ai/helpers/manifests';
import { route, scriptOf } from '@/ai/helpers/model-router';
import { runHelper, type HelperDefinition, type RunDeps } from '@/ai/helpers/run-helper';
import { createToolGateway, ToolNotAllowedError } from '@/ai/helpers/tool-gateway';
import { DEFAULT_AI_SETTINGS, aiSettingsSchema, isHelperOn, isWorkflowOn, stepBatteryCutoff, type AiSettings } from '@/domain/ai/ai-settings';

const gateway = createToolGateway({
  category_list: async () => ['cat_food'],
  payee_history: async () => [],
});

function deps(settings: AiSettings = DEFAULT_AI_SETTINGS, events: unknown[] = []): RunDeps {
  return { settings, gateway, stats: { record: async (id, event) => void events.push({ id, ...event }) }, now: () => 1000 };
}

describe('helper registry and gateway', () => {
  it('lists every helper once, each reading only known tools', () => {
    expect(new Set(HELPER_MANIFESTS.map((manifest) => manifest.id))).toEqual(new Set(HELPER_IDS));
    for (const manifest of HELPER_MANIFESTS) for (const tool of manifest.reads) expect(TOOL_IDS).toContain(tool);
    expect(() => manifestFor('nope' as HelperId)).toThrow(RangeError);
  });

  it('refuses a tool the helper does not list, even when the app provides it', async () => {
    const tools = gateway.forHelper('card_orderer');
    await expect(tools.read('category_list', 'expense')).rejects.toBeInstanceOf(ToolNotAllowedError);
    // An id arriving from untyped code is refused too.
    await expect(tools.read('transactions_sql' as ToolId, 'x' as never)).rejects.toBeInstanceOf(ToolNotAllowedError);
  });

  it('refuses a listed tool the app has not written yet, and allows a listed one', async () => {
    await expect(gateway.forHelper('category_suggester').read('word_model', 'expense')).rejects.toBeInstanceOf(ToolNotAllowedError);
    await expect(gateway.forHelper('category_suggester').read('category_list', 'expense')).resolves.toEqual(['cat_food']);
  });
});

describe('router (helpers without a model path)', () => {
  it('skips with the master switch or the helper off, and for helpers still to come', () => {
    expect(route({ helperId: 'category_suggester', settings: { ...DEFAULT_AI_SETTINGS, helpersOn: false }, script: 'latin' })).toEqual({ path: 'skip', reason: 'helpers_off' });
    expect(route({ helperId: 'category_suggester', settings: { ...DEFAULT_AI_SETTINGS, helpers: { category_suggester: { on: false, mode: 'model_when_ready' } } }, script: 'latin' })).toEqual({
      path: 'skip',
      reason: 'helper_off',
    });
    expect(route({ helperId: 'note_to_drafts', settings: DEFAULT_AI_SETTINGS, script: 'latin' })).toEqual({ path: 'skip', reason: 'not_built' });
  });

  it('answers rules, with the reason', () => {
    expect(route({ helperId: 'shop_reader', settings: DEFAULT_AI_SETTINGS, script: 'latin' })).toEqual({ path: 'rules', reason: 'no_model_path' });
    expect(route({ helperId: 'shop_reader', settings: DEFAULT_AI_SETTINGS, script: scriptOf('চাল ডাল') })).toEqual({ path: 'rules', reason: 'bangla' });
    expect(route({ helperId: 'shop_reader', settings: { ...DEFAULT_AI_SETTINGS, helpers: { shop_reader: { on: true, mode: 'rules_only' } } }, script: 'latin' })).toEqual({
      path: 'rules',
      reason: 'rules_only',
    });
  });
});

describe('runHelper', () => {
  const echo: HelperDefinition<string, string[]> = {
    id: 'category_suggester',
    output: z.array(z.string().max(10)),
    rules: async (input, tools) => [...(await tools.read('category_list', 'expense')), input],
  };

  it('runs the rules path through the gateway and counts it', async () => {
    const events: unknown[] = [];
    expect(await runHelper(echo, 'x', 'latin', deps(DEFAULT_AI_SETTINGS, events))).toEqual({ status: 'done', path: 'rules', reason: 'no_model_path', output: ['cat_food', 'x'], ms: 0 });
    expect(events).toEqual([{ id: 'category_suggester', ran: true, fellBack: false, ms: 0 }]);
  });

  it('fails closed on output that does not pass its schema, or on an error', async () => {
    expect(await runHelper(echo, 'far too long for it', 'latin', deps())).toEqual({ status: 'failed', reason: 'no_model_path' });
    const broken: HelperDefinition<string, string[]> = { ...echo, rules: async (_input, tools) => [String(await tools.read('pot_list', undefined))] };
    expect(await runHelper(broken, 'x', 'latin', deps())).toEqual({ status: 'failed', reason: 'no_model_path' });
  });

  it('does nothing with helpers off', async () => {
    const events: unknown[] = [];
    expect(await runHelper(echo, 'x', 'latin', deps({ ...DEFAULT_AI_SETTINGS, helpersOn: false }, events))).toEqual({ status: 'skipped', reason: 'helpers_off' });
    expect(events).toEqual([]);
  });
});

describe('AI settings', () => {
  it('defaults: helpers on, phone details off, battery cut-off 15%', () => {
    expect(DEFAULT_AI_SETTINGS).toMatchObject({ helpersOn: true, showPhoneDetails: false, batteryCutoff: 15 });
    expect(isHelperOn(DEFAULT_AI_SETTINGS, 'shop_reader')).toBe(true);
    expect(isWorkflowOn(DEFAULT_AI_SETTINGS, 'bills_check')).toBe(true);
    expect(isWorkflowOn({ ...DEFAULT_AI_SETTINGS, workflows: { bills_check: false } }, 'bills_check')).toBe(false);
  });

  it('keeps the battery cut-off between 5% and 50% in steps of 5', () => {
    expect(stepBatteryCutoff(15, 1)).toBe(20);
    expect(stepBatteryCutoff(50, 1)).toBe(50);
    expect(stepBatteryCutoff(5, -1)).toBe(5);
    expect(aiSettingsSchema.safeParse({ ...DEFAULT_AI_SETTINGS, batteryCutoff: 12 }).success).toBe(false);
    expect(aiSettingsSchema.safeParse({ ...DEFAULT_AI_SETTINGS, batteryCutoff: 55 }).success).toBe(false);
    expect(aiSettingsSchema.safeParse({ ...DEFAULT_AI_SETTINGS, extra: 1 }).success).toBe(false);
  });
});
