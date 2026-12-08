import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { Button, Divider, Icon, Text, useTheme } from 'react-native-paper';

import { StateView } from '@/components/state-view';
import { formatAmount } from '@/domain/money/money';
import type { TransactionListItem } from '@/domain/transaction/transaction';
import { categoryLabel } from '@/features/receipt/category-label';
import { formatCount, formatDate } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { useLedgerService } from '@/services/use-services';

/** Until the full history (search, filters, paging) is built, show the latest entries. */
const LIST_LIMIT = 200;

const SOURCE_ICON = { manual: 'pencil-outline', voice: 'microphone-outline', receipt: 'receipt-text-outline' } as const;

type ListState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly rows: readonly TransactionListItem[] };

export function TransactionsScreen() {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const ledger = useLedgerService();
  const [state, setState] = useState<ListState>({ status: 'loading' });

  const load = useCallback(() => {
    let cancelled = false;
    ledger.listRecentTransactions(LIST_LIMIT).then(
      (rows) => {
        if (!cancelled) setState({ status: 'ready', rows });
      },
      () => {
        if (!cancelled) setState({ status: 'error' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [ledger]);

  // Reload whenever the tab is shown, so a receipt saved a moment ago is listed.
  useFocusEffect(load);

  const retry = () => {
    setState({ status: 'loading' });
    load();
  };

  if (state.status === 'loading') {
    return <StateView loading title={t('tabs.transactions')} testID="transactions-screen" />;
  }
  if (state.status === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        testID="transactions-screen"
        title={t('transactions.loadError')}
        action={
          <Button mode="contained" onPress={retry}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  if (state.rows.length === 0) {
    return (
      <StateView
        icon="format-list-bulleted"
        testID="transactions-screen"
        title={t('transactions.empty.title')}
        body={t('transactions.empty.body')}
      />
    );
  }

  return (
    <FlatList
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.list}
      data={state.rows}
      keyExtractor={(row) => row.id}
      testID="transactions-screen"
      ItemSeparatorComponent={Divider}
      ListFooterComponent={
        state.rows.length >= LIST_LIMIT ? (
          <Text variant="bodySmall" style={[styles.footer, { color: theme.colors.onSurfaceVariant }]}>
            {t('transactions.limit', { n: formatCount(LIST_LIMIT, language) })}
          </Text>
        ) : undefined
      }
      renderItem={({ item }) => {
        const category = categoryLabel(
          { id: item.categoryId, name: item.categoryName, isDefault: item.categoryIsDefault },
          t,
          t('transactions.uncategorized'),
        );
        const title = item.merchant ?? item.description ?? category;
        const amount = `${item.type === 'expense' ? '−' : '+'}${formatAmount(item.amountMinor, language, { alwaysShowFraction: true })}`;
        const details = [formatDate(item.transactionDate, language), category, t(`transactions.source.${item.source}`)];
        if (item.receiptItemCount > 0) {
          details.push(t('transactions.items', { n: formatCount(item.receiptItemCount, language) }));
        }
        return (
          <View
            style={styles.row}
            accessible
            accessibilityLabel={`${t(`transactions.type.${item.type}`)}, ${title}, ${amount}, ${details.join(', ')}`}
            testID={`transaction-${item.source}`}>
            <View style={[styles.icon, { backgroundColor: item.categoryColor ?? theme.colors.surfaceVariant }]}>
              <Icon source={item.categoryIcon ?? 'help-circle-outline'} size={20} color="#FFFFFF" />
            </View>
            <View style={styles.flex}>
              <Text variant="bodyLarge" numberOfLines={1}>
                {title}
              </Text>
              <View style={styles.details}>
                <Icon source={SOURCE_ICON[item.source]} size={14} color={theme.colors.onSurfaceVariant} />
                <Text variant="bodySmall" numberOfLines={1} style={[styles.flex, { color: theme.colors.onSurfaceVariant }]}>
                  {details.join(' · ')}
                </Text>
              </View>
            </View>
            <View style={styles.amount}>
              <Text variant="titleMedium" style={styles.tabular}>
                {amount}
              </Text>
              <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
                {t(`transactions.type.${item.type}`)}
              </Text>
            </View>
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  list: {
    paddingVertical: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: {
    flex: 1,
  },
  details: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  amount: {
    alignItems: 'flex-end',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  footer: {
    textAlign: 'center',
    padding: 16,
  },
});
