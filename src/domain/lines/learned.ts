/**
 * Layer 4 of line detection (D-106): a small naive Bayes over character 3-grams, trained only on
 * the lines the user placed (item aliases). It catches spellings the user has not fixed yet, such
 * as "soyabin oil" after "soybean oil". Pure and deterministic; it trains in well under 50 ms for
 * the few hundred aliases a phone will hold.
 */

export interface LearnedExample {
  readonly key: string;
  readonly categoryId: string;
  /** How often the user confirmed it; weights the example. */
  readonly weight: number;
}

export interface LearnedModel {
  readonly classes: ReadonlyMap<string, { readonly docs: number; readonly grams: ReadonlyMap<string, number>; readonly total: number }>;
  readonly vocabulary: number;
  readonly docs: number;
}

/** Fewer examples than this and the model stays quiet ("not enough data yet"). */
export const LEARNED_MIN_EXAMPLES = 5;
/** The winner must be this likely, after normalising over classes, to be offered. */
export const LEARNED_MIN_PROBABILITY = 0.6;
/** At or above this it is offered as sure; between the two as "? Check". */
export const LEARNED_SURE_PROBABILITY = 0.85;
/** A name of mostly unseen letters says nothing; without this the smallest category would win it. */
const MIN_KNOWN_GRAMS = 0.5;
/** At most this many grams share one key, so a long line weighs the same as a short one. */
const MAX_GRAMS = 60;

export function charGrams(key: string): string[] {
  const grams: string[] = [];
  for (const word of key.split(' ')) {
    const padded = ` ${word} `;
    const letters = Array.from(padded);
    for (let index = 0; index + 3 <= letters.length; index += 1) grams.push(letters.slice(index, index + 3).join(''));
  }
  return grams.slice(0, MAX_GRAMS);
}

export function trainLearnedModel(examples: readonly LearnedExample[]): LearnedModel {
  const classes = new Map<string, { docs: number; grams: Map<string, number>; total: number }>();
  const vocabulary = new Set<string>();
  let docs = 0;
  for (const example of examples) {
    const weight = Math.max(1, Math.min(5, Math.floor(example.weight)));
    let entry = classes.get(example.categoryId);
    if (entry === undefined) {
      entry = { docs: 0, grams: new Map(), total: 0 };
      classes.set(example.categoryId, entry);
    }
    entry.docs += weight;
    docs += weight;
    for (const gram of charGrams(example.key)) {
      vocabulary.add(gram);
      entry.grams.set(gram, (entry.grams.get(gram) ?? 0) + weight);
      entry.total += weight;
    }
  }
  return { classes, vocabulary: vocabulary.size, docs };
}

export interface LearnedGuess {
  readonly categoryId: string;
  /** 0..1 after normalising over the categories the model knows. */
  readonly probability: number;
}

/** The best category for a key, or null when the model knows too little or is not sure enough. */
export function predictLearned(model: LearnedModel, key: string, allowed?: ReadonlySet<string>): LearnedGuess | null {
  if (model.docs < LEARNED_MIN_EXAMPLES || model.classes.size < 2) return null;
  const grams = charGrams(key);
  if (grams.length === 0) return null;
  const known = grams.filter((gram) => [...model.classes.values()].some((entry) => entry.grams.has(gram))).length;
  if (known < grams.length * MIN_KNOWN_GRAMS) return null;
  const scores: { categoryId: string; score: number }[] = [];
  for (const [categoryId, entry] of model.classes) {
    if (allowed !== undefined && !allowed.has(categoryId)) continue;
    let score = Math.log(entry.docs / model.docs);
    const denominator = entry.total + model.vocabulary + 1;
    for (const gram of grams) score += Math.log(((entry.grams.get(gram) ?? 0) + 1) / denominator);
    scores.push({ categoryId, score });
  }
  if (scores.length === 0) return null;
  const best = Math.max(...scores.map((entry) => entry.score));
  const sum = scores.reduce((total, entry) => total + Math.exp(entry.score - best), 0);
  const winner = scores.find((entry) => entry.score === best);
  if (winner === undefined) return null;
  const probability = 1 / sum;
  return probability >= LEARNED_MIN_PROBABILITY ? { categoryId: winner.categoryId, probability } : null;
}
