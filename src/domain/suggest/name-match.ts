import { itemNameKey } from '@/domain/shopping/item-name';
import { closeSpelling } from '@/domain/shopping/similar';

/**
 * How well what is typed fits a name, for every list of offers in the app (D-274). Keys are
 * `itemNameKey` keys. Lower is better: 0 the name itself, 1 it starts so, 2 every typed word starts
 * one of its words in any order, 3 likely a misspelling, null no match.
 */
export type MatchRank = 0 | 1 | 2 | 3;

export function matchRank(names: Iterable<string>, typed: string): MatchRank | null {
  const words = typed.split(' ');
  let best: MatchRank | null = null;
  const better = (rank: MatchRank) => {
    if (best === null || rank < best) best = rank;
  };
  for (const name of names) {
    if (name === typed) return 0;
    if (name.startsWith(typed)) {
      better(1);
      continue;
    }
    const own = name.split(' ');
    const starts = (word: string) => own.some((other) => other.startsWith(word));
    if (words.every(starts)) better(2);
    else if (closeSpelling(name, typed) || words.every((word) => starts(word) || own.some((other) => closeSpelling(other, word)))) better(3);
  }
  return best;
}

/** `matchRank` for a text as typed; with nothing to match by, everything fits equally. */
export function rankTyped(names: Iterable<string>, text: string): MatchRank | null {
  const typed = itemNameKey(text);
  return typed === null ? 0 : matchRank(names, typed);
}
