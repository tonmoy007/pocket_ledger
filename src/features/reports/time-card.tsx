import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, SegmentedButtons, Text } from 'react-native-paper';

import { SelectChip } from '@/components/select-chip';
import type { Bucket, ReportPeriod, ReportSnapshot } from '@/domain/report/report';
import type { DateRange } from '@/domain/transaction/transaction-query';
import type { TransactionType } from '@/domain/transaction/transaction';
import { formatCompactAmount, formatDateRange } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { useAppColors } from '@/theme/theme';

import { bucketLabel, bucketName, trendLabel, type Money } from './period-text';
import { ReportChart, type ChartColumn } from './report-chart';

const BY_UNIT = { day: 'reports.byDay', month: 'reports.byMonth', year: 'reports.byYear' } as const;
const TAP_UNIT = { day: 'reports.tapDay', month: 'reports.tapMonth', year: 'reports.tapYear' } as const;

type TimeView = 'inside' | 'trend';

/**
 * Money over time (D-286): one chart with a switch between the bars inside the period (a day, month
 * or year each) and the last few periods. It draws one side at a time, spent or received, so its
 * colour never has to tell two series apart. A custom range has no trend.
 */
export function TimeCard({
  snapshot,
  money,
  selected,
  onSelect,
  onOpen,
  onOpenPeriod,
}: {
  snapshot: ReportSnapshot;
  money: Money;
  selected: string | null;
  onSelect: (key: string) => void;
  onOpen: (bucket: Bucket) => void;
  onOpenPeriod: (range: DateRange) => void;
}) {
  const { t } = useTranslation();
  const colors = useAppColors();
  const [type, setType] = useState<TransactionType>('expense');
  const [view, setView] = useState<TimeView>('inside');
  const { period } = snapshot;
  return (
    <Card mode="outlined" style={{ borderColor: colors.outlineVariant }} testID="reports-time">
      <Card.Content style={styles.content}>
        <View style={styles.row}>
          <Text variant="titleMedium" accessibilityRole="header" style={styles.flex}>
            {t(period === 'custom' ? BY_UNIT[snapshot.unit] : 'reports.time.title')}
          </Text>
          {(['expense', 'income'] as const).map((option) => (
            <SelectChip
              key={option}
              compact
              mode="outlined"
              selected={type === option}
              accessibilityState={{ selected: type === option }}
              testID={`reports-time-type-${option}`}
              onPress={() => setType(option)}>
              {t(option === 'expense' ? 'reports.spent' : 'reports.received')}
            </SelectChip>
          ))}
        </View>
        {period !== 'custom' ? (
          <SegmentedButtons
            density="small"
            value={view}
            onValueChange={(value) => setView(value === 'trend' ? 'trend' : 'inside')}
            buttons={[
              { value: 'inside', label: t(BY_UNIT[snapshot.unit]), testID: 'reports-time-inside' },
              { value: 'trend', label: t(`reports.trend.${period}`), testID: 'reports-time-trend' },
            ]}
          />
        ) : null}
        {period !== 'custom' && view === 'trend' ? (
          <Trend snapshot={snapshot} period={period} type={type} money={money} onOpenPeriod={onOpenPeriod} />
        ) : (
          <Inside snapshot={snapshot} type={type} money={money} selected={selected} onSelect={onSelect} onOpen={onOpen} />
        )}
      </Card.Content>
    </Card>
  );
}

/** One bar per day (week, month), month (year) or, in a long custom range, year. Tap a bar for its figures and its entries. */
function Inside({
  snapshot,
  type,
  money,
  selected,
  onSelect,
  onOpen,
}: {
  snapshot: ReportSnapshot;
  type: TransactionType;
  money: Money;
  selected: string | null;
  onSelect: (key: string) => void;
  onOpen: (bucket: Bucket) => void;
}) {
  const { t, language, moneyFormat } = useTranslation();
  const colors = useAppColors();
  const value = (bucket: Bucket) => (type === 'expense' ? bucket.expenseMinor : bucket.incomeMinor);
  const columns: ChartColumn[] = snapshot.buckets.map((bucket) => ({
    key: bucket.range.from,
    value: value(bucket),
    label: bucketLabel(bucket, snapshot, language),
    accessibilityLabel: t('reports.bar.label', { name: bucketName(bucket, snapshot, language), spent: money(bucket.expenseMinor), received: money(bucket.incomeMinor) }),
    dim: bucket.range.from > snapshot.today,
    mark: bucket.range.from <= snapshot.today && snapshot.today <= bucket.range.to,
  }));
  const top = columns.reduce((max, column) => Math.max(max, column.value), 0);
  // The average is per day of spending, so it belongs on day bars of spending only.
  const average = type === 'expense' && snapshot.unit === 'day' ? snapshot.averagePerDayMinor : 0;
  const chosen = snapshot.buckets.find((bucket) => bucket.range.from === selected) ?? null;
  return (
    <>
      <View style={styles.caption}>
        <Text variant="labelMedium" style={[styles.flex, styles.tabular, { color: colors.onSurfaceVariant }]}>
          {top > 0 ? t('reports.chart.highest', { amount: formatCompactAmount(top, moneyFormat) }) : t(type === 'expense' ? 'reports.categories.noExpenses' : 'reports.categories.noIncome')}
        </Text>
        {average > 0 ? (
          <View style={styles.row}>
            <View style={[styles.averageKey, { backgroundColor: colors.onSurface }]} />
            <Text variant="labelMedium" style={[styles.tabular, { color: colors.onSurfaceVariant }]}>
              {t('reports.chart.average', { amount: formatCompactAmount(average, moneyFormat) })}
            </Text>
          </View>
        ) : null}
      </View>
      <ReportChart
        columns={columns}
        color={type === 'expense' ? colors.expense : colors.income}
        selected={selected}
        onSelect={onSelect}
        reference={average > 0 ? average : undefined}
        testID="reports-chart"
      />
      {chosen !== null ? (
        <View style={[styles.selection, { backgroundColor: colors.elevation.level2 }]} testID="reports-selection">
          <View style={styles.flex}>
            <Text variant="labelLarge">{bucketName(chosen, snapshot, language)}</Text>
            <Text variant="bodySmall" style={[styles.tabular, { color: colors.onSurfaceVariant }]} testID="reports-selection-figures">
              {t('reports.selection', { spent: money(chosen.expenseMinor), received: money(chosen.incomeMinor) })}
            </Text>
          </View>
          <Button compact mode="contained-tonal" labelStyle={styles.buttonLabel} testID="reports-selection-open" onPress={() => onOpen(chosen)}>
            {t('reports.seeEntries')}
          </Button>
        </View>
      ) : (
        <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
          {t(TAP_UNIT[snapshot.unit])}
        </Text>
      )}
    </>
  );
}

/** The last few periods, the one being shown in full colour; tap one to open it. */
function Trend({ snapshot, period, type, money, onOpenPeriod }: { snapshot: ReportSnapshot; period: ReportPeriod; type: TransactionType; money: Money; onOpenPeriod: (range: DateRange) => void }) {
  const { t, language, moneyFormat } = useTranslation();
  const colors = useAppColors();
  const columns: ChartColumn[] = snapshot.trend.map((bucket) => {
    const value = type === 'expense' ? bucket.expenseMinor : bucket.incomeMinor;
    const current = bucket.range.from === snapshot.range.from;
    return {
      key: bucket.range.from,
      value,
      label: trendLabel(bucket.range, period, language),
      // Six amounts side by side have no room for a symbol each.
      valueLabel: value > 0 ? formatCompactAmount(value, { ...moneyFormat, symbol: '' }) : '',
      accessibilityLabel: t('reports.bar.label', {
        name: period === 'week' ? formatDateRange(bucket.range, language) : trendLabel(bucket.range, period, language),
        spent: money(bucket.expenseMinor),
        received: money(bucket.incomeMinor),
      }),
      dim: !current,
      mark: current,
    };
  });
  return (
    <>
      <ReportChart
        columns={columns}
        color={type === 'expense' ? colors.expense : colors.income}
        selected={null}
        onSelect={(key) => {
          const bucket = snapshot.trend.find((item) => item.range.from === key);
          if (bucket) onOpenPeriod(bucket.range);
        }}
        testID="reports-trend-chart"
      />
      <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
        {t(`reports.tapTrend.${period}`)}
      </Text>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  tabular: { fontVariant: ['tabular-nums'] },
  content: { gap: 12, paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  caption: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  averageKey: { width: 14, height: 1.5 },
  selection: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12 },
  buttonLabel: { marginHorizontal: 12 },
});
