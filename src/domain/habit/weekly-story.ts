/**
 * Shaptahik Golpo (weekly story, SRS §23.5.8), method version 1: three true facts, then one choice
 * for next week. Pure. Every fact is a figure Spending Memory or another reviewed rule already
 * computed from confirmed records (SRS §9.3 E); this module only scores and picks them. The card
 * orderer helper may later choose the order among these same candidates (SRS §23.4); without a
 * model, the top three by score.
 */
export const STORY_METHOD = 'weekly_story_v1';
export const STORY_SIZE = 3;
/** A fact needs this score to be shown; fewer than three above it means no story that week. */
export const STORY_THRESHOLD = 25;
export const NOVELTY_BONUS = 30;
export const ACTION_BONUS = 15;
/** Novelty is judged against the facts of the last four stories. */
export const NOVELTY_WEEKS = 4;

export type StoryFact =
  | { readonly type: 'week_total'; readonly direction: 'up' | 'down' | 'steady'; readonly currentMinor: number; readonly baselineMinor: number; readonly changePercent: number | null }
  | { readonly type: 'category_up'; readonly categoryId: string; readonly currentMinor: number; readonly baselineMinor: number; readonly changePercent: number }
  | { readonly type: 'unusual'; readonly transactionId: string; readonly categoryId: string; readonly amountMinor: number; readonly medianMinor: number }
  | { readonly type: 'group_pace'; readonly groupId: string; readonly currentMinor: number; readonly usualMinor: number }
  | { readonly type: 'worth_it'; readonly categoryId: string; readonly worth: number; readonly total: number }
  | { readonly type: 'rule_held'; readonly keptDays: number; readonly days: number }
  | { readonly type: 'counted'; readonly checks: number }
  | { readonly type: 'bills_paid'; readonly count: number }
  | { readonly type: 'top_category'; readonly categoryId: string; readonly count: number };

export type FactTone = 'positive' | 'neutral' | 'watch';

export interface ScoredFact {
  readonly fact: StoryFact;
  /** Names the fact without amounts, for novelty and `story_log`. */
  readonly key: string;
  readonly tone: FactTone;
  /** The user can pick a rule from it at the end of the story. */
  readonly actionable: boolean;
  readonly score: number;
}

export function factKey(fact: StoryFact): string {
  switch (fact.type) {
    case 'week_total':
      return `week_total:${fact.direction}`;
    case 'category_up':
      return `category_up:${fact.categoryId}`;
    case 'unusual':
      return `unusual:${fact.categoryId}`;
    case 'group_pace':
      return `group_pace:${fact.groupId}`;
    case 'worth_it':
      return `worth_it:${fact.categoryId}`;
    case 'rule_held':
      return 'rule_held';
    case 'counted':
      return 'counted';
    case 'bills_paid':
      return 'bills_paid';
    case 'top_category':
      return `top_category:${fact.categoryId}`;
    default: {
      const never: never = fact;
      return never;
    }
  }
}

function capped(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

/** Tone, whether a rule can follow it, and its size (0 to 100). */
export function describe(fact: StoryFact): { tone: FactTone; actionable: boolean; size: number } {
  switch (fact.type) {
    case 'week_total':
      if (fact.direction === 'down') return { tone: 'positive', actionable: false, size: capped(Math.abs(fact.changePercent ?? 20)) };
      if (fact.direction === 'up') return { tone: 'watch', actionable: false, size: capped(Math.abs(fact.changePercent ?? 20)) };
      return { tone: 'neutral', actionable: false, size: 20 };
    case 'category_up':
      return { tone: 'watch', actionable: true, size: capped(fact.changePercent / 2) };
    case 'unusual':
      return { tone: 'watch', actionable: false, size: capped(fact.medianMinor > 0 ? (fact.amountMinor * 10) / fact.medianMinor : 50) };
    case 'group_pace':
      return { tone: 'watch', actionable: false, size: 40 };
    case 'worth_it':
      return { tone: 'positive', actionable: false, size: 40 };
    case 'rule_held':
      return { tone: fact.keptDays * 2 >= fact.days ? 'positive' : 'neutral', actionable: false, size: 45 };
    case 'counted':
      return { tone: 'positive', actionable: false, size: 30 };
    case 'bills_paid':
      return { tone: 'positive', actionable: false, size: 25 };
    case 'top_category':
      return { tone: 'neutral', actionable: false, size: 15 };
    default: {
      const never: never = fact;
      return never;
    }
  }
}

/** Score from size of change, novelty against the last four stories, and whether the user can act on it. */
export function scoreFacts(facts: readonly StoryFact[], recentKeys: ReadonlySet<string>): ScoredFact[] {
  return facts.map((fact) => {
    const key = factKey(fact);
    const { tone, actionable, size } = describe(fact);
    const score = size + (recentKeys.has(key) ? 0 : NOVELTY_BONUS) + (actionable ? ACTION_BONUS : 0);
    return { fact, key, tone, actionable, score };
  });
}

export type Story =
  | { readonly status: 'ready'; readonly facts: readonly ScoredFact[]; readonly candidates: readonly ScoredFact[] }
  | { readonly status: 'not_enough'; readonly found: number };

/**
 * The three facts shown (SRS §23.5.8): the top three by score above the threshold, with at least
 * one positive or neutral fact when one exists. A week with fewer than three shows no story.
 * `order`, when given (the card orderer helper), must name three distinct indices of the eligible
 * candidates; anything else falls back to the score order.
 */
export function pickStory(scored: readonly ScoredFact[], order: readonly number[] | null = null): Story {
  const eligible = [...scored]
    .filter((fact) => fact.score >= STORY_THRESHOLD)
    .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
  // One fact per key: two of the same kind would read as one.
  const unique = eligible.filter((fact, index) => eligible.findIndex((other) => other.key === fact.key) === index);
  if (unique.length < STORY_SIZE) return { status: 'not_enough', found: unique.length };

  const valid =
    order !== null &&
    order.length === STORY_SIZE &&
    new Set(order).size === STORY_SIZE &&
    order.every((index) => Number.isInteger(index) && index >= 0 && index < unique.length);
  let chosen = valid ? order.map((index) => unique[index] as ScoredFact) : unique.slice(0, STORY_SIZE);
  if (!chosen.some((fact) => fact.tone !== 'watch')) {
    const gentle = unique.find((fact) => fact.tone !== 'watch');
    if (gentle !== undefined) chosen = [...chosen.slice(0, STORY_SIZE - 1), gentle];
  }
  // Lead with something that is not a concern, if there is one.
  const sorted = [...chosen].sort((a, b) => (a.tone === 'watch' ? 1 : 0) - (b.tone === 'watch' ? 1 : 0));
  return { status: 'ready', facts: sorted, candidates: unique };
}
