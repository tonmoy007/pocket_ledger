import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';

import { StateView } from '@/components/state-view';
import { parseWorking } from '@/domain/insights/working';
import { formatAmount } from '@/domain/money/money';
import { formatCount, formatDateRange } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { WORKING_LIST_LIMIT, type WorkingResult } from '@/services/insight-service';
import { useInsightService } from '@/services/use-services';
import { TransactionRow } from '@/features/transactions/transactions-screen';

type LoadState = { readonly status: 'loading' } | { readonly status: 'error' } | { readonly status: 'ready'; readonly result: WorkingResult };

/**
 * The working behind an insight, idea or answer (SRS §9.2, §23.2): the entries it read, how many and
 * their total. The parameter is checked with Zod again here; an invalid one shows a message.
 */
export function WorkingScreen() {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const insights = useInsightService();
  const params = useLocalSearchParams<{ w?: string }>();
  const working = parseWorking(typeof params.w === 'string' ? params.w : undefined);
  const key = working === null ? null : JSON.stringify(working);
  const [state, setState] = useState<LoadState>({ status: 'loading' });

  useEffect(() => {
    if (key === null) return;
    let cancelled = false;
    const parsed = parseWorking(key);
    if (parsed === null) return;
    insights.working(parsed).then(
      (result) => {
        if (!cancelled) setState({ status: 'ready', result });
      },
      () => {
        if (!cancelled) setState({ status: 'error' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [insights, key]);

  if (working === null) return <StateView tone="error" icon="link-off" title={t('working.invalid')} testID="working-invalid" />;
  if (state.status === 'loading') return <StateView loading title={t('working.title')} />;
  if (state.status === 'error') return <StateView tone="error" icon="alert-circle-outline" title={t('working.error')} testID="working-error" />;

  const money = (minor: number) => formatAmount(minor, moneyFormat, { alwaysShowFraction: true });
  const { result } = state;
  return (
    <ScrollView contentContainerStyle={styles.content} style={{ backgroundColor: theme.colors.background }} testID="working-screen">
      <View style={styles.header}>
        <Text variant="headlineSmall" testID="working-summary">
          {t('working.summary', { count: formatCount(result.count, language), total: money(result.totalMinor) })}
        </Text>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {formatDateRange({ from: working.from, to: working.to }, language)}
        </Text>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('working.note')}
        </Text>
      </View>
      {result.items.length === 0 ? (
        <StateView icon="text-box-search-outline" title={t('working.empty')} body={t('working.empty.body')} testID="working-empty" />
      ) : (
        <View testID="working-list">
          {result.items.map((item, index) => (
            <TransactionRow
              key={item.id}
              item={item}
              first={index === 0}
              last={index === result.items.length - 1}
              flush
              money={money}
              onOpen={() => router.push({ pathname: '/transaction/[id]', params: { id: item.id } })}
            />
          ))}
        </View>
      )}
      {result.count > result.items.length ? (
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="working-more">
          {t('working.more', { n: formatCount(WORKING_LIST_LIMIT, language) })}
        </Text>
      ) : null}
      <Button onPress={() => router.back()} testID="working-back">
        {t('common.close')}
      </Button>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12 },
  header: { gap: 4 },
});
