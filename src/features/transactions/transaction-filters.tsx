import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Chip, Menu, Searchbar, useTheme } from 'react-native-paper';

import type { Category } from '@/domain/category/category';
import { categoriesFor } from '@/domain/transaction/manual-entry';
import { PERIOD_PRESETS, isFiltered, type TransactionFilter } from '@/domain/transaction/transaction-query';
import type { TransactionType } from '@/domain/transaction/transaction';
import { categoryLabel } from '@/features/receipt/category-label';
import { useTranslation } from '@/localization/i18n';

interface TransactionFiltersProps {
  readonly filter: TransactionFilter;
  readonly searchText: string;
  readonly categories: readonly Category[];
  readonly onSearchText: (text: string) => void;
  readonly onChange: (filter: TransactionFilter) => void;
  readonly onClear: () => void;
}

/** Search, type, period and category. Every choice is a chip that says what it filters by. */
export function TransactionFilters({ filter, searchText, categories, onSearchText, onChange, onClear }: TransactionFiltersProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [menu, setMenu] = useState<'period' | 'category' | null>(null);

  const offered = filter.type === null ? categories : categoriesFor(filter.type, categories);
  const selectedCategory = categories.find((category) => category.id === filter.categoryId) ?? null;

  const toggleType = (type: TransactionType) => {
    const next = filter.type === type ? null : type;
    const keepsCategory =
      next === null || selectedCategory === null || categoriesFor(next, [selectedCategory]).length > 0;
    onChange({ ...filter, type: next, categoryId: keepsCategory ? filter.categoryId : null });
  };

  const chip = (selected: boolean) => ({
    mode: selected ? ('flat' as const) : ('outlined' as const),
    selected,
    showSelectedOverlay: true,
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
      <View style={styles.chips}>
        <Chip
          {...chip(filter.type === 'expense')}
          icon={filter.type === 'expense' ? 'check' : 'arrow-top-right'}
          testID="transactions-filter-expense"
          onPress={() => toggleType('expense')}>
          {t('transactions.filter.expense')}
        </Chip>
        <Chip
          {...chip(filter.type === 'income')}
          icon={filter.type === 'income' ? 'check' : 'arrow-bottom-left'}
          testID="transactions-filter-income"
          onPress={() => toggleType('income')}>
          {t('transactions.filter.income')}
        </Chip>

        <Menu
          visible={menu === 'period'}
          onDismiss={() => setMenu(null)}
          anchorPosition="bottom"
          anchor={
            <Chip
              {...chip(filter.period !== 'all')}
              icon="calendar-range"
              closeIcon="menu-down"
              onClose={() => setMenu('period')}
              testID="transactions-filter-period"
              onPress={() => setMenu('period')}>
              {t(`transactions.period.${filter.period}`)}
            </Chip>
          }>
          {PERIOD_PRESETS.map((period) => (
            <Menu.Item
              key={period}
              leadingIcon={filter.period === period ? 'check' : undefined}
              title={t(`transactions.period.${period}`)}
              testID={`transactions-period-${period}`}
              onPress={() => {
                setMenu(null);
                onChange({ ...filter, period });
              }}
            />
          ))}
        </Menu>

        <Menu
          visible={menu === 'category'}
          onDismiss={() => setMenu(null)}
          anchorPosition="bottom"
          anchor={
            <Chip
              {...chip(selectedCategory !== null)}
              icon={selectedCategory?.icon ?? 'shape-outline'}
              closeIcon="menu-down"
              onClose={() => setMenu('category')}
              testID="transactions-filter-category"
              onPress={() => setMenu('category')}>
              {selectedCategory ? categoryLabel(selectedCategory, t, selectedCategory.name) : t('transactions.filter.category')}
            </Chip>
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

        {isFiltered(filter) || searchText.trim().length > 0 ? (
          <Chip mode="outlined" icon="filter-remove-outline" testID="transactions-filter-clear" onPress={onClear}>
            {t('transactions.filter.clear')}
          </Chip>
        ) : null}
      </View>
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
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
  },
});
