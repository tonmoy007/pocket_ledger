import { createCategoryRepository } from '@/db/repositories/category-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { fitsType } from '@/domain/category/category';
import { suggestCategories, trainWordModel, type CategorySuggestion, type WordModel } from '@/domain/category/category-suggestion';
import { toMerchantKey } from '@/domain/merchant/merchant-key';
import type { TransactionType } from '@/domain/transaction/transaction';

/** Entries the word model learns from: the newest ones, so habits that changed fade out. */
export const TRAINING_LIMIT = 2000;

export interface CategorySuggestRequest {
  readonly type: TransactionType;
  readonly merchant: string;
  readonly description: string;
}

/**
 * Suggests categories on the phone from the user's own confirmed entries (no model file, no
 * network). Replaceable: a local LLM provider can implement the same interface later (models.md).
 */
export interface CategorySuggester {
  suggest(request: CategorySuggestRequest): Promise<CategorySuggestion[]>;
  /** Drops the learned word model, so the next suggestion learns from entries saved since. */
  forget(): void;
}

export function createCategorySuggester(db: SqlExecutor): CategorySuggester {
  const models = new Map<TransactionType, Promise<WordModel>>();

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

  return {
    async suggest({ type, merchant, description }) {
      const repository = createCategoryRepository(db);
      const merchantKey = toMerchantKey(merchant);
      const [categories, payeeCounts, model] = await Promise.all([
        repository.listActive(),
        merchantKey === null ? Promise.resolve([]) : repository.payeeCounts(merchantKey, type),
        modelFor(type),
      ]);
      const allowed = new Set(categories.filter((category) => fitsType(category.type, type)).map((category) => category.id));
      return suggestCategories({ allowed, payeeCounts, model, merchant, description });
    },
    forget() {
      models.clear();
    },
  };
}
