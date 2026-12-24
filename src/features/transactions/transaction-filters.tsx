import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Chip, Dialog, Menu, Portal, Searchbar, Text, useTheme } from 'react-native-paper';

import { FormDialog } from '@/components/form-dialog';
import { SelectChip } from '@/components/select-chip';
import type { Category } from '@/domain/category/category';
import { addDays, makeLocalDate, toLocalDate, type LocalDate } from '@/domain/date/local-date';
import { categoriesFor } from '@/domain/transaction/manual-entry';
import {
  FILTER_SOURCES,
  PERIOD_PRESETS,
  customRangeFilter,
  isFiltered,
  type DateRange,
  type TransactionFilter,
} from '@/domain/transaction/transaction-query';
import type { TransactionType } from '@/domain/transaction/transaction';
import { categoryLabel } from '@/features/receipt/category-label';
import { formatDate, formatDateRange } from '@/localization/format';
import { SPHERES } from '@/domain/transaction/transaction';
import { useSettingsStore } from '@/stores/settings-store';
import { useTranslation } from '@/localization/i18n';
import { systemClock } from '@/utils/clock';

import { SOURCE_ICON } from './detail-screen';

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
  const { t, language } = useTranslation();
  const theme = useTheme();
  const [menu, setMenu] = useState<'period' | 'category' | 'source' | 'sphere' | null>(null);
  const businessMode = useSettingsStore((state) => state.businessMode);
  const sphere = filter.sphere ?? null;
  const [rangeOpen, setRangeOpen] = useState(false);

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

        {businessMode || sphere !== null ? (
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
        ) : null}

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

        {isFiltered(filter) || searchText.trim().length > 0 ? (
          <Chip mode="outlined" icon="filter-remove-outline" testID="transactions-filter-clear" onPress={onClear}>
            {t('transactions.filter.clear')}
          </Chip>
        ) : null}
      </View>
      <CustomRangeDialog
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

/** Picks the first and last day of a custom period. A reversed pick is swapped, not refused. */
function CustomRangeDialog({
  visible,
  initial,
  onDismiss,
  onApply,
}: {
  visible: boolean;
  initial: DateRange | null;
  onDismiss: () => void;
  onApply: (range: DateRange) => void;
}) {
  const { t, language } = useTranslation();
  const today = toLocalDate(systemClock());
  const fallback: DateRange = { from: addDays(today, -29), to: today };
  const [draft, setDraft] = useState<DateRange>(initial ?? fallback);
  const [picking, setPicking] = useState<'from' | 'to' | null>(null);
  const [shownFor, setShownFor] = useState(false);

  // Start from the current choice each time the dialog opens.
  if (visible !== shownFor) {
    setShownFor(visible);
    if (visible) setDraft(initial ?? fallback);
  }

  const onPick = (event: DateTimePickerEvent, picked?: Date) => {
    const end = picking;
    setPicking(null);
    if (event.type !== 'set' || !picked || end === null) return;
    const date: LocalDate | null = makeLocalDate(picked.getFullYear(), picked.getMonth() + 1, picked.getDate());
    if (date !== null) setDraft((current) => ({ ...current, [end]: date }));
  };

  const ordered = draft.from <= draft.to ? draft : { from: draft.to, to: draft.from };

  return (
    <Portal>
      <FormDialog visible={visible} onDismiss={onDismiss} testID="transactions-range-dialog">
        <Dialog.Title>{t('transactions.range.title')}</Dialog.Title>
        <Dialog.Content style={styles.rangeContent}>
          <Button mode="outlined" icon="calendar-start" contentStyle={styles.rangeButton} testID="transactions-range-from" onPress={() => setPicking('from')}>
            {t('transactions.range.from', { date: formatDate(draft.from, language) })}
          </Button>
          <Button mode="outlined" icon="calendar-end" contentStyle={styles.rangeButton} testID="transactions-range-to" onPress={() => setPicking('to')}>
            {t('transactions.range.to', { date: formatDate(draft.to, language) })}
          </Button>
          <Text variant="bodySmall" testID="transactions-range-summary">
            {formatDateRange(ordered, language)}
          </Text>
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onDismiss} testID="transactions-range-cancel">
            {t('common.cancel')}
          </Button>
          <Button onPress={() => onApply(ordered)} testID="transactions-range-apply">
            {t('transactions.range.apply')}
          </Button>
        </Dialog.Actions>
      </FormDialog>
      {picking !== null ? (
        <DateTimePicker value={new Date(`${draft[picking]}T12:00:00`)} mode="date" onChange={onPick} />
      ) : null}
    </Portal>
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
  rangeContent: {
    gap: 12,
  },
  rangeButton: {
    justifyContent: 'flex-start',
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
  },
});
