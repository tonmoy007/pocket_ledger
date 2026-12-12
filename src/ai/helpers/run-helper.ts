import type { z } from 'zod';

import type { CompletionRequest, CompletionResult } from '@/ai/llm/local-language-model';
import type { AiSettings } from '@/domain/ai/ai-settings';

import { manifestFor, type HelperId } from './manifests';
import { route, type ModelAvailability, type RouteReason, type RouteRequest } from './model-router';
import type { HelperTools, ToolGateway } from './tool-gateway';

/** Asks the model once within the helper's budget; null means no usable answer (take rules). */
export type AskModel = (request: CompletionRequest) => Promise<CompletionResult | null>;

/** What a model path hands back, and whether the model or the rules produced it. */
export interface ModelPathResult<O> {
  readonly output: O;
  /** `rules_after_model`: the model was asked and gave nothing usable, so rules answered. */
  readonly source: 'model' | 'rules' | 'rules_after_model';
}

/** A helper's code: a rules path, an optional model path, and the Zod schema its output must pass (invariant 3). */
export interface HelperDefinition<I, O> {
  readonly id: HelperId;
  readonly output: z.ZodType<O>;
  rules(input: I, tools: HelperTools): Promise<O>;
  /**
   * The model path (SRS §23.4): the model only picks among options the app supplies; this code
   * turns the pick into output. It must still work, through rules, when `ask` returns null.
   */
  model?(input: I, tools: HelperTools, ask: AskModel): Promise<ModelPathResult<O>>;
}

export type HelperOutcome<O> =
  | { readonly status: 'skipped'; readonly reason: RouteReason }
  | { readonly status: 'done'; readonly path: 'rules' | 'model'; readonly reason: RouteReason; readonly output: O; readonly ms: number }
  | { readonly status: 'failed'; readonly reason: RouteReason };

/** Counts only (D-136): no inputs, outputs, names or amounts. */
export interface HelperStatsRecorder {
  record(helperId: HelperId, event: { readonly ran: boolean; readonly fellBack: boolean; readonly ms: number }): Promise<void>;
}

/** The on-device model as helpers see it. Absent: every helper takes its rules path. */
export interface ModelAccess {
  /** On, copied and allowed by the governor right now (D-131, D-167). */
  availability(): Promise<ModelAvailability>;
  complete(request: CompletionRequest, budgetMs: number): Promise<CompletionResult | null>;
}

export interface RunDeps {
  readonly settings: AiSettings;
  readonly gateway: ToolGateway;
  readonly stats: HelperStatsRecorder;
  readonly now: () => number;
  readonly model?: ModelAccess;
}

/**
 * Runs one helper call: route, the model or rules path through the gateway, output validation,
 * counts. A model path that fails or answers outside the schema falls back to rules silently; a
 * rules path that fails gives `failed`, and the caller carries on by hand.
 */
export async function runHelper<I, O>(
  helper: HelperDefinition<I, O>,
  input: I,
  script: RouteRequest['script'],
  deps: RunDeps,
): Promise<HelperOutcome<O>> {
  const hasModelPath = helper.model !== undefined && deps.model !== undefined;
  // Route as if the model were ready first: availability may start loading it, which is only wanted
  // when nothing else (switches, script, mode) already sends this call to rules.
  const wouldUseModel = route({ helperId: helper.id, settings: deps.settings, script, hasModelPath, model: 'ready' }).path === 'model';
  const availability: ModelAvailability = wouldUseModel && deps.model !== undefined ? await deps.model.availability().catch(() => 'off' as const) : 'off';
  const decided = route({ helperId: helper.id, settings: deps.settings, script, hasModelPath, model: availability });
  if (decided.path === 'skip') return { status: 'skipped', reason: decided.reason };
  const started = deps.now();
  const tools = deps.gateway.forHelper(helper.id);
  const elapsed = () => Math.max(0, deps.now() - started);
  let outcome: HelperOutcome<O> | null = null;
  let fellBack = false;

  const access = deps.model;
  if (decided.path === 'model' && helper.model !== undefined && access !== undefined) {
    const budgetMs = manifestFor(helper.id).budgetMs;
    try {
      const result = await helper.model(input, tools, (request) => access.complete(request, budgetMs));
      const parsed = helper.output.safeParse(result.output);
      if (parsed.success) {
        fellBack = result.source === 'rules_after_model';
        outcome = { status: 'done', path: result.source === 'model' ? 'model' : 'rules', reason: decided.reason, output: parsed.data, ms: elapsed() };
      } else {
        fellBack = true;
      }
    } catch {
      fellBack = true;
    }
  }

  if (outcome === null) {
    const reason: RouteReason = decided.path === 'model' ? 'model' : decided.reason;
    try {
      const raw = await helper.rules(input, tools);
      const parsed = helper.output.safeParse(raw);
      outcome = parsed.success ? { status: 'done', path: 'rules', reason, output: parsed.data, ms: elapsed() } : { status: 'failed', reason };
    } catch {
      outcome = { status: 'failed', reason };
    }
    if (outcome.status === 'failed') fellBack = true;
  }

  // Counting never stops the helper's answer.
  const done = outcome;
  await deps.stats.record(helper.id, { ran: true, fellBack, ms: done.status === 'done' ? done.ms : 0 }).catch(() => undefined);
  return done;
}
