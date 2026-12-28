import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, HelperText, Icon, Surface, Text, TouchableRipple, useTheme } from 'react-native-paper';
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
import { ItemPicture } from '@/features/shopping/item-picture';
import { ItemRow, ROW_PICTURE } from '@/features/shopping/item-row';
import { picturedLine, useItemSheet } from '@/features/shopping/use-item-sheet';
import { quantityText } from '@/features/receipt/quantity-text';
import { useLoaded } from '@/features/loop/use-loaded';
import { useReloadOnShoppingChange } from '@/stores/shopping-store';
import { useEntryCategoryService, useReceiptMatchService, useShoppingService } from '@/services/use-services';
import { withAlpha } from '@/theme/color';

/** Up to this many items the groups start open; a long receipt starts with its categories only. */
const OPEN_ITEMS = 8;

/**
 * An entry's items, from its receipts or typed by hand (D-271), under the categories they count in, with what each category counts
 * (D-270). A tapped item opens its category, prices and picture (D-297); the entry can also count whole
 * under its own.
 */
export function ItemsSection({ transaction, money, onChanged }: { transaction: TransactionDetail; money: (minor: number) => string; onChanged: () => void }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const service = useEntryCategoryService();
  const line = useLineCategory(onChanged);
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const saving = useRef(false);
  const match = useReceiptMatchService();
  const shopping = useShoppingService();
  const sheet = useItemSheet();
  const receiptIds = transaction.receipts.map((receipt) => receipt.id).join(' ');
  // Which item each line is, and the photos of items. Without them a line shows the picture its own name gives.
  const loadItems = useCallback(async () => {
    const found = new Map<string, ItemOffer>();
    for (const id of receiptIds.split(' ').filter((part) => part.length > 0)) for (const [lineId, item] of await match.lineItems(id)) found.set(lineId, item);
    return { items: found, images: await shopping.images() };
  }, [match, shopping, receiptIds]);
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
  const itemOf = (lineId: string) => (matched.status === 'ready' ? matched.value.items.get(lineId) : undefined);
  const images: ReadonlyMap<string, string> = matched.status === 'ready' ? matched.value.images : NO_IMAGES;
  const openLine = (item: ReceiptLine) => {
    const known = itemOf(item.id);
    sheet.open({
      name: item.name,
      amount: signedMoney(item.totalMinor, money),
      itemKind: item.itemKind,
      item: known,
      image: known?.itemId != null ? images.get(known.itemId) : undefined,
      receiptId: transaction.receipts.find((receipt) => receipt.items.some(({ id }) => id === item.id))?.id ?? null,
      categoryName: lookOf(countedCategory({ categoryId: item.categoryId, band: item.categoryBand }, own)).name,
      onCategory: () => line.open(item),
    });
  };

  return (
    <Surface elevation={0} style={[styles.card, { backgroundColor: theme.colors.elevation.level1 }]} testID="detail-items">
      {unsure > 0 && !transaction.oneCategory ? (
          <Text variant="bodySmall" style={{ color: theme.colors.tertiary }} testID="detail-items-unsure">
            {t(unsure === 1 ? 'items.unsure.one' : 'items.unsure', { n: formatCount(unsure, language), category: ownName })}
          </Text>
      ) : null}
      {groups.map((group) => (
        <View key={group.categoryId}>
          <CategoryItems
            group={group}
            look={lookOf(group.categoryId)}
            countText={itemCount(group.lines.length)}
            open={isOpen(group.categoryId)}
            money={money}
            onToggle={() => toggle(group.categoryId)}
            onOpen={openLine}
            itemOf={itemOf}
            images={images}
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
      {sheet.sheet}
      {line.dialog}
    </Surface>
  );
}

const NO_IMAGES: ReadonlyMap<string, string> = new Map();

function signedMoney(minor: number, money: (minor: number) => string): string {
  return minor < 0 ? `−${money(-minor)}` : money(minor);
}

function CategoryItems({
  group,
  look,
  countText,
  open,
  money,
  onToggle,
  onOpen,
  itemOf,
  images,
}: {
  group: ItemGroup<ReceiptLine>;
  look: { readonly name: string; readonly icon: string; readonly color: string };
  countText: string;
  open: boolean;
  money: (minor: number) => string;
  onToggle: () => void;
  onOpen: (line: ReceiptLine) => void;
  itemOf: (lineId: string) => ItemOffer | undefined;
  images: ReadonlyMap<string, string>;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const signed = (minor: number) => signedMoney(minor, money);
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
          <View style={styles.title}>
            <Text variant="bodyLarge" numberOfLines={1} style={styles.shrink}>
              {look.name}
            </Text>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {hasLines ? countText : t('items.rest')}
            </Text>
            {/* Next to the name, so every amount of the card ends at the same edge. */}
            {hasLines ? <Icon source={open ? 'chevron-up' : 'chevron-down'} size={18} color={theme.colors.onSurfaceVariant} /> : null}
          </View>
          <Text variant="titleSmall" style={styles.tabular} testID={`detail-items-${group.categoryId}-amount`}>
            {money(group.amountMinor)}
          </Text>
        </View>
      </TouchableRipple>
      {open && hasLines ? (
        <MotionView entering={FadeIn.duration(200).reduceMotion(ReduceMotion.System)}>
          {group.lines.map((item) => {
            const known = itemOf(item.id);
            return (
              <ItemRow
                key={item.id}
                picture={<ItemPicture item={picturedLine(item, known)} image={known?.itemId != null ? images.get(known.itemId) : undefined} size={ROW_PICTURE} />}
                name={item.name}
                detail={quantityText(item, money, language)}
                check={item.categoryBand === 'unsure'}
                amount={signed(item.totalMinor)}
                hint={t('items.open.hint')}
                testID={`detail-item-${item.id}`}
                onPress={() => onOpen(item)}
              />
            );
          })}
        </MotionView>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  title: { flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 6 },
  shrink: { flexShrink: 1 },
  card: { borderRadius: 20, paddingHorizontal: 16, paddingVertical: 14, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  touch: { borderRadius: 12 },
  icon: { width: ROW_PICTURE, height: ROW_PICTURE, borderRadius: ROW_PICTURE / 2, alignItems: 'center', justifyContent: 'center' },
  tabular: { fontVariant: ['tabular-nums'] },
  whole: { alignSelf: 'flex-start' },
});
