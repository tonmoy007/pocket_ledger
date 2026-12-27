/** Above this a receipt counts whole, as in the database (migration 016). */
const MAX_SHARED = 3_000_000_000;

export interface CategoryAmount {
  readonly categoryId: string;
  /** Integer poisha. */
  readonly amountMinor: number;
}

export interface CountedLine {
  readonly categoryId: string | null;
  readonly band: 'sure' | 'unsure' | null;
  readonly totalMinor: number | null;
}

export interface CountedReceipt {
  readonly lines: readonly CountedLine[];
  readonly taxMinor: number | null;
  readonly discountMinor: number | null;
  readonly roundingMinor: number | null;
  readonly totalMinor: number;
}

/** The category a receipt line counts under: a line still to check counts under the entry's own (D-270). */
export function countedCategory(line: Pick<CountedLine, 'categoryId' | 'band'>, entryCategoryId: string): string {
  return line.categoryId === null || line.band === 'unsure' ? entryCategoryId : line.categoryId;
}

/**
 * What an entry with one receipt will count under each category, for a preview before it is saved
 * (D-270). Once saved, the triggers of migration 016 work it out and are the only source; the two are
 * held together by `tests/integration/migration-016.test.ts`. The parts add up to `entryMinor`, and
 * one part means the entry counts whole.
 */
export function categoryPartsOf(entryMinor: number, entryCategoryId: string, receipt: CountedReceipt): CategoryAmount[] {
  const whole: CategoryAmount[] = [{ categoryId: entryCategoryId, amountMinor: entryMinor }];
  const sizes = new Map<string, number>();
  let positive = 0;
  let lines = 0;
  let wholeUnits = entryMinor % 100 === 0;
  for (const line of receipt.lines) {
    const total = line.totalMinor ?? 0;
    const categoryId = countedCategory(line, entryCategoryId);
    const size = Math.max(total, 0);
    sizes.set(categoryId, (sizes.get(categoryId) ?? 0) + size);
    positive += size;
    lines += total;
    wholeUnits &&= total % 100 === 0;
  }
  // Many shops print prices with VAT inside, so it is added only when that is nearer to the total.
  const beforeTax = lines + (receipt.roundingMinor ?? 0) - (receipt.discountMinor ?? 0);
  const withTax = beforeTax + (receipt.taxMinor ?? 0);
  const net = Math.abs(withTax - receipt.totalMinor) < Math.abs(beforeTax - receipt.totalMinor) ? withTax : beforeTax;
  const money = Math.min(net, receipt.totalMinor, entryMinor);
  if (receipt.totalMinor <= 0 || positive === 0 || positive > MAX_SHARED || net <= 0 || net > 2 * receipt.totalMinor || money > MAX_SHARED) return whole;

  const unit = wholeUnits && money % 100 === 0 ? 100 : 1;
  const units = BigInt(money / unit);
  const shares = [...sizes].map(([categoryId, size]) => {
    const product = BigInt(size) * units;
    return { categoryId, size, low: Number(product / BigInt(positive)), rest: Number(product % BigInt(positive)) };
  });
  let left = money / unit - shares.reduce((sum, share) => sum + share.low, 0);
  shares.sort((a, b) => b.rest - a.rest || b.size - a.size || (a.categoryId < b.categoryId ? -1 : 1));
  const parts = new Map<string, number>();
  for (const share of shares) {
    const amount = unit * (share.low + (left > 0 ? 1 : 0));
    left -= 1;
    if (amount > 0) parts.set(share.categoryId, amount);
  }
  // Money no line explains counts under the entry's own category.
  if (entryMinor > money) parts.set(entryCategoryId, (parts.get(entryCategoryId) ?? 0) + entryMinor - money);
  return [...parts]
    .map(([categoryId, amountMinor]) => ({ categoryId, amountMinor }))
    .sort((a, b) => b.amountMinor - a.amountMinor || (a.categoryId < b.categoryId ? -1 : 1));
}

/**
 * What a saved entry will count after an edit of its category or amount, for the limit preview: its own
 * part moves to the new category, and a changed amount changes that part.
 */
export function editedParts(saved: readonly CategoryAmount[], from: string | null, to: string, amountMinor: number): CategoryAmount[] {
  const others = saved.filter((part) => part.categoryId !== from);
  const otherSum = others.reduce((sum, part) => sum + part.amountMinor, 0);
  if (others.length === 0 || otherSum >= amountMinor) return [{ categoryId: to, amountMinor }];
  const moved = new Map(others.map((part) => [part.categoryId, part.amountMinor]));
  moved.set(to, (moved.get(to) ?? 0) + amountMinor - otherSum);
  return [...moved].map(([categoryId, amount]) => ({ categoryId, amountMinor: amount }));
}

export interface ItemGroup<Line> {
  readonly categoryId: string;
  /** Integer poisha of the entry counting here; 0 when only returned items are filed under it. */
  readonly amountMinor: number;
  readonly lines: readonly Line[];
}

type FiledLine = { readonly categoryId: string | null; readonly categoryBand: CountedLine['band'] };

/**
 * An entry's receipt items under the categories they count in, largest first (D-270). An entry that
 * counts whole has one group, its own category, with every item.
 */
export function itemGroups<Line extends FiledLine>(entry: {
  readonly amountMinor: number;
  readonly categoryId: string;
  readonly categoryParts: readonly CategoryAmount[];
  readonly receipts: readonly { readonly sharedWith: number; readonly items: readonly Line[] }[];
}): ItemGroup<Line>[] {
  const own = entry.categoryId;
  if (entry.categoryParts.length === 0) {
    return [{ categoryId: own, amountMinor: entry.amountMinor, lines: entry.receipts.flatMap((receipt) => receipt.items) }];
  }
  const groups = new Map<string, { amountMinor: number; lines: Line[] }>(
    entry.categoryParts.map((part) => [part.categoryId, { amountMinor: part.amountMinor, lines: [] }]),
  );
  for (const receipt of entry.receipts) {
    for (const line of receipt.items) {
      // The items of a receipt that other entries hold too are not counted for any one of them.
      const id = receipt.sharedWith > 0 ? own : countedCategory({ categoryId: line.categoryId, band: line.categoryBand }, own);
      const group = groups.get(id) ?? { amountMinor: 0, lines: [] };
      group.lines.push(line);
      groups.set(id, group);
    }
  }
  return [...groups]
    .map(([categoryId, group]) => ({ categoryId, ...group }))
    .sort((a, b) => b.amountMinor - a.amountMinor || (a.categoryId < b.categoryId ? -1 : 1));
}
