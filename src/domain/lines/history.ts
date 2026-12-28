import { itemNameKey } from '@/domain/shopping/item-name';
import { stem } from '@/domain/shopping/similar';

import type { CategorySource } from './detector';
import type { ItemKind } from './item-kinds';
import { lineKey, lineTokens } from './normalize';

/**
 * What earlier items say about the category of a name (D-277). Pure and built from saved lines only.
 * It adds to the remembered names (`item_aliases`): the other names of the same item, names that key
 * cannot hold ("7up"), items left under their entry's category, and names that share words.
 */
export interface HistoryLine {
  readonly name: string;
  readonly categoryId: string | null;
  readonly itemKind: ItemKind | null;
  readonly categorySource: CategorySource | null;
  /** For a typed item without a category of its own: the category of its entry. */
  readonly entryCategoryId: string | null;
  readonly itemId: string | null;
}

export interface PlacedName {
  readonly categoryId: string;
  readonly itemKind: ItemKind | null;
}

interface WordEvidence {
  readonly name: string;
  readonly words: ReadonlySet<string>;
  readonly categoryId: string;
}

export interface ItemHistory {
  /** Where the user put this name, or another name of the same item, the last time. */
  readonly placed: ReadonlyMap<string, PlacedName>;
  /** The entry's category it was left under the last time. */
  readonly underEntry: ReadonlyMap<string, string>;
  readonly owners: ReadonlyMap<string, string>;
  readonly evidence: readonly WordEvidence[];
}

/** Only what the user chose, or took over from an earlier choice, teaches; a guess never confirms itself. */
const CHOSEN: ReadonlySet<CategorySource | null> = new Set<CategorySource | null>(['user', 'memory']);

function wordsOf(name: string): Set<string> {
  return new Set(lineTokens(name).map(stem));
}

/** `lines` come newest first. `forgotten` holds the line keys the user made the app forget. */
export function buildItemHistory(
  lines: readonly HistoryLine[],
  owners: ReadonlyMap<string, string>,
  aliases: readonly { readonly aliasKey: string; readonly categoryId: string }[],
  forgotten: ReadonlySet<string>,
): ItemHistory {
  const placed = new Map<string, PlacedName>();
  const underEntry = new Map<string, string>();
  const evidence = new Map<string, WordEvidence>();
  const teach = (name: string, key: string, categoryId: string) => {
    const words = wordsOf(name);
    if (words.size > 0 && !evidence.has(key)) evidence.set(key, { name, words, categoryId });
  };
  for (const alias of aliases) teach(alias.aliasKey, alias.aliasKey, alias.categoryId);
  for (const line of lines) {
    const key = itemNameKey(line.name);
    const remembered = lineKey(line.name);
    if (key === null || (remembered !== null && forgotten.has(remembered))) continue;
    const itemId = owners.get(key) ?? line.itemId;
    const keys = itemId === null ? [key] : [key, `item:${itemId}`];
    if (line.categoryId !== null && CHOSEN.has(line.categorySource)) {
      for (const each of keys) if (!placed.has(each)) placed.set(each, { categoryId: line.categoryId, itemKind: line.itemKind });
      teach(line.name, remembered ?? key, line.categoryId);
    } else if (line.categoryId === null && line.entryCategoryId !== null) {
      for (const each of keys) if (!underEntry.has(each)) underEntry.set(each, line.entryCategoryId);
    }
  }
  return { placed, underEntry, owners, evidence: [...evidence.values()] };
}

function lookUp<T>(map: ReadonlyMap<string, T>, history: ItemHistory, name: string): T | undefined {
  const key = itemNameKey(name);
  if (key === null) return undefined;
  const owner = history.owners.get(key);
  return map.get(key) ?? (owner === undefined ? undefined : map.get(`item:${owner}`));
}

export function placedBefore(history: ItemHistory, name: string): PlacedName | undefined {
  return lookUp(history.placed, history, name);
}

export function leftUnderEntry(history: ItemHistory, name: string): string | undefined {
  return lookUp(history.underEntry, history, name);
}

/** The winning category needs this share of what names with a word in common say. */
const MIN_SHARE = 0.75;
/** Names this alike (words in common of all their words) are sure when none disagrees. */
const SURE_LIKENESS = 0.5;
const MIN_NAMES = 2;

export interface AlikeGuess {
  readonly categoryId: string;
  /** The most alike earlier name. */
  readonly name: string;
  readonly sure: boolean;
}

/** "Lux soap" was put under Personal care, so "Dove soap" probably goes there too. Null when unclear. */
export function likeEarlierNames(history: ItemHistory, name: string, allowed: ReadonlySet<string>): AlikeGuess | null {
  const words = wordsOf(name);
  if (words.size === 0) return null;
  const votes = new Map<string, { sum: number; names: number; best: number; name: string }>();
  let total = 0;
  for (const other of history.evidence) {
    if (!allowed.has(other.categoryId)) continue;
    let shared = 0;
    for (const word of words) if (other.words.has(word)) shared += 1;
    if (shared === 0) continue;
    const alike = shared / (words.size + other.words.size - shared);
    const vote = votes.get(other.categoryId) ?? { sum: 0, names: 0, best: 0, name: other.name };
    total += alike;
    votes.set(other.categoryId, { sum: vote.sum + alike, names: vote.names + 1, best: Math.max(vote.best, alike), name: alike > vote.best ? other.name : vote.name });
  }
  const winner = [...votes].sort((a, b) => b[1].sum - a[1].sum)[0];
  if (winner === undefined) return null;
  const [categoryId, vote] = winner;
  if (vote.sum / total < MIN_SHARE || (vote.names < MIN_NAMES && vote.best < SURE_LIKENESS)) return null;
  return { categoryId, name: vote.name, sure: votes.size === 1 && vote.best >= SURE_LIKENESS };
}
