import { z } from 'zod';

import { withinPromptBudget, type CompletionRequest } from '@/ai/llm/local-language-model';

/**
 * The category suggester's one model call (D-162): a numbered list of the user's own category names
 * and what was typed; the model answers with one number from that list, or -1. It never sees an
 * amount, never writes text the user sees, and a number outside the list is rejected (SRS §23.4).
 */
export const MAX_MODEL_OPTIONS = 16;
const MAX_NAME = 24;
const MAX_TEXT = 60;

export interface CategoryOption {
  readonly id: string;
  readonly name: string;
}

export interface CategoryPrompt {
  readonly request: CompletionRequest;
  readonly options: readonly CategoryOption[];
}

const SYSTEM =
  'You sort personal expenses. Pick the one category from the numbered list that best fits. Answer -1 if none fits.';

const LATIN_NAME = /^[A-Za-z0-9][A-Za-z0-9 &'/,.-]*$/;

function clip(text: string, max: number): string {
  const clean = text.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  return clean.length > max ? clean.slice(0, max) : clean;
}

/** Null when there is nothing to ask: no Latin text typed, or no Latin category names to pick from. */
export function buildCategoryPrompt(merchant: string, description: string, categories: readonly CategoryOption[]): CategoryPrompt | null {
  const payee = clip(merchant, MAX_TEXT);
  const note = clip(description, MAX_TEXT);
  if (!/[a-z]/i.test(`${payee} ${note}`)) return null;
  const typed = [payee.length > 0 ? `Payee: ${payee}` : null, note.length > 0 ? `Note: ${note}` : null].filter((line) => line !== null).join('\n');
  const options = categories.filter((category) => category.name.length <= MAX_NAME && LATIN_NAME.test(category.name)).slice(0, MAX_MODEL_OPTIONS);
  // Drop categories from the end until the prompt fits the budget (D-58), rather than not asking at all.
  for (let count = options.length; count >= 2; count -= 1) {
    const request = requestFor(typed, options.slice(0, count));
    if (withinPromptBudget(request)) return { options: options.slice(0, count), request };
  }
  return null;
}

function requestFor(typed: string, options: readonly CategoryOption[]): CompletionRequest {
  const list = options.map((option, index) => `${index}. ${option.name}`).join('\n');
  return {
    system: SYSTEM,
    user: `${typed}\nCategories:\n${list}`,
    maxTokens: 12,
    jsonSchema: {
      type: 'object',
      properties: { pick: { type: 'integer', minimum: -1, maximum: options.length - 1 } },
      required: ['pick'],
      additionalProperties: false,
    },
  };
}

const answerSchema = z.object({ pick: z.number().int() }).strict();

/** The picked category id, or null for -1, malformed JSON, or a number outside the supplied list. */
export function readCategoryPick(text: string, options: readonly CategoryOption[]): string | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = answerSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { pick } = parsed.data;
  if (pick < 0 || pick >= options.length) return null;
  return options[pick]?.id ?? null;
}
