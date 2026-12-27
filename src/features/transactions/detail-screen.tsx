import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Divider, HelperText, Icon, Surface, Text, useTheme } from 'react-native-paper';
import { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/action-button';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { MotionView } from '@/components/motion-view';
import { StateView } from '@/components/state-view';
import { addDays, toLocalDate } from '@/domain/date/local-date';
import { formatAmount } from '@/domain/money/money';
import { addAgainParams, canCopyEntry, repeatParams } from '@/domain/transaction/entry-copy';
import type { TransactionDetail } from '@/domain/transaction/transaction';
import { categoryLabel } from '@/features/receipt/category-label';
import { formatDate } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { TransactionSaveError } from '@/services/transaction-service';
import { useLedgerService, useTransactionServices } from '@/services/use-services';
import { useReceiptScanStore } from '@/stores/receipt-scan-store';
import { useUndoStore } from '@/stores/undo-store';
import { withAlpha } from '@/theme/color';
import { systemClock } from '@/utils/clock';

import { canHaveWallet } from '@/domain/habit/wallets';
import { WALLET_ICON } from '@/features/wallets/wallet-icon';
import { ItemsSection } from './items-section';
import { ReceiptsSection } from './receipts-section';
import { useUndone } from './undo-snackbar';

export const SOURCE_ICON = { manual: 'file-edit-outline', voice: 'microphone-outline', receipt: 'receipt-text-outline', recurring: 'calendar-check-outline', reconcile: 'wallet-outline', paste: 'clipboard-text-outline' } as const;

type DetailState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'missing' }
  | { readonly status: 'ready'; readonly transaction: TransactionDetail };

/** Short, calm entrance; each block follows the one above it. */
const enter = (index: number) => FadeInDown.duration(240).delay(40 * index);

/** One transaction, with edit and delete in reach of the thumb (SRS §6.3). */
export function TransactionDetailScreen() {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const ledger = useLedgerService();
  const { transactions } = useTransactionServices();
  const offerUndo = useUndoStore((state) => state.offer);
  const { id } = useLocalSearchParams<{ id: string }>();
  const [state, setState] = useState<DetailState>({ status: 'loading' });
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<TranslationKey | null>(null);
  const request = useRef(0);

  const load = useCallback(() => {
    const token = ++request.current;
    ledger.getTransaction(id).then(
      (transaction) => {
        if (token !== request.current) return;
        setState(transaction === null ? { status: 'missing' } : { status: 'ready', transaction });
      },
      () => {
        if (token === request.current) setState({ status: 'error' });
      },
    );
  }, [ledger, id]);
  useUndone(load);

  // Reload whenever the screen comes back into view: the edit screen may have changed it, or a
  // receipt was just attached from the scanner (its Undo is offered here, D-97).
  useFocusEffect(
    useCallback(() => {
      const attached = useReceiptScanStore.getState().consumeAttached();
      if (attached) offerUndo({ undoId: attached.undoGroupId, kind: 'receipts', receiptAction: 'attached', type: 'expense', transactionId: attached.transactionId });
      load();
    }, [load, offerUndo]),
  );

  if (state.status === 'loading') return <StateView loading title={t('detail.title')} />;
  if (state.status === 'error' || state.status === 'missing') {
    const missing = state.status === 'missing';
    return (
      <View style={[styles.flex, { backgroundColor: theme.colors.background }]} testID="detail-screen">
        <StateView
          tone={missing ? 'default' : 'error'}
          icon={missing ? 'file-hidden' : 'alert-circle-outline'}
          title={t(missing ? 'detail.notFound.title' : 'detail.loadError')}
          body={missing ? t('detail.notFound.body') : undefined}
          testID={missing ? 'detail-missing' : 'detail-error'}
          action={
            missing ? (
              <Button mode="contained" onPress={() => router.back()}>
                {t('detail.back')}
              </Button>
            ) : (
              <Button mode="contained" onPress={load}>
                {t('common.retry')}
              </Button>
            )
          }
        />
      </View>
    );
  }

  const transaction = state.transaction;
  const expense = transaction.type === 'expense';
  const accent = expense ? theme.colors.error : theme.colors.primary;
  const money = (minor: number) => formatAmount(minor, moneyFormat, { alwaysShowFraction: true });
  const category = categoryLabel(
    { id: transaction.categoryId, name: transaction.categoryName, isDefault: transaction.categoryIsDefault },
    t,
    t('transactions.uncategorized'),
  );
  const title = transaction.merchant ?? transaction.description ?? category;
  const amount = money(transaction.amountMinor);
  const today = toLocalDate(systemClock());
  const dateText =
    transaction.transactionDate === today
      ? `${t('transactions.day.today')} · ${formatDate(transaction.transactionDate, language)}`
      : transaction.transactionDate === addDays(today, -1)
        ? `${t('transactions.day.yesterday')} · ${formatDate(transaction.transactionDate, language)}`
        : formatDate(transaction.transactionDate, language);
  const tint = transaction.categoryColor ?? theme.colors.outline;

  const rows: { key: string; icon: string; label: string; value: string }[] = [
    { key: 'category', icon: transaction.categoryIcon ?? 'shape-outline', label: t('detail.category'), value: category },
    { key: 'date', icon: 'calendar', label: t('detail.date'), value: dateText },
  ];
  if (transaction.merchant !== null) {
    rows.push({
      key: 'merchant',
      icon: expense ? 'storefront-outline' : 'account-arrow-left-outline',
      label: t(expense ? 'detail.paidTo' : 'detail.receivedFrom'),
      value: transaction.merchant,
    });
  }
  // An older entry says "Not set" too: that is why it is in no wallet's balance.
  if (transaction.onShopCredit || canHaveWallet(transaction)) {
    rows.push({
      key: 'wallet',
      icon: transaction.moneyPlace === null ? 'wallet-outline' : WALLET_ICON[transaction.moneyPlace.kind],
      label: t(expense ? 'wallet.paidFrom' : 'wallet.receivedIn'),
      value: transaction.onShopCredit ? t('wallet.onShopCredit') : (transaction.moneyPlace?.name ?? t('wallet.notSet')),
    });
  }
  if (transaction.description !== null) {
    rows.push({ key: 'description', icon: 'text', label: t('detail.description'), value: transaction.description });
  }
  if (transaction.notes !== null) {
    rows.push({ key: 'notes', icon: 'note-text-outline', label: t('detail.notes'), value: transaction.notes });
  }
  rows.push({
    key: 'source',
    icon: SOURCE_ICON[transaction.source],
    label: t('detail.source'),
    value: t(`transactions.source.${transaction.source}`),
  });

  const remove = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      const { undoId } = await transactions.delete(transaction.id, transaction.updatedAt);
      // Saved first; only now is the undo offered and the screen left.
      offerUndo({ undoId, kind: 'deleted', type: transaction.type, transactionId: transaction.id });
      router.back();
    } catch (error) {
      setDeleting(false);
      if (error instanceof TransactionSaveError && (error.code === 'NOT_FOUND' || error.code === 'CHANGED_ELSEWHERE')) {
        setDeleteError(`entry.error.${error.code}`);
        load();
      } else {
        setDeleteError('detail.deleteError');
      }
    }
  };

  return (
    <KeyboardScreen footerInset={insets.bottom} style={[styles.flex, { backgroundColor: theme.colors.background }]} testID="detail-screen">
      <ScrollView contentContainerStyle={styles.content}>
        <MotionView entering={enter(0)}>
          <Surface
            elevation={0}
            style={[styles.hero, { backgroundColor: theme.colors.elevation.level1 }]}
            accessible
            accessibilityLabel={`${t(`transactions.type.${transaction.type}`)}, ${title}, ${amount}, ${dateText}`}>
            <View style={[styles.heroIcon, { backgroundColor: withAlpha(tint, 0.15) }]}>
              <Icon source={transaction.categoryIcon ?? 'help-circle-outline'} size={30} color={tint} />
            </View>
            <Text variant="titleMedium" numberOfLines={2} style={styles.center} testID="detail-title">
              {title}
            </Text>
            <Text
              variant="displaySmall"
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.4}
              style={[styles.heroAmount, { color: accent }]}
              testID="detail-amount">
              {amount}
            </Text>
            <View style={[styles.typeBadge, { backgroundColor: accent }]}>
              <Icon
                source={expense ? 'arrow-top-right' : 'arrow-bottom-left'}
                size={14}
                color={expense ? theme.colors.onError : theme.colors.onPrimary}
              />
              <Text variant="labelMedium" style={{ color: expense ? theme.colors.onError : theme.colors.onPrimary }}>
                {t(`transactions.type.${transaction.type}`)}
              </Text>
            </View>
          </Surface>
        </MotionView>

        <MotionView entering={enter(1)}>
          <Surface elevation={0} style={[styles.card, { backgroundColor: theme.colors.elevation.level1 }]}>
            {rows.map((row, index) => (
              <View key={row.key}>
                {index > 0 ? <Divider style={styles.rowDivider} /> : null}
                <View style={styles.infoRow} accessible accessibilityLabel={`${row.label}, ${row.value}`} testID={`detail-${row.key}`}>
                  <Icon source={row.icon} size={20} color={theme.colors.onSurfaceVariant} />
                  <View style={styles.flex}>
                    <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                      {row.label}
                    </Text>
                    <Text variant="bodyLarge">{row.value}</Text>
                  </View>
                </View>
              </View>
            ))}
          </Surface>
        </MotionView>

        {canCopyEntry(transaction) ? (
          <MotionView entering={enter(2)} style={styles.copy}>
            <Button
              mode="outlined"
              icon="plus-box-multiple-outline"
              style={styles.action}
              testID="detail-again"
              onPress={() => router.push({ pathname: '/transaction/new', params: addAgainParams(transaction) })}>
              {t('entry.menu.again')}
            </Button>
            <Button
              mode="outlined"
              icon="calendar-sync-outline"
              style={styles.action}
              testID="detail-repeat"
              onPress={() => router.push({ pathname: '/bills/edit', params: repeatParams(transaction, category, today) })}>
              {t('entry.menu.repeat')}
            </Button>
          </MotionView>
        ) : null}

        <ItemsSection transaction={transaction} money={money} onChanged={load} />

        <ReceiptsSection transaction={transaction} title={title} money={money} onChanged={load} />
      </ScrollView>

      <Surface elevation={2} style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        {deleteError ? (
          <MotionView entering={FadeIn.duration(160)}>
            <HelperText type="error" testID="detail-delete-error">
              {t(deleteError)}
            </HelperText>
          </MotionView>
        ) : null}
        <View style={styles.actions}>
          <ActionButton
            kind="remove"
            mode="outlined"
            icon="delete-outline"
            style={styles.action}
            contentStyle={styles.actionContent}
            label={t('detail.delete')}
            busyLabel={t('action.deleting')}
            reason={deleteError ? t(deleteError) : undefined}
            status={deleting ? 'busy' : deleteError ? 'failed' : 'idle'}
            danger
            testID="detail-delete"
            onPress={() => void remove()}
          />
          <Button
            mode="contained"
            icon="pencil"
            style={styles.action}
            contentStyle={styles.actionContent}
            disabled={deleting}
            testID="detail-edit"
            onPress={() => router.push({ pathname: '/transaction/[id]/edit', params: { id: transaction.id } })}>
            {t('detail.edit')}
          </Button>
        </View>
      </Surface>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  center: {
    textAlign: 'center',
  },
  content: {
    padding: 16,
    gap: 12,
  },
  hero: {
    alignItems: 'center',
    gap: 8,
    borderRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 20,
  },
  heroIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroAmount: {
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  copy: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  typeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  card: {
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 12,
    minHeight: 56,
  },
  rowDivider: {
    marginLeft: 36,
  },
  receipt: {
    paddingVertical: 16,
    gap: 10,
  },
  receiptHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  lines: {
    gap: 8,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
  },
  action: {
    flex: 1,
  },
  actionContent: {
    minHeight: 52,
  },
});
