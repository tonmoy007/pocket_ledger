import { createInsightRepository } from '@/db/repositories/insight-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { expenseWorking, largestIncrease, totalWorking, type AnswerFigure, type AskAnswer, type AskResult } from '@/domain/ask/ask-answer';
import { parseQuestion, type AskCategory } from '@/domain/ask/ask-parser';
import { askSpecSchema, type AskSpec } from '@/domain/ask/ask-spec';
import { percentChange, type Weekday } from '@/domain/dashboard/dashboard';
import { toLocalDate } from '@/domain/date/local-date';
import type { Working } from '@/domain/insights/working';
import { systemClock, type Clock } from '@/utils/clock';

export interface AskService {
  /** Reads a typed question and answers it from fixed queries; the question is never stored or logged. */
  ask(question: string, categories: readonly AskCategory[], weekStart: Weekday): Promise<AskAnswer>;
  /** Answers a specification directly (after "Which category?"); it is validated again first. */
  run(spec: AskSpec, assumedRange: boolean): Promise<AskAnswer>;
}

const NO_LIST = 1;

/**
 * Ask Your Money (SRS §10, D-15): every intent has one reviewed handler over the same queries as the
 * working screen, so an answer and its "See entries" always agree. Reconcile entries never count.
 */
export function createAskService(db: SqlExecutor, clock: Clock = systemClock): AskService {
  const transactions = createTransactionRepository(db);
  const insights = createInsightRepository(db);

  async function figure(working: Working): Promise<AnswerFigure> {
    const { count, totalMinor } = await transactions.listWorking(working, NO_LIST);
    return { totalMinor, count, working };
  }

  async function execute(spec: AskSpec): Promise<AskResult> {
    switch (spec.intent) {
      case 'total_spending':
      case 'category_spending':
      case 'merchant_spending':
      case 'total_income': {
        const working = totalWorking(spec);
        if (working === null) throw new RangeError('No working for this intent');
        return { kind: 'total', figure: await figure(working) };
      }
      case 'largest_expenses': {
        const ids = await insights.largestExpenseIds(spec.range.from, spec.range.to, spec.top);
        const working = expenseWorking(spec.range, { transactionIds: ids.length > 0 ? ids : ['none'] });
        const { items } = await transactions.listWorking(working, spec.top);
        const order = new Map(ids.map((id, index) => [id, index]));
        return { kind: 'largest', items: [...items].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)), working };
      }
      case 'compare_periods': {
        const [current, previous] = await Promise.all([figure(expenseWorking(spec.range)), figure(expenseWorking(spec.previous))]);
        return { kind: 'compare', current, previous, changePercent: percentChange(current.totalMinor, previous.totalMinor) };
      }
      case 'top_category_increase': {
        const from = spec.previous.from < spec.range.from ? spec.previous.from : spec.range.from;
        const to = spec.previous.to > spec.range.to ? spec.previous.to : spec.range.to;
        const found = largestIncrease(await insights.expensesBetween(from, to), spec.range, spec.previous);
        return { kind: 'increase', ...found, working: found.categoryId === null ? null : expenseWorking(spec.range, { categoryIds: [found.categoryId] }) };
      }
      default: {
        const never: never = spec;
        return never;
      }
    }
  }

  async function run(spec: AskSpec, assumedRange: boolean): Promise<AskAnswer> {
    const parsed = askSpecSchema.safeParse(spec);
    if (!parsed.success) return { status: 'unsupported' };
    return { status: 'answer', spec: parsed.data, assumedRange, result: await execute(parsed.data) };
  }

  return {
    run,
    async ask(question, categories, weekStart) {
      const parse = parseQuestion(question, { today: toLocalDate(clock()), weekStart, categories });
      switch (parse.status) {
        case 'success':
          return run(parse.spec, parse.assumedRange);
        case 'needs_clarification':
          return { status: 'needs_clarification', categoryIds: parse.categoryIds, range: parse.range, assumedRange: parse.assumedRange };
        case 'unsupported':
          return { status: 'unsupported' };
        default: {
          const never: never = parse;
          return never;
        }
      }
    },
  };
}
