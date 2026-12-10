import { CATEGORY_KEYWORDS } from '@/domain/category/category-keywords';
import type { DefaultCategoryId } from '@/domain/category/default-categories';
import type { Weekday } from '@/domain/dashboard/dashboard';
import { addDays, makeLocalDate, type LocalDate } from '@/domain/date/local-date';
import { toMerchantKey } from '@/domain/merchant/merchant-key';
import { reportComparison, reportRange } from '@/domain/report/report';
import type { DateRange } from '@/domain/transaction/transaction-query';

import { ASK_MAX_QUESTION, ASK_MAX_TOP, askSpecSchema, type AskParse, type AskSpec } from './ask-spec';

/**
 * A deterministic reader for Ask Your Money questions in English, Bangla and common Banglish
 * spellings (SRS §10). It only picks an intent, a date range, a category among the user's own and a
 * shop name; every figure comes from a reviewed query afterwards. Anything it cannot place is
 * `unsupported`, and two categories at once ask which one was meant. The question is never logged.
 */
export interface AskCategory {
  readonly id: string;
  /** Every name the user may call it: the stored name and the labels in both languages. */
  readonly names: readonly string[];
}

export interface AskContext {
  readonly today: LocalDate;
  readonly weekStart: Weekday;
  /** Expense categories only. */
  readonly categories: readonly AskCategory[];
}

const BENGALI_DIGITS = '০১২৩৪৫৬৭৮৯';
const ZERO_WIDTH = /[​-‍﻿]/g;
const PUNCTUATION = /[?!.,;:'"()[\]{}।॥‘’“”৳-]+/g;
const BENGALI_SCRIPT = /[ঀ-৿]/;

/** Lower case, Latin digits, no punctuation, single spaces. */
export function normalizeQuestion(text: string): string {
  return text
    .normalize('NFKC')
    .replace(ZERO_WIDTH, '')
    .toLowerCase()
    .replace(/[০-৯]/g, (digit) => String(BENGALI_DIGITS.indexOf(digit)))
    .replace(PUNCTUATION, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Latin suffixes Banglish adds to a word: khabar-e, bazar-er, agora-te. */
const LATIN_SUFFIXES = ['', 'e', 'er', 'te', 're', 'r', 's'];

/**
 * True when `phrase` appears at a word start in `text`. A Latin phrase must end at a word end (or
 * with a short Banglish suffix); a Bangla phrase may carry its case ending (মাসে, খাবারের).
 */
export function hasPhrase(text: string, phrase: string): boolean {
  if (phrase.length === 0) return false;
  const padded = ` ${text} `;
  let at = padded.indexOf(` ${phrase}`);
  while (at !== -1) {
    const rest = padded.slice(at + phrase.length + 1);
    if (BENGALI_SCRIPT.test(phrase)) {
      const ending = rest.split(' ')[0] ?? '';
      if (ending.length <= 3) return true;
    } else if (LATIN_SUFFIXES.some((suffix) => rest.startsWith(`${suffix} `))) {
      return true;
    }
    at = padded.indexOf(` ${phrase}`, at + 1);
  }
  return false;
}

function hasAny(text: string, phrases: readonly string[]): boolean {
  return phrases.some((phrase) => hasPhrase(text, phrase));
}

const WORDS = {
  thisMonth: ['this month', 'ei mash', 'ei mas', 'ei maser', 'ei mase', 'এই মাস', 'চলতি মাস'],
  lastMonth: ['last month', 'previous month', 'gato mash', 'goto mash', 'gotomash', 'gato mas', 'goto mas', 'ager mash', 'ager mas', 'গত মাস', 'আগের মাস'],
  thisWeek: ['this week', 'ei shoptah', 'ei soptah', 'ei sopta', 'ei shopta', 'এই সপ্তাহ', 'এ সপ্তাহ'],
  lastWeek: ['last week', 'previous week', 'gato shoptah', 'goto shoptah', 'gato soptah', 'goto soptah', 'goto sopta', 'ager shoptah', 'ager soptah', 'গত সপ্তাহ', 'আগের সপ্তাহ'],
  today: ['today', 'aj', 'aaj', 'আজ', 'আজকে'],
  yesterday: ['yesterday', 'gotokal', 'gatokal', 'goto kal', 'gato kal', 'গতকাল', 'গত কাল'],
  thisYear: ['this year', 'ei bochor', 'ei bochhor', 'ei bachar', 'এই বছর', 'চলতি বছর'],
  lastYear: ['last year', 'previous year', 'gato bochor', 'goto bochor', 'gato bochhor', 'ager bochor', 'গত বছর', 'আগের বছর'],
  compare: ['compare', 'comparison', 'vs', 'versus', 'tulona', 'tulna', 'তুলনা'],
  increase: ['increased', 'increase', 'went up', 'grew', 'gone up', 'bereche', 'bedeche', 'barche', 'barse', 'বেড়েছে', 'বাড়ছে', 'বেড়ে', 'বৃদ্ধি'],
  largest: ['largest', 'biggest', 'highest', 'top', 'boro', 'sobcheye boro', 'বড়', 'বড়', 'সবচেয়ে বড়'],
  income: ['receive', 'received', 'income', 'earn', 'earned', 'got paid', 'ay', 'aay', 'pelam', 'peyechi', 'paisi', 'আয়', 'আয়', 'পেয়েছি', 'পেয়েছি', 'পেলাম', 'জমা'],
  spend: ['spend', 'spent', 'spending', 'expense', 'expenses', 'cost', 'paid', 'khoroch', 'khorch', 'khoros', 'khorocha', 'খরচ', 'ব্যয়', 'ব্যয়'],
  howMuch: ['how much', 'koto', 'কত'],
} as const;

const NUMBER_WORDS: ReadonlyMap<string, number> = new Map([
  ['one', 1], ['two', 2], ['three', 3], ['four', 4], ['five', 5], ['six', 6], ['seven', 7], ['eight', 8], ['nine', 9], ['ten', 10],
  ['ek', 1], ['dui', 2], ['tin', 3], ['char', 4], ['panch', 5], ['pach', 5], ['choy', 6], ['sat', 7], ['aat', 8], ['noy', 9], ['dosh', 10],
  ['এক', 1], ['দুই', 2], ['তিন', 3], ['চার', 4], ['পাঁচ', 5], ['ছয়', 6], ['সাত', 7], ['আট', 8], ['নয়', 9], ['দশ', 10],
]);

const MONTHS: readonly (readonly string[])[] = [
  ['january', 'jan', 'জানুয়ারি', 'জানুয়ারী'],
  ['february', 'feb', 'ফেব্রুয়ারি', 'ফেব্রুয়ারী'],
  ['march', 'mar', 'মার্চ'],
  ['april', 'apr', 'এপ্রিল'],
  ['may', 'মে'],
  ['june', 'jun', 'জুন'],
  ['july', 'jul', 'জুলাই'],
  ['august', 'aug', 'আগস্ট', 'অগাস্ট'],
  ['september', 'sep', 'sept', 'সেপ্টেম্বর'],
  ['october', 'oct', 'অক্টোবর'],
  ['november', 'nov', 'নভেম্বর'],
  ['december', 'dec', 'ডিসেম্বর'],
];

interface ResolvedRange {
  readonly range: DateRange;
  readonly previous: DateRange;
}

function shiftRange(range: DateRange, days: number): DateRange {
  return { from: addDays(range.from, days), to: addDays(range.to, days) };
}

function monthOf(year: number, month: number): DateRange {
  const from = makeLocalDate(year, month, 1);
  const next = month === 12 ? makeLocalDate(year + 1, 1, 1) : makeLocalDate(year, month + 1, 1);
  if (from === null || next === null) throw new RangeError('Month outside the calendar');
  return { from, to: addDays(next, -1) };
}

/** The dates a question is about, and the period before it for comparisons; null when none is named. */
export function resolveDates(text: string, today: LocalDate, weekStart: Weekday): ResolvedRange | null {
  const period = (kind: 'week' | 'month' | 'year', back: number): ResolvedRange => {
    let range = reportRange(kind, today, weekStart);
    for (let i = 0; i < back; i += 1) range = reportRange(kind, addDays(range.from, -1), weekStart);
    // Like Reports: a running period is compared with the same days of the one before.
    const comparison = reportComparison(kind, range, today, weekStart);
    return { range: comparison.current, previous: comparison.previous };
  };
  const days = /(?:last|past|gato|goto|গত)\s+(\d{1,3})\s+(?:days?|din|দিন)/.exec(text);
  if (days !== null) {
    const count = Math.min(Math.max(Number(days[1]), 1), 366);
    const range = { from: addDays(today, -(count - 1)), to: today };
    return { range, previous: shiftRange(range, -count) };
  }
  if (hasAny(text, WORDS.yesterday)) {
    const day = addDays(today, -1);
    return { range: { from: day, to: day }, previous: { from: addDays(day, -1), to: addDays(day, -1) } };
  }
  // "This month" first: "compare this month with last month" is about this month.
  if (hasAny(text, WORDS.thisMonth)) return period('month', 0);
  if (hasAny(text, WORDS.thisWeek)) return period('week', 0);
  if (hasAny(text, WORDS.thisYear)) return period('year', 0);
  if (hasAny(text, WORDS.lastMonth)) return period('month', 1);
  if (hasAny(text, WORDS.lastWeek)) return period('week', 1);
  if (hasAny(text, WORDS.lastYear)) return period('year', 1);
  if (hasAny(text, WORDS.today)) return { range: { from: today, to: today }, previous: { from: addDays(today, -1), to: addDays(today, -1) } };
  const year = Number(today.slice(0, 4));
  const current = Number(today.slice(5, 7));
  for (const [index, names] of MONTHS.entries()) {
    if (!names.some((name) => hasPhrase(text, name))) continue;
    const month = index + 1;
    // A month later in the year than now means last year's.
    const range = monthOf(month > current ? year - 1 : year, month);
    const lastDayBefore = addDays(range.from, -1);
    return { range, previous: monthOf(Number(lastDayBefore.slice(0, 4)), Number(lastDayBefore.slice(5, 7))) };
  }
  return null;
}

function topCount(text: string): number {
  for (const token of text.split(' ')) {
    const digits = /^(\d{1,3})(?:টি|টা|ta|ti|to)?$/.exec(token);
    if (digits !== null) return Math.min(Math.max(Number(digits[1]), 1), ASK_MAX_TOP);
    const word = NUMBER_WORDS.get(token);
    if (word !== undefined) return word;
  }
  return 5;
}

const DATE_WORDS: readonly string[] = [
  ...WORDS.thisMonth, ...WORDS.lastMonth, ...WORDS.thisWeek, ...WORDS.lastWeek, ...WORDS.today, ...WORDS.yesterday, ...WORDS.thisYear, ...WORDS.lastYear,
];
const STOP_AFTER_SHOP = new Set(['in', 'on', 'during', 'for', 'this', 'last', 'e', 'te', 'ki', 'koto', 'কত', 'কি', 'থেকে', 'theke']);

/** A shop named with "at X" or "X theke / X থেকে", as the user typed it (lower case). */
export function findShop(text: string): string | null {
  const at = / at ((?:[^ ]+ ?){1,4})/.exec(` ${text}`);
  let words: string[] | null = null;
  if (at?.[1] !== undefined) words = at[1].trim().split(' ');
  else {
    const from = /(?:^| )((?:[^ ]+ ){0,1}[^ ]+) (?:theke|thika|থেকে)(?: |$)/.exec(text);
    if (from?.[1] !== undefined) words = from[1].split(' ');
  }
  if (words === null) return null;
  const kept: string[] = [];
  for (const word of words) {
    if (STOP_AFTER_SHOP.has(word) || DATE_WORDS.some((phrase) => phrase.split(' ')[0] === word)) break;
    kept.push(word);
  }
  // Leading Banglish/Bangla filler before a shop name.
  while (kept.length > 1 && ['ami', 'amar', 'আমি', 'আমার'].includes(kept[0] ?? '')) kept.shift();
  const shop = kept.join(' ').trim();
  return shop.length >= 2 && !hasAny(shop, WORDS.spend) ? shop : null;
}

/** Categories named in the question. A category's own name wins over a keyword hint. */
export function findCategories(text: string, categories: readonly AskCategory[]): string[] {
  const byName = categories.filter((category) => category.names.some((name) => hasPhrase(text, normalizeQuestion(name)))).map((category) => category.id);
  if (byName.length > 0) return [...new Set(byName)];
  const known = new Set(categories.map((category) => category.id));
  const byKeyword: string[] = [];
  for (const [id, words] of Object.entries(CATEGORY_KEYWORDS) as [DefaultCategoryId, readonly string[]][]) {
    if (known.has(id) && words.some((word) => hasPhrase(text, word))) byKeyword.push(id);
  }
  return byKeyword;
}

function validated(spec: AskSpec, assumedRange: boolean): AskParse {
  const parsed = askSpecSchema.safeParse(spec);
  return parsed.success ? { status: 'success', spec: parsed.data, assumedRange } : { status: 'unsupported' };
}

export function parseQuestion(question: string, context: AskContext): AskParse {
  if (question.length > ASK_MAX_QUESTION) return { status: 'unsupported' };
  const text = normalizeQuestion(question);
  if (text.length === 0) return { status: 'unsupported' };

  const named = resolveDates(text, context.today, context.weekStart);
  const dates = named ?? resolveDates('this month', context.today, context.weekStart);
  if (dates === null) return { status: 'unsupported' };
  const assumed = named === null;
  const { range, previous } = dates;

  if (hasAny(text, WORDS.compare)) return validated({ intent: 'compare_periods', range, previous }, assumed);
  if (hasAny(text, WORDS.increase)) return validated({ intent: 'top_category_increase', range, previous }, assumed);
  if (hasAny(text, WORDS.largest)) return validated({ intent: 'largest_expenses', range, top: topCount(text) }, assumed);
  if (hasAny(text, WORDS.income)) return validated({ intent: 'total_income', range }, assumed);

  const shop = findShop(text);
  const shopKey = shop === null ? null : toMerchantKey(shop);
  if (shop !== null && shopKey !== null) return validated({ intent: 'merchant_spending', range, merchantKey: shopKey, merchant: shop }, assumed);

  const categoryIds = findCategories(text, context.categories);
  if (categoryIds.length > 1) return { status: 'needs_clarification', reason: 'which_category', categoryIds: categoryIds.slice(0, 4), range, assumedRange: assumed };
  const [categoryId] = categoryIds;
  if (categoryId !== undefined) return validated({ intent: 'category_spending', range, categoryId }, assumed);

  if (hasAny(text, WORDS.spend) || hasAny(text, WORDS.howMuch)) return validated({ intent: 'total_spending', range }, assumed);
  return { status: 'unsupported' };
}
