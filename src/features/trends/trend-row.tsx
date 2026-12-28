import type { ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { Icon, SegmentedButtons, Text, TouchableRipple } from 'react-native-paper';

import { MoneyText } from '@/components/money-text';
import { changeOf, type PeriodSums } from '@/domain/report/spend-trend';
import { useTranslation } from '@/localization/i18n';
import { withAlpha } from '@/theme/color';
import { useAppColors } from '@/theme/theme';

import { changeText } from './trend-text';

export type SpendTab = 'categories' | 'items';

/** The two tabs of "Where your money went" (D-290), the same on Home and in Reports. */
export function SpendTabs({ value, onChange, testID }: { value: SpendTab; onChange: (tab: SpendTab) => void; testID: string }) {
  const { t } = useTranslation();
  return (
    <SegmentedButtons
      density="small"
      style={styles.tabs}
      value={value}
      onValueChange={(next) => onChange(next === 'items' ? 'items' : 'categories')}
      buttons={(['categories', 'items'] as const).map((tab) => ({ value: tab, label: t(`trend.tab.${tab}`), testID: `${testID}-tab-${tab}` }))}
    />
  );
}

export interface TrendRowProps {
  readonly testID: string;
  readonly label: string;
  /** The share of a category, or how much of an item was bought. */
  readonly detail: string;
  /** How a screen reader says the detail, where the short form reads badly. */
  readonly spokenDetail?: string;
  /** A third line under the row, such as a limit. */
  readonly under?: string | null;
  readonly icon: string;
  /** In place of the icon, such as an item's own picture. */
  readonly picture?: ReactNode;
  readonly color: string;
  readonly amount: string;
  readonly money: (minor: number) => string;
  /** Null draws no bars and no change. */
  readonly sums: PeriodSums | null;
  /** False leaves out the change, where it would say nothing (no earlier data, an unmatched name). */
  readonly compares: boolean;
  /** Received money: more is the good direction. */
  readonly income?: boolean;
  readonly hint?: string;
  /** Absent for a row that opens nothing. */
  readonly onPress?: () => void;
}

/** Past this text size the bars leave their room to the words. */
const BARS_MAX_FONT_SCALE = 1.3;

export function useShowsBars(): boolean {
  return useWindowDimensions().fontScale <= BARS_MAX_FONT_SCALE;
}

/** One category, group or item: what it came to, how that changed, and a bar for each recent period. */
export function TrendRow({ testID, label, detail, spokenDetail, under = null, icon, picture, color, amount, money, sums, compares, income = false, hint, onPress }: TrendRowProps) {
  const { t, language } = useTranslation();
  const colors = useAppColors();
  const showsBars = useShowsBars();
  const found = compares && sums !== null ? changeOf(sums) : null;
  const change = found === null ? null : changeText(found, t, language, money);
  const tint = change === null || change.up === null ? colors.onSurfaceVariant : change.up === income ? colors.income : colors.expense;
  const spoken = [label, amount, spokenDetail ?? detail, change?.spoken, under].filter((part) => part != null && part !== '').join(', ');
  const content = (
    <View>
      <View style={styles.row}>
        {picture ?? (
          <View style={[styles.icon, { backgroundColor: withAlpha(color, 0.15) }]}>
            <Icon source={icon} size={16} color={color} />
          </View>
        )}
        <View style={styles.name}>
          <Text variant="bodyMedium" numberOfLines={1}>
            {label}
          </Text>
          <Text variant="bodySmall" numberOfLines={1} style={[styles.tabular, { color: colors.onSurfaceVariant }]}>
            {detail}
          </Text>
        </View>
        {sums !== null && showsBars ? <MiniBars bars={sums.bars} color={color} empty={colors.outlineVariant} /> : null}
        <View style={styles.amounts}>
          <MoneyText variant="bodyMedium" value={amount} style={styles.end} />
          {change === null ? null : (
            <View style={styles.change} testID={`${testID}-change`}>
              {change.up === null ? null : <Icon source={change.up ? 'arrow-up' : 'arrow-down'} size={12} color={tint} />}
              <Text variant="bodySmall" style={[styles.tabular, { color: tint }]}>
                {change.shown}
              </Text>
            </View>
          )}
        </View>
        {onPress ? <Icon source="chevron-right" size={18} color={colors.onSurfaceVariant} /> : <View style={styles.noChevron} />}
      </View>
      {under !== null ? (
        <Text variant="labelSmall" style={[styles.under, { color: colors.onSurfaceVariant }]}>
          {under}
        </Text>
      ) : null}
    </View>
  );
  return onPress === undefined ? (
    <View style={styles.tap} accessible accessibilityLabel={spoken} testID={testID}>
      {content}
    </View>
  ) : (
    <TouchableRipple borderless style={[styles.tap, styles.ripple]} accessibilityRole="button" accessibilityLabel={spoken} accessibilityHint={hint} testID={testID} onPress={onPress}>
      {content}
    </TouchableRipple>
  );
}

const BAR_HEIGHT = 24;

/** The row's own scale: the tallest bar is its largest period. The current one is in full colour, last. */
function MiniBars({ bars, color, empty }: { bars: readonly number[]; color: string; empty: string }) {
  const top = Math.max(...bars, 1);
  return (
    <View style={styles.bars}>
      {bars.map((bar, index) => (
        <View
          key={index}
          style={[
            styles.bar,
            bar > 0
              ? { height: Math.max(3, Math.round((bar / top) * BAR_HEIGHT)), backgroundColor: index === bars.length - 1 ? color : withAlpha(color, 0.45) }
              : { height: 2, backgroundColor: empty },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { marginTop: 8, marginBottom: 4 },
  // As close as rows can be and still be easy to tap (D-282).
  tap: { minHeight: 48, justifyContent: 'center', paddingVertical: 4 },
  ripple: { borderRadius: 12, marginHorizontal: -8, paddingHorizontal: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  icon: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  name: { flex: 1 },
  tabular: { fontVariant: ['tabular-nums'] },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: BAR_HEIGHT },
  bar: { width: 4, borderTopLeftRadius: 1.5, borderTopRightRadius: 1.5 },
  // One width for most amounts, so the bars of the rows line up.
  amounts: { minWidth: 80, alignItems: 'flex-end' },
  end: { textAlign: 'right' },
  change: { flexDirection: 'row', alignItems: 'center', gap: 1 },
  // Keeps the amounts in one column when a row opens nothing.
  noChevron: { width: 18 },
  under: { marginLeft: 36, fontVariant: ['tabular-nums'] },
});
