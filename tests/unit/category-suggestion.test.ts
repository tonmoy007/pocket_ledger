import { CATEGORY_KEYWORDS, keywordHits } from '@/domain/category/category-keywords';
import { classify, suggestCategories, tokenize, trainWordModel, type TrainingEntry } from '@/domain/category/category-suggestion';
import { DEFAULT_CATEGORIES } from '@/domain/category/default-categories';

const EXPENSE = new Set(DEFAULT_CATEGORIES.filter((category) => category.type !== 'income').map((category) => category.id));
const EMPTY = trainWordModel([]);

const history = (rows: [string, string | null, string | null][]): TrainingEntry[] =>
  rows.map(([categoryId, merchant, description]) => ({ categoryId, merchant, description }));

describe('tokenize', () => {
  it('splits English, Bangla and Banglish, keeps Bangla vowel signs, drops numbers and stop words', () => {
    expect(tokenize('Lunch at KFC, 2 burgers')).toEqual(['lunch', 'kfc', 'burgers']);
    expect(tokenize('রিকশা ভাড়া ৫০ টাকা')).toEqual(['রিকশা', 'ভাড়া']);
    expect(tokenize('bazar er jonno')).toEqual(['bazar', 'jonno']);
    expect(tokenize(null)).toEqual([]);
  });
});

describe('keyword dictionary', () => {
  it('lists each word under one category only, in the form tokenize produces', () => {
    const seen = new Map<string, string>();
    for (const [id, words] of Object.entries(CATEGORY_KEYWORDS)) {
      for (const word of words) {
        expect(seen.get(word)).toBeUndefined();
        seen.set(word, id);
        expect(tokenize(word)).toEqual([word]);
      }
    }
  });

  it('finds categories from Bangla and Banglish words', () => {
    expect(keywordHits(tokenize('Pathao ride'))).toEqual([{ categoryId: 'cat_transportation', word: 'pathao' }]);
    expect(keywordHits(tokenize('মাছ আর সবজি'))).toEqual([{ categoryId: 'cat_groceries', word: 'মাছ' }]);
    expect(keywordHits(tokenize('kacchi'))).toEqual([{ categoryId: 'cat_food', word: 'kacchi' }]);
  });
});

describe('word model', () => {
  const model = trainWordModel(
    history([
      ['cat_food', 'Star Kabab', 'dinner'],
      ['cat_food', 'Star Kabab', 'lunch'],
      ['cat_food', null, 'lunch office'],
      ['cat_groceries', 'Shwapno', 'weekly'],
      ['cat_groceries', 'Shwapno', 'weekly shop'],
      ['cat_healthcare', 'Lazz Pharma', 'napa'],
    ]),
  );

  it('learns words the dictionary does not know', () => {
    expect(classify(model, ['napa'], EXPENSE)).toMatchObject({ categoryId: 'cat_healthcare', word: 'napa' });
    expect(classify(model, ['weekly'], EXPENSE)).toMatchObject({ categoryId: 'cat_groceries' });
  });

  it('stays silent on unknown words, too little history, or categories not allowed', () => {
    expect(classify(model, ['zzz'], EXPENSE)).toBeNull();
    expect(classify(trainWordModel(history([['cat_food', null, 'lunch']])), ['lunch'], EXPENSE)).toBeNull();
    expect(classify(model, ['napa'], new Set(['cat_food', 'cat_groceries']))).toBeNull();
  });
});

describe('suggestCategories', () => {
  const base = { allowed: EXPENSE, payeeCounts: [], model: EMPTY, merchant: '', description: '' };

  it('pre-selects a payee filed the same way at least twice', () => {
    const [top] = suggestCategories({ ...base, payeeCounts: [{ categoryId: 'cat_groceries', count: 6 }], merchant: 'Agora' });
    expect(top).toEqual({ categoryId: 'cat_groceries', confidence: 'high', reason: { kind: 'payee', count: 6, total: 6 } });
  });

  it('only highlights a payee seen once or filed in mixed ways', () => {
    expect(suggestCategories({ ...base, payeeCounts: [{ categoryId: 'cat_food', count: 1 }] })[0]?.confidence).toBe('medium');
    const mixed = suggestCategories({
      ...base,
      payeeCounts: [
        { categoryId: 'cat_food', count: 3 },
        { categoryId: 'cat_groceries', count: 2 },
      ],
    });
    expect(mixed.map((suggestion) => [suggestion.categoryId, suggestion.confidence])).toEqual([
      ['cat_food', 'medium'],
      ['cat_groceries', 'medium'],
    ]);
  });

  it('falls back to keywords for a new user, never with high confidence', () => {
    expect(suggestCategories({ ...base, merchant: 'Pathao' })).toEqual([
      { categoryId: 'cat_transportation', confidence: 'medium', reason: { kind: 'keyword', word: 'pathao' } },
    ]);
  });

  it('suggests nothing when nothing is known, and nothing of the wrong type', () => {
    expect(suggestCategories({ ...base, merchant: 'Xyz' })).toEqual([]);
    expect(suggestCategories({ ...base, description: 'salary' })).toEqual([]);
    expect(suggestCategories({ ...base, payeeCounts: [{ categoryId: 'cat_salary', count: 9 }] })).toEqual([]);
  });

  it('lists each category once, at most three', () => {
    const many = suggestCategories({
      ...base,
      payeeCounts: [{ categoryId: 'cat_food', count: 1 }],
      description: 'lunch bazar rickshaw movie',
    });
    expect(many.map((suggestion) => suggestion.categoryId)).toEqual(['cat_food', 'cat_groceries', 'cat_transportation']);
  });
});
