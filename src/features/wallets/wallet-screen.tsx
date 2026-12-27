import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Icon, Portal, Surface, Text, TouchableRipple, useTheme } from 'react-native-paper';

import { MoneyText } from '@/components/money-text';
import { StateView } from '@/components/state-view';
import { formatAmount } from '@/domain/money/money';
import { signedEffect } from '@/domain/habit/money-on-hand';
import { shortDate } from '@/features/bills/bill-text';
import { categoryLabel } from '@/features/receipt/category-label';
import { openFilteredList } from '@/features/transactions/open-filtered';
import { useTranslation } from '@/localization/i18n';
import type { WalletRow, WalletView } from '@/services/wallet-service';
import { useHabitService, useWalletService } from '@/services/use-services';
import { useToastStore } from '@/stores/toast-store';
import { useAppColors } from '@/theme/theme';

import { WalletDialog } from './wallet-dialog';
import { WALLET_ICON } from './wallet-icon';

type State = { status: 'loading' } | { status: 'error' } | { status: 'missing' } | { status: 'ready'; view: WalletView };

/**
 * One wallet (D-262): its balance, how it is worked out from the last count, and its entries and
 * moves, newest first. A line separates what the last count already covers.
 */
export function WalletScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const service = useWalletService();
  const habit = useHabitService();
  const toast = useToastStore((store) => store.show);
  const [state, setState] = useState<State>({ status: 'loading' });
  const [editing, setEditing] = useState(false);
  const request = useRef(0);
  const money = (minor: number) => formatAmount(minor, moneyFormat);

  const load = useCallback(() => {
    const token = ++request.current;
    service.wallet(id).then(
      (view) => {
        if (token === request.current) setState(view === null ? { status: 'missing' } : { status: 'ready', view });
      },
      () => {
        if (token === request.current) setState({ status: 'error' });
      },
    );
  }, [service, id]);
  useFocusEffect(load);

  if (state.status === 'loading') return <StateView loading title={t('wallet.one')} />;
  if (state.status !== 'ready') {
    return (
      <StateView
        tone={state.status === 'error' ? 'error' : 'default'}
        icon={state.status === 'error' ? 'alert-circle-outline' : 'wallet-outline'}
        title={t(state.status === 'error' ? 'wallet.loadError' : 'wallet.missing')}
        action={
          <Button mode="contained" onPress={state.status === 'error' ? load : () => router.back()}>
            {t(state.status === 'error' ? 'common.retry' : 'detail.back')}
          </Button>
        }
      />
    );
  }

  const { view } = state;
  const { place, balance } = view.line;
  const removed = place.archivedAt !== null;
  const quiet = { color: theme.colors.onSurfaceVariant };
  const failed = () => toast({ message: t('wallet.saveFailed'), tone: 'error' });
  const remove = () => {
    setEditing(false);
    habit.archivePlace(place.id).then(() => {
      toast({
        message: t('wallet.removed', { name: place.name }),
        tone: 'neutral',
        action: { label: t('common.undo'), onPress: () => void service.restoreWallet(place.id).catch(failed), testID: 'wallet-remove-undo' },
      });
      router.back();
    }, failed);
  };
  const working =
    balance.kind === 'counted' && view.countedOn !== null
      ? [
          { key: 'counted', label: t('wallet.working.counted', { date: shortDate(view.countedOn, language, view.today) }), minor: balance.countedMinor },
          { key: 'in', label: t('wallet.working.in'), minor: balance.inMinor },
          { key: 'out', label: t('wallet.working.out'), minor: balance.outMinor },
          { key: 'moved-in', label: t('wallet.working.movedIn'), minor: balance.movedInMinor },
          { key: 'moved-out', label: t('wallet.working.movedOut'), minor: balance.movedOutMinor },
        ].filter((row) => row.key === 'counted' || row.minor !== 0)
      : [];
  const covered = view.rows.findIndex((row) => !row.counts);

  return (
    <ScrollView style={{ backgroundColor: theme.colors.background }} contentContainerStyle={styles.content} testID="wallet-screen">
      <Surface elevation={0} style={[styles.hero, { backgroundColor: theme.colors.elevation.level1 }]}>
        <View style={styles.row}>
          <Icon source={WALLET_ICON[place.kind]} size={24} color={theme.colors.primary} />
          <Text variant="titleMedium" accessibilityRole="header" numberOfLines={2} style={styles.flex} testID="wallet-name">
            {place.name}
          </Text>
          {removed ? null : (
            <Button compact icon="pencil-outline" testID="wallet-edit" onPress={() => setEditing(true)}>
              {t('detail.edit')}
            </Button>
          )}
        </View>
        {balance.kind === 'counted' ? (
          <MoneyText variant="displaySmall" value={money(balance.balanceMinor)} numberOfLines={1} adjustsFontSizeToFit style={styles.balance} testID="wallet-balance" />
        ) : (
          <Text variant="bodyMedium" style={quiet} testID="wallet-not-counted">
            {t(view.countedOn === null ? 'wallet.beforeCount' : 'wallet.notCounted.help')}
          </Text>
        )}
        {working.map((row) => (
          <View key={row.key} style={styles.row} testID={`wallet-working-${row.key}`}>
            <Text variant="bodyMedium" style={[styles.flex, quiet]}>
              {row.label}
            </Text>
            <Text variant="bodyMedium" style={styles.tabular}>
              {money(row.minor)}
            </Text>
          </View>
        ))}
        {removed ? null : (
          <View style={styles.actions}>
            <Button mode="contained-tonal" icon="swap-horizontal" testID="wallet-move" onPress={() => router.push({ pathname: '/plan/transfer', params: { from: place.id } })}>
              {t('wallet.move')}
            </Button>
            <Button mode="outlined" icon="calculator-variant-outline" testID="wallet-count" onPress={() => router.push('/pocket-check')}>
              {t('pocket.card.action')}
            </Button>
          </View>
        )}
      </Surface>

      <View style={styles.row}>
        <Text variant="titleMedium" accessibilityRole="header" style={styles.flex}>
          {t('wallet.history')}
        </Text>
        {view.rows.some((row) => row.kind === 'record' && row.record.record === 'entry') ? (
          <Button compact testID="wallet-entries" onPress={() => openFilteredList(router, { moneyPlaceId: place.id })}>
            {t('wallet.entries')}
          </Button>
        ) : null}
      </View>
      {view.rows.length === 0 ? (
        <Text variant="bodyMedium" style={quiet} testID="wallet-history-empty">
          {t('wallet.history.empty')}
        </Text>
      ) : (
        <Card mode="contained">
          <View style={styles.list}>
            {view.rows.map((row, index) => (
              <View key={row.kind === 'transfer' ? row.transfer.id : row.record.id}>
                {index === covered && view.countedOn !== null ? (
                  <Text variant="labelMedium" style={[styles.divider, quiet, { borderColor: theme.colors.outlineVariant }]} testID="wallet-covered">
                    {t('wallet.history.covered', { date: shortDate(view.countedOn, language, view.today) })}
                  </Text>
                ) : null}
                <HistoryRow row={row} view={view} money={money} />
              </View>
            ))}
          </View>
        </Card>
      )}

      <Portal>
        {editing ? (
          <WalletDialog
            wallet={place}
            canRemove
            onDismiss={() => setEditing(false)}
            onSave={(draft) => {
              setEditing(false);
              habit.renamePlace(place.id, draft.name).then(load, failed);
            }}
            onRemove={remove}
          />
        ) : null}
      </Portal>
    </ScrollView>
  );
}

function HistoryRow({ row, view, money }: { row: WalletRow; view: WalletView; money: (minor: number) => string }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const colors = useAppColors();
  const router = useRouter();
  let icon: string;
  let title: string;
  let detail: string;
  let minor: number;
  let tone: string;
  let date: string;
  let open: () => void;
  if (row.kind === 'transfer') {
    const other = row.other?.name ?? t('wallet.one');
    icon = 'swap-horizontal';
    title = t(row.incoming ? 'wallet.movedFrom' : 'wallet.movedTo', { wallet: other });
    detail = row.transfer.note ?? '';
    minor = row.incoming ? row.transfer.amountMinor : -row.transfer.amountMinor;
    // The user's own money: neither the income nor the expense colour.
    tone = theme.colors.onSurface;
    date = row.transfer.date;
    open = () => router.push({ pathname: '/plan/transfer', params: { id: row.transfer.id } });
  } else {
    const { record } = row;
    const category = categoryLabel({ id: record.categoryId, name: record.categoryName, isDefault: record.categoryIsDefault }, t, t('transactions.uncategorized'));
    const debt = record.kind === 'income' || record.kind === 'expense' ? null : record.kind;
    minor = signedEffect(record);
    icon = debt === null ? (record.categoryIcon ?? 'help-circle-outline') : 'account-outline';
    title = record.merchant ?? record.description ?? category;
    detail = debt === null ? category : debt === 'shop_credit' ? t('entry.shopCredit') : t(`baki.kind.${debt}`);
    tone = debt !== null ? theme.colors.onSurface : minor < 0 ? colors.expense : colors.income;
    date = record.date;
    open = () =>
      record.partyId === null
        ? router.push({ pathname: '/transaction/[id]', params: { id: record.id } })
        : router.push({ pathname: '/baki/[id]', params: { id: record.partyId } });
  }
  const when = shortDate(date, language, view.today);
  // Only an entry's own name leaves the direction open; "Moved to" and "I lent" say it.
  const worded = row.kind === 'transfer' || tone === theme.colors.onSurface;
  const amount = money(worded ? Math.abs(minor) : minor);
  const id = row.kind === 'transfer' ? 'wallet-row-transfer' : `wallet-row-${row.record.record}`;
  return (
    <TouchableRipple accessibilityRole="button" accessibilityLabel={[title, detail, when, amount].filter((part) => part.length > 0).join(', ')} testID={id} onPress={open}>
      <View style={[styles.row, styles.item]}>
        <Icon source={icon} size={22} color={theme.colors.onSurfaceVariant} />
        <View style={styles.flex}>
          <Text variant="bodyLarge" numberOfLines={1}>
            {title}
          </Text>
          <Text variant="bodySmall" numberOfLines={1} style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
            {detail.length > 0 && detail !== title ? `${when} · ${detail}` : when}
          </Text>
        </View>
        <MoneyText variant="bodyLarge" value={amount} style={{ color: tone }} />
      </View>
    </TouchableRipple>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  hero: { borderRadius: 20, padding: 16, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
  balance: { fontWeight: '700' },
  tabular: { fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  list: { paddingVertical: 4 },
  item: { minHeight: 56, paddingHorizontal: 16, paddingVertical: 8 },
  divider: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 4 },
});
