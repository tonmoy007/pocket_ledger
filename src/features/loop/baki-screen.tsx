import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, FAB, Icon, Text, TouchableRipple, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { StateView } from '@/components/state-view';
import type { PartyBalance } from '@/domain/habit/baki';
import { formatAmount } from '@/domain/money/money';
import { Reveal } from '@/features/dashboard/motion';
import { useTranslation } from '@/localization/i18n';
import { useLoopService } from '@/services/use-services';

import { ageText } from './baki-text';
import { useLoaded } from './use-loaded';

/**
 * Baki Khata (SRS §23.5.7): who owes whom, including the tab at the shop. Money lent or borrowed
 * is never income or spending; it is listed here and moves money on hand only.
 */
export function BakiScreen() {
  const { t, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const loop = useLoopService();
  const load = useCallback(() => loop.baki(), [loop]);
  const { state, reload } = useLoaded(load);
  const money = (minor: number) => formatAmount(minor, moneyFormat);

  if (state.status === 'loading') return <StateView loading title={t('baki.title')} />;
  if (state.status === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('baki.loadError')}
        action={
          <Button mode="contained" onPress={reload}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  const { balances, totals } = state.value;
  const open = balances.filter((balance) => balance.owesMe.openMinor + balance.iOwe.openMinor > 0);
  const settled = balances.filter((balance) => balance.owesMe.openMinor + balance.iOwe.openMinor === 0);

  return (
    <View style={[styles.fill, { backgroundColor: theme.colors.background }]}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 96 }]} testID="baki-screen">
        <Reveal index={0}>
          <View style={styles.totals}>
            {[
              { key: 'owed', icon: 'arrow-bottom-left', label: t('baki.total.owedToMe'), value: totals.owedToMeMinor, color: theme.colors.primaryContainer, fg: theme.colors.onPrimaryContainer },
              { key: 'owe', icon: 'arrow-top-right', label: t('baki.total.iOwe'), value: totals.iOweMinor, color: theme.colors.secondaryContainer, fg: theme.colors.onSecondaryContainer },
              { key: 'shop', icon: 'storefront-outline', label: t('baki.total.shop'), value: totals.shopCreditMinor, color: theme.colors.surfaceVariant, fg: theme.colors.onSurfaceVariant },
            ].map((item) => (
              <View key={item.key} style={[styles.total, { backgroundColor: item.color }]} accessible accessibilityLabel={`${item.label}, ${money(item.value)}`} testID={`baki-total-${item.key}`}>
                <Icon source={item.icon} size={18} color={item.fg} />
                <Text variant="labelMedium" style={{ color: item.fg }} numberOfLines={2}>
                  {item.label}
                </Text>
                <Text variant="titleMedium" style={[styles.amount, { color: item.fg }]}>
                  {money(item.value)}
                </Text>
              </View>
            ))}
          </View>
        </Reveal>
        <Reveal index={1}>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('baki.note')}
          </Text>
        </Reveal>

        {balances.length === 0 ? (
          <Reveal index={2}>
            <Card mode="contained" testID="baki-empty">
              <Card.Content style={styles.empty}>
                <Icon source="account-cash-outline" size={40} color={theme.colors.primary} />
                <Text variant="titleMedium">{t('baki.empty.title')}</Text>
                <Text variant="bodyMedium" style={[styles.center, { color: theme.colors.onSurfaceVariant }]}>
                  {t('baki.empty.body')}
                </Text>
              </Card.Content>
            </Card>
          </Reveal>
        ) : null}

        {open.length > 0 ? (
          <Reveal index={2} style={styles.section}>
            <Text variant="titleMedium" accessibilityRole="header">
              {t('baki.open')}
            </Text>
            {open.map((balance) => (
              <PartyRow key={balance.party.id} balance={balance} money={money} onPress={() => router.push({ pathname: '/baki/[id]', params: { id: balance.party.id } })} />
            ))}
          </Reveal>
        ) : null}
        {settled.length > 0 ? (
          <Reveal index={3} style={styles.section}>
            <Text variant="titleMedium" accessibilityRole="header">
              {t('baki.settled')}
            </Text>
            {settled.map((balance) => (
              <PartyRow key={balance.party.id} balance={balance} money={money} onPress={() => router.push({ pathname: '/baki/[id]', params: { id: balance.party.id } })} />
            ))}
          </Reveal>
        ) : null}
      </ScrollView>
      <FAB icon="plus" label={t('baki.add')} style={[styles.fab, { bottom: insets.bottom + 16 }]} testID="baki-add" onPress={() => router.push('/baki/new')} />
    </View>
  );
}

function PartyRow({ balance, money, onPress }: { balance: PartyBalance; money: (minor: number) => string; onPress: () => void }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const lines: string[] = [];
  if (balance.owesMe.openMinor > 0) lines.push(t('baki.row.owesMe', { amount: money(balance.owesMe.openMinor), age: ageText(balance.owesMe.ageDays, t, language) }));
  if (balance.iOwe.openMinor > 0) {
    lines.push(t(balance.party.kind === 'shop' ? 'baki.row.shop' : 'baki.row.iOwe', { amount: money(balance.iOwe.openMinor), age: ageText(balance.iOwe.ageDays, t, language) }));
  }
  if (lines.length === 0) lines.push(t('baki.row.settled'));
  return (
    <TouchableRipple borderless style={[styles.row, { backgroundColor: theme.colors.elevation.level1 }]} accessibilityRole="button" testID={`baki-party-${balance.party.id}`} onPress={onPress}>
      <View style={styles.rowInner}>
        <View style={[styles.avatar, { backgroundColor: balance.party.kind === 'shop' ? theme.colors.surfaceVariant : theme.colors.primaryContainer }]}>
          <Icon source={balance.party.kind === 'shop' ? 'storefront-outline' : 'account-outline'} size={20} color={theme.colors.onSurface} />
        </View>
        <View style={styles.flex}>
          <Text variant="titleSmall" numberOfLines={1}>
            {balance.party.name}
          </Text>
          {lines.map((line) => (
            <Text key={line} variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {line}
            </Text>
          ))}
        </View>
        <Icon source="chevron-right" size={20} color={theme.colors.onSurfaceVariant} />
      </View>
    </TouchableRipple>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1 },
  content: { padding: 16, gap: 16 },
  totals: { flexDirection: 'row', gap: 8 },
  total: { flex: 1, borderRadius: 16, padding: 12, gap: 4 },
  amount: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  section: { gap: 8 },
  row: { borderRadius: 16 },
  rowInner: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 16 },
  center: { textAlign: 'center' },
  fab: { position: 'absolute', right: 16 },
});
