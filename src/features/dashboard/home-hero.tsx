import { useRouter } from 'expo-router';
import type { ComponentProps } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { Button, Icon, IconButton, SegmentedButtons, Text, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MoneyText } from '@/components/money-text';
import { heroMeters, sharePercent, type DashboardPeriod } from '@/domain/dashboard/dashboard';
import { toLocalDate } from '@/domain/date/local-date';
import type { TransactionSummary } from '@/domain/transaction/transaction-query';
import { formatCount, formatDate } from '@/localization/format';
import { greetingKey } from '@/localization/greeting';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import type { DashboardSnapshot } from '@/services/dashboard-service';
import { useCaptureStore } from '@/stores/capture-store';
import { useReceiptScanStore } from '@/stores/receipt-scan-store';
import { withAlpha } from '@/theme/color';
import { tideColors, useAppColors, type AppTheme } from '@/theme/theme';
import { systemClock } from '@/utils/clock';

import { MoneyTide } from './money-tide';
import { AnimatedBar, FadeSwap, PressableScale } from './motion';
import { type TideMotif } from './tide-geometry';

/** The pattern under the money card's waves (D-177; the owner picked ripples, 2026-12-13). One of `TIDE_MOTIFS`. */
export const HERO_MOTIF: TideMotif = 'ripples';

type HeroTile = {
  readonly key: 'expense' | 'income' | 'net';
  readonly label: string;
  readonly value: string;
  readonly color: string;
  readonly icon: string;
  /** Percent of income for the tile's meter; undefined when nothing came in. */
  readonly meter: number | undefined;
};

/**
 * Optical alignment (docs/ui-rules.md §7): the diagonal arrows carry their weight in one corner,
 * so each is nudged half a point back towards the eye's centre of the box.
 */
const ICON_NUDGE: Record<HeroTile['key'], ViewStyle> = {
  expense: { transform: [{ translateX: -0.5 }, { translateY: -0.5 }] },
  income: { transform: [{ translateX: -0.5 }, { translateY: 0.5 }] },
  net: {},
};

type Money = (minor: number) => string;
type IconName = ComponentProps<typeof Icon>['source'];

/** What the hero's figures cover: today, or the dashboard's week or month. */
export type HeroRange = 'today' | DashboardPeriod;
export const HERO_RANGES: readonly HeroRange[] = ['today', 'week', 'month'];

/** Date and greeting on the left, hide-amounts and settings on the right. */
export function HomeHeader({ hidden, onToggleHidden, onOpenSettings }: { hidden: boolean; onToggleHidden: () => void; onOpenSettings: () => void }) {
  const { t, language } = useTranslation();
  const colors = useAppColors();
  const insets = useSafeAreaInsets();
  const now = systemClock();
  return (
    <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
      <View style={styles.flex}>
        <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
          {formatDate(toLocalDate(now), language)}
        </Text>
        <Text variant="headlineSmall" accessibilityRole="header" style={styles.greeting}>
          {t(greetingKey(now.getHours()))}
        </Text>
      </View>
      <IconButton
        mode="outlined"
        icon={hidden ? 'eye-off-outline' : 'eye-outline'}
        accessibilityLabel={t(hidden ? 'home.amounts.show' : 'home.amounts.hide')}
        testID="home-toggle-amounts"
        onPress={onToggleHidden}
      />
      <IconButton mode="outlined" icon="cog-outline" accessibilityLabel={t('home.openSettings')} testID="home-open-settings" onPress={onOpenSettings} />
    </View>
  );
}

/** The Today / Week / Month switch above the hero. */
export function HeroRangeSwitch({ value, onChange }: { value: HeroRange; onChange: (range: HeroRange) => void }) {
  const { t } = useTranslation();
  return (
    <SegmentedButtons
      value={value}
      onValueChange={(next) => {
        const range = HERO_RANGES.find((option) => option === next);
        if (range !== undefined) onChange(range);
      }}
      buttons={HERO_RANGES.map((option) => ({ value: option, label: t(`home.period.${option}`), testID: `home-period-${option}` }))}
    />
  );
}

/**
 * The hero (docs/ui-rules.md): a flat dark card with the balance as the one big number, then the
 * chosen range's spent, received and net, and how much of the income went out. "Balance" only
 * with an opening balance; otherwise "Net" (SRS §6.1).
 */
export function HeroCard({
  snapshot,
  range,
  money,
  hidden,
  onOpenSettings,
}: {
  snapshot: DashboardSnapshot;
  range: HeroRange;
  money: Money;
  hidden: boolean;
  onOpenSettings: () => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme<AppTheme>();
  const feature = tideColors(theme);
  const { balance, todayTotals } = snapshot;
  const label = t(balance.kind === 'balance' ? 'home.balance' : 'home.net');
  const rawValue = money(balance.amountMinor);
  const value = balance.kind === 'net' && balance.amountMinor > 0 && !hidden ? `+${rawValue}` : rawValue;
  const totals: TransactionSummary = range === 'today' ? todayTotals : snapshot.period.totals;
  const net = totals.incomeMinor - totals.expenseMinor;
  const netText = net > 0 && !hidden ? `+${money(net)}` : money(net);
  const share = totals.incomeMinor > 0 ? Math.min(100, sharePercent(totals.expenseMinor, totals.incomeMinor)) : totals.expenseMinor > 0 ? 100 : 0;
  const rangeLabel =
    range === 'today'
      ? formatDate(toLocalDate(systemClock()), language)
      : t('home.period.range', { from: formatDate(snapshot.period.range.from, language), to: formatDate(snapshot.period.range.to, language) });
  const meters = heroMeters(totals.expenseMinor, totals.incomeMinor);
  const tiles: readonly HeroTile[] = [
    { key: 'expense', label: t(`home.hero.spent.${range}`), value: `−${money(totals.expenseMinor)}`, color: feature.expense, icon: 'arrow-bottom-right', meter: meters?.spent },
    { key: 'income', label: t('home.hero.received'), value: `+${money(totals.incomeMinor)}`, color: feature.income, icon: 'arrow-top-right', meter: meters?.received },
    { key: 'net', label: t('home.hero.left'), value: netText, color: feature.onSurface, icon: 'wallet-outline', meter: meters?.left },
  ];

  return (
    <View style={[styles.hero, { backgroundColor: feature.surface }]} testID="home-balance-card">
      <MoneyTide share={share} colors={feature} motif={HERO_MOTIF} />
      <View style={styles.row}>
        <Text variant="labelLarge" style={[styles.flex, { color: feature.onSurface, opacity: 0.8 }]} testID={`home-balance-label-${balance.kind}`}>
          {label}
        </Text>
        {balance.kind === 'balance' ? (
          <IconButton
            icon="pencil-outline"
            size={18}
            iconColor={feature.onSurface}
            style={styles.noMargin}
            accessibilityLabel={t('home.balance.edit')}
            testID="home-opening-balance"
            onPress={onOpenSettings}
          />
        ) : null}
      </View>
      <FadeSwap swapKey={value}>
        <MoneyText
          variant="displaySmall"
          value={value}
          numberOfLines={1}
          adjustsFontSizeToFit
          accessibilityLabel={`${label}, ${hidden ? t('home.amounts.hidden') : value}`}
          style={[styles.big, { color: feature.onSurface }]}
          testID="home-balance-value"
        />
      </FadeSwap>
      <Text variant="bodySmall" style={[styles.tabular, { color: feature.onSurface, opacity: 0.7 }]}>
        {balance.kind === 'balance' ? t('home.balance.since', { date: formatDate(balance.since, language) }) : t('home.net.body')}
      </Text>

      <View style={styles.divider} />
      <View style={styles.row}>
        <Text variant="labelMedium" style={[styles.flex, styles.tabular, { color: feature.onSurface, opacity: 0.8 }]} testID="home-period-range">
          {rangeLabel}
        </Text>
        <Text variant="labelMedium" style={[styles.tabular, { color: feature.onSurface, opacity: 0.8 }]}>
          {totals.incomeMinor > 0 ? t('home.hero.share', { percent: formatCount(share, language) }) : t('home.hero.noIncome')}
        </Text>
      </View>
      <AnimatedBar percent={share} color={feature.expense} track={withAlpha(feature.onSurface, 0.15)} />
      <View style={styles.tiles} testID="home-period-card">
        {tiles.map((tile) => {
          const caption = tile.meter === undefined ? t('home.hero.meterNone') : t('home.hero.meter', { percent: formatCount(tile.meter, language) });
          return (
            <View key={tile.key} style={[styles.tile, { backgroundColor: withAlpha(feature.tile, feature.tileOpacity) }]} accessible accessibilityLabel={`${tile.label}, ${tile.value}, ${caption}`}>
              <View style={styles.tileHead}>
                <Text variant="labelSmall" numberOfLines={1} style={[styles.flex, { color: feature.onSurface, opacity: 0.75 }]}>
                  {tile.label}
                </Text>
                <View style={ICON_NUDGE[tile.key]}>
                  <Icon source={tile.icon} size={14} color={tile.color} />
                </View>
              </View>
              <FadeSwap swapKey={`${range}-${tile.value}`}>
                <MoneyText variant="titleSmall" value={tile.value} numberOfLines={1} adjustsFontSizeToFit style={[styles.tileValue, { color: tile.color }]} testID={`home-period-${tile.key}`} />
              </FadeSwap>
              <View style={styles.meter}>
                <AnimatedBar thin percent={tile.meter ?? 0} color={tile.color} track={withAlpha(feature.onSurface, 0.12)} />
              </View>
              <Text variant="labelSmall" numberOfLines={1} style={[styles.caption, styles.tabular, { color: feature.onSurface }]} testID={`home-meter-${tile.key}`}>
                {caption}
              </Text>
            </View>
          );
        })}
      </View>

      <View style={styles.bottom}>
        <View style={[styles.pill, { backgroundColor: withAlpha(feature.tile, feature.tileOpacity) }]} testID="home-today">
          <Icon source="calendar-today" size={16} color={feature.onSurface} />
          <Text variant="labelLarge" style={[styles.tabular, { color: feature.onSurface }]}>
            {todayTotals.expenseMinor > 0 ? t('home.today.spent', { amount: money(todayTotals.expenseMinor) }) : t('home.today.none')}
          </Text>
        </View>
        {balance.kind === 'net' ? (
          <Button compact mode="contained" buttonColor={feature.action} textColor={feature.onAction} icon="wallet-plus-outline" testID="home-opening-balance" onPress={onOpenSettings}>
            {t('home.net.action')}
          </Button>
        ) : null}
      </View>
    </View>
  );
}

/** Four thumb-sized tiles, each with a line under it saying what it opens. */
export function QuickActions() {
  const { t } = useTranslation();
  const colors = useAppColors();
  const router = useRouter();
  const openQuickAdd = useCaptureStore((state) => state.openQuickAdd);
  const actions: readonly { key: string; icon: IconName; label: TranslationKey; sub: TranslationKey; bg: string; fg: string; go: () => void }[] = [
    { key: 'add', icon: 'plus', label: 'home.action.add', sub: 'home.action.add.sub', bg: colors.primary, fg: colors.onPrimary, go: () => openQuickAdd('expense') },
    {
      key: 'scan',
      icon: 'line-scan',
      label: 'home.action.scan',
      sub: 'home.action.scan.sub',
      bg: colors.pendingContainer,
      fg: colors.onPendingContainer,
      go: () => {
        useReceiptScanStore.getState().setTarget(null);
        router.push('/receipt/capture');
      },
    },
    { key: 'voice', icon: 'microphone', label: 'home.action.voice', sub: 'home.action.voice.sub', bg: colors.surfaceVariant, fg: colors.onSurfaceVariant, go: () => router.navigate('/voice') },
    { key: 'bills', icon: 'receipt-text-outline', label: 'home.action.bills', sub: 'home.action.bills.sub', bg: colors.expenseContainer, fg: colors.onExpenseContainer, go: () => router.push('/bills') },
  ];
  return (
    <View style={styles.actions} accessibilityLabel={t('home.quickActions')} testID="home-quick-actions">
      {actions.map((action) => (
        <PressableScale
          key={action.key}
          style={[styles.action, { backgroundColor: colors.surface, borderColor: colors.outlineVariant }]}
          accessibilityRole="button"
          accessibilityLabel={`${t(action.label)}, ${t(action.sub)}`}
          testID={`home-${action.key}`}
          onPress={action.go}>
          <View style={[styles.actionIcon, { backgroundColor: action.bg }]}>
            <Icon source={action.icon} size={22} color={action.fg} />
          </View>
          <Text variant="labelLarge" numberOfLines={1}>
            {t(action.label)}
          </Text>
          <Text variant="labelSmall" numberOfLines={1} style={{ color: colors.onSurfaceVariant }}>
            {t(action.sub)}
          </Text>
        </PressableScale>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tabular: { fontVariant: ['tabular-nums'] },
  noMargin: { margin: 0 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4 },
  greeting: { fontWeight: '600' },
  hero: { borderRadius: 24, padding: 18, gap: 6, overflow: 'hidden' },
  big: { fontWeight: '700' },
  divider: { height: 8 },
  tiles: { flexDirection: 'row', gap: 8, marginTop: 6 },
  tile: { flex: 1, borderRadius: 16, padding: 10, gap: 2 },
  tileHead: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tileValue: { fontWeight: '600' },
  meter: { marginTop: 6 },
  caption: { opacity: 0.7, fontSize: 10, lineHeight: 14 },
  bottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  actions: { flexDirection: 'row', gap: 8 },
  action: { borderWidth: 1, borderRadius: 18, alignItems: 'center', gap: 4, paddingVertical: 12, paddingHorizontal: 4 },
  actionIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
