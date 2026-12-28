import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Chip, IconButton, Menu, Searchbar, useTheme } from 'react-native-paper';
import { FadeIn, ReduceMotion } from 'react-native-reanimated';

import { DateRangeDialog } from '@/components/date-range-dialog';
import { MotionView } from '@/components/motion-view';
import { SelectChip } from '@/components/select-chip';
import type { Category } from '@/domain/category/category';
import type { MoneyPlace } from '@/domain/habit/pocket-check';
import { categoriesFor } from '@/domain/transaction/manual-entry';
import { FILTER_SOURCES, NO_WALLET, PERIOD_PRESETS, customRangeFilter, isFiltered, type TransactionFilter } from '@/domain/transaction/transaction-query';
import type { TransactionType } from '@/domain/transaction/transaction';
import { categoryLabel } from '@/features/receipt/category-label';
import { WALLET_ICON } from '@/features/wallets/wallet-icon';
import { formatDateRange } from '@/localization/format';
import { SPHERES } from '@/domain/transaction/transaction';
import { useSettingsStore } from '@/stores/settings-store';
import { useTranslation } from '@/localization/i18n';
import { DURATION } from '@/theme/motion';

import { SOURCE_ICON } from './detail-screen';

const ENTER = FadeIn.duration(DURATION.filter).reduceMotion(ReduceMotion.System);

interface TransactionFiltersProps {
  readonly filter: TransactionFilter;
  readonly searchText: string;
  readonly categories: readonly Category[];
  readonly wallets: readonly MoneyPlace[];
  readonly onSearchText: (text: string) => void;
  readonly onChange: (filter: TransactionFilter) => void;
  readonly onClear: () => void;
}

/**
 * Search, type and period, with source, Ghor / Dokan, category and wallet behind the button at the
 * end of the first row (D-280). One of those four that is on stays in view while the rest are
 * hidden, so the list is never filtered by something the screen does not show.
 */
export function TransactionFilters({ filter, searchText, categories, wallets, onSearchText, onChange, onClear }: TransactionFiltersProps) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const [menu, setMenu] = useState<'period' | 'category' | 'source' | 'sphere' | 'wallet' | null>(null);
  const businessMode = useSettingsStore((state) => state.businessMode);
  const sphere = filter.sphere ?? null;
  const walletId = filter.moneyPlaceId ?? null;
  const wallet = wallets.find((place) => place.id === walletId) ?? null;
  const [rangeOpen, setRangeOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const offered = filter.type === null ? categories : categoriesFor(filter.type, categories);
  const selectedCategory = categories.find((category) => category.id === filter.categoryId) ?? null;

  const toggleType = (type: TransactionType) => {
    const next = filter.type === type ? null : type;
    const keepsCategory =
      next === null || selectedCategory === null || categoriesFor(next, [selectedCategory]).length > 0;
    onChange({ ...filter, type: next, categoryId: keepsCategory ? filter.categoryId : null });
  };

  // Compact, so type and period share the first row with the button on a 411 dp phone.
  const chip = (selected: boolean) => ({
    compact: true,
    mode: selected ? ('flat' as const) : ('outlined' as const),
    selected,
    accessibilityState: { selected },
  });

  return (
    <View style={[styles.bar, { backgroundColor: theme.colors.background }]}>
      <Searchbar
        mode="bar"
        value={searchText}
        placeholder={t('transactions.search')}
        maxLength={100}
        style={styles.search}
        inputStyle={styles.searchInput}
        testID="transactions-search"
        onChangeText={onSearchText}
      />
      <View style={styles.filters}>
        <View style={styles.chips}>
          <SelectChip
            {...chip(filter.type === 'expense')}
            icon={filter.type === 'expense' ? 'check' : 'arrow-top-right'}
            testID="transactions-filter-expense"
            onPress={() => toggleType('expense')}>
            {t('transactions.filter.expense')}
          </SelectChip>
          <SelectChip
            {...chip(filter.type === 'income')}
            icon={filter.type === 'income' ? 'check' : 'arrow-bottom-left'}
            testID="transactions-filter-income"
            onPress={() => toggleType('income')}>
            {t('transactions.filter.income')}
          </SelectChip>

          <Menu
            visible={menu === 'period'}
            onDismiss={() => setMenu(null)}
            anchorPosition="bottom"
            anchor={
              <SelectChip
                {...chip(filter.period !== 'all')}
                icon="calendar-range"
                keepIcon
                closeIcon="menu-down"
                onClose={() => setMenu('period')}
                testID="transactions-filter-period"
                onPress={() => setMenu('period')}>
                {filter.period === 'custom' && filter.customRange !== null
                  ? formatDateRange(filter.customRange, language)
                  : t(`transactions.period.${filter.period === 'custom' ? 'all' : filter.period}`)}
              </SelectChip>
            }>
            {PERIOD_PRESETS.map((period) => (
              <Menu.Item
                key={period}
                leadingIcon={filter.period === period ? 'check' : undefined}
                title={t(`transactions.period.${period}`)}
                testID={`transactions-period-${period}`}
                onPress={() => {
                  setMenu(null);
                  onChange({ ...filter, period, customRange: null });
                }}
              />
            ))}
            <Menu.Item
              leadingIcon={filter.period === 'custom' ? 'check' : 'calendar-edit'}
              title={t('transactions.period.custom')}
              testID="transactions-period-custom"
              onPress={() => {
                setMenu(null);
                setRangeOpen(true);
              }}
            />
          </Menu>

          {expanded || filter.source !== null ? (
            <MotionView entering={ENTER}>
              <Menu
                visible={menu === 'source'}
                onDismiss={() => setMenu(null)}
                anchorPosition="bottom"
                anchor={
                  <SelectChip
                    {...chip(filter.source !== null)}
                    icon={filter.source === null ? 'source-branch' : SOURCE_ICON[filter.source]}
                    keepIcon
                    closeIcon="menu-down"
                    onClose={() => setMenu('source')}
                    testID="transactions-filter-source"
                    onPress={() => setMenu('source')}>
                    {filter.source === null ? t('transactions.filter.source') : t(`transactions.source.${filter.source}`)}
                  </SelectChip>
                }>
                <Menu.Item
                  leadingIcon={filter.source === null ? 'check' : undefined}
                  title={t('transactions.filter.allSources')}
                  testID="transactions-source-all"
                  onPress={() => {
                    setMenu(null);
                    onChange({ ...filter, source: null });
                  }}
                />
                {FILTER_SOURCES.map((source) => (
                  <Menu.Item
                    key={source}
                    leadingIcon={filter.source === source ? 'check' : SOURCE_ICON[source]}
                    title={t(`transactions.source.${source}`)}
                    testID={`transactions-source-${source}`}
                    onPress={() => {
                      setMenu(null);
                      onChange({ ...filter, source });
                    }}
                  />
                ))}
              </Menu>
            </MotionView>
          ) : null}

          {sphere !== null || (expanded && businessMode) ? (
            <MotionView entering={ENTER}>
              <Menu
                visible={menu === 'sphere'}
                onDismiss={() => setMenu(null)}
                anchorPosition="bottom"
                anchor={
                  <SelectChip
                    {...chip(sphere !== null)}
                    icon={sphere === 'business' ? 'storefront-outline' : 'home-outline'}
                    keepIcon
                    closeIcon="menu-down"
                    onClose={() => setMenu('sphere')}
                    testID="transactions-filter-sphere"
                    onPress={() => setMenu('sphere')}>
                    {sphere === null ? t('transactions.filter.sphere') : t(`sphere.${sphere}`)}
                  </SelectChip>
                }>
                <Menu.Item
                  leadingIcon={sphere === null ? 'check' : undefined}
                  title={t('transactions.filter.allSpheres')}
                  testID="transactions-sphere-all"
                  onPress={() => {
                    setMenu(null);
                    onChange({ ...filter, sphere: null });
                  }}
                />
                {SPHERES.map((option) => (
                  <Menu.Item
                    key={option}
                    leadingIcon={sphere === option ? 'check' : option === 'business' ? 'storefront-outline' : 'home-outline'}
                    title={t(`sphere.${option}`)}
                    testID={`transactions-sphere-${option}`}
                    onPress={() => {
                      setMenu(null);
                      onChange({ ...filter, sphere: option });
                    }}
                  />
                ))}
              </Menu>
            </MotionView>
          ) : null}

          {expanded || selectedCategory !== null ? (
            <MotionView entering={ENTER}>
              <Menu
                visible={menu === 'category'}
                onDismiss={() => setMenu(null)}
                anchorPosition="bottom"
                anchor={
                  <SelectChip
                    {...chip(selectedCategory !== null)}
                    icon={selectedCategory?.icon ?? 'shape-outline'}
                    keepIcon
                    closeIcon="menu-down"
                    onClose={() => setMenu('category')}
                    testID="transactions-filter-category"
                    onPress={() => setMenu('category')}>
                    {selectedCategory ? categoryLabel(selectedCategory, t, selectedCategory.name) : t('transactions.filter.category')}
                  </SelectChip>
                }>
                <Menu.Item
                  leadingIcon={filter.categoryId === null ? 'check' : undefined}
                  title={t('transactions.filter.allCategories')}
                  testID="transactions-category-all"
                  onPress={() => {
                    setMenu(null);
                    onChange({ ...filter, categoryId: null });
                  }}
                />
                {offered.map((category) => (
                  <Menu.Item
                    key={category.id}
                    leadingIcon={filter.categoryId === category.id ? 'check' : category.icon}
                    title={categoryLabel(category, t, category.name)}
                    testID={`transactions-category-${category.id}`}
                    onPress={() => {
                      setMenu(null);
                      onChange({ ...filter, categoryId: category.id });
                    }}
                  />
                ))}
              </Menu>
            </MotionView>
          ) : null}

          {walletId !== null || (expanded && wallets.length > 0) ? (
            <MotionView entering={ENTER}>
              <Menu
                visible={menu === 'wallet'}
                onDismiss={() => setMenu(null)}
                anchorPosition="bottom"
                anchor={
                  <SelectChip
                    {...chip(walletId !== null)}
                    icon={wallet === null ? 'wallet-outline' : WALLET_ICON[wallet.kind]}
                    keepIcon
                    closeIcon="menu-down"
                    onClose={() => setMenu('wallet')}
                    testID="transactions-filter-wallet"
                    onPress={() => setMenu('wallet')}>
                    {walletId === null ? t('wallet.filter') : (wallet?.name ?? t(walletId === NO_WALLET ? 'wallet.filter.none' : 'wallet.filter'))}
                  </SelectChip>
                }>
                <Menu.Item
                  leadingIcon={walletId === null ? 'check' : undefined}
                  title={t('wallet.filter.all')}
                  testID="transactions-wallet-all"
                  onPress={() => {
                    setMenu(null);
                    onChange({ ...filter, moneyPlaceId: null });
                  }}
                />
                {wallets.map((place, index) => (
                  <Menu.Item
                    key={place.id}
                    leadingIcon={walletId === place.id ? 'check' : WALLET_ICON[place.kind]}
                    title={place.name}
                    testID={`transactions-wallet-${index}`}
                    onPress={() => {
                      setMenu(null);
                      onChange({ ...filter, moneyPlaceId: place.id });
                    }}
                  />
                ))}
                <Menu.Item
                  leadingIcon={walletId === NO_WALLET ? 'check' : 'help-circle-outline'}
                  title={t('wallet.filter.none')}
                  testID="transactions-wallet-none"
                  onPress={() => {
                    setMenu(null);
                    onChange({ ...filter, moneyPlaceId: NO_WALLET });
                  }}
                />
              </Menu>
            </MotionView>
          ) : null}

          {isFiltered(filter) || searchText.trim().length > 0 ? (
            <Chip compact mode="outlined" icon="filter-remove-outline" testID="transactions-filter-clear" onPress={onClear}>
              {t('transactions.filter.clear')}
            </Chip>
          ) : null}
        </View>
        <IconButton
          mode="outlined"
          icon={expanded ? 'chevron-up' : 'tune-variant'}
          size={18}
          hitSlop={8}
          iconColor={theme.colors.primary}
          style={styles.toggle}
          accessibilityLabel={t(expanded ? 'transactions.filter.fewer' : 'transactions.filter.more')}
          accessibilityState={{ expanded }}
          testID="transactions-filter-toggle"
          onPress={() => setExpanded((open) => !open)}
        />
      </View>
      <DateRangeDialog
        testID="transactions-range"
        visible={rangeOpen}
        initial={filter.customRange}
        onDismiss={() => setRangeOpen(false)}
        onApply={(range) => {
          setRangeOpen(false);
          onChange(customRangeFilter(filter, range.from, range.to));
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    paddingTop: 8,
    paddingBottom: 4,
    gap: 8,
  },
  search: {
    marginHorizontal: 16,
    borderRadius: 28,
  },
  searchInput: {
    minHeight: 0,
  },
  filters: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    paddingHorizontal: 16,
  },
  chips: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 6,
    rowGap: 8,
  },
  // As tall and as round as the chips beside it.
  toggle: {
    margin: 0,
    width: 40,
    height: 32,
    borderRadius: 8,
  },
});
