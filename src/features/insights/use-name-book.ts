import { useEffect, useState } from 'react';

import { useGroupService, useLedgerService } from '@/services/use-services';

import type { NameBook } from './insight-copy';

const EMPTY: NameBook = { categories: new Map(), groups: new Map() };

/** Category and group names for insight text; a missing name shows as "Removed category". */
export function useNameBook(version: unknown): NameBook {
  const ledger = useLedgerService();
  const groups = useGroupService();
  const [book, setBook] = useState<NameBook>(EMPTY);
  useEffect(() => {
    let cancelled = false;
    Promise.all([ledger.listExpenseCategories(), groups.listGroups()]).then(
      ([categoryList, groupList]) => {
        if (cancelled) return;
        setBook({ categories: new Map(categoryList.map((category) => [category.id, category])), groups: new Map(groupList.map((group) => [group.id, group])) });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [ledger, groups, version]);
  return book;
}
