import { CLOSE_PERCENT, LIMIT_STEP_MINOR } from '@/domain/limits/alert-levels';
import {
  levelToFire,
  limitInputSchema,
  medianMinor,
  meterPreview,
  meterTone,
  paceAhead,
  pastPeriods,
  percentOf,
  projectedMinor,
  reachedLevels,
  roundUpToStep,
  usualLimit,
} from '@/domain/limits/limits';

const MONTH = { from: '2026-12-01', to: '2026-12-31' };
const ON = { half: false, close: true, reached: true, pace: true };

describe('limits (D-113 to D-118)', () => {
  it('counts percent in whole numbers and turns amber only from 80%, never red', () => {
    expect(percentOf(7_999, 10_000)).toBe(79);
    expect(meterTone(79)).toBe('calm');
    expect(meterTone(CLOSE_PERCENT)).toBe('amber');
    expect(meterTone(250)).toBe('amber');
    expect(percentOf(100, 0)).toBe(0);
  });

  it('shows where an entry would leave the limit, and how far past it', () => {
    expect(meterPreview(100_000, 90_000, 25_000)).toMatchObject({ percentAfter: 115, pastByMinor: 15_000, tone: 'amber', leftAfterMinor: 0 });
    expect(meterPreview(100_000, 120_000, 5_000).pastByMinor).toBe(5_000);
    expect(meterPreview(100_000, 10_000, 5_000)).toMatchObject({ pastByMinor: 0, leftAfterMinor: 85_000, tone: 'calm' });
  });

  it('projects pace only from day 7 of a month and day 3 of a week', () => {
    expect(projectedMinor(30_000, MONTH, '2026-12-06', 'month')).toBeNull();
    expect(projectedMinor(70_000, MONTH, '2026-12-07', 'month')).toBe(310_000);
    const week = { from: '2026-12-05', to: '2026-12-11' };
    expect(projectedMinor(1_000, week, '2026-12-06', 'week')).toBeNull();
    expect(projectedMinor(3_000, week, '2026-12-07', 'week')).toBe(7_000);
  });

  it('flags pace only when 10% or more above and not yet reached', () => {
    expect(paceAhead(50_000, 100_000, 110_000)).toBe(true);
    expect(paceAhead(50_000, 100_000, 109_999)).toBe(false);
    expect(paceAhead(100_000, 100_000, 200_000)).toBe(false);
    expect(paceAhead(1, 100, null)).toBe(false);
  });

  it('reaches only the levels the user turned on', () => {
    const limit = { amountMinor: 100_000, alerts: ON, period: 'month' as const };
    expect(reachedLevels(limit, 85_000, MONTH, '2026-12-28')).toEqual(['close']);
    expect(reachedLevels({ ...limit, alerts: { ...ON, half: true } }, 60_000, MONTH, '2026-12-28')).toEqual(['half']);
    expect(reachedLevels(limit, 100_000, MONTH, '2026-12-28')).toEqual(['close', 'reached']);
    expect(reachedLevels(limit, 40_000, MONTH, '2026-12-10')).toEqual(['pace']);
    expect(reachedLevels({ ...limit, alerts: { half: false, close: false, reached: false, pace: false } }, 200_000, MONTH, '2026-12-28')).toEqual([]);
  });

  it('fires each level once a period, strongest first, never a weaker one after', () => {
    expect(levelToFire(['close', 'reached'], new Set())).toBe('reached');
    expect(levelToFire(['close', 'reached'], new Set(['reached']))).toBeNull();
    expect(levelToFire(['close'], new Set(['pace']))).toBe('close');
    expect(levelToFire(['pace'], new Set(['close']))).toBeNull();
    expect(levelToFire([], new Set())).toBeNull();
  });

  it('suggests the usual: median of past periods rounded up to ৳500', () => {
    expect(roundUpToStep(0, 'BDT')).toBe(LIMIT_STEP_MINOR);
    expect(roundUpToStep(50_001, 'BDT')).toBe(100_000);
    expect(medianMinor([30, 10, 20, 40])).toBe(20);
    expect(usualLimit([120_000, 410_000, 300_000], '2026-09-30', '2026-08-15', 'BDT')).toEqual({ status: 'ready', usualMinor: 300_000, suggestedMinor: 300_000 });
    expect(usualLimit([120_000, 410_050, 300_010], '2026-09-30', '2026-08-15', 'BDT')).toMatchObject({ suggestedMinor: 350_000 });
  });

  it('says "not enough data yet" without three months of history or any spend', () => {
    expect(usualLimit([0, 0, 50_000], '2026-09-30', '2026-10-02', 'BDT')).toEqual({ status: 'not_enough_data' });
    expect(usualLimit([0, 0, 0], '2026-09-30', '2026-01-01', 'BDT')).toEqual({ status: 'not_enough_data' });
    expect(usualLimit([1, 2, 3], '2026-09-30', null, 'BDT')).toEqual({ status: 'not_enough_data' });
  });

  it('lists past full periods oldest first', () => {
    expect(pastPeriods('month', MONTH, 3)).toEqual([
      { from: '2026-09-01', to: '2026-09-30' },
      { from: '2026-10-01', to: '2026-10-31' },
      { from: '2026-11-01', to: '2026-11-30' },
    ]);
    expect(pastPeriods('week', { from: '2026-12-07', to: '2026-12-13' }, 1)).toEqual([{ from: '2026-11-30', to: '2026-12-06' }]);
  });

  it('refuses a zero or fractional limit', () => {
    const base = { id: 'l', scope: 'category', targetId: 'cat_food', period: 'month', alerts: ON, expectedUpdatedAt: null };
    expect(limitInputSchema.safeParse({ ...base, amountMinor: 0 }).success).toBe(false);
    expect(limitInputSchema.safeParse({ ...base, amountMinor: 10.5 }).success).toBe(false);
    expect(limitInputSchema.safeParse({ ...base, amountMinor: 50_000 }).success).toBe(true);
  });
});
