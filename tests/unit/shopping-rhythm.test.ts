import { addDays, type LocalDate } from '@/domain/date/local-date';
import type { ItemAmount } from '@/domain/shopping/amount';
import { hideUntil, quietReason, rhythmOf, suggestState, tripLead, type BoughtOn, type Rhythm } from '@/domain/shopping/rhythm';

const START = '2026-01-01' as LocalDate;
/** Purchases after each gap in days, the first one on 1 January. */
function bought(gaps: readonly number[], amounts?: readonly (number | null)[]): BoughtOn[] {
  let date = START;
  return [0, ...gaps].map((gap, index) => {
    date = addDays(date, gap);
    const base = amounts?.[index] ?? null;
    return { boughtOn: date, amount: base === null ? null : ({ base, unit: 'l' } satisfies ItemAmount) };
  });
}
const steady = (gaps: readonly number[], amounts?: readonly (number | null)[]): Rhythm => {
  const rhythm = rhythmOf(bought(gaps, amounts), null);
  if (rhythm === null) throw new Error('expected a rhythm');
  return rhythm;
};
const state = (rhythm: Rhythm, daysAfter: number, extra: { leadDays?: number; hiddenUntil?: LocalDate | null; skips?: number } = {}) =>
  suggestState({ rhythm, today: addDays(rhythm.lastOn, daysAfter), leadDays: 3, hiddenUntil: null, skips: 0, ...extra });

describe('buying rhythm (P5 step 3)', () => {
  it('needs three days, and counts several purchases on one day once', () => {
    expect(rhythmOf([], null)).toBeNull();
    expect(rhythmOf(bought([7]), null)).toBeNull();
    expect(rhythmOf([...bought([7]), ...bought([7])], null)).toBeNull();
    expect(steady([29, 27, 30])).toMatchObject({ everyDays: 29, nextInDays: 29, times: 4 });
  });

  it('ignores one odd gap and forgets old habits', () => {
    expect(steady([7, 7, 21, 7, 7]).everyDays).toBe(7);
    expect(steady([30, 30, 30, 7, 7, 7, 7, 7, 7, 7, 7]).everyDays).toBe(7);
  });

  it('stays quiet about irregular items', () => {
    expect(rhythmOf(bought([3, 40, 12, 90]), null)).toBeNull();
    // Two days either way is fine for short gaps.
    expect(steady([4, 6, 5, 3]).everyDays).toBe(4);
  });

  it('follows the amount bought', () => {
    expect(steady([30, 30, 30], [5000, 5000, 5000, 10000])).toMatchObject({ everyDays: 30, nextInDays: 60 });
    expect(steady([30, 60, 30], [5000, 10000, 5000, 5000]).nextInDays).toBe(30);
    // One unknown amount: only the dates count.
    expect(steady([30, 30, 30], [5000, null, 5000, 10000]).nextInDays).toBe(30);
  });

  it('uses the days the user set from the first purchase on', () => {
    expect(rhythmOf(bought([]), 30)).toMatchObject({ everyDays: 30, nextInDays: 30, own: true });
    expect(rhythmOf([], 30)).toBeNull();
  });

  it('shows from one usual trip ahead, never before 60% of the gap, and stops after twice the gap', () => {
    const monthly = steady([30, 30, 30]);
    expect([26, 27, 60, 61].map((day) => state(monthly, day))).toEqual(['no', 'due', 'due', 'no']);
    const weekly = steady([7, 7, 7]);
    expect([4, 5].map((day) => state(weekly, day, { leadDays: 7 }))).toEqual(['no', 'due']);
  });

  it('keeps daily items out of the reminders', () => {
    expect(state(steady([1, 2, 1]), 1)).toBe('often');
    const own = rhythmOf(bought([1, 1]), 2);
    expect(own === null ? null : state(own, 2)).toBe('due');
  });

  it('never gives up on days the user set, and says why another item is quiet (D-240)', () => {
    const own = rhythmOf(bought([]), 1);
    if (own === null) throw new Error('expected a rhythm');
    expect(state(own, 18)).toBe('due');
    const quiet = (rhythm: Rhythm, daysAfter: number, hiddenUntil: string | null = null, skips = 0) => quietReason({ rhythm, today: addDays(rhythm.lastOn, daysAfter), hiddenUntil, skips });
    expect(quiet(own, 18)).toBeNull();
    const weekly = steady([7, 7, 7]);
    expect([14, 15].map((day) => quiet(weekly, day))).toEqual([null, { why: 'stopped' }]);
    const until = addDays(weekly.lastOn, 10);
    expect(quiet(weekly, 8, until, 1)).toEqual({ why: 'hidden', until });
    expect(quiet(weekly, 10, until, 1)).toBeNull();
    expect(quiet(weekly, 8, until, 2)).toEqual({ why: 'hidden', until: null });
  });

  it('hides after "Not now" for half the gap, and after two until bought again', () => {
    const monthly = steady([30, 30, 30]);
    const until = hideUntil(monthly, addDays(monthly.lastOn, 28));
    expect(until).toBe(addDays(monthly.lastOn, 43));
    expect([42, 43].map((day) => state(monthly, day, { hiddenUntil: until, skips: 1 }))).toEqual(['no', 'due']);
    expect(state(monthly, 50, { skips: 2 })).toBe('no');
    const short = steady([4, 4, 4]);
    expect(hideUntil(short, short.lastOn)).toBe(addDays(short.lastOn, 3));
  });

  it('takes the lead from the usual time between trips, 1 to 7 days', () => {
    const trips = (gaps: readonly number[]) => tripLead(bought(gaps).map((day) => day.boughtOn));
    expect([trips([]), trips([1, 1, 1]), trips([3, 4, 3]), trips([14, 14])]).toEqual([7, 1, 3, 7]);
  });
});

/** Made-up households, not real shopping: guards the rules against getting noisier. */
describe('made-up households', () => {
  function random(seed: number): () => number {
    let value = seed;
    return () => {
      value = (value * 1664525 + 1013904223) % 4294967296;
      return value / 4294967296;
    };
  }

  it('is right more often than comparing the gap with the last purchase', () => {
    const score = { rules: { right: 0, all: 0 }, simple: { right: 0, all: 0 } };
    for (let home = 0; home < 18; home += 1) {
      const next = random(home + 1);
      const between = (from: number, to: number) => from + Math.floor(next() * (to - from + 1));
      const tripEvery = [7, 4, 2][home % 3] as number;
      const forgets = home % 2 === 0 ? 0.2 : 0;
      const trips: number[] = [];
      for (let day = 0; day < 300; day += Math.max(1, tripEvery + between(-1, 1))) trips.push(day);
      const items = Array.from({ length: 14 }, (_, index) => ({ every: [7, 10, 14, 21, 30, 45][index % 6] as number, random: index >= 10, need: between(0, 20), seen: [] as number[], real: [] as number[] }));
      for (const trip of trips) {
        for (const item of items) {
          if (trip < item.need) continue;
          item.real.push(trip);
          if (next() >= forgets) item.seen.push(trip);
          item.need = trip + (item.random ? between(3, 90) : Math.max(1, Math.round(item.every * (0.8 + next() * 0.4))));
        }
      }
      const dateOf = new Map(trips.map((day) => [day, addDays(START, day)]));
      const date = (day: number) => dateOf.get(day) as LocalDate;
      for (const item of items) {
        for (const trip of trips.filter((day) => day > 100 && day < 280)) {
          const seen = item.seen.filter((day) => day < trip);
          const purchases = seen.map((day) => ({ boughtOn: date(day), amount: null }));
          const right = item.real.some((day) => day >= trip && day <= trip + tripEvery);
          const lead = tripLead(trips.filter((day) => day < trip).map(date));
          const rhythm = rhythmOf(purchases, null);
          const last = seen.at(-1);
          if (rhythm !== null && suggestState({ rhythm, today: date(trip), leadDays: lead, hiddenUntil: null, skips: 0 }) === 'due') {
            score.rules.all += 1;
            if (right) score.rules.right += 1;
          }
          if (seen.length >= 2 && last !== undefined && trip - last >= (last - (seen[0] as number)) / (seen.length - 1) - lead) {
            score.simple.all += 1;
            if (right) score.simple.right += 1;
          }
        }
      }
    }
    const share = ({ right, all }: { right: number; all: number }) => right / all;
    expect(score.rules.all).toBeGreaterThan(1000);
    expect(share(score.rules)).toBeGreaterThan(share(score.simple) + 0.05);
  });
});
