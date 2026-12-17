import { useRouter } from 'expo-router';
import { useState, type ComponentProps } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { Button, Icon, IconButton, SegmentedButtons, Text, useTheme } from 'react-native-paper';

import { BottomSheet } from '@/components/bottom-sheet';
import { MoneyText } from '@/components/money-text';
import { sharePercent, type DashboardPeriod } from '@/domain/dashboard/dashboard';
import { toLocalDate } from '@/domain/date/local-date';
import { splitAmount } from '@/domain/money/money';
import type { TransactionSummary } from '@/domain/transaction/transaction-query';
import { shortDate } from '@/features/bills/bill-text';
import { formatCount, formatDate, formatWeekdayShort } from '@/localization/format';
import { greetingKey } from '@/localization/greeting';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import type { DashboardSnapshot } from '@/services/dashboard-service';
import { useCaptureStore } from '@/stores/capture-store';
import { useReceiptScanStore } from '@/stores/receipt-scan-store';
import { withAlpha } from '@/theme/color';
import { tideColors, useAppColors, type AppTheme, type TideColors } from '@/theme/theme';
import { systemClock } from '@/utils/clock';

import { MoneyTide } from './money-tide';
import { AnimatedBar, FadeSwap, PressableScale } from './motion';
import { type TideMotif } from './tide-geometry';

/** The pattern under the money card's waves (D-177; the owner picked ripples, 2026-12-13). One of `TIDE_MOTIFS`. */
export const HERO_MOTIF: TideMotif = 'ripples';

type HeroTile = {
  readonly key: 'expense' | 'income' | 'net';
  /** Short label on the tile; the range is shown by the switch above it. */
  readonly label: string;
  /** Spoken label, with the range ("Spent today"). */
  readonly spoken: string;
  readonly value: string;
  readonly color: string;
  readonly icon: string;
  readonly zero: boolean;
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

/** Icon buttons are drawn small on the card; this keeps their touch target at 48 dp. */
const TOUCH_SLOP = 8;

type Money = (minor: number) => string;
type IconName = ComponentProps<typeof Icon>['source'];

/** What the hero's figures cover: today, or the dashboard's week or month. */
export type HeroRange = 'today' | DashboardPeriod;
export const HERO_RANGES: readonly HeroRange[] = ['today', 'week', 'month'];

/** Short date and greeting on the left, one quiet settings button on the right (UX-01a). */
export function HomeHeader({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { t, language } = useTranslation();
  const colors = useAppColors();
  const now = systemClock();
  const today = toLocalDate(now);
  const date = t('home.header.date', { weekday: formatWeekdayShort(now.getDay(), language), date: shortDate(today, language, today) });
  return (
    <View style={styles.header}>
      <View style={styles.flex}>
        <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }} testID="home-date">
          {date}
        </Text>
        <Text variant="headlineSmall" accessibilityRole="header" style={styles.greeting}>
          {t(greetingKey(now.getHours()))}
        </Text>
      </View>
      <IconButton icon="cog-outline" iconColor={colors.onSurfaceVariant} accessibilityLabel={t('home.openSettings')} testID="home-open-settings" onPress={onOpenSettings} />
    </View>
  );
}

/** The Today / Week / Month switch inside the money card, right above the tiles it scopes (UX-010). */
function HeroRangeSwitch({ value, onChange, colors }: { value: HeroRange; onChange: (range: HeroRange) => void; colors: TideColors }) {
  const { t } = useTranslation();
  return (
    <SegmentedButtons
      density="small"
      value={value}
      onValueChange={(next) => {
        const range = HERO_RANGES.find((option) => option === next);
        if (range !== undefined) onChange(range);
      }}
      theme={{ colors: { secondaryContainer: withAlpha(colors.onSurface, 0.18), outline: withAlpha(colors.onSurface, 0.32) } }}
      buttons={HERO_RANGES.map((option) => ({
        value: option,
        label: t(`home.period.${option}`),
        testID: `home-period-${option}`,
        checkedColor: colors.onSurface,
        uncheckedColor: colors.onSurface,
      }))}
    />
  );
}

/**
 * The money card (docs/ui-rules.md, UX-01a): the balance as the one big number with the
 * hide-amounts eye beside it, then the range switch and that range's spent, received and left.
 * "Balance" only with an opening balance; otherwise "Net" (SRS §6.1). What the figure means sits
 * behind the info icon, not on the card.
 */
export function HeroCard({
  snapshot,
  range,
  onRangeChange,
  money,
  hidden,
  onToggleHidden,
  onOpenSettings,
}: {
  snapshot: DashboardSnapshot;
  range: HeroRange;
  onRangeChange: (range: HeroRange) => void;
  money: Money;
  hidden: boolean;
  onToggleHidden: () => void;
  onOpenSettings: () => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme<AppTheme>();
  const feature = tideColors(theme);
  const [info, setInfo] = useState(false);
  const { balance, todayTotals } = snapshot;
  const label = t(balance.kind === 'balance' ? 'home.balance' : 'home.net');
  const rawValue = money(balance.amountMinor);
  const value = balance.kind === 'net' && balance.amountMinor > 0 && !hidden ? `+${rawValue}` : rawValue;
  const totals: TransactionSummary = range === 'today' ? todayTotals : snapshot.period.totals;
  const net = totals.incomeMinor - totals.expenseMinor;
  const share = totals.incomeMinor > 0 ? Math.min(100, sharePercent(totals.expenseMinor, totals.incomeMinor)) : totals.expenseMinor > 0 ? 100 : 0;
  // A sign only on a shown, non-zero amount: "−৳0.00" says nothing, and a hidden amount keeps no hint.
  const signed = (sign: '+' | '−', minor: number) => (minor !== 0 && !hidden ? `${sign}${money(minor)}` : money(minor));
  const tiles: readonly HeroTile[] = [
    {
      key: 'expense',
      label: t('home.hero.spent'),
      spoken: t(`home.hero.spent.${range}`),
      value: signed('−', totals.expenseMinor),
      color: feature.expense,
      icon: 'arrow-bottom-right',
      zero: totals.expenseMinor === 0,
    },
    {
      key: 'income',
      label: t('home.hero.received'),
      spoken: t('home.hero.received'),
      value: signed('+', totals.incomeMinor),
      color: feature.income,
      icon: 'arrow-top-right',
      zero: totals.incomeMinor === 0,
    },
    {
      key: 'net',
      label: t('home.hero.left'),
      spoken: t('home.hero.left'),
      value: net > 0 && !hidden ? `+${money(net)}` : money(net),
      color: feature.onSurface,
      icon: 'wallet-outline',
      zero: net === 0,
    },
  ];
  const openSettings = () => {
    setInfo(false);
    onOpenSettings();
  };

  return (
    <View style={[styles.hero, { backgroundColor: feature.surface }]} testID="home-balance-card">
      <MoneyTide share={share} colors={feature} motif={HERO_MOTIF} />
      <View style={styles.row}>
        <PressableScale
          style={styles.labelRow}
          hitSlop={TOUCH_SLOP}
          accessibilityRole="button"
          accessibilityLabel={`${label}. ${t('home.info.open')}`}
          testID="home-balance-info"
          onPress={() => setInfo(true)}>
          <Text variant="labelLarge" style={{ color: feature.onSurface, opacity: 0.8 }} testID={`home-balance-label-${balance.kind}`}>
            {label}
          </Text>
          <Icon source="information-outline" size={16} color={withAlpha(feature.onSurface, 0.8)} />
        </PressableScale>
        <IconButton
          icon={hidden ? 'eye-off-outline' : 'eye-outline'}
          size={20}
          iconColor={feature.onSurface}
          style={styles.noMargin}
          hitSlop={TOUCH_SLOP}
          accessibilityLabel={t(hidden ? 'home.amounts.show' : 'home.amounts.hide')}
          accessibilityState={{ selected: hidden }}
          testID="home-toggle-amounts"
          onPress={onToggleHidden}
        />
      </View>
      <FadeSwap swapKey={value}>
        <HeroAmount value={value} spoken={`${label}, ${hidden ? t('home.amounts.hidden') : value}`} color={feature.onSurface} />
      </FadeSwap>
      {balance.kind === 'net' ? (
        <Button
          compact
          mode="outlined"
          icon="wallet-plus-outline"
          textColor={feature.onSurface}
          style={[styles.setBalance, { borderColor: withAlpha(feature.onSurface, 0.35) }]}
          contentStyle={styles.setBalanceContent}
          labelStyle={styles.setBalanceLabel}
          testID="home-opening-balance"
          onPress={onOpenSettings}>
          {t('home.net.action')}
        </Button>
      ) : null}

      <View style={styles.switch}>
        <HeroRangeSwitch value={range} onChange={onRangeChange} colors={feature} />
      </View>
      <View style={styles.tiles} testID="home-period-card">
        {tiles.map((tile) => (
          <View
            key={tile.key}
            style={[styles.tile, { backgroundColor: withAlpha(feature.tile, feature.tileOpacity) }]}
            accessible
            accessibilityLabel={`${tile.spoken}, ${hidden ? t('home.amounts.hidden') : tile.value}`}>
            <View style={styles.tileHead}>
              <View style={ICON_NUDGE[tile.key]}>
                <Icon source={tile.icon} size={14} color={tile.color} />
              </View>
              <Text variant="labelSmall" numberOfLines={1} style={[styles.flex, { color: feature.onSurface, opacity: 0.75 }]}>
                {tile.label}
              </Text>
            </View>
            <FadeSwap swapKey={`${range}-${tile.value}`}>
              <MoneyText
                variant="titleSmall"
                value={tile.value}
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[styles.tileValue, { color: tile.color }, tile.zero ? styles.muted : null]}
                testID={`home-period-${tile.key}`}
              />
            </FadeSwap>
          </View>
        ))}
      </View>
      {totals.incomeMinor > 0 ? (
        <View style={styles.share} testID="home-hero-share">
          <View style={styles.flex}>
            <AnimatedBar percent={share} color={feature.expense} track={withAlpha(feature.onSurface, 0.15)} />
          </View>
          <Text variant="labelSmall" style={[styles.tabular, { color: feature.onSurface, opacity: 0.8 }]}>
            {t('home.hero.spentShare', { percent: formatCount(share, language) })}
          </Text>
        </View>
      ) : null}
      <BottomSheet visible={info} onDismiss={() => setInfo(false)} accessibilityLabel={t('common.close')} testID="home-balance-sheet">
        <View style={styles.sheet}>
          <Text variant="titleLarge" accessibilityRole="header">
            {label}
          </Text>
          <Text variant="bodyMedium" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
            {balance.kind === 'balance' ? t('home.balance.since', { date: formatDate(balance.since, language) }) : t('home.net.body')}
          </Text>
          <Button mode="contained-tonal" icon={balance.kind === 'balance' ? 'pencil-outline' : 'wallet-plus-outline'} testID="home-balance-sheet-action" onPress={openSettings}>
            {t(balance.kind === 'balance' ? 'home.balance.edit' : 'home.net.action')}
          </Button>
        </View>
      </BottomSheet>
    </View>
  );
}

/**
 * The card's one big figure (UX-01a): sign and "৳" small, muted and raised to the top of the digits,
 * the whole amount bold, the paisa smaller and muted, so the taka figure reads first. The screen
 * reader hears one string.
 */
function HeroAmount({ value, spoken, color }: { value: string; spoken: string; color: string }) {
  const parts = splitAmount(value);
  const amount = parts.value.trim();
  const dot = amount.lastIndexOf('.');
  const whole = dot < 0 ? amount : amount.slice(0, dot);
  const fraction = dot < 0 ? '' : amount.slice(dot);
  const muted = withAlpha(color, 0.72);
  return (
    <View style={styles.amount} accessible accessibilityLabel={spoken} testID="home-balance-value">
      {parts.sign + parts.symbol === '' ? null : <Text style={[styles.amountUnit, { color: muted }]}>{parts.sign + parts.symbol}</Text>}
      <Text variant="displaySmall" numberOfLines={1} adjustsFontSizeToFit style={[styles.big, styles.tabular, styles.amountWhole, { color }]}>
        {whole}
        {fraction === '' ? null : <Text style={[styles.amountFraction, { color: muted }]}>{fraction}</Text>}
      </Text>
    </View>
  );
}

/** Three thumb-sized tiles, an icon and one word each (UX-01a). Voice waits in the Capture sheet until it ships. */
export function QuickActions() {
  const { t } = useTranslation();
  const colors = useAppColors();
  const router = useRouter();
  const openQuickAdd = useCaptureStore((state) => state.openQuickAdd);
  const actions: readonly { key: string; icon: IconName; label: TranslationKey; bg: string; fg: string; go: () => void }[] = [
    { key: 'add', icon: 'plus', label: 'home.action.add', bg: colors.primary, fg: colors.onPrimary, go: () => openQuickAdd('expense') },
    {
      key: 'scan',
      icon: 'line-scan',
      label: 'home.action.scan',
      bg: colors.pendingContainer,
      fg: colors.onPendingContainer,
      go: () => {
        useReceiptScanStore.getState().setTarget(null);
        router.push('/receipt/capture');
      },
    },
    { key: 'bills', icon: 'calendar-clock', label: 'home.action.bills', bg: colors.expenseContainer, fg: colors.onExpenseContainer, go: () => router.push('/bills') },
  ];
  return (
    <View style={styles.actions} accessibilityLabel={t('home.quickActions')} testID="home-quick-actions">
      {actions.map((action) => (
        <PressableScale
          key={action.key}
          style={[styles.action, { backgroundColor: colors.surface, borderColor: colors.outlineVariant }]}
          accessibilityRole="button"
          accessibilityLabel={t(action.label)}
          testID={`home-${action.key}`}
          onPress={action.go}>
          <View style={[styles.actionIcon, { backgroundColor: action.bg }]}>
            <Icon source={action.icon} size={22} color={action.fg} />
          </View>
          <Text variant="labelLarge" numberOfLines={1}>
            {t(action.label)}
          </Text>
        </PressableScale>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 6 },
  tabular: { fontVariant: ['tabular-nums'] },
  noMargin: { margin: 0 },
  muted: { opacity: 0.6 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4, paddingTop: 8 },
  greeting: { fontWeight: '600' },
  hero: { borderRadius: 24, padding: 18, gap: 6, overflow: 'hidden' },
  big: { fontWeight: '700' },
  amount: { flexDirection: 'row', alignItems: 'flex-start', gap: 4 },
  amountUnit: { fontSize: 20, lineHeight: 24, fontWeight: '600', marginTop: 7, fontVariant: ['tabular-nums'] },
  amountWhole: { flexShrink: 1 },
  amountFraction: { fontSize: 22, fontWeight: '600' },
  setBalance: { alignSelf: 'flex-start', borderRadius: 16, marginTop: 4 },
  setBalanceContent: { height: 32 },
  setBalanceLabel: { marginVertical: 0, fontSize: 13, letterSpacing: 0 },
  switch: { marginTop: 10 },
  tiles: { flexDirection: 'row', gap: 8, marginTop: 6 },
  tile: { flex: 1, borderRadius: 16, padding: 10, gap: 4 },
  tileHead: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tileValue: { fontWeight: '600' },
  share: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  sheet: { gap: 12, paddingBottom: 8 },
  actions: { flexDirection: 'row', gap: 8 },
  action: { borderWidth: 1, borderRadius: 18, alignItems: 'center', gap: 6, paddingVertical: 12, paddingHorizontal: 4 },
  actionIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
