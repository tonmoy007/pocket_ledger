import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, Icon, SegmentedButtons, Text, TouchableRipple } from 'react-native-paper';

import { MoneyText } from '@/components/money-text';
import { sharePercent, type CategoryBreakdown } from '@/domain/dashboard/dashboard';
import type { GroupTotal } from '@/domain/report/report';
import type { TransactionType } from '@/domain/transaction/transaction';
import { AnimatedBar } from '@/features/dashboard/motion';
import { groupName } from '@/features/insights/insight-copy';
import { useNameBook } from '@/features/insights/use-name-book';
import { categoryLabel } from '@/features/receipt/category-label';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { withAlpha } from '@/theme/color';
import { useAppColors } from '@/theme/theme';

import type { Money } from './period-text';
import { visibleShares } from './visible-shares';

export type CategoryView = 'category' | 'group' | 'income';

interface ShareRow {
  readonly key: string;
  readonly testID: string;
  readonly icon: string;
  readonly color: string;
  readonly label: string;
  readonly minor: number;
  readonly limitMinor?: number;
  /** Absent for a row with no list of its own ("No category"). */
  readonly onPress?: () => void;
}

/**
 * Where the money went (D-287): the period's spending by category or by group, or where the money
 * came from. The five largest show first, the rest open below. Rows as on Home, with a tick where
 * a category's limit would be.
 */
export function CategoriesCard({
  breakdowns,
  groups,
  limits,
  view,
  onView,
  money,
  onOpen,
  onOpenGroup,
}: {
  breakdowns: { readonly expense: CategoryBreakdown; readonly income: CategoryBreakdown };
  groups: readonly GroupTotal[];
  /** Category id → limit for this period; ticks show only on expenses. */
  limits: ReadonlyMap<string, number>;
  view: CategoryView;
  onView: (view: CategoryView) => void;
  money: Money;
  onOpen: (type: TransactionType, categoryId: string) => void;
  onOpenGroup: (group: GroupTotal) => void;
}) {
  const { t, language } = useTranslation();
  const colors = useAppColors();
  const names = useNameBook(groups);
  const [all, setAll] = useState(false);
  const type: TransactionType = view === 'income' ? 'income' : 'expense';
  const { totalMinor, top } = breakdowns[type];
  const rows: ShareRow[] =
    view === 'group'
      ? groups.map((group) => ({
          key: group.groupId ?? 'none',
          testID: `reports-group-${group.groupId ?? 'none'}`,
          icon: group.icon ?? 'folder-outline',
          color: colors.primary,
          label: group.groupId === null ? t('reports.groups.none') : groupName(group.groupId, { t, names }),
          minor: group.totalMinor,
          onPress: group.groupId === null || group.categoryIds.length === 0 ? undefined : () => onOpenGroup(group),
        }))
      : top.map((item) => {
          const categoryId = item.categoryId;
          return {
            key: categoryId ?? 'none',
            testID: `reports-category-${categoryId ?? 'none'}`,
            icon: item.icon ?? 'help-circle-outline',
            color: item.color ?? colors.outline,
            label: categoryLabel({ id: categoryId, name: item.name, isDefault: item.isDefault }, t, t('transactions.uncategorized')),
            minor: item.totalMinor,
            limitMinor: type === 'expense' && categoryId !== null ? limits.get(categoryId) : undefined,
            onPress: categoryId === null ? undefined : () => onOpen(type, categoryId),
          };
        });
  const { shown, hidden, folds } = visibleShares(rows, all);
  return (
    <Card mode="outlined" style={{ borderColor: colors.outlineVariant }} testID="reports-categories">
      <Card.Content style={styles.content}>
        <Text variant="titleMedium" accessibilityRole="header">
          {t(type === 'expense' ? 'home.categories.title' : 'reports.categories.incomeTitle')}
        </Text>
        <SegmentedButtons
          density="small"
          style={styles.switch}
          value={view}
          onValueChange={(value) => onView(value === 'group' || value === 'income' ? value : 'category')}
          buttons={[
            { value: 'category', label: t('reports.categories.byCategory'), testID: 'reports-view-category' },
            { value: 'group', label: t('reports.categories.byGroup'), testID: 'reports-view-group' },
            { value: 'income', label: t('transactions.filter.income'), testID: 'reports-view-income' },
          ]}
        />
        {rows.length === 0 ? (
          <Text variant="bodyMedium" style={{ color: colors.onSurfaceVariant }} testID="reports-categories-empty">
            {t(type === 'expense' ? 'reports.categories.noExpenses' : 'reports.categories.noIncome')}
          </Text>
        ) : (
          <View testID={view === 'group' ? 'reports-groups' : 'reports-category-rows'}>
            {shown.map((row) => (
              <Share key={row.key} row={row} totalMinor={totalMinor} money={money} />
            ))}
          </View>
        )}
        {folds ? (
          <Button compact icon={all ? 'chevron-up' : 'chevron-down'} style={styles.more} testID="reports-categories-more" onPress={() => setAll(!all)}>
            {all ? t('reports.categories.fewer') : t('plan.subs.more', { n: formatCount(hidden, language) })}
          </Button>
        ) : null}
      </Card.Content>
    </Card>
  );
}

function Share({ row, totalMinor, money }: { row: ShareRow; totalMinor: number; money: Money }) {
  const { t, language } = useTranslation();
  const colors = useAppColors();
  const percent = sharePercent(row.minor, totalMinor);
  const share = t('home.categories.share', { percent: formatCount(percent, language) });
  const amount = money(row.minor);
  // The bar is a share of the period's total; the tick sits where the limit would be on that scale.
  const tick = row.limitMinor === undefined || totalMinor <= 0 ? 0 : Math.min(100, Math.floor((row.limitMinor * 100) / totalMinor));
  const limitText = row.limitMinor === undefined ? null : t('limits.report.tick', { limit: money(row.limitMinor) });
  const spoken = [row.label, amount, share, limitText].filter((part) => part !== null).join(', ');
  const content = (
    <View>
      <View style={styles.row}>
        <View style={[styles.icon, { backgroundColor: withAlpha(row.color, 0.15) }]}>
          <Icon source={row.icon} size={16} color={row.color} />
        </View>
        <Text variant="bodyMedium" numberOfLines={1} style={styles.flex}>
          {row.label}
        </Text>
        <MoneyText variant="bodyMedium" value={amount} />
        <Text variant="labelMedium" style={[styles.share, { color: colors.onSurfaceVariant }]}>
          {share}
        </Text>
        {row.onPress ? <Icon source="chevron-right" size={18} color={colors.onSurfaceVariant} /> : <View style={styles.noChevron} />}
      </View>
      <View style={styles.bar}>
        <AnimatedBar thin percent={Math.max(percent, 1)} color={row.color} track={colors.surfaceVariant} />
        {limitText !== null ? <View style={[styles.tick, { left: `${tick}%`, backgroundColor: colors.onSurface }]} testID={`reports-limit-tick-${row.key}`} /> : null}
      </View>
      {limitText !== null ? (
        <Text variant="labelSmall" style={[styles.limit, { color: colors.onSurfaceVariant }]}>
          {limitText}
        </Text>
      ) : null}
    </View>
  );
  return row.onPress === undefined ? (
    <View style={styles.shareRow} accessible accessibilityLabel={spoken} testID={row.testID}>
      {content}
    </View>
  ) : (
    <TouchableRipple
      borderless
      style={[styles.shareRow, styles.tap]}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityHint={t('reports.openEntriesHint')}
      testID={row.testID}
      onPress={row.onPress}>
      {content}
    </TouchableRipple>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingVertical: 12 },
  switch: { marginTop: 10, marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // Same rows as "Where your money went" on Home (D-282).
  shareRow: { minHeight: 48, justifyContent: 'center', paddingVertical: 7 },
  tap: { borderRadius: 12, marginHorizontal: -8, paddingHorizontal: 8 },
  icon: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  share: { minWidth: 40, textAlign: 'right', fontVariant: ['tabular-nums'] },
  // Keeps the amounts in one column when a row opens nothing.
  noChevron: { width: 18 },
  bar: { marginTop: 2, marginLeft: 36 },
  tick: { position: 'absolute', top: -3, width: 2, height: 10, borderRadius: 1 },
  limit: { marginTop: 4, marginLeft: 36, fontVariant: ['tabular-nums'] },
  more: { alignSelf: 'flex-start', marginLeft: -4, marginTop: 4 },
});
