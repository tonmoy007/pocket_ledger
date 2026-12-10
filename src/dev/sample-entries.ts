import { addDays, type LocalDate } from '@/domain/date/local-date';
import type { ManualEntryInput } from '@/domain/transaction/manual-entry';
import type { NewTransaction } from '@/domain/transaction/transaction';

/**
 * Made-up manual entries for trying the transaction list on a development build:
 * several months of dates, both types, every default category, English and Bangla names.
 * Deterministic: the same arguments always give the same entries.
 */

const EXPENSES: readonly { categoryId: string; merchants: readonly string[]; minTaka: number; maxTaka: number }[] = [
  { categoryId: 'cat_food', merchants: ['Karim Tea Stall', 'Star Kabab', 'Sultan’s Dine', 'রহিম হোটেল'], minTaka: 40, maxTaka: 1800 },
  { categoryId: 'cat_groceries', merchants: ['Shwapno', 'Agora', 'Meena Bazar', 'করিম স্টোর'], minTaka: 150, maxTaka: 6500 },
  { categoryId: 'cat_transportation', merchants: ['Pathao', 'Uber', 'CNG', 'বাস ভাড়া'], minTaka: 30, maxTaka: 900 },
  { categoryId: 'cat_shopping', merchants: ['Daraz', 'Aarong', 'Bashundhara City'], minTaka: 300, maxTaka: 9000 },
  { categoryId: 'cat_housing', merchants: ['House rent'], minTaka: 18000, maxTaka: 25000 },
  { categoryId: 'cat_utilities', merchants: ['DESCO', 'Titas Gas', 'Grameenphone', 'Link3'], minTaka: 300, maxTaka: 3500 },
  { categoryId: 'cat_healthcare', merchants: ['Lazz Pharma', 'Popular Diagnostic'], minTaka: 120, maxTaka: 4500 },
  { categoryId: 'cat_education', merchants: ['Rokomari', 'Coaching fee'], minTaka: 250, maxTaka: 5000 },
  { categoryId: 'cat_entertainment', merchants: ['Star Cineplex', 'Netflix'], minTaka: 250, maxTaka: 1500 },
  { categoryId: 'cat_family', merchants: ['Sent to mother', 'আব্বুকে পাঠানো'], minTaka: 1000, maxTaka: 10000 },
];

const INCOMES: readonly { categoryId: string; merchants: readonly string[]; minTaka: number; maxTaka: number }[] = [
  { categoryId: 'cat_salary', merchants: ['Acme Ltd'], minTaka: 45000, maxTaka: 65000 },
  { categoryId: 'cat_freelance', merchants: ['Upwork', 'Fiverr', 'Client project'], minTaka: 3000, maxTaka: 25000 },
];

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
}

function pick<T>(next: () => number, values: readonly T[]): T {
  const value = values[Math.floor(next() * values.length)];
  if (value === undefined) throw new RangeError('Nothing to pick from');
  return value;
}

/** `count` entries dated from today back over `days` days, newest first. */
export function makeSampleEntries(count: number, today: LocalDate, newId: () => string, days = 120, seed = 42): ManualEntryInput[] {
  const next = random(seed);
  const entries: ManualEntryInput[] = [];
  for (let index = 0; index < count; index++) {
    const offset = Math.min(days - 1, Math.floor((index * days) / Math.max(1, count)));
    const income = next() < 0.12;
    const group = pick(next, income ? INCOMES : EXPENSES);
    const taka = group.minTaka + Math.floor(next() * (group.maxTaka - group.minTaka + 1));
    const poisha = next() < 0.25 ? 50 : 0;
    entries.push({
      id: newId(),
      type: income ? 'income' : 'expense',
      amountMinor: taka * 100 + poisha,
      categoryId: group.categoryId,
      transactionDate: addDays(today, -offset),
      merchant: pick(next, group.merchants),
      description: next() < 0.3 ? 'Sample entry' : null,
      notes: null,
    });
  }
  return entries;
}

/** The same made-up entries as ready-to-insert transactions, for the 20,000-entry speed check. */
export function makeSampleTransactions(count: number, today: LocalDate, newId: () => string, days = 730, seed = 7): NewTransaction[] {
  return makeSampleEntries(count, today, newId, days, seed).map((entry, index) => ({
    id: entry.id,
    type: entry.type,
    amountMinor: entry.amountMinor,
    categoryId: entry.categoryId,
    merchant: entry.merchant,
    description: entry.description,
    notes: entry.notes,
    transactionDate: entry.transactionDate,
    // Mostly typed by hand, some by voice, so the source filter has something to find.
    source: index % 7 === 0 ? 'voice' : 'manual',
    receiptId: null,
  }));
}
