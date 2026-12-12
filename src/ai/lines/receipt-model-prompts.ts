import { withinPromptBudget, type CompletionRequest } from '@/ai/llm/local-language-model';
import { categoryPickPrompt, clip, pickSchema, readPick, type CategoryOption, type CategoryPrompt } from '@/ai/category/category-model-prompt';

/**
 * The model calls of the two receipt helpers (D-121), written for their accuracy tests
 * (`tests/integration/helper-eval.test.ts`). Neither is wired into the app yet: under D-161 only the
 * category suggester may use the model until a helper beats its rules by 10 points (D-122).
 * Both answer with an index into what the app supplied, never with text.
 */
const MAX_LINE = 48;
const MAX_CHIP = 40;
const MAX_CHIPS = 3;

const LINE_SYSTEM =
  'You sort items on a shop receipt from Bangladesh. Pick the one category from the numbered list that best fits the item. Answer -1 if none fits.';

/** Line labeller: which category a receipt line belongs to. Null when the line has no Latin letters. */
export function buildLinePrompt(lineName: string, categories: readonly CategoryOption[]): CategoryPrompt | null {
  const item = clip(lineName, MAX_LINE);
  if (!/[a-z]/i.test(item)) return null;
  return categoryPickPrompt(LINE_SYSTEM, `Item: ${item}`, categories);
}

const SHOP_SYSTEM =
  'These are the top lines of a shop receipt. Pick the line that is the name of the shop. Answer -1 if none is.';

export interface ShopPrompt {
  readonly request: CompletionRequest;
  readonly options: readonly string[];
}

/** Shop reader: which header line is the shop's name. Null with fewer than two lines to choose from. */
export function buildShopPrompt(chips: readonly string[]): ShopPrompt | null {
  const options = chips.map((chip) => clip(chip, MAX_CHIP)).filter((chip) => /[a-z]/i.test(chip)).slice(0, MAX_CHIPS);
  if (options.length < 2) return null;
  const request: CompletionRequest = {
    system: SHOP_SYSTEM,
    user: `Lines:\n${options.map((option, index) => `${index}. ${option}`).join('\n')}`,
    maxTokens: 12,
    jsonSchema: pickSchema(options.length),
  };
  return withinPromptBudget(request) ? { request, options } : null;
}

/** The picked header line, or null. */
export function readShopPick(text: string, options: readonly string[]): string | null {
  const pick = readPick(text, options.length);
  return pick === null ? null : (options[pick] ?? null);
}
