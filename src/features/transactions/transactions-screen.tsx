import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlashList } from '@shopify/flash-list';
import { RefreshControl, StyleSheet, View } from 'react-native';
import {
  Button,
  Divider,
  Icon,
  ProgressBar,
  Surface,
  Text,
  TouchableRipple,
  useTheme,
} from 'react-native-paper';

import { MoneyText } from '@/components/money-text';
import { rowActionProps, type RowMenuItem } from '@/components/row-menu';
import { SkeletonGroup, SkeletonRows } from '@/components/skeleton';
import { StateView } from '@/components/state-view';
import { SwipeRow, type SwipeAction } from '@/components/swipe-row';
import { useStateToast } from '@/components/use-state-toast';
import type { Category } from '@/domain/category/category';
import type { MoneyPlace } from '@/domain/habit/pocket-check';
import { addDays, toLocalDate, type LocalDate } from '@/domain/date/local-date';
import { formatAmount } from '@/domain/money/money';
import {
  NO_FILTER,
  filterFromParams,
  groupByDay,
  toFeedRows,
  isFiltered,
  leadingFigure,
  type DaySection,
  type FeedRow,
  type TransactionCursor,
  type TransactionFilter,
  type TransactionSummary,
} from '@/domain/transaction/transaction-query';
import type { TransactionListItem } from '@/domain/transaction/transaction';
import { categoryLabel } from '@/features/receipt/category-label';
import { formatCount, formatDate, formatDateRange } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { useLedgerService, useWalletService } from '@/services/use-services';
import { useCaptureStore } from '@/stores/capture-store';
import { withAlpha } from '@/theme/color';
import { useAppColors } from '@/theme/theme';
import { systemClock } from '@/utils/clock';

import { SOURCE_ICON } from './detail-screen';
import { useEntryActions } from './entry-actions';
import { TransactionFilters } from './transaction-filters';
import { useUndone } from './undo-snackbar';
const SEARCH_DELAY_MS = 300;

type ListState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | {
      readonly status: 'ready';
      /** The filter these rows were loaded for; differs from the current one while a new search runs. */
      readonly filter: TransactionFilter;
      readonly items: readonly TransactionListItem[];
      readonly summary: TransactionSummary;
      readonly nextCursor: TransactionCursor | null;
      readonly more: 'idle' | 'loading' | 'failed';
    };

export function TransactionsScreen() {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const ledger = useLedgerService();
  const openQuickAdd = useCaptureStore((store) => store.openQuickAdd);
  const params = useLocalSearchParams<{ saved?: string; entry?: string; at?: string }>();
  const { saved, entry } = params;
  const [dismissedEntry, setDismissedEntry] = useState<string | null>(null);
  const savedType = (saved === 'expense' || saved === 'income') && entry !== undefined && entry !== dismissedEntry ? saved : null;
  useStateToast(
    savedType === null || entry === undefined
      ? null
      : { key: entry, message: t(`transactions.saved.${savedType}`), tone: savedType, duration: 4000, testID: 'transactions-saved' },
    () => setDismissedEntry(entry ?? null),
  );

  const [filter, setFilter] = useState<TransactionFilter>(NO_FILTER);
  const [searchText, setSearchText] = useState('');

  // Reports and Home open this tab already filtered (a day, a period, a category). Applied once per
  // distinct set of parameters, so the user's own changes afterwards are kept.
  const routeFilter = filterFromParams(params);
  // `at` tells two taps on the same link apart.
  const routeKey = routeFilter === null ? null : `${JSON.stringify(routeFilter)}@${params.at ?? ''}`;
  const [appliedRoute, setAppliedRoute] = useState<string | null>(null);
  if (routeKey !== null && routeKey !== appliedRoute && routeFilter !== null) {
    setAppliedRoute(routeKey);
    setSearchText('');
    setFilter(routeFilter);
  }
  const [categories, setCategories] = useState<readonly Category[]>([]);
  const walletService = useWalletService();
  const [wallets, setWallets] = useState<readonly MoneyPlace[]>([]);
  const [list, setList] = useState<ListState>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const request = useRef(0);

  useEffect(() => {
    const timer = setTimeout(
      () => setFilter((current) => (current.search === searchText ? current : { ...current, search: searchText })),
      SEARCH_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    let cancelled = false;
    ledger.listCategories().then(
      (loaded) => {
        if (!cancelled) setCategories(loaded);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [ledger]);

  // Read again on every visit: wallets are added and renamed on other screens.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      walletService.choices('expense').then(
        (found) => {
          if (!cancelled) setWallets(found.places);
        },
        () => undefined,
      );
      return () => {
        cancelled = true;
      };
    }, [walletService]),
  );

  const loadFirst = useCallback(
    (current: TransactionFilter, atLeast = 0) => {
      const token = ++request.current;
      // As many rows as were loaded, so a change further down the list does not lose the user's place.
      const pages = async () => {
        let page = await ledger.listTransactions(current, null);
        while (page.nextCursor !== null && page.items.length < atLeast && token === request.current) {
          const more = await ledger.listTransactions(current, page.nextCursor);
          page = { items: [...page.items, ...more.items], nextCursor: more.nextCursor };
        }
        return page;
      };
      Promise.all([pages(), ledger.summarizeTransactions(current)]).then(
        ([page, summary]) => {
          if (token !== request.current) return;
          setList({ status: 'ready', filter: current, items: page.items, summary, nextCursor: page.nextCursor, more: 'idle' });
          setRefreshing(false);
        },
        () => {
          if (token !== request.current) return;
          setList({ status: 'error' });
          setRefreshing(false);
        },
      );
    },
    [ledger],
  );

  // Reload when the tab is shown (an entry may have been saved meanwhile) and whenever the filter changes.
  useFocusEffect(
    useCallback(() => {
      loadFirst(filter);
    }, [loadFirst, filter]),
  );
  const loaded = list.status === 'ready' && list.filter === filter ? list.items.length : 0;
  // One more: an undone delete comes back into the rows that were loaded.
  useUndone(() => loadFirst(filter, loaded + 1));
  const rows = useEntryActions({
    onChanged: () => loadFirst(filter, loaded),
    onRemoved: (id) => {
      // The row leaves at once; the totals follow from the database.
      setList((current) => (current.status === 'ready' ? { ...current, items: current.items.filter((item) => item.id !== id) } : current));
      ledger.summarizeTransactions(filter).then(
        (summary) => setList((current) => (current.status === 'ready' && current.filter === filter ? { ...current, summary } : current)),
        () => undefined,
      );
    },
  });

  const loadMore = () => {
    if (list.status !== 'ready' || list.nextCursor === null || list.more === 'loading') return;
    const token = request.current;
    const loadedFor = list.filter;
    setList({ ...list, more: 'loading' });
    ledger.listTransactions(loadedFor, list.nextCursor).then(
      (page) => {
        if (token !== request.current) return;
        setList((current) =>
          current.status === 'ready'
            ? { ...current, items: [...current.items, ...page.items], nextCursor: page.nextCursor, more: 'idle' }
            : current,
        );
      },
      () => {
        if (token !== request.current) return;
        setList((current) => (current.status === 'ready' ? { ...current, more: 'failed' } : current));
      },
    );
  };

  const clearFilters = () => {
    setSearchText('');
    setFilter(NO_FILTER);
  };

  const today = toLocalDate(systemClock());
  const feed = useMemo(() => toFeedRows(list.status === 'ready' ? groupByDay(list.items) : []), [list]);
  const pending = list.status === 'ready' && list.filter !== filter;
  const money = (minor: number) => formatAmount(minor, moneyFormat, { alwaysShowFraction: true });

  let content;
  if (list.status === 'loading') {
    content = <StateView loading skeleton="list" title={t('tabs.transactions')} testID="transactions-loading" />;
  } else if (list.status === 'error') {
    content = (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('transactions.loadError')}
        action={
          <Button mode="contained" onPress={() => loadFirst(filter)}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  } else if (list.items.length === 0 && !isFiltered(list.filter)) {
    content = (
      <StateView
        icon="format-list-bulleted"
        title={t('transactions.empty.title')}
        body={t('transactions.empty.body')}
        testID="transactions-empty"
        action={
          <Button mode="contained" icon="plus" testID="transactions-empty-add" onPress={() => openQuickAdd('expense')}>
            {t('home.empty.action')}
          </Button>
        }
      />
    );
  } else if (list.items.length === 0) {
    content = (
      <StateView
        icon="text-search"
        testID="transactions-no-match"
        title={t('transactions.noMatch.title')}
        body={t('transactions.noMatch.body')}
        action={
          <Button mode="contained-tonal" icon="filter-remove-outline" testID="transactions-clear-empty" onPress={clearFilters}>
            {t('transactions.filter.clear')}
          </Button>
        }
      />
    );
  } else {
    const summary = list.summary;
    content = (
      <FlashList<FeedRow>
        key={JSON.stringify(list.filter)}
        data={feed.rows}
        keyExtractor={(row) => row.key}
        getItemType={(row) => row.kind}
        stickyHeaderIndices={feed.stickyIndices}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        testID="transactions-list"
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadFirst(filter);
            }}
          />
        }
        ListHeaderComponent={<SummaryCard summary={summary} filter={list.filter} money={money} />}
        renderItem={({ item: row }) =>
          row.kind === 'day' ? (
            <DayHeader section={row.section} today={today} money={money} />
          ) : (
            <TransactionRow
              item={row.item}
              first={row.first}
              last={row.last}
              money={money}
              onOpen={() => router.push({ pathname: '/transaction/[id]', params: { id: row.item.id } })}
              menuItems={() => rows.itemsFor(row.item)}
              onMenu={() => rows.open(row.item)}
              swipe={{ icon: 'delete-outline', label: t('detail.delete'), tone: 'danger', run: () => rows.remove(row.item) }}
            />
          )
        }
        ListFooterComponent={
          list.more === 'loading' ? (
            <SkeletonGroup label={t('transactions.loadingMore')} style={styles.moreSkeleton} testID="transactions-loading-more">
              <SkeletonRows count={2} />
            </SkeletonGroup>
          ) : list.more === 'failed' ? (
            <View style={styles.footer}>
              <Text variant="bodySmall" style={[styles.center, { color: theme.colors.error }]}>
                {t('transactions.loadMore.error')}
              </Text>
              <Button onPress={loadMore}>{t('common.retry')}</Button>
            </View>
          ) : list.nextCursor === null ? (
            <Text variant="bodySmall" style={[styles.footer, styles.center, { color: theme.colors.onSurfaceVariant }]} testID="transactions-end">
              {t(summary.count === 1 ? 'transactions.end.one' : 'transactions.end', { n: formatCount(summary.count, language) })}
            </Text>
          ) : undefined
        }
      />
    );
  }

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.background }]} testID="transactions-screen">
      <TransactionFilters
        filter={filter}
        searchText={searchText}
        categories={categories}
        wallets={wallets}
        onSearchText={setSearchText}
        onChange={setFilter}
        onClear={clearFilters}
      />
      <ProgressBar indeterminate visible={pending} style={styles.progress} />
      <View style={styles.flex}>{content}</View>
      {rows.sheets}
    </View>
  );
}

/**
 * Totals of everything the filter matches (D-283). One figure leads: Net when money went both ways,
 * else the only side there is, since a Net of one side just repeats it. Called "Net", never
 * "Balance": a filtered total is not a balance.
 */
function SummaryCard({
  summary,
  filter,
  money,
}: {
  summary: TransactionSummary;
  filter: TransactionFilter;
  money: (minor: number) => string;
}) {
  const { t, language } = useTranslation();
  const colors = useAppColors();
  const periodLabel =
    filter.period === 'custom' && filter.customRange !== null
      ? formatDateRange(filter.customRange, language)
      : t(`transactions.period.${filter.period === 'custom' ? 'all' : filter.period}`);
  const net = summary.incomeMinor - summary.expenseMinor;
  const spent = { key: 'spent', label: t('transactions.summary.spent'), value: money(summary.expenseMinor), icon: 'arrow-top-right', color: colors.expense };
  const received = { key: 'received', label: t('transactions.summary.received'), value: money(summary.incomeMinor), icon: 'arrow-bottom-left', color: colors.income };
  const difference = { key: 'net', label: t('transactions.summary.net'), value: money(net), icon: 'scale-balance', color: colors.onSurface };
  const leading = leadingFigure(summary, filter.type);
  const both = leading === 'net';
  const lead = { net: difference, spent, received }[leading];
  return (
    <Surface mode="flat" elevation={0} style={[styles.summary, { backgroundColor: colors.elevation.level1, borderColor: colors.outlineVariant }]} testID="transactions-summary">
      <View style={styles.summaryTop}>
        <View style={styles.summaryLabel}>
          <Icon source={lead.icon} size={16} color={both ? colors.onSurfaceVariant : lead.color} />
          <Text variant="labelLarge" style={{ color: colors.onSurfaceVariant }}>
            {lead.label}
          </Text>
        </View>
        <Text variant="bodySmall" style={[styles.summaryCount, { color: colors.onSurfaceVariant }]} testID="transactions-summary-count">
          {`${periodLabel} · ${t(summary.count === 1 ? 'transactions.summary.count.one' : 'transactions.summary.count', {
            n: formatCount(summary.count, language),
          })}`}
        </Text>
      </View>
      <MoneyText
        variant="headlineSmall"
        value={lead.value}
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[styles.figureValue, { color: lead.color }]}
        testID={`transactions-summary-${lead.key}`}
      />
      {both ? (
        <>
          <View style={styles.figures}>
            {[spent, received].map((figure) => (
              <View key={figure.key} style={[styles.figure, { backgroundColor: withAlpha(figure.color, 0.1) }]} accessible accessibilityLabel={`${figure.label}, ${figure.value}`}>
                <View style={[styles.figureIcon, { backgroundColor: withAlpha(figure.color, 0.16) }]}>
                  <Icon source={figure.icon} size={16} color={figure.color} />
                </View>
                <View style={styles.flex}>
                  <Text variant="labelSmall" style={{ color: colors.onSurfaceVariant }}>
                    {figure.label}
                  </Text>
                  <MoneyText
                    variant="titleSmall"
                    value={figure.value}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[styles.figureValue, { color: figure.color }]}
                    testID={`transactions-summary-${figure.key}`}
                  />
                </View>
              </View>
            ))}
          </View>
          {/* The two amounts side by side, as lengths. The tiles above say the same in words. */}
          <View style={styles.split} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden testID="transactions-summary-split">
            <View style={[styles.splitPart, { flexGrow: summary.expenseMinor, backgroundColor: colors.expense }]} />
            <View style={[styles.splitPart, { flexGrow: summary.incomeMinor, backgroundColor: colors.income }]} />
          </View>
        </>
      ) : null}
    </Surface>
  );
}

function dayLabel(date: LocalDate, today: LocalDate, t: (key: 'transactions.day.today' | 'transactions.day.yesterday') => string, language: 'en' | 'bn'): string {
  if (date === today) return t('transactions.day.today');
  if (date === addDays(today, -1)) return t('transactions.day.yesterday');
  return formatDate(date, language);
}

function DayHeader({ section, today, money }: { section: DaySection; today: LocalDate; money: (minor: number) => string }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  return (
    <View style={[styles.dayHeader, { backgroundColor: theme.colors.background }]}>
      <Text variant="titleSmall" accessibilityRole="header">
        {dayLabel(section.date, today, t, language)}
      </Text>
      <View style={styles.dayTotals}>
        {section.incomeMinor > 0 ? (
          <Text variant="labelMedium" style={[styles.tabular, { color: theme.colors.primary }]}>
            {money(section.incomeMinor)}
          </Text>
        ) : null}
        {section.expenseMinor > 0 ? (
          <Text variant="labelMedium" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
            {`−${money(section.expenseMinor)}`}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export function TransactionRow({
  item,
  first,
  last,
  money,
  flush,
  onOpen,
  menuItems,
  onMenu,
  swipe = null,
}: {
  item: TransactionListItem;
  first: boolean;
  last: boolean;
  money: (minor: number) => string;
  /** For a screen whose content already has 16 dp side padding (Home, Reports, Working, Ask). */
  flush?: boolean;
  onOpen: () => void;
  /** The long-tap menu (D-255), also offered to screen readers as named actions. */
  menuItems?: () => readonly RowMenuItem[];
  onMenu?: () => void;
  /** Only where nothing else uses a sideways swipe: not on Home or Reports. */
  swipe?: SwipeAction | null;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const colors = useAppColors();
  const category = categoryLabel(
    { id: item.categoryId, name: item.categoryName, isDefault: item.categoryIsDefault },
    t,
    t('transactions.uncategorized'),
  );
  const title = item.merchant ?? item.description ?? category;
  const expense = item.type === 'expense';
  const amount = money(item.amountMinor);
  const sourceLabel = t(`transactions.source.${item.source}`);
  // The full line stays in the screen-reader label; the row itself shows the source icon and a category badge.
  const others = item.otherCategoryCount;
  const details = [sourceLabel, others === 0 ? category : `${category}, ${t(others === 1 ? 'transactions.categories.more.one' : 'transactions.categories.more', { n: formatCount(others, language) })}`];
  // In a list of some categories only a part of a receipt may count; the row shows it beside the full amount (D-270).
  const counted = item.partMinor < item.amountMinor ? t('transactions.part', { amount: money(item.partMinor) }) : null;
  const extras: string[] = [];
  if (item.receiptItemCount > 0) {
    const label = t(item.receiptItemCount === 1 ? 'transactions.items.one' : 'transactions.items', { n: formatCount(item.receiptItemCount, language) });
    details.push(label);
    extras.push(label);
  }
  // A receipt tag where the source icon does not already say it (D-91): attached, or more than one.
  const receiptTag = item.receiptCount > 0 && !(item.source === 'receipt' && item.receiptCount === 1);
  if (receiptTag) {
    const label = t(item.receiptCount === 1 ? 'transactions.receipts.one' : 'transactions.receipts', { n: formatCount(item.receiptCount, language) });
    details.push(label);
    if (item.receiptCount !== 1) extras.push(label);
  }
  if (item.merchant !== null && item.description !== null) {
    details.push(item.description);
    extras.push(item.description);
  }
  const tint = item.categoryColor ?? theme.colors.outline;

  return (
    <View style={flush ? null : styles.rowCard}>
      <SwipeRow
        rowKey={item.id}
        action={swipe}
        testID="transaction-swipe-delete"
        style={[{ backgroundColor: theme.colors.elevation.level1 }, first ? styles.rowFirst : null, last ? styles.rowLast : null]}>
        <TouchableRipple
          style={[styles.ripple, first ? styles.rowFirst : null, last ? styles.rowLast : null]}
          accessibilityRole="button"
          accessibilityLabel={`${t(`transactions.type.${item.type}`)}, ${title}, ${amount}, ${counted === null ? '' : `${counted}, `}${formatDate(item.transactionDate, language)}, ${details.join(', ')}`}
          accessibilityHint={t('detail.open')}
          testID={`transaction-${item.source}`}
          {...(menuItems !== undefined && onMenu !== undefined ? rowActionProps(menuItems, onMenu) : null)}
          onPress={onOpen}>
          <View style={styles.row}>
            <View style={[styles.icon, { backgroundColor: withAlpha(tint, 0.15) }]}>
              <Icon source={item.categoryIcon ?? 'help-circle-outline'} size={22} color={tint} />
            </View>
            <View style={styles.flex}>
              <Text variant="bodyLarge" numberOfLines={1} style={styles.title}>
                {title}
              </Text>
              <View style={styles.details}>
                <Icon source={SOURCE_ICON[item.source]} size={14} color={theme.colors.onSurfaceVariant} />
                {receiptTag ? <Icon source="paperclip" size={14} color={theme.colors.onSurfaceVariant} /> : null}
                <View style={[styles.categoryBadge, { backgroundColor: withAlpha(tint, 0.15) }]}>
                  <Text variant="labelSmall" numberOfLines={1} style={{ color: tint }}>
                    {category}
                  </Text>
                </View>
                {others > 0 ? (
                  <Text variant="labelSmall" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]} testID="transaction-more-categories">
                    {`+${formatCount(others, language)}`}
                  </Text>
                ) : null}
                {extras.length > 0 ? (
                  <Text variant="bodySmall" numberOfLines={2} style={[styles.extras, { color: theme.colors.onSurfaceVariant }]}>
                    {extras.join(' · ')}
                  </Text>
                ) : null}
              </View>
            </View>
            <View style={styles.amount}>
              <Text variant="titleMedium" testID="transaction-amount" style={[styles.amountText, { color: expense ? colors.expense : colors.income }]}>
                {amount}
              </Text>
              {counted === null ? null : (
                <Text variant="labelSmall" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]} testID="transaction-part">
                  {counted}
                </Text>
              )}
              <View style={styles.type}>
                <Icon source={expense ? 'arrow-top-right' : 'arrow-bottom-left'} size={12} color={theme.colors.onSurfaceVariant} />
                <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
                  {t(`transactions.type.${item.type}`)}
                </Text>
              </View>
            </View>
          </View>
        </TouchableRipple>
        {last ? null : <Divider style={styles.divider} />}
      </SwipeRow>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  center: {
    textAlign: 'center',
  },
  progress: {
    height: 2,
  },
  list: {
    paddingBottom: 24,
  },
  summary: {
    marginHorizontal: 16,
    marginTop: 4,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 20,
    borderWidth: 1,
  },
  summaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  summaryLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  // A long date range wraps here instead of pushing the label out.
  summaryCount: {
    flex: 1,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  figures: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  figure: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 8,
    borderRadius: 12,
  },
  figureIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  figureValue: {
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  split: {
    flexDirection: 'row',
    gap: 2,
    height: 4,
    marginTop: 10,
  },
  splitPart: {
    flexBasis: 0,
    minWidth: 4,
    borderRadius: 2,
  },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 8,
  },
  dayTotals: {
    flexDirection: 'row',
    gap: 8,
  },
  rowCard: {
    marginHorizontal: 16,
  },
  rowFirst: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  rowLast: {
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
  },
  ripple: {
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    minHeight: 64,
  },
  divider: {
    marginLeft: 68,
    marginRight: 12,
  },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontWeight: '500',
  },
  details: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4,
  },
  categoryBadge: {
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  extras: {
    flexShrink: 1,
  },
  amount: {
    alignItems: 'flex-end',
  },
  type: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  amountText: {
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  moreSkeleton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  footer: {
    padding: 24,
    alignItems: 'center',
  },
});
