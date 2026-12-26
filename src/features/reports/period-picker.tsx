import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, IconButton, Text } from 'react-native-paper';

import { BottomSheet } from '@/components/bottom-sheet';
import { DatePicker } from '@/components/date-picker';
import type { LocalDate } from '@/domain/date/local-date';
import { monthChoices, yearChoices, yearPageStart, YEARS_PER_PAGE, type PeriodChoice } from '@/domain/report/period-choice';
import type { ReportPeriod } from '@/domain/report/report';
import { formatMonth, formatMonthShort, formatYear } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';

/**
 * Jumps the report to a week, month or year (D-246): any day of the week in the date control, or a
 * grid of twelve months or twelve years. Nothing after today can be picked.
 */
export function PeriodPicker({
  period,
  visible,
  selected,
  today,
  onDismiss,
  onPick,
}: {
  period: ReportPeriod;
  visible: boolean;
  /** First day of the period being shown. */
  selected: LocalDate;
  today: LocalDate;
  onDismiss: () => void;
  onPick: (anchor: LocalDate) => void;
}) {
  const { t } = useTranslation();
  if (period === 'week') {
    return (
      <DatePicker visible={visible} value={selected} max={today} title={t('reports.pick.week')} shortcuts={false} onDismiss={onDismiss} onPick={onPick} />
    );
  }
  return (
    <BottomSheet visible={visible} onDismiss={onDismiss} testID="reports-pick" accessibilityLabel={t('common.close')}>
      <PeriodGrid period={period} selected={selected} today={today} onPick={onPick} />
    </BottomSheet>
  );
}

/** Mounted each time the sheet opens, so it starts on the page of the period being shown. */
function PeriodGrid({ period, selected, today, onPick }: { period: 'month' | 'year'; selected: LocalDate; today: LocalDate; onPick: (anchor: LocalDate) => void }) {
  const { t, language } = useTranslation();
  const months = period === 'month';
  const thisYear = Number(today.slice(0, 4));
  const start = Number(selected.slice(0, 4));
  /** The year whose months are shown, or the first year of the page. */
  const [page, setPage] = useState(() => (months ? start : yearPageStart(start, thisYear)));
  const size = months ? 1 : YEARS_PER_PAGE;
  const choices: PeriodChoice[] = months ? monthChoices(page, today) : yearChoices(page, today);
  const yearName = (year: number) => formatYear(String(year).padStart(4, '0'), language);
  const heading = months ? yearName(page) : `${yearName(page)} – ${yearName(page + size - 1)}`;
  return (
    <View style={styles.grid}>
      <Text variant="titleMedium" accessibilityRole="header">
        {t(months ? 'reports.pick.month' : 'reports.pick.year')}
      </Text>
      <View style={styles.header}>
        <IconButton
          hitSlop={8}
          icon="chevron-left"
          mode="contained-tonal"
          disabled={page - size < 1}
          accessibilityLabel={t(months ? 'reports.pick.earlierYear' : 'reports.pick.earlierYears')}
          testID="reports-pick-earlier"
          onPress={() => setPage(page - size)}
        />
        <Text variant="titleLarge" style={styles.heading} accessibilityLiveRegion="polite" testID="reports-pick-heading">
          {heading}
        </Text>
        <IconButton
          hitSlop={8}
          icon="chevron-right"
          mode="contained-tonal"
          disabled={page + size > thisYear}
          accessibilityLabel={t(months ? 'reports.pick.laterYear' : 'reports.pick.laterYears')}
          testID="reports-pick-later"
          onPress={() => setPage(page + size)}
        />
      </View>
      <View style={styles.cells}>
        {choices.map(({ from, enabled }) => (
          <View key={from} style={styles.cell}>
            <Button
              compact
              mode={from === selected ? 'contained' : 'outlined'}
              disabled={!enabled}
              contentStyle={styles.choice}
              labelStyle={styles.choiceLabel}
              accessibilityLabel={months ? formatMonth(from, language) : formatYear(from, language)}
              accessibilityState={{ selected: from === selected, disabled: !enabled }}
              testID={`reports-pick-${from.slice(0, months ? 7 : 4)}`}
              onPress={() => onPick(from)}>
              {months ? formatMonthShort(from, language) : formatYear(from, language)}
            </Button>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center' },
  heading: { flex: 1, textAlign: 'center', fontVariant: ['tabular-nums'] },
  cells: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 },
  cell: { width: '33.333%', padding: 4 },
  choice: { minHeight: 48 },
  choiceLabel: { marginHorizontal: 4, fontVariant: ['tabular-nums'] },
});
