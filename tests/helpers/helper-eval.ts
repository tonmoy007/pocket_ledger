import { buildRouterPrompt, readRouterPick } from '@/ai/ask/ask-model-prompt';
import { buildLinePrompt, buildShopPrompt, readShopPick } from '@/ai/lines/receipt-model-prompts';
import { readCategoryPick, type CategoryOption } from '@/ai/category/category-model-prompt';
import type { CompletionRequest } from '@/ai/llm/local-language-model';
import { parseQuestion, type AskContext } from '@/domain/ask/ask-parser';
import { DEFAULT_CATEGORIES, UNTRACKED_CATEGORY_ID } from '@/domain/category/default-categories';
import { fitsType } from '@/domain/category/category';
import { matchShopList, shopKey } from '@/domain/lines/builtin-list';
import { detectLine, type DetectContext } from '@/domain/lines/detector';
import { readShop } from '@/domain/lines/shop-reader';

import type { AskQuestionCase } from '../fixtures/eval/ask-questions';
import type { LineReceipt } from '../fixtures/eval/receipt-lines';
import type { ShopHeader } from '../fixtures/eval/shop-headers';

/**
 * Scoring for the helper accuracy tests (D-122): a helper's model path ships only when it beats
 * its rules path by GATE_POINTS percentage points on the same cases. Pure: the model is any
 * function from a prompt to the model's raw answer text, or null when it gave none.
 */
export const GATE_POINTS = 10;

export type Ask = (request: CompletionRequest) => Promise<string | null>;

export interface Score {
  readonly correct: number;
  readonly total: number;
}

export interface HelperScore {
  readonly helper: 'category_suggester' | 'line_labeller' | 'shop_reader' | 'question_router';
  readonly rules: Score;
  readonly withModel: Score;
  /** Cases where the rules had no answer of their own and the model was asked. */
  readonly asked: number;
  /** For the report: each asked case, what was expected and what the model path gave (null: nothing). */
  readonly askedCases?: readonly AskedCase[];
}

export interface AskedCase {
  readonly input: string;
  readonly expected: string;
  readonly got: string | null;
}

export function percent(score: Score): number {
  return score.total === 0 ? 0 : (100 * score.correct) / score.total;
}

/** Percentage points the model path gains over the rules path; negative when it loses. */
export function gainPoints(result: HelperScore): number {
  return percent(result.withModel) - percent(result.rules);
}

export function passesGate(result: HelperScore): boolean {
  return gainPoints(result) >= GATE_POINTS;
}

/** The categories a fresh install offers for an expense, in the app's order (the `category_names` tool). */
export function expenseCategories(): CategoryOption[] {
  return DEFAULT_CATEGORIES.filter((category) => fitsType(category.type, 'expense')).map((category) => ({ id: category.id, name: category.name }));
}

/**
 * Line labeller (D-121, layer 5 of `detectLine`): a fresh install, so no remembered lines and no
 * learned model; the built-in item list and the shop list answer first. The model is asked only for
 * a line that would otherwise fall back to the entry's category (Other).
 */
export async function scoreLines(receipts: readonly LineReceipt[], ask: Ask | null): Promise<HelperScore> {
  const options = expenseCategories().filter((category) => category.id !== UNTRACKED_CATEGORY_ID);
  const allowed = new Set(options.map((category) => category.id));
  let rules = 0;
  let withModel = 0;
  let total = 0;
  let asked = 0;
  const askedCases: AskedCase[] = [];
  for (const receipt of receipts) {
    const context: DetectContext = {
      allowed,
      memory: new Map(),
      shopType: matchShopList(receipt.shop)?.type ?? null,
      learned: null,
      fallbackCategoryId: 'cat_other',
    };
    for (const [index, line] of receipt.lines.entries()) {
      total += 1;
      const byRules = detectLine({ id: String(index), name: line.name, totalMinor: null }, context);
      if (byRules.categoryId === line.expected) rules += 1;
      let final = byRules.categoryId;
      if (byRules.source === 'fallback' && ask !== null) {
        const prompt = buildLinePrompt(line.name, options);
        if (prompt !== null) {
          asked += 1;
          const answer = await ask(prompt.request);
          const picked = answer === null ? null : readCategoryPick(answer, prompt.options);
          askedCases.push({ input: line.name, expected: line.expected, got: picked });
          final = picked ?? final;
        }
      }
      if (final === line.expected) withModel += 1;
    }
  }
  return { helper: 'line_labeller', rules: { correct: rules, total }, withModel: { correct: withModel, total }, asked, askedCases };
}

/**
 * Shop reader: a fresh install, so nothing remembered; a known chain answers from the shop list.
 * When only header lines are left (the reading is not sure), the model picks one of the chips the
 * user would be offered, instead of taking the first.
 */
export async function scoreShops(headers: readonly ShopHeader[], ask: Ask | null): Promise<HelperScore> {
  let rules = 0;
  let withModel = 0;
  let asked = 0;
  const askedCases: AskedCase[] = [];
  for (const header of headers) {
    const reading = readShop({ lines: header.lines, parsedMerchant: null, remembered: () => null });
    const right = (name: string | null) => name !== null && shopKey(name) === shopKey(header.expected);
    if (right(reading.merchant)) rules += 1;
    let final = reading.merchant;
    if (reading.source === 'header' && ask !== null) {
      const prompt = buildShopPrompt(reading.chips);
      if (prompt !== null) {
        asked += 1;
        const answer = await ask(prompt.request);
        const picked = answer === null ? null : readShopPick(answer, prompt.options);
        askedCases.push({ input: prompt.options.join(' / '), expected: header.expected, got: picked });
        final = picked ?? final;
      }
    }
    if (right(final)) withModel += 1;
  }
  return { helper: 'shop_reader', rules: { correct: rules, total: headers.length }, withModel: { correct: withModel, total: headers.length }, asked, askedCases };
}

/**
 * Question router (agentic set, D-169): the parser routes first; the model is asked only when the
 * parser finds no tool, and its pick (or none) is final there. A parser that asks which category
 * was meant has still routed to the category tool.
 */
export async function scoreQuestions(cases: readonly AskQuestionCase[], ask: Ask | null): Promise<HelperScore> {
  const context: AskContext = {
    today: '2026-06-15',
    weekStart: 6,
    categories: expenseCategories().map((category) => ({ id: category.id, names: [category.name] })),
  };
  let rules = 0;
  let withModel = 0;
  let asked = 0;
  const askedCases: AskedCase[] = [];
  for (const item of cases) {
    const parsed = parseQuestion(item.question, context);
    const byRules = parsed.status === 'success' ? parsed.spec.intent : parsed.status === 'needs_clarification' ? 'category_spending' : 'none';
    if (byRules === item.expected) rules += 1;
    let final: string = byRules;
    const prompt = byRules === 'none' && ask !== null ? buildRouterPrompt(item.question) : null;
    if (prompt !== null && ask !== null) {
      asked += 1;
      const answer = await ask(prompt.request);
      const picked = answer === null ? null : readRouterPick(answer, prompt.options);
      askedCases.push({ input: item.question, expected: item.expected, got: picked ?? 'none' });
      final = picked ?? 'none';
    }
    if (final === item.expected) withModel += 1;
  }
  return { helper: 'question_router', rules: { correct: rules, total: cases.length }, withModel: { correct: withModel, total: cases.length }, asked, askedCases };
}

/** Every case the model was asked about: right, wrong, or no pick (-1 or an answer outside the list). */
export function formatAskedCases(result: HelperScore): string {
  const cases = result.askedCases ?? [];
  const mark = (item: AskedCase) => (item.got === null ? 'no pick' : item.got === item.expected ? 'right' : 'wrong');
  return [`${result.helper}:`, ...cases.map((item) => `  ${mark(item)} | ${item.input} | expected ${item.expected} | got ${item.got ?? '-'}`)].join('\n');
}

/** One row per helper, for the test log and the report. */
export function formatScores(results: readonly HelperScore[]): string {
  const rows = results.map((result) => {
    const gain = gainPoints(result);
    return `| ${result.helper} | ${result.rules.total} | ${percent(result.rules).toFixed(1)}% | ${percent(result.withModel).toFixed(1)}% | ${gain >= 0 ? '+' : ''}${gain.toFixed(1)} | ${result.asked} | ${passesGate(result) ? 'passes' : 'does not pass'} |`;
  });
  return ['| Helper | Cases | Rules | Rules + model | Points | Model asked | Gate (+10) |', '|---|---|---|---|---|---|---|', ...rows].join('\n');
}
