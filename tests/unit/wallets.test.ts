import type { CountAnchor } from '@/domain/habit/money-on-hand';
import { countsAfter, transferInputSchema, walletBalances, walletForProvider, type WalletMove, type WalletTransfer } from '@/domain/habit/wallets';

const TODAY = '2026-12-27';
const anchor: CountAnchor = { checkId: 'c1', asOfDate: '2026-12-20', countedAt: '2026-12-20T12:00:00.000Z', totalMinor: 100_000 };
const move = (patch: Partial<WalletMove>): WalletMove => ({ kind: 'expense', amountMinor: 1_000, date: '2026-12-21', createdAt: '2026-12-21T10:00:00.000Z', checkId: null, id: 'm', placeId: 'cash', ...patch });
const transfer = (patch: Partial<WalletTransfer> = {}): WalletTransfer => ({
  id: 'w1',
  fromPlaceId: 'bank',
  toPlaceId: 'cash',
  amountMinor: 20_000,
  date: '2026-12-22',
  note: null,
  createdAt: '2026-12-22T10:00:00.000Z',
  updatedAt: '2026-12-22T10:00:00.000Z',
  ...patch,
});
const PLACES = [{ id: 'cash' }, { id: 'bank' }, { id: 'new' }];
const COUNTS = new Map([
  ['cash', 30_000],
  ['bank', 70_000],
]);
const balances = (moves: readonly WalletMove[], transfers: readonly WalletTransfer[] = [], places = PLACES) =>
  walletBalances({ places, anchor, counts: COUNTS, moves, transfers, today: TODAY });

describe('wallet balances (D-262)', () => {
  it('knows no balance before the first count', () => {
    const result = walletBalances({ places: PLACES, anchor: null, counts: new Map(), moves: [move({})], transfers: [transfer()], today: TODAY });
    expect(result.elsewhereMinor).toBeNull();
    expect([...result.balances.values()]).toEqual([{ kind: 'not_counted' }, { kind: 'not_counted' }, { kind: 'not_counted' }]);
  });

  it('adds what came in and takes off what went out since the count, in that wallet only', () => {
    const result = balances([
      move({}),
      move({ kind: 'income', amountMinor: 50_000, placeId: 'bank' }),
      move({ amountMinor: 9_999, date: '2026-12-19', createdAt: '2026-12-19T10:00:00.000Z' }),
      move({ amountMinor: 8_888, date: '2026-12-28' }),
    ]);
    expect(result.balances.get('cash')).toMatchObject({ balanceMinor: 29_000, countedMinor: 30_000, inMinor: 0, outMinor: 1_000 });
    expect(result.balances.get('bank')).toMatchObject({ balanceMinor: 120_000, inMinor: 50_000 });
    expect(result.balances.get('new')).toEqual({ kind: 'not_counted' });
    expect(result.elsewhereMinor).toBe(0);
  });

  it('moves money between wallets without changing money on hand', () => {
    const without = balances([move({})]);
    const result = balances([move({})], [transfer(), transfer({ id: 'w2', date: '2026-12-18', createdAt: '2026-12-18T10:00:00.000Z' })]);
    expect(result.balances.get('cash')).toMatchObject({ balanceMinor: 49_000, movedInMinor: 20_000 });
    expect(result.balances.get('bank')).toMatchObject({ balanceMinor: 50_000, movedOutMinor: 20_000 });
    expect(result.onHand).toEqual(without.onHand);
  });

  it('always adds up to money on hand: what has no counted wallet is shown apart', () => {
    const result = balances([move({ placeId: null, amountMinor: 700 }), move({ kind: 'income', placeId: 'new', amountMinor: 5_000 })], [transfer({ toPlaceId: 'new', amountMinor: 1_500 })]);
    expect(result.elsewhereMinor).toBe(-700 + 5_000 + 1_500);
    const shown = [...result.balances.values()].reduce((sum, item) => sum + (item.kind === 'counted' ? item.balanceMinor : 0), 0);
    expect(result.onHand).toMatchObject({ amountMinor: shown + (result.elsewhereMinor ?? 0) });
  });

  it('a move on the day of the count counts only when recorded after it', () => {
    expect(countsAfter({ date: '2026-12-20', createdAt: '2026-12-20T11:59:00.000Z' }, anchor, TODAY)).toBe(false);
    expect(countsAfter({ date: '2026-12-20', createdAt: '2026-12-20T12:01:00.000Z' }, anchor, TODAY)).toBe(true);
    expect(countsAfter({ date: '2026-12-28', createdAt: '2026-12-27T12:00:00.000Z' }, anchor, TODAY)).toBe(false);
  });
});

describe('the wallet of a pasted message (D-264)', () => {
  const bkash = { name: 'My bKash', kind: 'bkash' as const };
  const city = { name: 'City Bank', kind: 'bank' as const };
  const rocket = { name: 'Rocket', kind: 'other' as const };

  it('is the only one of the sender, by kind or by name', () => {
    expect(walletForProvider('bkash', [bkash, city, rocket])).toBe(bkash);
    expect(walletForProvider('bank', [bkash, city, rocket])).toBe(city);
    expect(walletForProvider('rocket', [bkash, city, rocket])).toBe(rocket);
  });

  it('is left to the user when two fit or none does', () => {
    expect(walletForProvider('bank', [city, { name: 'Brac', kind: 'bank' as const }])).toBeNull();
    expect(walletForProvider('upay', [bkash, city, rocket])).toBeNull();
  });
});

describe('a move as input', () => {
  const input = { id: 'w1', fromPlaceId: 'a', toPlaceId: 'b', amountMinor: 100, date: '2026-12-27', note: ' ', charge: null, expectedUpdatedAt: null };

  it('needs two wallets, an amount and a real date', () => {
    expect(transferInputSchema.parse(input).note).toBeNull();
    for (const patch of [{ toPlaceId: 'a' }, { amountMinor: 0 }, { amountMinor: 1.5 }, { date: '2026-02-30' }]) {
      expect(transferInputSchema.safeParse({ ...input, ...patch }).success).toBe(false);
    }
  });
});
