import { useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Divider, HelperText, Icon, IconButton, Surface, Text, TouchableRipple, useTheme } from 'react-native-paper';
import { FadeIn, ReduceMotion } from 'react-native-reanimated';

import { MotionView } from '@/components/motion-view';
import { countedCategory, itemGroups, type ItemGroup } from '@/domain/lines/category-parts';
import type { ReceiptLine, TransactionDetail } from '@/domain/transaction/transaction';
import { categoryLabel } from '@/features/receipt/category-label';
import { useLineCategory } from '@/features/receipt/use-line-category';
import { formatCount } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { EntryCategoryError } from '@/services/entry-category-service';
import type { ItemOffer } from '@/services/shopping-service';
import { itemDisplayName } from '@/domain/shopping/item-list';
import { useLoaded } from '@/features/loop/use-loaded';
import { useReloadOnShoppingChange } from '@/stores/shopping-store';
import { useEntryCategoryService, useReceiptMatchService } from '@/services/use-services';
import { withAlpha } from '@/theme/color';

/** Up to this many items the groups start open; a long receipt starts with its categories only. */
const OPEN_ITEMS = 8;

/**
 * An entry's items, from its receipts or typed by hand (D-271), under the categories they count in, with what each category counts
 * (D-270). Tapping an item changes its category; the entry can also count whole under its own.
 */
export function ItemsSection({ transaction, money, onChanged }: { transaction: TransactionDetail; money: (minor: number) => string; onChanged: () => void }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const service = useEntryCategoryService();
  const line = useLineCategory(onChanged);
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const saving = useRef(false);
  const router = useRouter();
  const match = useReceiptMatchService();
  const receiptIds = transaction.receipts.map((receipt) => receipt.id).join(' ');
  // Which item each line is. Without it the section works as before, only without the way to the item.
  const loadItems = useCallback(async () => {
    const found = new Map<string, ItemOffer>();
    for (const id of receiptIds.split(' ').filter((part) => part.length > 0)) for (const [lineId, item] of await match.lineItems(id)) found.set(lineId, item);
    return found;
  }, [match, receiptIds]);
  const { state: matched, reload } = useLoaded(loadItems);
  useReloadOnShoppingChange(reload);

  const own = transaction.categoryId;
  const items = transaction.receipts.flatMap((receipt) => receipt.items);
  if (transaction.type !== 'expense' || own === null || items.length === 0) return null;

  const groups = itemGroups({ ...transaction, categoryId: own });
  const itemCount = (n: number) => t(n === 1 ? 'items.count.one' : 'items.count', { n: formatCount(n, language) });
  const lookOf = (id: string) => {
    const category = line.categories.find((item) => item.id === id) ?? transaction.categoryParts.find((part) => part.categoryId === id);
    const name =
      category !== undefined
        ? categoryLabel({ id, name: category.name, isDefault: category.isDefault }, t, category.name)
        : id === own
          ? categoryLabel({ id, name: transaction.categoryName, isDefault: transaction.categoryIsDefault }, t, t('transactions.uncategorized'))
          : t('transactions.uncategorized');
    return {
      name,
      icon: category?.icon ?? (id === own ? transaction.categoryIcon : null) ?? 'shape-outline',
      color: category?.color ?? (id === own ? transaction.categoryColor : null) ?? theme.colors.outline,
    };
  };
  const ownName = lookOf(own).name;
  const mixed = new Set(items.map((item) => countedCategory({ categoryId: item.categoryId, band: item.categoryBand }, own))).size > 1;
  const unsure = items.filter((item) => item.categoryBand === 'unsure').length;
  const summary = groups
    .filter((group) => group.lines.length > 0)
    .map((group) => `${formatCount(group.lines.length, language)} ${lookOf(group.categoryId).name}`)
    .join(', ');
  const isOpen = (id: string) => items.length <= OPEN_ITEMS !== toggled.has(id);
  const toggle = (id: string) =>
    setToggled((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const countWhole = async (whole: boolean) => {
    if (saving.current) return;
    saving.current = true;
    setProblem(null);
    try {
      await service.setOneCategory(transaction.id, transaction.updatedAt, whole);
    } catch (error) {
      setProblem(error instanceof EntryCategoryError ? `items.error.${error.code}` : 'items.error.failed');
    } finally {
      saving.current = false;
      onChanged();
    }
  };

  const note: TranslationKey | null = transaction.oneCategory
    ? 'items.note.whole'
    : transaction.categoryParts.length === 0
      ? transaction.receipts.some((receipt) => receipt.sharedWith > 0)
        ? 'items.note.shared'
        : 'items.note.unread'
      : mixed
        ? transaction.receipts.every((receipt) => receipt.typed)
          ? 'items.note.typed'
          : 'items.note.parts'
        : null;
  const shown = problem ?? line.problem;

  return (
    <Surface elevation={0} style={[styles.card, { backgroundColor: theme.colors.elevation.level1 }]} testID="detail-items">
      <View style={styles.header}>
        <Text variant="titleSmall" accessibilityRole="header">
          {t('items.title')}
        </Text>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="detail-items-summary">
          {groups.length > 1 ? `${itemCount(items.length)}: ${summary}` : itemCount(items.length)}
        </Text>
        {unsure > 0 && !transaction.oneCategory ? (
          <Text variant="bodySmall" style={{ color: theme.colors.tertiary }} testID="detail-items-unsure">
            {t(unsure === 1 ? 'items.unsure.one' : 'items.unsure', { n: formatCount(unsure, language), category: ownName })}
          </Text>
        ) : null}
      </View>
      {groups.map((group, index) => (
        <View key={group.categoryId}>
          {index > 0 ? <Divider /> : null}
          <CategoryItems
            group={group}
            look={lookOf(group.categoryId)}
            countText={itemCount(group.lines.length)}
            open={isOpen(group.categoryId)}
            money={money}
            onToggle={() => toggle(group.categoryId)}
            onPick={line.open}
            itemOf={(lineId) => (matched.status === 'ready' ? matched.value.get(lineId) : undefined)}
            onOpenItem={(id) => router.push({ pathname: '/shopping/item/[id]', params: { id } })}
          />
        </View>
      ))}
      {note !== null ? (
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="detail-items-note">
          {t(note, { category: ownName })}
        </Text>
      ) : null}
      {shown !== null ? (
        <HelperText type="error" testID="detail-items-error">
          {t(shown)}
        </HelperText>
      ) : null}
      {transaction.oneCategory || (mixed && transaction.categoryParts.length > 0) ? (
        <Button
          mode="text"
          icon={transaction.oneCategory ? 'format-list-group' : 'set-merge'}
          style={styles.whole}
          testID="detail-items-whole"
          onPress={() => void countWhole(!transaction.oneCategory)}>
          {transaction.oneCategory ? t('items.byItems') : t('items.whole', { category: ownName })}
        </Button>
      ) : null}
      {line.dialog}
    </Surface>
  );
}

function CategoryItems({
  group,
  look,
  countText,
  open,
  money,
  onToggle,
  onPick,
  itemOf,
  onOpenItem,
}: {
  group: ItemGroup<ReceiptLine>;
  look: { readonly name: string; readonly icon: string; readonly color: string };
  countText: string;
  open: boolean;
  money: (minor: number) => string;
  onToggle: () => void;
  onPick: (line: ReceiptLine) => void;
  itemOf: (lineId: string) => ItemOffer | undefined;
  onOpenItem: (itemId: string) => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const signed = (minor: number) => (minor < 0 ? `−${money(-minor)}` : money(minor));
  const hasLines = group.lines.length > 0;
  return (
    <>
      <TouchableRipple
        borderless
        style={styles.touch}
        disabled={!hasLines}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${look.name}, ${countText}, ${money(group.amountMinor)}`}
        testID={`detail-items-${group.categoryId}`}
        onPress={onToggle}>
        <View style={styles.row}>
          <View style={[styles.icon, { backgroundColor: withAlpha(look.color, 0.15) }]}>
            <Icon source={look.icon} size={18} color={look.color} />
          </View>
          <View style={styles.flex}>
            <Text variant="bodyLarge" numberOfLines={1}>
              {look.name}
            </Text>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {hasLines ? countText : t('items.rest')}
            </Text>
          </View>
          <Text variant="titleSmall" style={styles.tabular} testID={`detail-items-${group.categoryId}-amount`}>
            {money(group.amountMinor)}
          </Text>
          {hasLines ? <Icon source={open ? 'chevron-up' : 'chevron-down'} size={20} color={theme.colors.onSurfaceVariant} /> : null}
        </View>
      </TouchableRipple>
      {open && hasLines ? (
        <MotionView entering={FadeIn.duration(200).reduceMotion(ReduceMotion.System)} style={styles.lines}>
          {group.lines.map((item) => {
            const known = itemOf(item.id);
            const itemId = known?.itemId ?? null;
            return (
              <View key={item.id} style={styles.line}>
                <TouchableRipple
                  borderless
                  style={[styles.touch, styles.flex]}
                  accessibilityRole="button"
                  accessibilityHint={t('items.change.hint')}
                  testID={`detail-item-${item.id}`}
                  onPress={() => onPick(item)}>
                  <View style={styles.row}>
                    <Text variant="bodyMedium" style={styles.flex} numberOfLines={2}>
                      {item.name}
                    </Text>
                    {item.categoryBand === 'unsure' ? (
                      <Text variant="labelMedium" style={{ color: theme.colors.tertiary }}>
                        {t('lines.check')}
                      </Text>
                    ) : null}
                    <Text variant="bodyMedium" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
                      {signed(item.totalMinor)}
                    </Text>
                    <Icon source="pencil-outline" size={16} color={theme.colors.onSurfaceVariant} />
                  </View>
                </TouchableRipple>
                {known !== undefined && itemId !== null ? (
                  <IconButton
                    icon="chevron-right"
                    size={20}
                    hitSlop={6}
                    style={styles.open}
                    accessibilityLabel={t('shopping.item.openNamed', { name: itemDisplayName(known, language) })}
                    testID={`detail-item-open-${item.id}`}
                    onPress={() => onOpenItem(itemId)}
                  />
                ) : null}
              </View>
            );
          })}
        </MotionView>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { borderRadius: 20, paddingHorizontal: 16, paddingVertical: 14, gap: 8 },
  header: { gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  touch: { borderRadius: 12, paddingVertical: 4 },
  icon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  lines: { paddingLeft: 44 },
  line: { flexDirection: 'row', alignItems: 'center' },
  open: { margin: 0, marginRight: -8 },
  tabular: { fontVariant: ['tabular-nums'] },
  whole: { alignSelf: 'flex-start' },
});
