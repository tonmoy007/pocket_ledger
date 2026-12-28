import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, HelperText, Icon, Text, TextInput, TouchableRipple, useTheme } from 'react-native-paper';
import { FadeInDown, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { BottomSheet } from '@/components/bottom-sheet';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { MotionView } from '@/components/motion-view';
import { fitsType, type Category } from '@/domain/category/category';
import { UNTRACKED_CATEGORY_ID } from '@/domain/category/default-categories';
import type { CategoryGroup } from '@/domain/category/groups';
import { toLocalDate } from '@/domain/date/local-date';
import { reasonKey } from '@/features/receipt/line-categories';
import type { LineReason } from '@/domain/lines/detector';
import { itemDisplayName } from '@/domain/shopping/item-list';
import { itemNameKey } from '@/domain/shopping/item-name';
import {
  draftOfItem,
  EMPTY_ITEM_DRAFT,
  ENTRY_ITEM_NAME_MAX,
  itemsSum,
  MAX_ENTRY_ITEMS,
  readItemDraft,
  type EntryItem,
  type ItemDraftProblem,
} from '@/domain/transaction/entry-items';
import { offerPastItems, type ItemOffer, type PastItem } from '@/domain/transaction/past-items';
import { ItemPicture } from '@/features/shopping/item-picture';
import { ItemRow, ROW_PICTURE } from '@/features/shopping/item-row';
import { picturedLine } from '@/features/shopping/use-item-sheet';
import { quantityText } from '@/features/receipt/quantity-text';
import { CategoryPickDialog } from '@/features/receipt/category-pick-dialog';
import { categoryLabel } from '@/features/receipt/category-label';
import { formatCount } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import type { LineDetector } from '@/services/line-category-service';
import type { ItemOffer as ShoppingItemOffer } from '@/services/shopping-service';
import { useEntryItemsService, useGroupService, useLineCategoryService, useReceiptMatchService, useShoppingService, useTransactionServices } from '@/services/use-services';
import { systemClock } from '@/utils/clock';
import { DURATION, SUBTLE_RIPPLE } from '@/theme/motion';

type Money = (minor: number) => string;
type Filed = Pick<EntryItem, 'categoryId' | 'itemKind' | 'categorySource'> & { readonly reason?: LineReason };

const NOT_FILED: Filed = { categoryId: null, itemKind: null, categorySource: null };
const MAX_OFFERS = 6;

/** What the item sheet offers and how it files an item. Every part is optional help: typing works without it. */
function useItemHelp() {
  const itemsService = useEntryItemsService();
  const lines = useLineCategoryService();
  const groupService = useGroupService();
  const [past, setPast] = useState<readonly PastItem[]>([]);
  const [detector, setDetector] = useState<LineDetector | null>(null);
  const [groups, setGroups] = useState<{ readonly list: readonly CategoryGroup[]; readonly of: ReadonlyMap<string, string> }>({ list: [], of: new Map() });

  useEffect(() => {
    let cancelled = false;
    const keep =
      <T,>(set: (value: T) => void) =>
      (value: T) => {
        if (!cancelled) set(value);
      };
    const nothing = () => undefined;
    itemsService.past().then(keep(setPast), nothing);
    lines.prepare().then(keep(setDetector), nothing);
    Promise.all([groupService.listGroups(), groupService.categoryGroups()]).then(
      keep(([list, of]: [readonly CategoryGroup[], ReadonlyMap<string, string>]) => setGroups({ list, of })),
      nothing,
    );
    return () => {
      cancelled = true;
    };
  }, [itemsService, lines, groupService]);

  return { past, detector, groups };
}

interface ItemLooks {
  readonly items: ReadonlyMap<string, ShoppingItemOffer>;
  readonly images: ReadonlyMap<string, string>;
}
const NO_LOOKS: ItemLooks = { items: new Map(), images: new Map() };

/** The item behind each typed name, so a picture the user gave it shows here too (D-296). */
function useItemLooks(items: readonly EntryItem[]): ItemLooks {
  const match = useReceiptMatchService();
  const shopping = useShoppingService();
  const [looks, setLooks] = useState(NO_LOOKS);
  const names = items.map(({ name }) => name).join('\n');
  useEffect(() => {
    if (names.length === 0) return undefined;
    let cancelled = false;
    Promise.all([match.itemsByName(names.split('\n')), shopping.images()]).then(
      ([found, images]) => {
        if (!cancelled) setLooks({ items: found, images });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [match, shopping, names]);
  return looks;
}

/** Where a typed name belongs, when that is sure; otherwise it counts under the entry's category. */
function fileByName(detector: LineDetector | null, name: string): Filed {
  if (detector === null || name.trim().length === 0) return NOT_FILED;
  const found = detector.detect([{ id: 'item', name, totalMinor: null }], { shopType: null, fallbackCategoryId: '' }).get('item');
  return found === undefined || found.band !== 'sure' || !detector.allowed.has(found.categoryId)
    ? NOT_FILED
    : { categoryId: found.categoryId, itemKind: found.itemKind, categorySource: found.source, reason: found.reason };
}

/**
 * What was bought, on the entry form (D-271 to D-273). Closed to one line until the first item; then
 * the items, what they come to, and how that compares with the amount.
 */
export function EntryItemsCard({
  items,
  amountMinor,
  entryCategoryId,
  merchant,
  categories,
  money,
  onChange,
  onUseSum,
}: {
  items: readonly EntryItem[];
  amountMinor: number | null;
  entryCategoryId: string | null;
  merchant: string;
  categories: readonly Category[];
  money: Money;
  onChange: (items: readonly EntryItem[]) => void;
  onUseSum: () => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const help = useItemHelp();
  const look = useItemLooks(items);
  const [open, setOpen] = useState<{ readonly item: EntryItem | null; readonly round: number; readonly another?: boolean } | null>(null);
  // The sheet keeps its content while it slides out.
  const [shown, setShown] = useState<typeof open>(null);
  if (open !== null && open !== shown) setShown(open);

  const nameOf = (id: string | null) => {
    const category = categories.find((entry) => entry.id === id);
    return category === undefined ? t('transactions.uncategorized') : categoryLabel(category, t, category.name);
  };
  const sum = itemsSum(items);
  const gap = amountMinor === null ? 0 : amountMinor - sum;
  const full = items.length >= MAX_ENTRY_ITEMS;
  const add = (another = false) => setOpen({ item: null, round: (shown?.round ?? 0) + 1, another });
  const put = (item: EntryItem) => onChange(items.some(({ id }) => id === item.id) ? items.map((other) => (other.id === item.id ? item : other)) : [...items, item]);

  return (
    <View style={[styles.card, { borderColor: theme.colors.outlineVariant }]} testID="entry-items">
      {items.length === 0 ? (
        <TouchableRipple borderless rippleColor={SUBTLE_RIPPLE} style={styles.touch} accessibilityRole="button" testID="entry-items-add" onPress={() => add()}>
          <View style={styles.row}>
            <Icon source="format-list-bulleted" size={22} color={theme.colors.primary} />
            <View style={styles.flex}>
              <Text variant="titleSmall">{t('entry.items.start')}</Text>
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                {t('entry.items.start.body')}
              </Text>
            </View>
            <Icon source="plus" size={22} color={theme.colors.primary} />
          </View>
        </TouchableRipple>
      ) : (
        <>
          <View style={styles.header}>
            <Text variant="titleSmall" style={styles.flex} accessibilityRole="header" testID="entry-items-count">
              {t(items.length === 1 ? 'items.count.one' : 'items.count', { n: formatCount(items.length, language) })}
            </Text>
            <Text variant="titleMedium" style={styles.tabular} testID="entry-items-sum">
              {money(sum)}
            </Text>
          </View>
          <View>
            {items.map((item, index) => (
              <MotionView key={item.id} entering={FadeInDown.duration(200).reduceMotion(ReduceMotion.System)} layout={LinearTransition.duration(200).reduceMotion(ReduceMotion.System)}>
                <ItemRow
                  picture={<ItemPicture item={picturedLine(item, look.items.get(item.name))} image={look.images.get(look.items.get(item.name)?.itemId ?? '')} size={ROW_PICTURE} />}
                  name={item.name}
                  detail={[nameOf(item.categoryId ?? entryCategoryId), quantityText(item, money, language)].filter((part) => part !== null).join(' · ')}
                  amount={money(item.totalMinor)}
                  hint={t('review.item.edit')}
                  testID={`entry-item-${index}`}
                  onPress={() => setOpen({ item, round: (shown?.round ?? 0) + 1 })}
                />
              </MotionView>
            ))}
          </View>
          {gap !== 0 ? (
            <View testID="entry-items-gap">
              <Text variant="bodySmall" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
                {t(gap > 0 ? 'entry.items.less' : 'entry.items.more', { amount: money(Math.abs(gap)), category: nameOf(entryCategoryId) })}
              </Text>
              <Button mode="text" compact style={styles.start} testID="entry-items-use-sum" onPress={onUseSum}>
                {t('entry.items.useSum', { amount: money(sum) })}
              </Button>
            </View>
          ) : null}
          {full ? (
            <HelperText type="info">{t('entry.items.full', { n: formatCount(MAX_ENTRY_ITEMS, language) })}</HelperText>
          ) : (
            <Button mode="outlined" icon="plus" testID="entry-items-add" onPress={() => add()}>
              {t('review.items.add')}
            </Button>
          )}
        </>
      )}
      <BottomSheet visible={open !== null} onDismiss={() => setOpen(null)} testID="entry-item-sheet" accessibilityLabel={t('common.close')}>
        {/* Outside the keyed form: the next item opens with the keyboard already up. */}
        <KeyboardScreen style={styles.shrink}>
          {shown === null ? null : (
            <ItemForm
              key={shown.round}
              item={shown.item}
              taken={items.filter(({ id }) => id !== shown.item?.id).map(({ name }) => name)}
              merchant={merchant}
              entryCategoryId={entryCategoryId}
              categories={categories}
              nameOf={nameOf}
              help={help}
              money={money}
              opening={open?.another !== true}
              canAddMore={items.length + 1 < MAX_ENTRY_ITEMS}
              onDone={(item) => {
                put(item);
                setOpen(null);
              }}
              onNext={(item) => {
                put(item);
                add(true);
              }}
              onClose={() => setOpen(null)}
              onRemove={() => {
                onChange(items.filter(({ id }) => id !== shown.item?.id));
                setOpen(null);
              }}
            />
          )}
        </KeyboardScreen>
      </BottomSheet>
    </View>
  );
}

const PROBLEM_TEXT: Readonly<Record<ItemDraftProblem, TranslationKey>> = {
  name: 'entry.items.problem.name',
  quantity: 'entry.items.problem.quantity',
  amount: 'entry.items.problem.amount',
};

function ItemForm({
  item,
  taken,
  merchant,
  entryCategoryId,
  categories,
  nameOf,
  help,
  money,
  opening,
  canAddMore,
  onDone,
  onNext,
  onClose,
  onRemove,
}: {
  item: EntryItem | null;
  taken: readonly string[];
  merchant: string;
  entryCategoryId: string | null;
  categories: readonly Category[];
  nameOf: (id: string | null) => string;
  help: ReturnType<typeof useItemHelp>;
  money: Money;
  /** The sheet is sliding up with this form, rather than already open. */
  opening: boolean;
  canAddMore: boolean;
  onDone: (item: EntryItem) => void;
  onNext: (item: EntryItem) => void;
  onClose: () => void;
  onRemove: () => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const shopping = useShoppingService();
  const { newId } = useTransactionServices();
  const [draft, setDraft] = useState(() => (item === null ? EMPTY_ITEM_DRAFT : draftOfItem(item)));
  // A category the user picked, or one that came with a saved or offered item, stays with the name it was for.
  const [filed, setFiled] = useState<{ readonly nameKey: string | null; readonly as: Filed; readonly picked: boolean } | null>(
    item === null ? null : { nameKey: itemNameKey(item.name), as: item, picked: item.categorySource === 'user' },
  );
  const [picking, setPicking] = useState(false);
  const [showProblems, setShowProblems] = useState(false);
  const [names, setNames] = useState<{ readonly text: string; readonly found: readonly string[] }>({ text: '', found: [] });

  // The keyboard comes once the sheet is in place: KeyboardScreen measures where the sheet is when it opens.
  const nameField = useRef<{ readonly focus: unknown } | null>(null);
  const isNew = item === null;
  useEffect(() => {
    if (!isNew || !opening) return undefined;
    const timer = setTimeout(() => {
      const focus = nameField.current?.focus;
      if (typeof focus === 'function') focus.call(nameField.current);
    }, DURATION.sheet + 50);
    return () => clearTimeout(timer);
  }, [isNew, opening]);

  const typedKey = itemNameKey(draft.name);
  const as = filed !== null && (filed.picked || filed.nameKey === typedKey) ? filed.as : fileByName(help.detector, draft.name);
  const { values, problems } = readItemDraft(draft);
  const today = useMemo(() => toLocalDate(systemClock()), []);
  const offers = useMemo(
    () => offerPastItems(help.past, { text: draft.name, merchant, taken, today, limit: MAX_OFFERS }).filter((offer) => offer.key !== typedKey || draft.amount.length === 0),
    [help.past, draft.name, draft.amount, merchant, taken, today, typedKey],
  );

  // Common item names that were never bought before; they fill only the name.
  useEffect(() => {
    let cancelled = false;
    shopping.offers(draft.name).then(
      (found) => {
        if (!cancelled) setNames({ text: draft.name, found: found.map((offer) => itemDisplayName(offer, language)) });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [shopping, draft.name, language]);
  const known = new Set([typedKey, ...offers.map(({ key }) => key), ...taken.map(itemNameKey)]);
  const plainNames = names.text === draft.name ? names.found.filter((name) => !known.has(itemNameKey(name))).slice(0, MAX_OFFERS - offers.length) : [];

  const use = (offer: ItemOffer) => {
    setDraft(draftOfItem(offer));
    const allowed = offer.categoryId !== null && (help.detector === null || help.detector.allowed.has(offer.categoryId));
    setFiled(allowed ? { nameKey: offer.key, as: { categoryId: offer.categoryId, itemKind: offer.itemKind, categorySource: 'memory', reason: { kind: 'memory' } }, picked: false } : null);
  };
  // Said only for a guess from the user's own items; the bundled list needs no reason here.
  const why = as.reason?.kind === 'memory' || as.reason?.kind === 'like' ? reasonKey(as.reason) : null;
  const submit = (then: (item: EntryItem) => void) => {
    if (values === null) {
      setShowProblems(true);
      return;
    }
    then({ ...values, id: item?.id ?? newId(), categoryId: as.categoryId, itemKind: as.itemKind, categorySource: as.categorySource });
  };
  // "Add another" opens an empty form; Done on it means there was no other.
  const nothingMore = item === null && taken.length > 0 && Object.values(draft).every((text) => text.trim().length === 0);
  const choices = categories.filter((category) => fitsType(category.type, 'expense') && category.id !== UNTRACKED_CATEGORY_ID);

  return (
    <View style={[styles.sheet, styles.shrink]}>
      <ScrollView style={styles.shrink} contentContainerStyle={styles.sheet} keyboardShouldPersistTaps="handled">
        <Text variant="titleLarge" accessibilityRole="header">
          {t(item === null ? 'review.item.new' : 'review.item.edit')}
        </Text>
        <TextInput
          mode="outlined"
          dense
          label={t('entry.items.name')}
          value={draft.name}
          maxLength={ENTRY_ITEM_NAME_MAX}
          ref={(field: { readonly focus: unknown } | null) => {
            nameField.current = field;
          }}
          autoFocus={isNew && !opening}
          autoCorrect={false}
          error={showProblems && problems.has('name')}
          testID="entry-item-name"
          onChangeText={(name) => setDraft({ ...draft, name })}
        />
        {offers.length + plainNames.length > 0 ? (
          <View style={styles.offers} testID="entry-item-offers">
            <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              {t(offers.length === 0 ? 'entry.items.offers.names' : offers[0]?.atShop === true && typedKey === null ? 'entry.items.offers.shop' : 'entry.items.offers.past')}
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.offerRow}>
              {offers.map((offer, index) => (
                <OfferTile key={offer.key} name={offer.name} price={money(offer.totalMinor)} testID={`entry-item-offer-${index}`} onPress={() => use(offer)} />
              ))}
              {plainNames.map((name, index) => (
                <OfferTile
                  key={name}
                  name={name}
                  price={null}
                  testID={`entry-item-common-${index}`}
                  onPress={() => setDraft({ ...draft, name })}
                />
              ))}
            </ScrollView>
          </View>
        ) : null}
        <View style={styles.fields}>
          <TextInput
            mode="outlined"
            dense
            style={styles.flex}
            contentStyle={styles.tabular}
            label={t('entry.items.quantity')}
            value={draft.quantity}
            maxLength={10}
            keyboardType="decimal-pad"
            error={showProblems && problems.has('quantity')}
            testID="entry-item-quantity"
            onChangeText={(quantity) => setDraft({ ...draft, quantity })}
          />
          <TextInput
            mode="outlined"
            dense
            style={styles.wide}
            contentStyle={styles.tabular}
            label={t('entry.items.amount')}
            value={draft.amount}
            maxLength={16}
            keyboardType="decimal-pad"
            error={showProblems && problems.has('amount')}
            testID="entry-item-amount"
            onChangeText={(amount) => setDraft({ ...draft, amount })}
          />
        </View>
        {showProblems && problems.size > 0 ? (
          <HelperText type="error" testID="entry-item-problem">
            {[...problems].map((problem) => t(PROBLEM_TEXT[problem])).join(' ')}
          </HelperText>
        ) : null}
        <Button
          mode="outlined"
          icon={categories.find(({ id }) => id === (as.categoryId ?? entryCategoryId))?.icon ?? 'shape-outline'}
          contentStyle={styles.categoryContent}
          accessibilityHint={t('items.change.hint')}
          testID="entry-item-category"
          onPress={() => setPicking(true)}>
          {as.categoryId === null ? t('entry.items.sameCategory', { category: nameOf(entryCategoryId) }) : nameOf(as.categoryId)}
        </Button>
        {why !== null ? (
          <HelperText type="info" style={styles.why} testID="entry-item-category-why">
            {t(why.key, why.params)}
          </HelperText>
        ) : null}
      </ScrollView>
      <View style={styles.actions}>
        {item !== null ? (
          <Button textColor={theme.colors.error} icon="delete-outline" testID="entry-item-remove" onPress={onRemove}>
            {t('review.item.delete')}
          </Button>
        ) : canAddMore ? (
          <Button mode="outlined" icon="plus" style={styles.action} testID="entry-item-next" onPress={() => submit(onNext)}>
            {t('entry.items.another')}
          </Button>
        ) : null}
        <Button mode="contained" style={styles.action} testID="entry-item-done" onPress={() => (nothingMore ? onClose() : submit(onDone))}>
          {t('review.item.save')}
        </Button>
      </View>
      {/* Mounted only while open, so it is drawn over this sheet. */}
      {picking ? (
        <CategoryPickDialog
          title={draft.name.trim().length > 0 ? draft.name.trim() : t('entry.category')}
          selected={as.categoryId}
          categories={choices}
          groups={help.groups.list}
          groupOf={help.groups.of}
          testID="entry-item-category-pick"
          onDismiss={() => setPicking(false)}
          onPick={(categoryId) => {
            setFiled({ nameKey: typedKey, as: { categoryId, itemKind: as.categoryId === categoryId ? as.itemKind : null, categorySource: 'user' }, picked: true });
            setPicking(false);
          }}
        />
      ) : null}
    </View>
  );
}

function OfferTile({ name, price, testID, onPress }: { name: string; price: string | null; testID: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <TouchableRipple borderless rippleColor={SUBTLE_RIPPLE} accessibilityRole="button" style={[styles.offer, { borderColor: theme.colors.outlineVariant }]} testID={testID} onPress={onPress}>
      <View>
        <Text variant="labelLarge" numberOfLines={1}>
          {name}
        </Text>
        {price !== null ? (
          <Text variant="bodySmall" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
            {price}
          </Text>
        ) : null}
      </View>
    </TouchableRipple>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wide: { flex: 2 },
  card: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  touch: { borderRadius: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tabular: { fontVariant: ['tabular-nums'] },
  // The text button's own padding, so its label lines up with the note above.
  start: { alignSelf: 'flex-start', marginLeft: -8 },
  // On a small phone the fields scroll and the buttons stay above the keyboard.
  shrink: { flexShrink: 1 },
  sheet: { gap: 12 },
  offers: { gap: 6 },
  offerRow: { gap: 8 },
  offer: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, minHeight: 48, maxWidth: 200, justifyContent: 'center' },
  fields: { flexDirection: 'row', gap: 12 },
  categoryContent: { justifyContent: 'flex-start', minHeight: 48 },
  why: { marginTop: -8 },
  actions: { flexDirection: 'row', gap: 12 },
  action: { flex: 1 },
});
