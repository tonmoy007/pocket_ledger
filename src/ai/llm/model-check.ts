import type { ModelCheck } from '@/domain/ai/ai-settings';

import { buildCategoryPrompt, readCategoryPick } from '@/ai/category/category-model-prompt';

import type { ModelSession } from './model-session';

/** docs/models.md install step 6: load the model and run one short fixed prompt, within 10 seconds. */
export const CHECK_BUDGET_MS = 10_000;

/** Synthetic: no user data goes into the check. */
const CHECK_PROMPT = buildCategoryPrompt('Pathao ride', 'to office', [
  { id: 'food', name: 'Food' },
  { id: 'transport', name: 'Transport' },
  { id: 'bills', name: 'Bills' },
  { id: 'health', name: 'Health' },
]);

export type CheckResult =
  | { readonly ok: true; readonly check: ModelCheck; readonly picked: string | null }
  | { readonly ok: false; readonly reason: 'load_failed' | 'too_slow' | 'no_answer' };

export async function runModelCheck(session: ModelSession, now: () => Date): Promise<CheckResult> {
  if (CHECK_PROMPT === null) return { ok: false, reason: 'no_answer' };
  let loadMs: number;
  try {
    loadMs = await session.load();
  } catch {
    return { ok: false, reason: 'load_failed' };
  }
  // The whole check, load included, has 10 seconds: a load that used them up fails it.
  if (loadMs >= CHECK_BUDGET_MS) return { ok: false, reason: 'too_slow' };
  const answer = await session.complete(CHECK_PROMPT.request, CHECK_BUDGET_MS - loadMs);
  if (answer === null) return { ok: false, reason: 'no_answer' };
  return {
    ok: true,
    picked: readCategoryPick(answer.text, CHECK_PROMPT.options),
    check: {
      loadMs: Math.round(loadMs),
      tokensPerSecond: Number.isFinite(answer.tokensPerSecond) ? Math.max(0, Math.round(answer.tokensPerSecond * 10) / 10) : 0,
      answerMs: Math.round(answer.ms),
      checkedAt: now().toISOString(),
    },
  };
}
