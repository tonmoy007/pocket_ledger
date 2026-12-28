import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, Text } from 'react-native-paper';

import { SelectChip } from '@/components/select-chip';
import { sharePercent, type Weekday } from '@/domain/dashboard/dashboard';
import type { GroupTotal, ReportSnapshot } from '@/domain/report/report';
import { NO_CATEGORY, hasPast, type PeriodSums } from '@/domain/report/spend-trend';
import type { TransactionType } from '@/domain/transaction/transaction';
import { groupName } from '@/features/insights/insight-copy';
import { useNameBook } from '@/features/insights/use-name-book';
import { categoryLabel } from '@/features/receipt/category-label';
import { ItemRows } from '@/features/trends/item-rows';
import { SpendTabs, TrendRow, useShowsBars, type SpendTab } from '@/features/trends/trend-row';
import { trendNote } from '@/features/trends/trend-text';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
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
  /** Null for a custom range. */
  readonly sums: PeriodSums | null;
  /** Absent for a row with no list of its own ("No category"). */
  readonly onPress?: () => void;
}

/**
 * Where the money went (D-287, D-290): the period's spending by category or by group, or where the
 * money came from, and in a second tab by item. The five largest show first, the rest open below.
 * Rows as on Home, with a category's limit written under it.
 */
export function CategoriesCard({
  snapshot,
  weekStart,
  tab,
  onTab,
  limits,
  view,
  onView,
  money,
  onOpen,
  onOpenGroup,
}: {
  snapshot: ReportSnapshot;
  weekStart: Weekday;
  tab: SpendTab;
  onTab: (tab: SpendTab) => void;
  /** Category id → limit for this period; ticks show only on expenses. */
  limits: ReadonlyMap<string, number>;
  view: CategoryView;
  onView: (view: CategoryView) => void;
  money: Money;
  onOpen: (type: TransactionType, categoryId: string) => void;
  onOpenGroup: (group: GroupTotal) => void;
}) {
  const { t, language } = useTranslation();
  const showsBars = useShowsBars();
  const colors = useAppColors();
  const { groups, categories, spendTrends } = snapshot;
  const names = useNameBook(groups);
  const [all, setAll] = useState(false);
  const type: TransactionType = view === 'income' ? 'income' : 'expense';
  const { totalMinor, top } = categories[type];
  const sums = spendTrends?.[view === 'group' ? 'groups' : type] ?? {};
  const past = hasPast(Object.values(sums));
  const rows: ShareRow[] =
    view === 'group'
      ? groups.map((group) => ({
          key: group.groupId ?? 'none',
          testID: `reports-group-${group.groupId ?? 'none'}`,
          icon: group.icon ?? 'folder-outline',
          color: colors.primary,
          label: group.groupId === null ? t('reports.groups.none') : groupName(group.groupId, { t, names }),
          minor: group.totalMinor,
          sums: sums[group.groupId ?? NO_CATEGORY] ?? null,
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
            sums: sums[categoryId ?? NO_CATEGORY] ?? null,
            limitMinor: type === 'expense' && categoryId !== null ? limits.get(categoryId) : undefined,
            onPress: categoryId === null ? undefined : () => onOpen(type, categoryId),
          };
        });
  const { shown, hidden, folds } = visibleShares(rows, all);
  const note = trendNote(snapshot.period, spendTrends?.ranges ?? null, past, t, language, showsBars);
  const items = tab === 'items';
  return (
    <Card mode="outlined" style={{ borderColor: colors.outlineVariant }} testID="reports-categories">
      <Card.Content style={styles.content}>
        <Text variant="titleMedium" accessibilityRole="header">
          {t(items || type === 'expense' ? 'home.categories.title' : 'reports.categories.incomeTitle')}
        </Text>
        <SpendTabs value={tab} onChange={onTab} testID="reports-spend" />
        {items ? (
          <ItemRows key={`${snapshot.range.from}:${snapshot.range.to}`} place="reports" period={snapshot.period} range={snapshot.range} weekStart={weekStart} stamp={snapshot} money={money} />
        ) : (
          <>
            <View style={styles.switch}>
              {(['category', 'group', 'income'] as const).map((option) => (
                <SelectChip key={option} selected={view === option} testID={`reports-view-${option}`} onPress={() => onView(option)}>
                  {t(option === 'category' ? 'reports.categories.byCategory' : option === 'group' ? 'reports.categories.byGroup' : 'transactions.filter.income')}
                </SelectChip>
              ))}
            </View>
            {rows.length === 0 ? (
              <Text variant="bodyMedium" style={{ color: colors.onSurfaceVariant }} testID="reports-categories-empty">
                {t(type === 'expense' ? 'reports.categories.noExpenses' : 'reports.categories.noIncome')}
              </Text>
            ) : (
              <View testID={view === 'group' ? 'reports-groups' : 'reports-category-rows'}>
                {shown.map((row) => (
                  <TrendRow
                    key={row.key}
                    testID={row.testID}
                    label={row.label}
                    detail={t('home.categories.share', { percent: formatCount(sharePercent(row.minor, totalMinor), language) })}
                    under={row.limitMinor === undefined ? null : t('limits.report.tick', { limit: money(row.limitMinor) })}
                    icon={row.icon}
                    color={row.color}
                    amount={money(row.minor)}
                    money={money}
                    sums={row.sums}
                    compares={past}
                    income={type === 'income'}
                    hint={t('reports.openEntriesHint')}
                    onPress={row.onPress}
                  />
                ))}
              </View>
            )}
            {folds ? (
              <Button compact icon={all ? 'chevron-up' : 'chevron-down'} style={styles.more} testID="reports-categories-more" onPress={() => setAll(!all)}>
                {all ? t('reports.categories.fewer') : t('plan.subs.more', { n: formatCount(hidden, language) })}
              </Button>
            ) : null}
            {rows.length > 0 && note !== null ? (
              <Text variant="bodySmall" style={[styles.note, { color: colors.onSurfaceVariant }]}>
                {note}
              </Text>
            ) : null}
          </>
        )}
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  content: { paddingVertical: 12 },
  switch: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4, marginBottom: 4 },
  more: { alignSelf: 'flex-start', marginLeft: -4, marginTop: 4 },
  note: { marginTop: 6 },
});
