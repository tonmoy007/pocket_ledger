import { addDays, daysBetween, type LocalDate } from '@/domain/date/local-date';

import { addMonthsClamped, type Frequency } from './schedule';
import { medianInt, spreadsMoreThan, steadyInterval, within, type IntervalKind } from './stats';

/**
 * Recurring-payment detection (SRS §9.3 C, §12, §23.5.15), method version 1. Statistics only, no
 * model: entries from the same payee (or, without a payee, the same category) with a similar amount
 * at a steady interval, at least three times. The result is a suggestion; nothing is tracked until
 * the user confirms it.
 */
export const DETECTION_METHOD_VERSION = 1;

/** A confirmed live expense, as the detector reads it. Reconcile entries are never passed in (D-51). */
export interface HistoryEntry {
  readonly id: string;
  readonly date: LocalDate;
  readonly amountMinor: number;
  readonly merchantKey: string | null;
  /** What the user typed, for the suggestion's name. */
  readonly merchant: string | null;
  readonly categoryId: string | null;
}

export type DetectionConfidence = 'high' | 'medium' | 'low';

export interface BillCandidate {
  /** Stable while the pattern holds; also the dismissal key. */
  readonly key: string;
  readonly merchantKey: string | null;
  readonly merchant: string | null;
  readonly categoryId: string | null;
  readonly frequency: Exclude<Frequency, 'custom'>;
  /** Median of the matched payments. */
  readonly typicalAmountMinor: number;
  readonly minAmountMinor: number;
  readonly maxAmountMinor: number;
  readonly isVariable: boolean;
  readonly occurrences: number;
  /** Observed history. */
  readonly firstSeen: LocalDate;
  readonly lastSeen: LocalDate;
  /** Predicted: an estimate, never a promise. On or after today. */
  readonly nextEstimated: LocalDate;
  /** Day of the month it usually falls on, for monthly and longer patterns. */
  readonly usualDay: number | null;
  readonly confidence: DetectionConfidence;
  /** Ids of the entries it was found from, oldest first, so the working can be shown. */
  readonly entryIds: readonly string[];
}

/** What is already tracked, so it is not suggested again. */
export interface TrackedBillKey {
  readonly merchantKey: string | null;
  readonly categoryId: string | null;
}

export interface DetectOptions {
  readonly today: LocalDate;
  readonly tracked: readonly TrackedBillKey[];
  /** Keys the user dismissed. */
  readonly dismissed: ReadonlySet<string>;
}

const MIN_OCCURRENCES = 3;
/** "Similar amount" (SRS §23.3). */
const SIMILAR_PERCENT = 10;
/** A payee whose amount moves this much or less, at a steady interval, may still be a variable bill. */
const VARIABLE_PERCENT = 60;

function groupKey(entry: HistoryEntry): string | null {
  if (entry.merchantKey !== null && entry.merchantKey.length > 0) return `m:${entry.merchantKey}`;
  if (entry.categoryId !== null) return `c:${entry.categoryId}`;
  return null;
}

/** One entry per date (the first written), oldest first. */
function onePerDay(entries: readonly HistoryEntry[]): HistoryEntry[] {
  const byDate = new Map<string, HistoryEntry>();
  for (const entry of entries) if (!byDate.has(entry.date)) byDate.set(entry.date, entry);
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** The largest set of entries whose amounts are within 10% of one of them. */
function largestSimilarCluster(entries: readonly HistoryEntry[]): HistoryEntry[] {
  let best: HistoryEntry[] = [];
  const centres = new Set(entries.map((entry) => entry.amountMinor));
  for (const centre of centres) {
    const members = entries.filter((entry) => within(entry.amountMinor, centre, SIMILAR_PERCENT));
    if (members.length > best.length) best = members;
  }
  return best;
}

function gapsOf(entries: readonly HistoryEntry[]): number[] {
  const gaps: number[] = [];
  for (let i = 1; i < entries.length; i += 1) gaps.push(daysBetween((entries[i - 1] as HistoryEntry).date, (entries[i] as HistoryEntry).date));
  return gaps;
}

const KIND_DAYS: Readonly<Record<IntervalKind, number>> = { weekly: 7, monthly: 30, quarterly: 91, yearly: 365 };
const KIND_MONTHS: Readonly<Partial<Record<IntervalKind, number>>> = { monthly: 1, quarterly: 3, yearly: 12 };

function dayOfMonth(date: LocalDate): number {
  return Number(date.slice(8, 10));
}

/** The next date of the pattern after its last payment, moved forward until it is not before today. */
function nextEstimate(kind: IntervalKind, last: LocalDate, usualDay: number | null, today: LocalDate): LocalDate {
  const months = KIND_MONTHS[kind];
  let next = months !== undefined ? addMonthsClamped(last, months, usualDay ?? undefined) : addDays(last, KIND_DAYS[kind]);
  for (let guard = 0; next < today && guard < 600; guard += 1) {
    next = months !== undefined ? addMonthsClamped(next, months, usualDay ?? undefined) : addDays(next, KIND_DAYS[kind]);
  }
  return next;
}

function analyse(group: string, entries: readonly HistoryEntry[], today: LocalDate): BillCandidate | null {
  const days = onePerDay(entries);
  if (days.length < MIN_OCCURRENCES) return null;

  let members = largestSimilarCluster(days);
  let pattern = members.length >= MIN_OCCURRENCES ? steadyInterval(gapsOf(members)) : null;
  let variable = false;
  // A payee paid at a steady interval with a moving amount (electricity, top-ups) is a variable bill.
  if (pattern === null && group.startsWith('m:')) {
    const amounts = days.map((entry) => entry.amountMinor);
    const median = medianInt(amounts);
    if (amounts.every((amount) => within(amount, median, VARIABLE_PERCENT))) {
      members = days;
      pattern = steadyInterval(gapsOf(days));
      variable = pattern !== null;
    }
  }
  if (pattern === null) return null;

  const first = members[0] as HistoryEntry;
  const last = members[members.length - 1] as HistoryEntry;
  // A pattern that stopped more than two periods ago (plus a week) is history, not a bill.
  if (daysBetween(last.date, today) > KIND_DAYS[pattern.kind] * 2 + 7) return null;

  const amounts = members.map((entry) => entry.amountMinor);
  const typical = medianInt(amounts);
  const isVariable = variable || spreadsMoreThan(amounts, SIMILAR_PERCENT);
  const usualDay = KIND_MONTHS[pattern.kind] !== undefined ? medianInt(members.map((entry) => dayOfMonth(entry.date))) : null;
  const gaps = members.length - 1;
  const allFit = pattern.fitting === gaps;
  const confidence: DetectionConfidence = isVariable
    ? members.length >= 4 && allFit
      ? 'medium'
      : 'low'
    : members.length >= 4 && allFit
      ? 'high'
      : 'medium';

  const named = [...members].reverse().find((entry) => entry.merchant !== null && entry.merchant.length > 0);
  return {
    key: `recurring:${group}:${pattern.kind}`,
    merchantKey: group.startsWith('m:') ? group.slice(2) : null,
    merchant: named?.merchant ?? null,
    categoryId: last.categoryId,
    frequency: pattern.kind,
    typicalAmountMinor: typical,
    minAmountMinor: Math.min(...amounts),
    maxAmountMinor: Math.max(...amounts),
    isVariable,
    occurrences: members.length,
    firstSeen: first.date,
    lastSeen: last.date,
    nextEstimated: nextEstimate(pattern.kind, last.date, usualDay, today),
    usualDay,
    confidence,
    entryIds: members.map((entry) => entry.id),
  };
}

const CONFIDENCE_ORDER: Readonly<Record<DetectionConfidence, number>> = { high: 0, medium: 1, low: 2 };

function isTracked(group: string, tracked: readonly TrackedBillKey[]): boolean {
  if (group.startsWith('m:')) return tracked.some((bill) => bill.merchantKey === group.slice(2));
  // A category already tracked through a bill without a payee is not suggested again.
  return tracked.some((bill) => bill.merchantKey === null && bill.categoryId === group.slice(2));
}

/**
 * Bills and subscriptions that look regular in the history, most certain first. Groups already
 * tracked or dismissed are left out.
 */
export function detectBillCandidates(history: readonly HistoryEntry[], options: DetectOptions): BillCandidate[] {
  const groups = new Map<string, HistoryEntry[]>();
  for (const entry of history) {
    if (entry.date > options.today) continue;
    const key = groupKey(entry);
    if (key === null) continue;
    const list = groups.get(key);
    if (list) list.push(entry);
    else groups.set(key, [entry]);
  }

  const candidates: BillCandidate[] = [];
  for (const [group, entries] of groups) {
    if (isTracked(group, options.tracked)) continue;
    const candidate = analyse(group, entries, options.today);
    if (candidate !== null && !options.dismissed.has(candidate.key)) candidates.push(candidate);
  }
  return candidates.sort(
    (a, b) =>
      CONFIDENCE_ORDER[a.confidence] - CONFIDENCE_ORDER[b.confidence] ||
      b.occurrences - a.occurrences ||
      (a.nextEstimated < b.nextEstimated ? -1 : a.nextEstimated > b.nextEstimated ? 1 : 0),
  );
}
