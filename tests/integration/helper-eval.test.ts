import { createCategorySuggester } from '@/ai/category/category-suggester';
import type { ModelAccess } from '@/ai/helpers/run-helper';
import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { DEFAULT_CATEGORIES } from '@/domain/category/default-categories';

import { ASK_QUESTIONS } from '../fixtures/eval/ask-questions';
import { CATEGORY_CASES, type CategoryCase } from '../fixtures/eval/category-cases';
import { LINE_RECEIPTS } from '../fixtures/eval/receipt-lines';
import { SHOP_HEADERS } from '../fixtures/eval/shop-headers';
import { expenseCategories, formatAskedCases, formatScores, gainPoints, GATE_POINTS, passesGate, percent, scoreLines, scoreQuestions, scoreShops, type AskedCase, type Ask, type HelperScore } from '../helpers/helper-eval';
import { hostModelReady, startHostModel } from '../helpers/host-model';
import { createTestDatabase } from '../helpers/node-sqlite-executor';

/**
 * Helper accuracy tests (D-122): does a helper's model path beat its rules by 10 points?
 * The sets are made up (tests/fixtures/eval/README.md). Without a model the rules baseline is
 * locked here, and the scoring is checked with stand-in models. With the bundled model built for
 * this computer (`npm run eval:helpers`), the real scores are printed and the gate is reported.
 */
const START = Date.parse('2026-12-12T00:00:00Z');

async function scoreCategories(cases: readonly CategoryCase[], ask: Ask | null): Promise<HelperScore> {
  const db = createTestDatabase();
  try {
    let tick = 0;
    const clock = () => new Date(START + 1000 * tick++);
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
    let asked = 0;
    let lastPick: string | null = null;
    const askedCases: AskedCase[] = [];
    const model: ModelAccess | undefined =
      ask === null
        ? undefined
        : {
            availability: async () => 'ready',
            complete: async (request) => {
              asked += 1;
              lastPick = null;
              const text = await ask(request);
              const listed = request.user.split('\n').filter((line) => /^\d+\. /.test(line));
              const pick = text === null ? null : /"pick"\s*:\s*(-?\d+)/.exec(text)?.[1];
              lastPick = pick === undefined || pick === null ? null : (listed[Number(pick)]?.replace(/^\d+\. /, '') ?? null);
              return text === null ? null : { text, promptTokens: 0, outputTokens: 0, tokensPerSecond: 0 };
            },
          };
    const rulesOnly = createCategorySuggester(db.executor);
    const withModel = createCategorySuggester(db.executor, model === undefined ? {} : { model });
    let rules = 0;
    let both = 0;
    for (const item of cases) {
      const request = { type: 'expense' as const, merchant: item.merchant, description: item.description };
      const [byRules] = await rulesOnly.suggest(request);
      if (byRules?.categoryId === item.expected) rules += 1;
      const before = asked;
      const [byBoth] = ask === null ? [byRules] : await withModel.suggest(request);
      if (byBoth?.categoryId === item.expected) both += 1;
      if (asked > before) askedCases.push({ input: `${item.merchant} | ${item.description}`, expected: nameOf(item.expected), got: lastPick });
    }
    return { helper: 'category_suggester', rules: { correct: rules, total: cases.length }, withModel: { correct: both, total: cases.length }, asked, askedCases };
  } finally {
    db.close();
  }
}

/** A stand-in model that always knows the answer, to check the scoring: it reads the expected name off a lookup. */
function oracle(answers: ReadonlyMap<string, string>): Ask {
  return async (request) => {
    const listed = request.user.split('\n').filter((line) => /^\d+\. /.test(line)).map((line) => line.replace(/^\d+\. /, ''));
    for (const [needle, answer] of answers) {
      if (request.user.includes(needle)) return JSON.stringify({ pick: listed.indexOf(answer) });
    }
    return '{"pick":-1}';
  };
}

const nameOf = (id: string): string => DEFAULT_CATEGORIES.find((category) => category.id === id)?.name ?? id;

describe('helper evaluation sets', () => {
  it('are made of known expense categories and placeholder numbers only', () => {
    const ids = new Set(expenseCategories().map((category) => category.id));
    for (const item of CATEGORY_CASES) expect(ids.has(item.expected)).toBe(true);
    for (const receipt of LINE_RECEIPTS) for (const line of receipt.lines) expect(ids.has(line.expected)).toBe(true);
    const text = JSON.stringify([CATEGORY_CASES, LINE_RECEIPTS, SHOP_HEADERS]);
    // Every phone-like or BIN-like number is a placeholder: a short prefix, then zeros.
    for (const run of text.match(/\d[\d-]{5,}\d/g) ?? []) expect(run.replace(/\D/g, '').replace(/0/g, '').length).toBeLessThanOrEqual(3);
  });

  it('cover enough cases, without repeats', () => {
    expect(CATEGORY_CASES.length).toBeGreaterThanOrEqual(50);
    const lines = LINE_RECEIPTS.flatMap((receipt) => receipt.lines.map((line) => line.name.toLowerCase()));
    expect(lines.length).toBeGreaterThanOrEqual(70);
    expect(new Set(lines).size).toBe(lines.length);
    expect(SHOP_HEADERS.length).toBeGreaterThanOrEqual(20);
    expect(ASK_QUESTIONS.length).toBeGreaterThanOrEqual(40);
    expect(new Set(ASK_QUESTIONS.map((item) => item.question.toLowerCase())).size).toBe(ASK_QUESTIONS.length);
    expect(ASK_QUESTIONS.filter((item) => item.expected === 'none').length).toBeGreaterThanOrEqual(10);
    const typed = CATEGORY_CASES.map((item) => `${item.merchant}|${item.description}`.toLowerCase());
    expect(new Set(typed).size).toBe(typed.length);
  });
});

describe('helper accuracy without a model (rules baseline)', () => {
  it('keeps the rules scores, so a rules change shows up here on purpose', async () => {
    const results = [await scoreCategories(CATEGORY_CASES, null), await scoreLines(LINE_RECEIPTS, null), await scoreShops(SHOP_HEADERS, null), await scoreQuestions(ASK_QUESTIONS, null)];
    if (process.env.EVAL_REPORT === '1') console.log(formatScores(results));
    expect(results.map((result) => [result.helper, result.rules.correct, result.rules.total])).toEqual([
      ['category_suggester', RULES_BASELINE.category_suggester, CATEGORY_CASES.length],
      ['line_labeller', RULES_BASELINE.line_labeller, LINE_RECEIPTS.reduce((sum, receipt) => sum + receipt.lines.length, 0)],
      ['shop_reader', RULES_BASELINE.shop_reader, SHOP_HEADERS.length],
      ['question_router', RULES_BASELINE.question_router, ASK_QUESTIONS.length],
    ]);
    // Without a model nothing is asked and the two paths score the same.
    for (const result of results) {
      expect(result.asked).toBe(0);
      expect(result.withModel).toEqual(result.rules);
      expect(passesGate(result)).toBe(false);
    }
  });
});

describe('helper accuracy scoring', () => {
  it('credits a model only where the rules had nothing, and never lets it overrule them', async () => {
    const answers = new Map(CATEGORY_CASES.map((item) => [`Payee: ${item.merchant}`, nameOf(item.expected)]));
    const perfect = await scoreCategories(CATEGORY_CASES, oracle(answers));
    expect(perfect.asked).toBeGreaterThan(0);
    // Every case the rules missed and the model was asked about is now right; nothing else moves.
    expect(perfect.withModel.correct).toBeGreaterThan(perfect.rules.correct);
    expect(perfect.withModel.correct - perfect.rules.correct).toBeLessThanOrEqual(perfect.asked);

    const lineAnswers = new Map(LINE_RECEIPTS.flatMap((receipt) => receipt.lines.map((line) => [`Item: ${line.name}`, nameOf(line.expected)] as const)));
    const lines = await scoreLines(LINE_RECEIPTS, oracle(lineAnswers));
    expect(lines.withModel.correct).toBeGreaterThanOrEqual(lines.rules.correct);

    const shopAnswers = new Map(SHOP_HEADERS.map((header) => [header.lines.join('\n'), header.expected]));
    const shops = await scoreShops(SHOP_HEADERS, async (request) => {
      const listed = request.user.split('\n').slice(1).map((line) => line.replace(/^\d+\. /, ''));
      for (const [, expected] of shopAnswers) {
        const index = listed.findIndex((line) => line.toLowerCase() === expected.toLowerCase());
        if (index >= 0) return JSON.stringify({ pick: index });
      }
      return '{"pick":-1}';
    });
    expect(shops.withModel.correct).toBeGreaterThanOrEqual(shops.rules.correct);

    const tools = ['total_spending', 'category_spending', 'merchant_spending', 'total_income', 'largest_expenses', 'compare_periods', 'top_category_increase'];
    const byQuestion = new Map(ASK_QUESTIONS.map((item) => [`Question: ${item.question}\n`, item.expected] as const));
    const routed = await scoreQuestions(ASK_QUESTIONS, async (request) => {
      for (const [needle, expected] of byQuestion) if (request.user.startsWith(needle)) return JSON.stringify({ pick: tools.indexOf(expected) });
      return '{"pick":-1}';
    });
    expect(routed.asked).toBeGreaterThan(0);
    expect(routed.withModel.correct - routed.rules.correct).toBeLessThanOrEqual(routed.asked);
    expect(routed.withModel.correct).toBeGreaterThan(routed.rules.correct);
  });

  it('scores a model that never answers, or answers nonsense, exactly like the rules', async () => {
    for (const ask of [async () => null, async () => '{"pick":-1}', async () => 'not json', async () => '{"pick":999}'] as Ask[]) {
      for (const result of [await scoreCategories(CATEGORY_CASES, ask), await scoreLines(LINE_RECEIPTS, ask), await scoreShops(SHOP_HEADERS, ask), await scoreQuestions(ASK_QUESTIONS, ask)]) {
        expect(result.withModel).toEqual(result.rules);
        expect(gainPoints(result)).toBe(0);
      }
    }
  });

  it('passes the gate at exactly 10 points and not below', () => {
    const at = (rules: number, model: number): HelperScore => ({ helper: 'shop_reader', rules: { correct: rules, total: 50 }, withModel: { correct: model, total: 50 }, asked: 10 });
    expect(GATE_POINTS).toBe(10);
    expect(passesGate(at(20, 25))).toBe(true);
    expect(passesGate(at(20, 24))).toBe(false);
    expect(percent({ correct: 0, total: 0 })).toBe(0);
  });
});

// Runs only when asked for (npm run eval:helpers), so npm test stays quick and the same on every computer.
const describeModel = process.env.EVAL_MODEL === '1' && hostModelReady() ? describe : describe.skip;

describeModel('helper accuracy with the bundled model on this computer', () => {
  it('scores each helper with and without the model and reports the gate', async () => {
    const model = startHostModel();
    try {
      const results = [
        await scoreCategories(CATEGORY_CASES, model.ask),
        await scoreLines(LINE_RECEIPTS, model.ask),
        await scoreShops(SHOP_HEADERS, model.ask),
        await scoreQuestions(ASK_QUESTIONS, model.ask),
      ];
      const sorted = [...model.timings].sort((a, b) => a - b);
      console.log(`${formatScores(results)}\n\nModel answers: ${sorted.length}, median ${sorted[Math.floor(sorted.length / 2)] ?? 0} ms on this computer.`);
      console.log(results.map(formatAskedCases).join('\n\n'));
      for (const result of results) {
        expect(result.asked).toBeGreaterThan(0);
        expect(result.withModel.total).toBe(result.rules.total);
      }
    } finally {
      await model.close();
    }
  }, 600_000);
});

/** Rules-only correct answers on the made-up sets. Update on purpose when the rules change. */
const RULES_BASELINE = { category_suggester: 41, line_labeller: 52, shop_reader: 13, question_router: 24 };
