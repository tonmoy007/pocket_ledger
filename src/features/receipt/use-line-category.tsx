import { useEffect, useRef, useState, type ReactElement } from 'react';

import { fitsType, type Category } from '@/domain/category/category';
import { UNTRACKED_CATEGORY_ID } from '@/domain/category/default-categories';
import type { CategoryGroup } from '@/domain/category/groups';
import type { ReceiptLine } from '@/domain/transaction/transaction';
import type { TranslationKey } from '@/localization/i18n';
import { EntryCategoryError } from '@/services/entry-category-service';
import { useEntryCategoryService, useGroupService, useLedgerService } from '@/services/use-services';

import { CategoryPickDialog } from './category-pick-dialog';

interface Choices {
  readonly categories: readonly Category[];
  readonly groups: readonly CategoryGroup[];
  readonly groupOf: ReadonlyMap<string, string>;
}

/** Changing the category of a saved receipt item (D-270): saves at once, then `onChanged` reads the new amounts. */
export function useLineCategory(onChanged: () => void): {
  readonly categories: readonly Category[];
  readonly problem: TranslationKey | null;
  open(line: Pick<ReceiptLine, 'id' | 'name' | 'categoryId'>): void;
  /** Put it once at the end of the screen. */
  readonly dialog: ReactElement;
} {
  const ledger = useLedgerService();
  const groupService = useGroupService();
  const service = useEntryCategoryService();
  const [choices, setChoices] = useState<Choices>({ categories: [], groups: [], groupOf: new Map() });
  const [line, setLine] = useState<Pick<ReceiptLine, 'id' | 'name' | 'categoryId'> | null>(null);
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const saving = useRef(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([ledger.listCategories(), groupService.listGroups(), groupService.categoryGroups()]).then(
      ([categories, groups, groupOf]) => {
        if (!cancelled) setChoices({ categories, groups, groupOf });
      },
      () => {
        if (!cancelled) setProblem('items.error.failed');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [ledger, groupService]);

  const save = async (lineId: string, categoryId: string) => {
    if (saving.current) return;
    saving.current = true;
    setLine(null);
    setProblem(null);
    try {
      await service.setLine(lineId, categoryId);
    } catch (error) {
      setProblem(error instanceof EntryCategoryError ? `items.error.${error.code}` : 'items.error.failed');
    } finally {
      saving.current = false;
      onChanged();
    }
  };

  return {
    categories: choices.categories,
    problem,
    open: (next) => {
      setProblem(null);
      setLine(next);
    },
    dialog: (
      <CategoryPickDialog
        title={line?.name ?? null}
        selected={line?.categoryId ?? null}
        categories={choices.categories.filter((category) => fitsType(category.type, 'expense') && category.id !== UNTRACKED_CATEGORY_ID)}
        groups={choices.groups}
        groupOf={choices.groupOf}
        testID="item-category-pick"
        onDismiss={() => setLine(null)}
        onPick={(categoryId) => {
          if (line !== null) void save(line.id, categoryId);
        }}
      />
    ),
  };
}
