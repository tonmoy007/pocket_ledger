import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, HelperText, Icon, Portal, Text, TouchableRipple, useTheme } from 'react-native-paper';

import { MoneyText } from '@/components/money-text';
import { shortDate } from '@/features/bills/bill-text';
import { useTranslation } from '@/localization/i18n';
import type { WalletOverview } from '@/services/wallet-service';
import { useWalletService } from '@/services/use-services';

import { WalletDialog, type WalletDraft } from './wallet-dialog';
import { WALLET_ICON } from './wallet-icon';

/**
 * "Wallets" on the Plan tab (D-262): what is in each one now, from the last Pocket Check and what
 * was recorded since. Before the first count it says how balances start. Like the bills above it, it
 * never stops Plan: if it cannot be read, it is left out.
 */
export function PlanWallets({ money }: { money: (minor: number) => string }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const service = useWalletService();
  const [overview, setOverview] = useState<WalletOverview | null>(null);
  const [adding, setAdding] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef(0);

  const load = useCallback(() => {
    const token = ++request.current;
    service.overview().then(
      (value) => {
        if (token === request.current) setOverview(value);
      },
      () => {
        if (token === request.current) setOverview(null);
      },
    );
  }, [service]);
  useFocusEffect(load);

  if (overview === null) return null;
  const { wallets, countedOn, elsewhereMinor } = overview;
  const uncounted = countedOn !== null && wallets.some((line) => line.balance.kind === 'not_counted');
  const add = (draft: WalletDraft) => {
    setAdding(false);
    setFailed(false);
    service.addWallet(draft).then(load, () => setFailed(true));
  };
  const quiet = { color: theme.colors.onSurfaceVariant };

  return (
    <View style={styles.section} testID="plan-wallets">
      <View style={styles.row}>
        <Text variant="titleMedium" accessibilityRole="header" style={styles.flex}>
          {t('wallet.title')}
        </Text>
        <Button compact icon="plus" testID="plan-wallet-add" onPress={() => setAdding(true)}>
          {t('wallet.add')}
        </Button>
      </View>
      <Card mode="outlined" style={{ borderColor: theme.colors.outlineVariant }}>
        {wallets.length === 0 ? (
          <Card.Content>
            <Text variant="bodyMedium" style={quiet}>
              {t('wallet.empty')}
            </Text>
          </Card.Content>
        ) : (
          <View style={styles.list}>
            {wallets.map(({ place, balance }, index) => {
              const value = balance.kind === 'counted' ? money(balance.balanceMinor) : t('wallet.notCounted');
              return (
                <TouchableRipple
                  key={place.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${place.name}, ${value}`}
                  testID={`plan-wallet-${index}`}
                  onPress={() => router.push({ pathname: '/plan/wallet/[id]', params: { id: place.id } })}>
                  <View style={[styles.row, styles.item]}>
                    <Icon source={WALLET_ICON[place.kind]} size={22} color={theme.colors.primary} />
                    <Text variant="bodyLarge" numberOfLines={1} style={styles.flex}>
                      {place.name}
                    </Text>
                    {balance.kind === 'counted' ? (
                      <MoneyText variant="titleMedium" value={value} />
                    ) : (
                      <Text variant="bodySmall" style={quiet}>
                        {value}
                      </Text>
                    )}
                  </View>
                </TouchableRipple>
              );
            })}
            {elsewhereMinor !== null && elsewhereMinor !== 0 ? (
              <View style={[styles.row, styles.item]} accessible testID="plan-wallet-elsewhere">
                <Icon source="help-circle-outline" size={22} color={theme.colors.onSurfaceVariant} />
                <View style={styles.flex}>
                  <Text variant="bodyMedium" style={quiet}>
                    {t('wallet.elsewhere')}
                  </Text>
                  <Text variant="bodySmall" style={quiet}>
                    {t('wallet.elsewhere.help')}
                  </Text>
                </View>
                <MoneyText variant="bodyMedium" value={money(elsewhereMinor)} style={quiet} />
              </View>
            ) : null}
          </View>
        )}
      </Card>
      {wallets.length > 0 ? (
        <Text variant="bodySmall" style={quiet} testID="plan-wallets-since">
          {countedOn === null ? t('wallet.beforeCount') : t(uncounted ? 'wallet.sinceUncounted' : 'wallet.since', { date: shortDate(countedOn, language, overview.today) })}
        </Text>
      ) : null}
      {failed ? <HelperText type="error">{t('wallet.saveFailed')}</HelperText> : null}
      {wallets.length > 1 ? (
        <Button mode="contained-tonal" icon="swap-horizontal" style={styles.start} testID="plan-wallet-move" onPress={() => router.push('/plan/transfer')}>
          {t('wallet.move')}
        </Button>
      ) : null}
      <Portal>{adding ? <WalletDialog wallet={null} onDismiss={() => setAdding(false)} onSave={add} /> : null}</Portal>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
  list: { paddingVertical: 4 },
  item: { minHeight: 56, paddingHorizontal: 16, paddingVertical: 8 },
  start: { alignSelf: 'flex-start' },
});
