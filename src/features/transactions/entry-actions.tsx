import { useRouter } from 'expo-router';
import { useEffect, useState, type ReactElement } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';

import { BottomSheet } from '@/components/bottom-sheet';
import { RowMenu, type RowMenuItem } from '@/components/row-menu';
import { SelectChip } from '@/components/select-chip';
import type { Category } from '@/domain/category/category';
import { toLocalDate } from '@/domain/date/local-date';
import { formatAmount } from '@/domain/money/money';
import { addAgainParams, canCopyEntry, repeatParams } from '@/domain/transaction/entry-copy';
import type { TransactionListItem } from '@/domain/transaction/transaction';
import { categoryEdit } from '@/domain/transaction/transaction-edit';
import { categoryLabel } from '@/features/receipt/category-label';
import { formatDate } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { TransactionSaveError } from '@/services/transaction-service';
import { useLedgerService, useTransactionServices } from '@/services/use-services';
import { useReceiptScanStore } from '@/stores/receipt-scan-store';
import { useToastStore } from '@/stores/toast-store';
import { useUndoStore } from '@/stores/undo-store';
import { systemClock } from '@/utils/clock';

import { attachTargetFor } from './receipts-section';

export interface EntryActions {
  itemsFor(item: TransactionListItem): readonly RowMenuItem[];
  /** Opens the long-tap menu. */
  open(item: TransactionListItem): void;
  /** Deletes with the usual Undo; false when nothing was deleted. */
  remove(item: TransactionListItem): Promise<boolean>;
  /** The menu and the category sheet; put it once at the end of the screen. */
  readonly sheets: ReactElement;
}

/**
 * What a list row offers for one entry (D-255): edit, add again today, repeat, change category,
 * attach a receipt, delete. Each reads the entry again first, so a row drawn a while ago never
 * overwrites a newer change. Deleting and changing the category save at once and offer Undo.
 */
export function useEntryActions({
  onChanged,
  onRemoved,
  money,
}: {
  onChanged: () => void;
  onRemoved: (id: string) => void;
  /** For a screen that can hide its amounts. */
  money?: (minor: number) => string;
}): EntryActions {
  const { t, language, moneyFormat } = useTranslation();
  const router = useRouter();
  const ledger = useLedgerService();
  const { transactions } = useTransactionServices();
  const offerUndo = useUndoStore((state) => state.offer);
  const [menuFor, setMenuFor] = useState<TransactionListItem | null>(null);
  const [categoryOf, setCategoryOf] = useState<TransactionListItem | null>(null);

  const amountOf = money ?? ((minor: number) => formatAmount(minor, moneyFormat, { alwaysShowFraction: true }));
  const nameOf = (item: TransactionListItem) =>
    categoryLabel({ id: item.categoryId, name: item.categoryName, isDefault: item.categoryIsDefault }, t, t('transactions.uncategorized'));
  const titleOf = (item: TransactionListItem) => item.merchant ?? item.description ?? nameOf(item);
  const say = (key: TranslationKey) => useToastStore.getState().show({ message: t(key), tone: 'error', testID: 'entry-action-error' });
  const failed = (error: unknown, otherwise: TranslationKey) => {
    if (error instanceof TransactionSaveError && (error.code === 'NOT_FOUND' || error.code === 'CHANGED_ELSEWHERE' || error.code === 'CATEGORY_NOT_FOUND')) {
      say(`entry.error.${error.code}`);
      onChanged();
    } else say(otherwise);
  };
  /** The entry as it is stored now. */
  const read = async (item: TransactionListItem) => {
    const entry = await ledger.getTransaction(item.id);
    if (entry === null) throw new TransactionSaveError('NOT_FOUND');
    return entry;
  };

  const remove = async (item: TransactionListItem) => {
    try {
      const entry = await read(item);
      const { undoId } = await transactions.delete(entry.id, entry.updatedAt);
      onRemoved(entry.id);
      offerUndo({ undoId, kind: 'deleted', type: entry.type, transactionId: entry.id });
      return true;
    } catch (error) {
      failed(error, 'detail.deleteError');
      return false;
    }
  };

  const addAgain = (item: TransactionListItem) => {
    read(item).then(
      (entry) => router.push({ pathname: '/transaction/new', params: addAgainParams(entry) }),
      (error: unknown) => failed(error, 'detail.loadError'),
    );
  };

  const attach = (item: TransactionListItem) => {
    read(item).then(
      (entry) => {
        useReceiptScanStore.getState().setTarget(attachTargetFor(entry, titleOf(item)));
        router.push('/receipt/capture');
      },
      (error: unknown) => failed(error, 'detail.loadError'),
    );
  };

  const changeCategory = async (item: TransactionListItem, categoryId: string) => {
    setCategoryOf(null);
    if (categoryId === item.categoryId) return;
    try {
      const result = await transactions.update(categoryEdit(await read(item), categoryId));
      if (result.status === 'updated') offerUndo({ undoId: result.undoId, kind: 'updated', type: item.type, transactionId: item.id });
      onChanged();
    } catch (error) {
      failed(error, 'entry.menu.categoryError');
    }
  };

  const itemsFor = (item: TransactionListItem): readonly RowMenuItem[] => [
    { key: 'edit', icon: 'pencil', label: t('detail.edit'), onPress: () => router.push({ pathname: '/transaction/[id]/edit', params: { id: item.id } }) },
    ...(canCopyEntry(item)
      ? [
          { key: 'again', icon: 'plus-box-multiple-outline', label: t('entry.menu.again'), onPress: () => addAgain(item) },
          {
            key: 'repeat',
            icon: 'calendar-sync-outline',
            label: t('entry.menu.repeat'),
            onPress: () => router.push({ pathname: '/bills/edit', params: repeatParams(item, nameOf(item), toLocalDate(systemClock())) }),
          },
        ]
      : []),
    { key: 'category', icon: 'shape-outline', label: t('entry.menu.category'), onPress: () => setCategoryOf(item) },
    ...(item.type === 'expense' && canCopyEntry(item)
      ? [{ key: 'receipt', icon: 'line-scan', label: t('entry.menu.receipt'), onPress: () => attach(item) }]
      : []),
    { key: 'delete', icon: 'delete-outline', label: t('detail.delete'), danger: true, onPress: () => void remove(item) },
  ];

  return {
    itemsFor,
    open: setMenuFor,
    remove,
    sheets: (
      <>
        <RowMenu
          testID="entry-menu"
          menu={
            menuFor === null
              ? null
              : {
                  title: titleOf(menuFor),
                  detail: `${amountOf(menuFor.amountMinor)} · ${formatDate(menuFor.transactionDate, language)}`,
                  items: itemsFor(menuFor),
                }
          }
          onDismiss={() => setMenuFor(null)}
        />
        <CategorySheet item={categoryOf} onDismiss={() => setCategoryOf(null)} onPick={(item, id) => void changeCategory(item, id)} />
      </>
    ),
  };
}

/** Every category that fits the entry, best first; a tap saves. */
function CategorySheet({
  item,
  onDismiss,
  onPick,
}: {
  item: TransactionListItem | null;
  onDismiss: () => void;
  onPick: (item: TransactionListItem, categoryId: string) => void;
}) {
  const { t } = useTranslation();
  const ledger = useLedgerService();
  const [shown, setShown] = useState(item);
  if (item !== null && item !== shown) setShown(item);
  const [categories, setCategories] = useState<readonly Category[]>([]);
  const type = item?.type ?? null;

  useEffect(() => {
    if (type === null) return undefined;
    let cancelled = false;
    ledger.rankCategories(type).then(
      (ranked) => {
        if (!cancelled) setCategories(ranked);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [ledger, type]);

  return (
    <BottomSheet visible={item !== null} onDismiss={onDismiss} testID="entry-category-sheet" accessibilityLabel={t('common.close')}>
      <Text variant="titleMedium" accessibilityRole="header" style={styles.title}>
        {t('entry.menu.category')}
      </Text>
      <ScrollView style={styles.scroll}>
        <View style={styles.chips}>
          {categories.map((category) => {
            const selected = category.id === shown?.categoryId;
            return (
              <SelectChip
                key={category.id}
                icon={category.icon}
                selected={selected}
                mode={selected ? 'flat' : 'outlined'}
                testID={`entry-category-sheet-${category.id}`}
                onPress={() => {
                  if (shown !== null) onPick(shown, category.id);
                }}>
                {categoryLabel(category, t, category.name)}
              </SelectChip>
            );
          })}
        </View>
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  title: { paddingBottom: 12 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 8 },
});
