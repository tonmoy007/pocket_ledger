import { z } from 'zod';

import { withinPromptBudget, type CompletionRequest } from '@/ai/llm/local-language-model';

/**
 * The category suggester's one model call (D-162): a numbered list of the user's own category names
 * and what was typed; the model answers with one number from that list, or -1. It never sees an
 * amount, never writes text the user sees, and a number outside the list is rejected (SRS §23.4).
 */
export const MAX_MODEL_OPTIONS = 16;
/**
 * "Other" is never offered to the model: a suggestion of Other tells the user nothing, and in the
 * accuracy tests (D-168) the model chose it for most cases the rules could not place.
 */
export const NEVER_OFFERED = new Set(['cat_other']);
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

/** Null when there is nothing to ask: no Latin text typed, or no Latin category names to pick from. */
export function buildCategoryPrompt(merchant: string, description: string, categories: readonly CategoryOption[]): CategoryPrompt | null {
  const payee = clip(merchant, MAX_TEXT);
  const note = clip(description, MAX_TEXT);
  if (!/[a-z]/i.test(`${payee} ${note}`)) return null;
  const typed = [payee.length > 0 ? `Payee: ${payee}` : null, note.length > 0 ? `Note: ${note}` : null].filter((line) => line !== null).join('\n');
  return categoryPickPrompt(SYSTEM, typed, categories);
}

/**
 * A numbered list of Latin category names under `typed`, answered with one index or -1. Shared by
 * the helpers that pick a category (D-121). Categories are dropped from the end until the prompt
 * fits the budget (D-58), rather than not asking at all; null when fewer than two would remain.
 */
export function categoryPickPrompt(system: string, typed: string, categories: readonly CategoryOption[]): CategoryPrompt | null {
  const options = categories
    .filter((category) => !NEVER_OFFERED.has(category.id) && category.name.length <= MAX_NAME && LATIN_NAME.test(category.name))
    .slice(0, MAX_MODEL_OPTIONS);
  for (let count = options.length; count >= 2; count -= 1) {
    const request = requestFor(system, typed, options.slice(0, count));
    if (withinPromptBudget(request)) return { options: options.slice(0, count), request };
  }
  return null;
}

/** One line of what the user or the receipt wrote, without line breaks, at most `max` characters. */
export function clip(text: string, max: number): string {
  const clean = text.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  return clean.length > max ? clean.slice(0, max) : clean;
}

function requestFor(system: string, typed: string, options: readonly CategoryOption[]): CompletionRequest {
  const list = options.map((option, index) => `${index}. ${option.name}`).join('\n');
  return {
    system,
    user: `${typed}\nCategories:\n${list}`,
    maxTokens: 12,
    jsonSchema: pickSchema(options.length),
  };
}

/** `{"pick": n}` with n from -1 to count - 1. */
export function pickSchema(count: number): Record<string, unknown> {
  return {
    type: 'object',
    properties: { pick: { type: 'integer', minimum: -1, maximum: count - 1 } },
    required: ['pick'],
    additionalProperties: false,
  };
}

const answerSchema = z.object({ pick: z.number().int() }).strict();

/** The picked index, or null for -1, malformed JSON, or a number outside `0 .. count - 1`. */
export function readPick(text: string, count: number): number | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = answerSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { pick } = parsed.data;
  return pick < 0 || pick >= count ? null : pick;
}

/** The picked category id, or null for -1, malformed JSON, or a number outside the supplied list. */
export function readCategoryPick(text: string, options: readonly CategoryOption[]): string | null {
  const pick = readPick(text, options.length);
  return pick === null ? null : (options[pick]?.id ?? null);
}
