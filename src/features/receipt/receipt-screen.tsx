import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, ScrollView, StyleSheet, View, useWindowDimensions, type ScrollViewInstance } from 'react-native';
import { Button, Divider, Icon, IconButton, Modal, Portal, SegmentedButtons, Surface, Text, TouchableRipple, useTheme } from 'react-native-paper';
import { FadeIn, FadeInDown, ReduceMotion } from 'react-native-reanimated';

import { MotionView } from '@/components/motion-view';
import { StateView } from '@/components/state-view';
import type { Category } from '@/domain/category/category';
import { toLocalDate } from '@/domain/date/local-date';
import { conversionsSince } from '@/domain/money/currency-change';
import { formatAmount, toBengaliDigits } from '@/domain/money/money';
import { highlightRect, itemCategoryShares, monthSeries, SEAM_GAP, stitchLayout } from '@/domain/receipt-link/receipt-view';
import { itemDisplayName } from '@/domain/shopping/item-list';
import type { ReceiptLine } from '@/domain/transaction/transaction';
import { currencyNameKey, rateText } from '@/features/currency/currency-labels';
import { ItemPicture } from '@/features/shopping/item-picture';
import { formatCount, formatDate, formatMonthShort } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { receiptPhotoUri } from '@/services/receipt-image-store';
import { SHOP_ITEM_DAYS, SHOP_MONTHS, type ReceiptView, type ShopSummary } from '@/services/receipt-link-service';
import type { ItemOffer } from '@/services/shopping-service';
import { useLedgerService, useReceiptLinkService, useReceiptMatchService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';
import { useReloadOnShoppingChange } from '@/stores/shopping-store';
import { withAlpha } from '@/theme/color';
import { systemClock } from '@/utils/clock';

import { categoryLabel } from './category-label';
import { useLineCategory } from './use-line-category';

type Tab = 'copy' | 'items' | 'categories';
type Money = (minor: number) => string;

type Loaded =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'missing' }
  | { readonly status: 'ready'; readonly view: ReceiptView; readonly categories: readonly Category[]; readonly lineItems: ReadonlyMap<string, ItemOffer> };

/** Display only: quantity is never multiplied into money (SRS §5.4). */
function formatQuantity(quantity: number, language: 'en' | 'bn'): string {
  const text = String(Number(quantity.toFixed(4)));
  return language === 'bn' ? toBengaliDigits(text) : text;
}

/**
 * One saved receipt (Flow D): the stitched scanned copy with its seams, the lines (tap one to see
 * it on the copy, or its category to change it), what the lines were by category, and the shop.
 * Nothing here changes an amount.
 */
export function ReceiptScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const links = useReceiptLinkService();
  const ledger = useLedgerService();
  const match = useReceiptMatchService();
  const [state, setState] = useState<Loaded>({ status: 'loading' });

  const load = useCallback(() => {
    Promise.all([links.getReceipt(id), ledger.listCategories(), match.lineItems(id)]).then(
      ([view, categories, lineItems]) => setState(view === null ? { status: 'missing' } : { status: 'ready', view, categories, lineItems }),
      () => setState({ status: 'error' }),
    );
  }, [links, ledger, match, id]);

  useEffect(load, [load]);
  useReloadOnShoppingChange(load);

  if (state.status === 'loading') return <StateView loading title={t('receipt.title')} />;
  if (state.status !== 'ready') {
    return (
      <StateView
        tone={state.status === 'error' ? 'error' : 'default'}
        icon={state.status === 'error' ? 'alert-circle-outline' : 'file-hidden'}
        title={t(state.status === 'error' ? 'receipt.loadError' : 'receipt.missing')}
        testID="receipt-missing"
      />
    );
  }
  return <ReceiptBody onChanged={load} view={state.view} categories={state.categories} lineItems={state.lineItems} />;
}

function ReceiptBody({ view, categories, lineItems, onChanged }: { onChanged: () => void; view: ReceiptView; categories: readonly Category[]; lineItems: ReadonlyMap<string, ItemOffer> }) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const { width: screenWidth } = useWindowDimensions();
  const { receipt, holders } = view;
  const conversions = conversionsSince(useSettingsStore((state) => state.currencyHistory), receipt.createdAt);
  const [tab, setTab] = useState<Tab>(receipt.photos.length > 0 ? 'copy' : 'items');
  const [selected, setSelected] = useState<string | null>(null);
  const [shopOpen, setShopOpen] = useState(false);
  const line = useLineCategory(onChanged);
  const scroll = useRef<ScrollViewInstance>(null);
  const money: Money = (minor) => formatAmount(minor, moneyFormat, { alwaysShowFraction: true });
  const signed = (minor: number) => (minor < 0 ? `−${money(-minor)}` : money(minor));
  const copyWidth = screenWidth - 32;
  const layout = useMemo(() => stitchLayout(receipt.photos, copyWidth), [receipt.photos, copyWidth]);
  const selectedLine = receipt.items.find((item) => item.id === selected) ?? null;
  const rect = selectedLine ? highlightRect(layout.parts, copyWidth, selectedLine) : null;
  const canLocate = receipt.photos.length > 0 && receipt.items.some((item) => item.sourceBox !== null);

  const showOnCopy = (line: ReceiptLine) => {
    setSelected(line.id);
    if (receipt.photos.length > 0 && line.sourceBox !== null) setTab('copy');
  };

  useEffect(() => {
    // Bring the highlighted line into view, a little below the top.
    if (tab === 'copy' && rect) scroll.current?.scrollTo({ y: Math.max(0, rect.top - 120), animated: true });
  }, [tab, rect]);

  const categoryOf = (id: string | null) => categories.find((category) => category.id === id);

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.background }]} testID="receipt-screen">
      <ScrollView ref={scroll} contentContainerStyle={styles.content} stickyHeaderIndices={[1]}>
        <MotionView entering={FadeInDown.duration(240).reduceMotion(ReduceMotion.System)}>
          <Surface elevation={0} style={[styles.card, { backgroundColor: theme.colors.elevation.level1 }]}>
            <TouchableRipple
              borderless
              style={styles.shopRow}
              disabled={view.merchantKey === null}
              accessibilityRole="button"
              accessibilityHint={t('receipt.shop.hint')}
              testID="receipt-shop"
              onPress={() => setShopOpen(true)}>
              <View style={styles.row}>
                <View style={[styles.shopIcon, { backgroundColor: withAlpha(theme.colors.primary, 0.12) }]}>
                  <Icon source="storefront-outline" size={22} color={theme.colors.primary} />
                </View>
                <View style={styles.flex}>
                  <Text variant="titleMedium" numberOfLines={1}>
                    {receipt.merchant ?? t('detail.receipt.title')}
                  </Text>
                  <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                    {[receipt.receiptDate ? formatDate(receipt.receiptDate, language) : null, t(receipt.items.length === 1 ? 'transactions.items.one' : 'transactions.items', { n: formatCount(receipt.items.length, language) })]
                      .filter((part): part is string => part !== null)
                      .join(' · ')}
                  </Text>
                </View>
                {receipt.totalMinor !== null ? (
                  <Text variant="titleLarge" style={styles.total} testID="receipt-total">
                    {money(receipt.totalMinor)}
                  </Text>
                ) : null}
                {view.merchantKey !== null ? <Icon source="chevron-right" size={20} color={theme.colors.onSurfaceVariant} /> : null}
              </View>
            </TouchableRipple>
            {conversions.map((conversion) => (
              <Text key={conversion.at} variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="receipt-converted">
                {t('currency.receipt.converted', { currency: t(currencyNameKey(conversion.from)), rate: rateText(conversion, language) })}
              </Text>
            ))}
            {receipt.deletedAt !== null ? (
              <Text variant="bodySmall" style={{ color: theme.colors.error }} testID="receipt-deleted">
                {t('receipt.deleted')}
              </Text>
            ) : null}
            {holders.length > 0 ? (
              <View style={styles.holders}>
                <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                  {t('receipt.heldBy')}
                </Text>
                {holders.map((holder) => {
                  const category = categoryOf(holder.categoryId);
                  return (
                    <TouchableRipple
                      key={holder.linkId}
                      borderless
                      style={styles.holder}
                      accessibilityRole="link"
                      testID={`receipt-holder-${holder.transactionId}`}
                      onPress={() => router.push({ pathname: '/transaction/[id]', params: { id: holder.transactionId } })}>
                      <View style={styles.row}>
                        <Icon source={category?.icon ?? 'shape-outline'} size={18} color={category?.color ?? theme.colors.onSurfaceVariant} />
                        <Text variant="bodyMedium" style={styles.flex} numberOfLines={1}>
                          {holder.merchant ?? (category ? categoryLabel(category, t, category.name) : t('transactions.uncategorized'))}
                        </Text>
                        <Text variant="bodyMedium" style={styles.tabular}>
                          {money(holder.amountMinor)}
                        </Text>
                      </View>
                    </TouchableRipple>
                  );
                })}
              </View>
            ) : null}
          </Surface>
        </MotionView>

        <View style={[styles.tabs, { backgroundColor: theme.colors.background }]}>
          <SegmentedButtons
            value={tab}
            onValueChange={(value) => setTab(value as Tab)}
            buttons={[
              { value: 'copy', label: t('receipt.tab.copy'), icon: 'image-filter-center-focus-weak', testID: 'receipt-tab-copy' },
              { value: 'items', label: t('receipt.tab.items'), icon: 'format-list-bulleted', testID: 'receipt-tab-items' },
              { value: 'categories', label: t('receipt.tab.categories'), icon: 'chart-bar', testID: 'receipt-tab-categories' },
            ]}
          />
        </View>

        {tab === 'copy' ? (
          receipt.photos.length === 0 ? (
            <StateView
              icon="image-off-outline"
              title={t(receipt.partCount > 0 ? 'receipt.copy.notKept' : 'receipt.copy.none')}
              body={t('receipt.copy.notKept.body')}
              testID="receipt-copy-none"
            />
          ) : (
            <MotionView entering={FadeIn.duration(200).reduceMotion(ReduceMotion.System)} testID="receipt-copy">
              <View style={{ width: copyWidth, height: layout.height }}>
                {layout.parts.map((part, index) => {
                  const photo = receipt.photos.find((item) => item.partNo === part.partNo);
                  const uri = photo ? receiptPhotoUri(photo.path) : null;
                  return (
                    <View key={part.partNo}>
                      {index > 0 ? (
                        <View style={[styles.seam, { top: part.top - SEAM_GAP }]} accessible accessibilityLabel={t('receipt.copy.seam', { n: formatCount(part.partNo, language) })} testID={`receipt-seam-${part.partNo}`}>
                          <View style={[styles.seamLine, { borderColor: theme.colors.outline }]} />
                          <Text variant="labelSmall" style={[styles.seamLabel, { color: theme.colors.onSurfaceVariant, backgroundColor: theme.colors.background }]}>
                            {t('receipt.copy.seam', { n: formatCount(part.partNo, language) })}
                          </Text>
                        </View>
                      ) : null}
                      {uri ? (
                        <Image source={{ uri }} style={[styles.photo, { top: part.top, width: copyWidth, height: part.height }]} accessibilityIgnoresInvertColors accessibilityLabel={t('detail.photos.part', { n: formatCount(part.partNo, language), total: formatCount(layout.parts.length, language) })} />
                      ) : (
                        <View style={[styles.photo, styles.photoMissing, { top: part.top, width: copyWidth, height: part.height, backgroundColor: theme.colors.surfaceVariant }]}>
                          <Icon source="image-broken-variant" size={28} color={theme.colors.onSurfaceVariant} />
                          <Text variant="labelSmall">{t('detail.photos.missing')}</Text>
                        </View>
                      )}
                    </View>
                  );
                })}
                {rect ? (
                  <MotionView
                    key={selected ?? ''}
                    entering={FadeIn.duration(180).reduceMotion(ReduceMotion.System)}
                    pointerEvents="none"
                    style={[styles.highlight, { left: rect.left - 4, top: rect.top - 4, width: rect.width + 8, height: rect.height + 8, borderColor: theme.colors.primary, backgroundColor: withAlpha(theme.colors.primary, 0.14) }]}
                    testID="receipt-highlight"
                  />
                ) : null}
              </View>
              <Text variant="bodySmall" style={[styles.copyNote, { color: theme.colors.onSurfaceVariant }]}>
                {t(canLocate ? 'receipt.copy.tapHint' : 'receipt.copy.noPositions')}
              </Text>
            </MotionView>
          )
        ) : null}

        {tab === 'items' ? (
          <Surface elevation={0} style={[styles.card, { backgroundColor: theme.colors.elevation.level1 }]} testID="receipt-items">
            {receipt.items.length === 0 ? (
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                {t('detail.receipt.noItems')}
              </Text>
            ) : (
              receipt.items.map((item, index) => (
                <View key={item.id}>
                  {index > 0 ? <Divider /> : null}
                  <TouchableRipple
                    borderless
                    style={[styles.lineTouch, selected === item.id ? { backgroundColor: withAlpha(theme.colors.primary, 0.08) } : null]}
                    accessibilityRole="button"
                    accessibilityHint={item.sourceBox !== null && receipt.photos.length > 0 ? t('receipt.items.locateHint') : undefined}
                    testID={`receipt-item-${index}`}
                    onPress={() => showOnCopy(item)}>
                    <View style={styles.row}>
                      <View style={styles.flex}>
                        <Text variant="bodyMedium">{item.name}</Text>
                        {item.quantity !== null && item.unitPriceMinor !== null ? (
                          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                            {`${formatQuantity(item.quantity, language)} × ${money(item.unitPriceMinor)}`}
                          </Text>
                        ) : null}
                        {item.discountMinor !== null ? (
                          <Text variant="bodySmall" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]} testID={`receipt-item-${index}-discount`}>
                            {t('receipt.line.discount', { amount: money(item.discountMinor) })}
                          </Text>
                        ) : null}
                        </View>
                      <Text variant="bodyMedium" style={styles.tabular}>
                        {signed(item.totalMinor)}
                      </Text>
                      {item.sourceBox !== null && receipt.photos.length > 0 ? <Icon source="crosshairs-gps" size={16} color={theme.colors.onSurfaceVariant} /> : null}
                    </View>
                  </TouchableRipple>
                  {lineItems.has(item.id) ? <LineItem item={lineItems.get(item.id) as ItemOffer} /> : null}
                  {receipt.deletedAt === null && holders.length > 0 ? (
                    <LineCategoryChip category={categoryOf(item.categoryId)} unsure={item.categoryBand === 'unsure'} testID={`receipt-item-${index}-category`} onPress={() => line.open(item)} />
                  ) : null}
                </View>
              ))
            )}
            {line.problem !== null ? (
              <Text variant="bodySmall" style={{ color: theme.colors.error }} testID="receipt-items-error">
                {t(line.problem)}
              </Text>
            ) : null}
            {receipt.deletedAt === null && receipt.items.length > 0 ? (
              <Button icon="basket-check-outline" style={styles.match} testID="receipt-match" onPress={() => router.push({ pathname: '/shopping/match', params: { receiptId: receipt.id } })}>
                {t('shopping.match.open')}
              </Button>
            ) : null}
            <Figures receipt={view.receipt} money={money} signed={signed} />
          </Surface>
        ) : null}

        {tab === 'categories' ? <CategoriesTab view={view} categories={categories} money={money} signed={signed} /> : null}
      </ScrollView>

      {line.dialog}
      {shopOpen && view.merchantKey !== null ? (
        <ShopSheet merchantKey={view.merchantKey} name={receipt.merchant ?? view.merchantKey} categories={categories} money={money} onClose={() => setShopOpen(false)} />
      ) : null}
    </View>
  );
}

/** The category an item counts under (D-270); tapping it picks another. */
function LineCategoryChip({ category, unsure, testID, onPress }: { category: Category | undefined; unsure: boolean; testID: string; onPress: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const name = category === undefined ? t('receipt.categories.unsorted') : categoryLabel(category, t, category.name);
  return (
    <TouchableRipple borderless style={styles.lineCategory} hitSlop={6} accessibilityRole="button" accessibilityHint={t('items.change.hint')} testID={testID} onPress={onPress}>
      <View style={styles.lineItem}>
        <Icon source={category?.icon ?? 'shape-outline'} size={16} color={category?.color ?? theme.colors.onSurfaceVariant} />
        <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {unsure ? `${name} · ${t('lines.check')}` : name}
        </Text>
        <Icon source="pencil-outline" size={14} color={theme.colors.onSurfaceVariant} />
      </View>
    </TouchableRipple>
  );
}

/** The item a line counts for, under its printed name. */
function LineItem({ item }: { item: ItemOffer }) {
  const { t, language } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const name = itemDisplayName(item, language);
  return (
    <TouchableRipple
      borderless
      style={styles.lineItemTouch}
      accessibilityRole="button"
      accessibilityLabel={t('shopping.item.openNamed', { name })}
      testID={`receipt-open-item-${item.key}`}
      onPress={() => router.push({ pathname: '/shopping/item/[id]', params: { id: item.itemId ?? item.key } })}>
      <View style={styles.lineItem}>
        <ItemPicture item={item} size={18} />
        <Text variant="labelMedium" style={{ color: theme.colors.primary }}>
          {name}
        </Text>
        <Icon source="chevron-right" size={16} color={theme.colors.primary} />
      </View>
    </TouchableRipple>
  );
}

function Figures({ receipt, signed, money }: { receipt: ReceiptView['receipt']; money: Money; signed: Money }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const figures: { key: string; label: TranslationKey; value: number | null }[] = [
    { key: 'subtotal', label: 'detail.receipt.subtotal', value: receipt.subtotalMinor },
    { key: 'tax', label: 'detail.receipt.tax', value: receipt.taxMinor },
    { key: 'discount', label: 'detail.receipt.discount', value: receipt.discountMinor === null ? null : -receipt.discountMinor },
    { key: 'rounding', label: 'detail.receipt.rounding', value: receipt.roundingMinor },
  ];
  return (
    <View style={styles.figures}>
      <Divider />
      {figures
        .filter((figure): figure is { key: string; label: TranslationKey; value: number } => figure.value !== null && figure.value !== 0)
        .map((figure) => (
          <View key={figure.key} style={styles.row}>
            <Text variant="bodyMedium" style={[styles.flex, { color: theme.colors.onSurfaceVariant }]}>
              {t(figure.label)}
            </Text>
            <Text variant="bodyMedium" style={styles.tabular}>
              {signed(figure.value)}
            </Text>
          </View>
        ))}
      {receipt.totalMinor !== null ? (
        <View style={styles.row}>
          <Text variant="titleSmall" style={styles.flex}>
            {t('detail.receipt.total')}
          </Text>
          <Text variant="titleSmall" style={styles.tabular} testID="detail-receipt-total">
            {money(receipt.totalMinor)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** Lines by line category (D-101): a view of what was bought, labelled as such, never money. */
function CategoriesTab({ view, categories, money, signed }: { view: ReceiptView; categories: readonly Category[]; money: Money; signed: Money }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const shares = itemCategoryShares(view.receipt.items);
  const sum = shares.reduce((total, share) => total + share.totalMinor, 0);
  const candidates: { key: string; label: TranslationKey; value: number | null }[] = [
    { key: 'tax', label: 'detail.receipt.tax', value: view.receipt.taxMinor },
    { key: 'discount', label: 'detail.receipt.discount', value: view.receipt.discountMinor === null ? null : -view.receipt.discountMinor },
    { key: 'rounding', label: 'detail.receipt.rounding', value: view.receipt.roundingMinor },
  ];
  // VAT, discount and rounding are shown apart from the lines (D-101).
  const extras = candidates.filter((extra): extra is { key: string; label: TranslationKey; value: number } => extra.value !== null && extra.value !== 0);
  const colorOf = (id: string | null) => categories.find((category) => category.id === id)?.color ?? theme.colors.outline;
  const nameOf = (id: string | null) => {
    const category = categories.find((item) => item.id === id);
    return category ? categoryLabel(category, t, category.name) : t('receipt.categories.unsorted');
  };

  return (
    <Surface elevation={0} style={[styles.card, { backgroundColor: theme.colors.elevation.level1 }]} testID="receipt-categories">
      <Text variant="titleSmall">{t('receipt.categories.title')}</Text>
      {shares.length === 0 ? (
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('detail.receipt.noItems')}
        </Text>
      ) : (
        <>
          {/* One thin bar, a 2px gap between segments; names and amounts are in the list below. */}
          <View style={styles.bar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {shares.map((share) => (
              <View key={share.categoryId ?? 'unsorted'} style={[styles.segment, { flex: share.totalMinor, backgroundColor: colorOf(share.categoryId) }]} />
            ))}
          </View>
          {shares.map((share) => (
            <View key={share.categoryId ?? 'unsorted'} style={styles.row} accessible testID={`receipt-category-${share.categoryId ?? 'unsorted'}`}>
              <View style={[styles.swatch, { backgroundColor: colorOf(share.categoryId) }]} />
              <Text variant="bodyMedium" style={styles.flex}>
                {nameOf(share.categoryId)}
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{`  ${t(share.lines === 1 ? 'transactions.items.one' : 'transactions.items', { n: formatCount(share.lines, language) })}`}</Text>
              </Text>
              <Text variant="bodyMedium" style={styles.tabular}>
                {money(share.totalMinor)}
              </Text>
              <Text variant="labelSmall" style={[styles.percent, { color: theme.colors.onSurfaceVariant }]}>
                {formatCount(Math.round((share.totalMinor * 100) / Math.max(1, sum)), language)}%
              </Text>
            </View>
          ))}
        </>
      )}
      {extras.map((extra) => (
        <View key={extra.key} style={styles.row}>
          <Text variant="bodySmall" style={[styles.flex, { color: theme.colors.onSurfaceVariant }]}>
            {t(extra.label)}
          </Text>
          <Text variant="bodySmall" style={styles.tabular}>
            {signed(extra.value)}
          </Text>
        </View>
      ))}
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="receipt-categories-note">
        {t('receipt.categories.note')}
      </Text>
    </Surface>
  );
}

/** Shop sheet (D-102): six months of spending there from entries, and what is bought there. */
function ShopSheet({ merchantKey, name, categories, money, onClose }: { merchantKey: string; name: string; categories: readonly Category[]; money: Money; onClose: () => void }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const links = useReceiptLinkService();
  const [summary, setSummary] = useState<ShopSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const today = useMemo(() => toLocalDate(systemClock()), []);

  useEffect(() => {
    let cancelled = false;
    links.shopSummary(merchantKey, today).then(
      (loaded) => {
        if (!cancelled) setSummary(loaded);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [links, merchantKey, today]);

  const series = summary ? monthSeries(summary.months, today, SHOP_MONTHS) : [];
  const max = Math.max(1, ...series.map((row) => row.expenseMinor));
  const total = series.reduce((sum, row) => sum + row.expenseMinor, 0);
  const visits = series.reduce((sum, row) => sum + row.visits, 0);
  const categoryOf = (id: string | null) => categories.find((category) => category.id === id);

  return (
    <Portal>
      <Modal visible onDismiss={onClose} contentContainerStyle={[styles.sheet, { backgroundColor: theme.colors.surface }]}>
        <View testID="shop-sheet" style={styles.sheetBody}>
          <View style={styles.row}>
            <Icon source="storefront-outline" size={24} color={theme.colors.primary} />
            <Text variant="titleLarge" style={styles.flex} numberOfLines={1}>
              {name}
            </Text>
            <IconButton hitSlop={8} icon="close" accessibilityLabel={t('common.close')} testID="shop-close" onPress={onClose} />
          </View>
          {failed ? (
            <Text variant="bodyMedium" style={{ color: theme.colors.error }}>
              {t('receipt.loadError')}
            </Text>
          ) : summary === null ? null : (
            <>
              <Text variant="titleSmall">{t('shop.months.title', { n: formatCount(SHOP_MONTHS, language) })}</Text>
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="shop-summary">
                {t('shop.months.summary', { total: money(total), n: formatCount(visits, language) })}
              </Text>
              <View style={styles.chart} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                {series.map((row) => (
                  <View key={row.month} style={styles.chartColumn}>
                    <View style={styles.chartTrack}>
                      <View style={[styles.chartBar, { height: `${Math.round((row.expenseMinor / max) * 100)}%`, backgroundColor: row.expenseMinor > 0 ? theme.colors.primary : 'transparent' }]} />
                    </View>
                    <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
                      {formatMonthShort(`${row.month}-01`, language)}
                    </Text>
                  </View>
                ))}
              </View>
              {series
                .filter((row) => row.visits > 0)
                .reverse()
                .slice(0, 3)
                .map((row) => (
                  <View key={row.month} style={styles.row} accessible>
                    <Text variant="bodySmall" style={styles.flex}>
                      {formatMonthShort(`${row.month}-01`, language)}
                    </Text>
                    <Text variant="bodySmall" style={styles.tabular}>{`${money(row.expenseMinor)} · ${t('shop.visits', { n: formatCount(row.visits, language) })}`}</Text>
                  </View>
                ))}
              <Divider />
              <Text variant="titleSmall">{t('shop.items.title', { n: formatCount(SHOP_ITEM_DAYS, language) })}</Text>
              {summary.items.length === 0 ? (
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="shop-items-none">
                  {t('shop.items.none')}
                </Text>
              ) : (
                summary.items.map((item) => {
                  const category = categoryOf(item.categoryId);
                  return (
                    <View key={item.name} style={styles.row} accessible>
                      <Icon source={category?.icon ?? 'tag-outline'} size={18} color={category?.color ?? theme.colors.onSurfaceVariant} />
                      <Text variant="bodyMedium" style={styles.flex} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                        {t('shop.items.times', { n: formatCount(item.times, language) })}
                      </Text>
                    </View>
                  );
                })
              )}
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                {t('shop.note')}
              </Text>
            </>
          )}
          <Button mode="text" onPress={onClose}>
            {t('common.close')}
          </Button>
        </View>
      </Modal>
    </Portal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  card: { borderRadius: 20, padding: 16, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  shopRow: { borderRadius: 14 },
  shopIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  total: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  holders: { gap: 4 },
  holder: { borderRadius: 10, paddingVertical: 8, paddingHorizontal: 4, minHeight: 44, justifyContent: 'center' },
  tabular: { fontVariant: ['tabular-nums'] },
  tabs: { paddingVertical: 6 },
  seam: { position: 'absolute', left: 0, right: 0, height: SEAM_GAP, justifyContent: 'center', alignItems: 'center' },
  seamLine: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1, borderStyle: 'dashed' },
  seamLabel: { paddingHorizontal: 8 },
  photo: { position: 'absolute', left: 0, borderRadius: 4 },
  photoMissing: { alignItems: 'center', justifyContent: 'center', gap: 6 },
  highlight: { position: 'absolute', borderWidth: 2, borderRadius: 6 },
  copyNote: { marginTop: 8 },
  lineTouch: { borderRadius: 10, paddingVertical: 10, paddingHorizontal: 4 },
  lineCategory: { alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 4, paddingBottom: 8 },
  lineItemTouch: { alignSelf: 'flex-start', borderRadius: 12, minHeight: 44, justifyContent: 'center' },
  lineItem: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  match: { alignSelf: 'flex-start' },
  figures: { gap: 6, marginTop: 4 },
  bar: { flexDirection: 'row', height: 12, gap: 2, borderRadius: 6, overflow: 'hidden' },
  segment: { height: 12 },
  swatch: { width: 10, height: 10, borderRadius: 5 },
  percent: { width: 36, textAlign: 'right' },
  sheet: { marginHorizontal: 16, borderRadius: 24, padding: 16 },
  sheetBody: { gap: 10 },
  chart: { flexDirection: 'row', height: 110, gap: 8, alignItems: 'flex-end' },
  chartColumn: { flex: 1, alignItems: 'center', gap: 4, height: '100%' },
  chartTrack: { flex: 1, width: '100%', justifyContent: 'flex-end' },
  chartBar: { width: '100%', borderTopLeftRadius: 4, borderTopRightRadius: 4, minHeight: 0 },
});
