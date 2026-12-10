import { z } from 'zod';

import { createToolGateway } from '@/ai/helpers/tool-gateway';
import { createHelperStats } from '@/ai/helpers/helper-stats';
import { runHelper, type HelperDefinition } from '@/ai/helpers/run-helper';
import { scriptOf } from '@/ai/helpers/model-router';
import { createCategoryRepository } from '@/db/repositories/category-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { DEFAULT_AI_SETTINGS, type AiSettings } from '@/domain/ai/ai-settings';
import { fitsType } from '@/domain/category/category';
import { suggestCategories, trainWordModel, type CategorySuggestion, type WordModel } from '@/domain/category/category-suggestion';
import { toMerchantKey } from '@/domain/merchant/merchant-key';
import type { TransactionType } from '@/domain/transaction/transaction';
import { systemClock, type Clock } from '@/utils/clock';

/** Entries the word model learns from: the newest ones, so habits that changed fade out. */
export const TRAINING_LIMIT = 2000;

export interface CategorySuggestRequest {
  readonly type: TransactionType;
  readonly merchant: string;
  readonly description: string;
}

/**
 * Suggests categories on the phone from the user's own confirmed entries (no model file, no
 * network). It runs as the `category_suggester` helper (D-124, D-139): through the tool gateway,
 * on its rules path, and returns nothing when the user switched it or all helpers off, so the
 * entry form works by hand exactly as before.
 */
export interface CategorySuggester {
  suggest(request: CategorySuggestRequest): Promise<CategorySuggestion[]>;
  /** Drops the learned word model, so the next suggestion learns from entries saved since. */
  forget(): void;
}

const suggestionSchema = z.object({
  categoryId: z.string().min(1).max(80),
  confidence: z.enum(['high', 'medium']),
  reason: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('payee'), count: z.number().int().min(0), total: z.number().int().min(0) }),
    z.object({ kind: z.literal('similar'), word: z.string().max(80) }),
    z.object({ kind: z.literal('keyword'), word: z.string().max(80) }),
  ]),
});

export const categorySuggesterHelper: HelperDefinition<CategorySuggestRequest, CategorySuggestion[]> = {
  id: 'category_suggester',
  output: z.array(suggestionSchema).max(12),
  async rules({ type, merchant, description }, tools) {
    const merchantKey = toMerchantKey(merchant);
    const [allowed, payeeCounts, model] = await Promise.all([
      tools.read('category_list', type),
      merchantKey === null ? Promise.resolve([]) : tools.read('payee_history', { merchantKey, type }),
      tools.read('word_model', type),
    ]);
    return suggestCategories({ allowed: new Set(allowed), payeeCounts, model, merchant, description });
  },
};

export interface SuggesterOptions {
  /** The current switches; defaults to everything on (tests). */
  readonly ai?: () => AiSettings;
  readonly clock?: Clock;
}

export function createCategorySuggester(db: SqlExecutor, options: SuggesterOptions = {}): CategorySuggester {
  const models = new Map<TransactionType, Promise<WordModel>>();
  const clock = options.clock ?? systemClock;
  const ai = options.ai ?? (() => DEFAULT_AI_SETTINGS);

  const modelFor = (type: TransactionType) => {
    let model = models.get(type);
    if (model === undefined) {
      model = createCategoryRepository(db).trainingEntries(type, TRAINING_LIMIT).then(trainWordModel);
      // A failed load is not cached, so the next call tries again.
      model.catch(() => models.delete(type));
      models.set(type, model);
    }
    return model;
  };

  const gateway = createToolGateway({
    category_list: async (type) => {
      const categories = await createCategoryRepository(db).listActive();
      return categories.filter((category) => fitsType(category.type, type)).map((category) => category.id);
    },
    payee_history: ({ merchantKey, type }) => createCategoryRepository(db).payeeCounts(merchantKey, type),
    word_model: modelFor,
  });
  const stats = createHelperStats(db, clock);

  return {
    async suggest(request) {
      const outcome = await runHelper(categorySuggesterHelper, request, scriptOf(`${request.merchant} ${request.description}`), {
        settings: ai(),
        gateway,
        stats,
        now: () => clock().getTime(),
      });
      return outcome.status === 'done' ? outcome.output : [];
    },
    forget() {
      models.clear();
    },
  };
}
