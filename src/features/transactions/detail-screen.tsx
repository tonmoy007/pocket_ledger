import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Divider, HelperText, Icon, Surface, Text, useTheme } from 'react-native-paper';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { StateView } from '@/components/state-view';
import { addDays, toLocalDate } from '@/domain/date/local-date';
import { formatAmount, toBengaliDigits } from '@/domain/money/money';
import type { ReceiptDetail, TransactionDetail } from '@/domain/transaction/transaction';
import { categoryLabel } from '@/features/receipt/category-label';
import { formatCount, formatDate } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { TransactionSaveError } from '@/services/transaction-service';
import { useLedgerService, useTransactionServices } from '@/services/use-services';
import { useUndoStore } from '@/stores/undo-store';
import { withAlpha } from '@/theme/color';
import { systemClock } from '@/utils/clock';

import { ReceiptPhotos } from './receipt-photos';
import { UndoSnackbar } from './undo-snackbar';

export const SOURCE_ICON = { manual: 'pencil-outline', voice: 'microphone-outline', receipt: 'receipt-text-outline', recurring: 'calendar-check-outline', reconcile: 'wallet-outline' } as const;

type DetailState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'missing' }
  | { readonly status: 'ready'; readonly transaction: TransactionDetail };

/** Short, calm entrance; each block follows the one above it. */
const enter = (index: number) => FadeInDown.duration(240).delay(40 * index);

/** One transaction, with edit and delete in reach of the thumb (SRS §6.3). */
export function TransactionDetailScreen() {
  const { t, language } = useTranslation();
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

  // Reload whenever the screen comes back into view: the edit screen may have changed it.
  useFocusEffect(load);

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
        <UndoSnackbar onUndone={load} />
      </View>
    );
  }

  const transaction = state.transaction;
  const expense = transaction.type === 'expense';
  const accent = expense ? theme.colors.error : theme.colors.primary;
  const money = (minor: number) => formatAmount(minor, language, { alwaysShowFraction: true });
  const category = categoryLabel(
    { id: transaction.categoryId, name: transaction.categoryName, isDefault: transaction.categoryIsDefault },
    t,
    t('transactions.uncategorized'),
  );
  const title = transaction.merchant ?? transaction.description ?? category;
  const amount = `${expense ? '−' : '+'}${money(transaction.amountMinor)}`;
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
    <View style={[styles.flex, { backgroundColor: theme.colors.background }]} testID="detail-screen">
      <ScrollView contentContainerStyle={styles.content}>
        <Animated.View entering={enter(0)}>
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
        </Animated.View>

        <Animated.View entering={enter(1)}>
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
        </Animated.View>

        {transaction.receipt ? (
          <Animated.View entering={enter(2)}>
            <ReceiptCard receipt={transaction.receipt} money={money} />
          </Animated.View>
        ) : null}
      </ScrollView>

      <Surface elevation={2} style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        {deleteError ? (
          <Animated.View entering={FadeIn.duration(160)}>
            <HelperText type="error" testID="detail-delete-error">
              {t(deleteError)}
            </HelperText>
          </Animated.View>
        ) : null}
        <View style={styles.actions}>
          <Button
            mode="outlined"
            icon="delete-outline"
            textColor={theme.colors.error}
            style={[styles.action, { borderColor: theme.colors.error }]}
            contentStyle={styles.actionContent}
            loading={deleting}
            disabled={deleting}
            testID="detail-delete"
            onPress={() => void remove()}>
            {t('detail.delete')}
          </Button>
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
      <UndoSnackbar onUndone={load} bottomOffset={88 + insets.bottom} />
    </View>
  );
}

function formatQuantity(quantity: number, language: 'en' | 'bn'): string {
  // Display only: quantity is never multiplied into money (SRS §5.4).
  const text = String(Number(quantity.toFixed(3)));
  return language === 'bn' ? toBengaliDigits(text) : text;
}

function ReceiptCard({ receipt, money }: { receipt: ReceiptDetail; money: (minor: number) => string }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const figures: { key: string; label: TranslationKey; value: number | null }[] = [
    { key: 'subtotal', label: 'detail.receipt.subtotal', value: receipt.subtotalMinor },
    { key: 'tax', label: 'detail.receipt.tax', value: receipt.taxMinor },
    { key: 'discount', label: 'detail.receipt.discount', value: receipt.discountMinor === null ? null : -receipt.discountMinor },
    { key: 'rounding', label: 'detail.receipt.rounding', value: receipt.roundingMinor },
  ];
  const signed = (minor: number) => (minor < 0 ? `−${money(-minor)}` : money(minor));

  return (
    <Surface elevation={0} style={[styles.card, styles.receipt, { backgroundColor: theme.colors.elevation.level1 }]} testID="detail-receipt">
      <View style={styles.receiptHeader}>
        <Icon source="receipt-text-outline" size={20} color={theme.colors.onSurfaceVariant} />
        <Text variant="titleSmall" style={styles.flex} accessibilityRole="header">
          {t('detail.receipt.title')}
        </Text>
        {receipt.items.length > 0 ? (
          <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('transactions.items', { n: formatCount(receipt.items.length, language) })}
          </Text>
        ) : null}
      </View>
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('edit.lockedByReceipt')}
      </Text>

      <ReceiptPhotos photos={receipt.photos} partCount={receipt.partCount} />

      {receipt.items.length === 0 ? (
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('detail.receipt.noItems')}
        </Text>
      ) : (
        <View style={styles.lines}>
          {receipt.items.map((item, index) => (
            <View key={`${index}-${item.name}`} style={styles.line} accessible>
              <View style={styles.flex}>
                <Text variant="bodyMedium">{item.name}</Text>
                {item.quantity !== null && item.unitPriceMinor !== null ? (
                  <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                    {`${formatQuantity(item.quantity, language)} × ${money(item.unitPriceMinor)}`}
                  </Text>
                ) : null}
              </View>
              <Text variant="bodyMedium" style={styles.tabular}>
                {signed(item.totalMinor)}
              </Text>
            </View>
          ))}
        </View>
      )}

      <Divider />
      {figures
        .filter((figure): figure is { key: string; label: TranslationKey; value: number } => figure.value !== null && figure.value !== 0)
        .map((figure) => (
          <View key={figure.key} style={styles.line}>
            <Text variant="bodyMedium" style={[styles.flex, { color: theme.colors.onSurfaceVariant }]}>
              {t(figure.label)}
            </Text>
            <Text variant="bodyMedium" style={styles.tabular}>
              {signed(figure.value)}
            </Text>
          </View>
        ))}
      {receipt.totalMinor !== null ? (
        <View style={styles.line}>
          <Text variant="titleSmall" style={styles.flex}>
            {t('detail.receipt.total')}
          </Text>
          <Text variant="titleSmall" style={styles.tabular} testID="detail-receipt-total">
            {money(receipt.totalMinor)}
          </Text>
        </View>
      ) : null}
    </Surface>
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
