import type { z } from 'zod';

import type { AiSettings } from '@/domain/ai/ai-settings';

import type { HelperId } from './manifests';
import { route, type RouteReason, type RouteRequest } from './model-router';
import type { HelperTools, ToolGateway } from './tool-gateway';

/** A helper's code: a rules path, and the Zod schema its output must pass (AGENTS.md invariant 3). */
export interface HelperDefinition<I, O> {
  readonly id: HelperId;
  readonly output: z.ZodType<O>;
  rules(input: I, tools: HelperTools): Promise<O>;
}

export type HelperOutcome<O> =
  | { readonly status: 'skipped'; readonly reason: RouteReason }
  | { readonly status: 'done'; readonly path: 'rules'; readonly reason: RouteReason; readonly output: O; readonly ms: number }
  | { readonly status: 'failed'; readonly reason: RouteReason };

/** Counts only (D-136): no inputs, outputs, names or amounts. */
export interface HelperStatsRecorder {
  record(helperId: HelperId, event: { readonly ran: boolean; readonly fellBack: boolean; readonly ms: number }): Promise<void>;
}

export interface RunDeps {
  readonly settings: AiSettings;
  readonly gateway: ToolGateway;
  readonly stats: HelperStatsRecorder;
  readonly now: () => number;
}

/**
 * Runs one helper call: route, rules path through the gateway, output validation, counts. A failure
 * or an output that does not pass its schema gives `failed`, and the caller carries on by hand.
 */
export async function runHelper<I, O>(
  helper: HelperDefinition<I, O>,
  input: I,
  script: RouteRequest['script'],
  deps: RunDeps,
): Promise<HelperOutcome<O>> {
  const decided = route({ helperId: helper.id, settings: deps.settings, script });
  if (decided.path === 'skip') return { status: 'skipped', reason: decided.reason };
  const started = deps.now();
  let outcome: HelperOutcome<O>;
  try {
    const raw = await helper.rules(input, deps.gateway.forHelper(helper.id));
    const parsed = helper.output.safeParse(raw);
    outcome = parsed.success
      ? { status: 'done', path: 'rules', reason: decided.reason, output: parsed.data, ms: Math.max(0, deps.now() - started) }
      : { status: 'failed', reason: decided.reason };
  } catch {
    outcome = { status: 'failed', reason: decided.reason };
  }
  // Counting never stops the helper's answer.
  await deps.stats.record(helper.id, { ran: true, fellBack: outcome.status === 'failed', ms: outcome.status === 'done' ? outcome.ms : 0 }).catch(() => undefined);
  return outcome;
}
