/**
 * Two names that may be one item. Only ever used to ask "Are these the same item?" or to offer a
 * name while typing; nothing is joined without the user's tap (D-217). Works on `itemNameKey` keys.
 */

/** "eggs" → "egg", "potatoes" → "potato". Rough on purpose: it only decides whether to ask. */
export function stem(word: string): string {
  if (/^[a-z]{4,}oes$/.test(word)) return word.slice(0, -2);
  if (/^[a-z]{3,}s$/.test(word) && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

function words(key: string): string[] {
  return [...new Set(key.split(' ').map(stem))].sort();
}

/** Letters that differ, up to `max`; anything above returns `max + 1`. */
export function editDistance(a: string, b: string, max: number): number {
  const left = Array.from(a);
  const right = Array.from(b);
  if (Math.abs(left.length - right.length) > max) return max + 1;
  let previous = right.map((_, column) => column + 1);
  previous.unshift(0);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= right.length; column += 1) {
      const change = left[row - 1] === right[column - 1] ? 0 : 1;
      current.push(Math.min((previous[column] ?? 0) + 1, (current[column - 1] ?? 0) + 1, (previous[column - 1] ?? 0) + change));
    }
    if (Math.min(...current) > max) return max + 1;
    previous = current;
  }
  return previous[right.length] ?? max + 1;
}

/** A likely misspelling: one letter off from five letters, two from nine. */
export function closeSpelling(a: string, b: string): boolean {
  const length = Math.min(Array.from(a).length, Array.from(b).length);
  const allowed = length >= 9 ? 2 : length >= 5 ? 1 : 0;
  return allowed > 0 && a !== b && editDistance(a, b, allowed) <= allowed;
}

/** Same words in another form or order ("egg", "eggs"), or a likely misspelling. */
export function nearlySameName(a: string, b: string): boolean {
  return words(a).join(' ') === words(b).join(' ') || closeSpelling(a, b);
}

/** One name inside the other: "egg" in "brown egg". */
export function nameInside(a: string, b: string): boolean {
  const left = words(a);
  const right = words(b);
  const [short, long] = left.length <= right.length ? [left, right] : [right, left];
  return short.every((word) => long.includes(word));
}

export interface ItemNames {
  readonly id: string;
  readonly builtinKey: string | null;
  /** What the item is called. Only these are looked for inside other names: "oil" is a name of soybean oil, but olive oil is not one. */
  readonly mainNames: readonly string[];
  readonly names: readonly string[];
  readonly timesBought: number;
}

function maybeSameItem(a: ItemNames, b: ItemNames): boolean {
  return a.mainNames.some((left) => b.mainNames.some((right) => nameInside(left, right))) || a.names.some((left) => b.names.some((right) => nearlySameName(left, right)));
}

export interface SamePair {
  /** The one to keep: a bundled item before the user's own, then the one bought more often. */
  readonly keep: string;
  readonly other: string;
}

export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/** The first pair worth asking about. Two bundled items are known to differ and are never asked about. */
export function findSamePair(items: readonly ItemNames[], keptApart: ReadonlySet<string>): SamePair | null {
  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      const a = items[i] as ItemNames;
      const b = items[j] as ItemNames;
      if ((a.builtinKey !== null && b.builtinKey !== null) || keptApart.has(pairKey(a.id, b.id))) continue;
      if (!maybeSameItem(a, b)) continue;
      const keepA = a.builtinKey !== null || (b.builtinKey === null && a.timesBought >= b.timesBought);
      return keepA ? { keep: a.id, other: b.id } : { keep: b.id, other: a.id };
    }
  }
  return null;
}
