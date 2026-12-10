import { z } from 'zod';

import { isValidLocalDate } from '@/domain/date/local-date';

import { monthBack, type Idea } from './ideas';
import { type CategoryFacts, type Insight } from './spending-memory';

/**
 * Which entries a figure was read from, so every insight, idea and answer opens its working in one
 * tap (SRS §9.2, §23.2). Passed as a route parameter, so it is checked again with Zod when read.
 * Pocket Check reconcile entries are never part of it, as they are never part of an insight.
 */
const localDate = z.string().refine(isValidLocalDate, 'Not a calendar date');
const id = z.string().min(1).max(80);

export const workingSchema = z
  .object({
    type: z.enum(['expense', 'income']),
    from: localDate,
    to: localDate,
    /** Null for every category. */
    categoryIds: z.array(id).max(40).nullable(),
    merchantKey: z.string().min(1).max(200).nullable(),
    /** Null for every entry that fits; else just these (a largest-N list, one unusual entry). */
    transactionIds: z.array(id).max(20).nullable(),
  })
  .strict()
  .refine((value) => value.from <= value.to, 'Range is reversed');

export type Working = z.infer<typeof workingSchema>;

/** Reads a working from a route parameter; null when it is missing or not valid. */
export function parseWorking(text: string | undefined): Working | null {
  if (text === undefined || text.length > 4000) return null;
  try {
    const parsed = workingSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function workingParam(working: Working): string {
  return JSON.stringify(working);
}

/** The categories of a group, sorted, for a working over a whole group. */
export function categoriesInGroup(categories: ReadonlyMap<string, CategoryFacts>, groupId: string): string[] {
  return [...categories.values()].filter((facts) => facts.groupId === groupId).map((facts) => facts.id).sort().slice(0, 40);
}

const EXPENSE = { type: 'expense', merchantKey: null } as const;

/** The entries an insight was read from. */
export function workingForInsight(insight: Insight): Working {
  switch (insight.type) {
    case 'weekly_spending':
      return { ...EXPENSE, from: insight.week.from, to: insight.week.to, categoryIds: null, transactionIds: null };
    case 'category_up':
      return { ...EXPENSE, from: insight.week.from, to: insight.week.to, categoryIds: [insight.categoryId], transactionIds: null };
    case 'unusual_expense':
      // The 90 days of entries its usual was read from, through the entry itself.
      return { ...EXPENSE, from: insight.evidence.range.from, to: insight.date, categoryIds: [insight.categoryId], transactionIds: null };
    default: {
      const never: never = insight;
      return never;
    }
  }
}

/** The entries behind an idea's figure. */
export function workingForIdea(idea: Idea, categories: ReadonlyMap<string, CategoryFacts>): Working {
  switch (idea.type) {
    case 'pace':
      return { ...EXPENSE, from: monthBack(idea.range.to, 0).from, to: idea.range.to, categoryIds: categoriesInGroup(categories, idea.groupId), transactionIds: null };
    case 'budget':
      return { ...EXPENSE, from: idea.range.from, to: idea.range.to, categoryIds: [idea.categoryId], transactionIds: null };
    case 'hidden':
    case 'kind':
      return { ...EXPENSE, from: idea.range.from, to: idea.range.to, categoryIds: null, transactionIds: idea.entryIds.length > 0 ? [...idea.entryIds] : ['none'] };
    default: {
      const never: never = idea;
      return never;
    }
  }
}
