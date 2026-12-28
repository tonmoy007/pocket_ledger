import { StyleSheet, View } from 'react-native';
import { Icon, Surface, Text, TouchableRipple } from 'react-native-paper';

import { MoneyText } from '@/components/money-text';
import { percentChange } from '@/domain/dashboard/dashboard';
import type { ReportSnapshot } from '@/domain/report/report';
import type { DateRange } from '@/domain/transaction/transaction-query';
import { AnimatedBar, FadeSwap } from '@/features/dashboard/motion';
import { formatCount, formatDateRange } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { withAlpha } from '@/theme/color';
import { useAppColors } from '@/theme/theme';

import type { Money } from './period-text';

function signed(minor: number, money: Money): string {
  return minor < 0 ? `−${money(-minor)}` : money(minor);
}

/**
 * The period in one card (D-285), in the shape of the totals card on Transactions: what was spent
 * leads, then received, net and the daily average as tiles, then the same stretch of the period
 * before as two bars. With nothing spent before there is nothing to compare with, so no bars.
 */
export function SummaryCard({ snapshot, money, onOpen }: { snapshot: ReportSnapshot; money: Money; onOpen: () => void }) {
  const { t, language } = useTranslation();
  const colors = useAppColors();
  const { totals } = snapshot;
  const net = totals.incomeMinor - totals.expenseMinor;
  const spent = money(totals.expenseMinor);
  const count = t(totals.count === 1 ? 'transactions.summary.count.one' : 'transactions.summary.count', { n: formatCount(totals.count, language) });
  return (
    <Surface mode="flat" elevation={0} style={[styles.card, { backgroundColor: colors.elevation.level1, borderColor: colors.outlineVariant }]} testID="reports-summary">
      <TouchableRipple
        borderless
        style={styles.lead}
        accessibilityRole="button"
        accessibilityLabel={`${t('reports.spent')}, ${spent}, ${count}`}
        accessibilityHint={t('reports.openEntriesHint')}
        testID="reports-summary-open"
        onPress={onOpen}>
        <View>
          <View style={styles.row}>
            <Icon source="arrow-top-right" size={16} color={colors.expense} />
            <Text variant="labelLarge" style={[styles.flex, { color: colors.onSurfaceVariant }]}>
              {t('reports.spent')}
            </Text>
            <Text variant="bodySmall" style={[styles.tabular, { color: colors.onSurfaceVariant }]} testID="reports-count">
              {count}
            </Text>
            <Icon source="chevron-right" size={18} color={colors.onSurfaceVariant} />
          </View>
          <FadeSwap swapKey={spent}>
            <MoneyText variant="displaySmall" value={spent} numberOfLines={1} adjustsFontSizeToFit style={[styles.bold, { color: colors.onSurface }]} testID="reports-spent" />
          </FadeSwap>
        </View>
      </TouchableRipple>
      <View style={styles.tiles}>
        <Tile icon="arrow-bottom-left" tint={colors.income} label={t('reports.received')} value={money(totals.incomeMinor)} testID="reports-received" />
        <Tile icon="scale-balance" tint={colors.onSurface} label={t('reports.net')} value={signed(net, money)} testID="reports-net" />
        <Tile icon="calendar-today" tint={colors.expense} label={t('reports.perDay')} value={money(snapshot.averagePerDayMinor)} testID="reports-per-day" />
      </View>
      <Comparison snapshot={snapshot} money={money} />
    </Surface>
  );
}

function Tile({ icon, tint, label, value, testID }: { icon: string; tint: string; label: string; value: string; testID: string }) {
  const colors = useAppColors();
  return (
    <View style={[styles.tile, { backgroundColor: withAlpha(tint, 0.1) }]} accessible accessibilityLabel={`${label}, ${value}`}>
      <View style={styles.tileHead}>
        <Icon source={icon} size={14} color={tint} />
        <Text variant="labelSmall" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.flex, { color: colors.onSurfaceVariant }]}>
          {label}
        </Text>
      </View>
      <MoneyText variant="titleSmall" value={value} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[styles.bold, { color: tint }]} testID={testID} />
    </View>
  );
}

/** Spending against the period before: the same number of days while the period is still running. */
function Comparison({ snapshot, money }: { snapshot: ReportSnapshot; money: Money }) {
  const { t, language } = useTranslation();
  const colors = useAppColors();
  const { current, previous, currentTotals, previousTotals } = snapshot.comparison;
  const now = currentTotals.expenseMinor;
  const before = previousTotals.expenseMinor;
  const change = percentChange(now, before);
  if (change === null) return null;
  const tint = change === 0 ? colors.onSurfaceVariant : change > 0 ? colors.expense : colors.income;
  const icon = change === 0 ? 'equal' : change > 0 ? 'trending-up' : 'trending-down';
  const verdict = change === 0 ? t('home.compare.same') : t(change > 0 ? 'home.compare.more' : 'home.compare.less', { percent: formatCount(Math.abs(change), language) });
  const top = Math.max(now, before);
  const rows: readonly { key: string; range: DateRange; minor: number; color: string }[] = [
    { key: 'now', range: current, minor: now, color: colors.expense },
    { key: 'before', range: previous, minor: before, color: colors.outline },
  ];
  return (
    <View style={styles.compare} testID="reports-comparison">
      <View style={[styles.verdict, { backgroundColor: withAlpha(tint, 0.12) }]}>
        <Icon source={icon} size={16} color={tint} />
        <Text variant="labelMedium" style={[styles.shrink, { color: tint }]} testID="reports-verdict">
          {verdict}
        </Text>
      </View>
      {rows.map((row) => (
        <View key={row.key} style={styles.compareRow} accessible accessibilityLabel={`${formatDateRange(row.range, language)}, ${money(row.minor)}`} testID={`reports-compare-${row.key}`}>
          <View style={styles.row}>
            <Text variant="bodySmall" style={[styles.flex, styles.tabular, { color: colors.onSurfaceVariant }]}>
              {formatDateRange(row.range, language)}
            </Text>
            <MoneyText variant="bodySmall" value={money(row.minor)} />
          </View>
          <AnimatedBar thin percent={top > 0 ? (row.minor / top) * 100 : 0} color={row.color} track={colors.surfaceVariant} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tabular: { fontVariant: ['tabular-nums'] },
  bold: { fontWeight: '700' },
  card: { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 20, borderWidth: 1, gap: 10 },
  lead: { borderRadius: 12, marginHorizontal: -8, marginVertical: -6, paddingHorizontal: 8, paddingVertical: 6 },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, borderRadius: 12, padding: 8, gap: 2 },
  tileHead: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  compare: { gap: 8 },
  verdict: { alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  compareRow: { gap: 4 },
});
