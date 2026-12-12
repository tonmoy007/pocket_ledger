import { keywordHits } from './category-keywords';

/**
 * On-device category suggestions (brainstorm tiers 1 and 2), pure and deterministic:
 *
 * 1. Payee memory: how this payee's earlier entries were filed.
 * 2. A small naive Bayes classifier over the words of earlier entries' payee and description,
 *    trained on the user's own confirmed entries only.
 * 3. A keyword dictionary in English, Bangla and Banglish, for a new user with no history.
 *
 * Output is a candidate: the user sees it pre-selected or highlighted and saves it themselves.
 */

export type SuggestionConfidence = 'high' | 'medium';

export type SuggestionReason =
  /** `count` of the payee's `total` earlier entries were filed under it. */
  | { readonly kind: 'payee'; readonly count: number; readonly total: number }
  /** Earlier entries with similar words were filed under it. */
  | { readonly kind: 'similar'; readonly word: string }
  /** A word in what was typed names it. */
  | { readonly kind: 'keyword'; readonly word: string }
  /** The on-device model picked it from the user's categories (D-168); only when the rules found nothing. */
  | { readonly kind: 'model' };

export interface CategorySuggestion {
  readonly categoryId: string;
  readonly confidence: SuggestionConfidence;
  readonly reason: SuggestionReason;
}

/** One confirmed earlier entry, as training data. */
export interface TrainingEntry {
  readonly categoryId: string;
  readonly merchant: string | null;
  readonly description: string | null;
}

const STOP_WORDS: ReadonlySet<string> = new Set([
  'the',
  'a',
  'an',
  'and',
  'for',
  'of',
  'to',
  'at',
  'in',
  'on',
  'with',
  'from',
  'by',
  'my',
  'ltd',
  'limited',
  'pvt',
  'tk',
  'taka',
  'bdt',
  'ar',
  'er',
  'r',
  'o',
  'ki',
  'জন্য',
  'এর',
  'ও',
  'আর',
  'টাকা',
  'টাকার',
  'লিমিটেড',
]);

/**
 * Words of a payee or description: NFKC, lower case, split on anything that is not a letter or
 * a combining mark (Bangla vowel signs are marks), numbers and stop words dropped.
 */
export function tokenize(text: string | null): string[] {
  if (text === null) return [];
  return text
    .normalize('NFKC')
    .toLocaleLowerCase('en')
    .split(/[^\p{L}\p{M}]+/u)
    .filter((token) => token.length > 0 && !STOP_WORDS.has(token));
}

/** Word counts per category, built from the user's entries. Small: a few thousand words at most. */
export interface WordModel {
  readonly documents: number;
  readonly documentsPer: ReadonlyMap<string, number>;
  readonly wordsPer: ReadonlyMap<string, ReadonlyMap<string, number>>;
  readonly totalWordsPer: ReadonlyMap<string, number>;
  readonly vocabulary: number;
}

export function trainWordModel(entries: readonly TrainingEntry[]): WordModel {
  const documentsPer = new Map<string, number>();
  const wordsPer = new Map<string, Map<string, number>>();
  const totalWordsPer = new Map<string, number>();
  const vocabulary = new Set<string>();
  let documents = 0;

  for (const entry of entries) {
    const words = [...new Set([...tokenize(entry.merchant), ...tokenize(entry.description)])];
    if (words.length === 0) continue;
    documents += 1;
    documentsPer.set(entry.categoryId, (documentsPer.get(entry.categoryId) ?? 0) + 1);
    const counts = wordsPer.get(entry.categoryId) ?? new Map<string, number>();
    for (const word of words) {
      counts.set(word, (counts.get(word) ?? 0) + 1);
      vocabulary.add(word);
    }
    wordsPer.set(entry.categoryId, counts);
    totalWordsPer.set(entry.categoryId, (totalWordsPer.get(entry.categoryId) ?? 0) + words.length);
  }
  return { documents, documentsPer, wordsPer, totalWordsPer, vocabulary: vocabulary.size };
}

/** The model needs this many entries with words before it speaks at all. */
const MIN_DOCUMENTS = 5;
/** And the winning category must take at least this share of the probability. */
const MIN_POSTERIOR = 0.6;
/**
 * Light smoothing: with a handful of entries, add-one smoothing lets a category's size outweigh
 * the one word that matters. Priors are uniform for the same reason: "napa" was filed under
 * Healthcare, so Healthcare it is, even if Food has ten times more entries.
 */
const SMOOTHING = 0.1;

/**
 * Naive Bayes over words the model has seen (unknown words carry no evidence), with uniform
 * priors and light smoothing. Returns the best category, its share of the probability and the word that
 * most supports it, or null when the evidence is too thin.
 */
export function classify(
  model: WordModel,
  words: readonly string[],
  allowed: ReadonlySet<string>,
): { categoryId: string; posterior: number; word: string } | null {
  if (model.documents < MIN_DOCUMENTS) return null;
  const known = [...new Set(words)].filter((word) => [...model.wordsPer.values()].some((counts) => counts.has(word)));
  if (known.length === 0) return null;

  const scores: { categoryId: string; log: number; word: string; best: number }[] = [];
  for (const categoryId of model.documentsPer.keys()) {
    if (!allowed.has(categoryId)) continue;
    const counts = model.wordsPer.get(categoryId);
    const total = (model.totalWordsPer.get(categoryId) ?? 0) + SMOOTHING * model.vocabulary;
    let log = 0;
    let word = known[0] ?? '';
    let best = -Infinity;
    for (const candidate of known) {
      const likelihood = Math.log(((counts?.get(candidate) ?? 0) + SMOOTHING) / total);
      log += likelihood;
      if (likelihood > best) {
        best = likelihood;
        word = candidate;
      }
    }
    scores.push({ categoryId, log, word, best });
  }
  if (scores.length === 0) return null;

  const top = Math.max(...scores.map((score) => score.log));
  const sum = scores.reduce((total, score) => total + Math.exp(score.log - top), 0);
  scores.sort((a, b) => b.log - a.log || a.categoryId.localeCompare(b.categoryId));
  const winner = scores[0];
  if (winner === undefined) return null;
  const posterior = Math.exp(winner.log - top) / sum;
  // The winning word must actually have been seen under the winner, or the "reason" would be made up.
  if (posterior < MIN_POSTERIOR || !(model.wordsPer.get(winner.categoryId)?.has(winner.word) ?? false)) return null;
  return { categoryId: winner.categoryId, posterior, word: winner.word };
}

export interface SuggestionInput {
  /** Live categories that fit the entry's type. */
  readonly allowed: ReadonlySet<string>;
  /** Earlier live entries of this payee per category, for the entry's type. */
  readonly payeeCounts: readonly { readonly categoryId: string; readonly count: number }[];
  readonly model: WordModel;
  readonly merchant: string;
  readonly description: string;
}

/** Payee history this consistent is trusted enough to pre-select. */
const HIGH_SHARE = 0.8;
const HIGH_MIN_ENTRIES = 2;

/**
 * Up to 3 suggestions, best first, each for a different category. Payee history wins; the word
 * model and keywords only fill in where it is silent.
 */
export function suggestCategories(input: SuggestionInput): CategorySuggestion[] {
  const out: CategorySuggestion[] = [];
  const add = (suggestion: CategorySuggestion) => {
    if (input.allowed.has(suggestion.categoryId) && !out.some((existing) => existing.categoryId === suggestion.categoryId)) {
      out.push(suggestion);
    }
  };

  const payee = input.payeeCounts.filter((entry) => input.allowed.has(entry.categoryId) && entry.count > 0);
  const total = payee.reduce((sum, entry) => sum + entry.count, 0);
  for (const entry of [...payee].sort((a, b) => b.count - a.count || a.categoryId.localeCompare(b.categoryId))) {
    const strong = total >= HIGH_MIN_ENTRIES && entry.count / total >= HIGH_SHARE;
    add({ categoryId: entry.categoryId, confidence: strong ? 'high' : 'medium', reason: { kind: 'payee', count: entry.count, total } });
  }

  const words = [...tokenize(input.merchant), ...tokenize(input.description)];
  const learned = classify(input.model, words, input.allowed);
  if (learned !== null) add({ categoryId: learned.categoryId, confidence: 'medium', reason: { kind: 'similar', word: learned.word } });

  for (const hit of keywordHits(words))
    add({ categoryId: hit.categoryId, confidence: 'medium', reason: { kind: 'keyword', word: hit.word } });

  return out.slice(0, 3);
}
