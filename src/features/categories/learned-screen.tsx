import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Divider, List, Surface, Text, useTheme } from 'react-native-paper';
import { FadeOut, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { MotionView } from '@/components/motion-view';
import { StateView } from '@/components/state-view';
import { useStateToast } from '@/components/use-state-toast';
import type { Category } from '@/domain/category/category';
import { categoryLabel } from '@/features/receipt/category-label';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { ItemAlias, MerchantAlias } from '@/db/repositories/line-category-repository';
import { useLedgerService, useLineCategoryService } from '@/services/use-services';

import { CategoryBadge } from './category-badge';

const LAYOUT = LinearTransition.duration(180).reduceMotion(ReduceMotion.System);
const EXIT = FadeOut.duration(150).reduceMotion(ReduceMotion.System);

interface Loaded {
  readonly lines: readonly ItemAlias[];
  readonly shops: readonly MerchantAlias[];
  readonly categories: readonly Category[];
}

/** Settings › Learned items (D-108, D-119): what the app remembers from the user's own fixes. Forget with Undo. */
export function LearnedItemsScreen() {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const service = useLineCategoryService();
  const ledger = useLedgerService();
  const [state, setState] = useState<{ status: 'loading' } | { status: 'error' } | { status: 'ready'; loaded: Loaded }>({ status: 'loading' });
  const [forgotten, setForgotten] = useState<string | null>(null);

  const load = useCallback(() => {
    Promise.all([service.listLearned(), service.listShops(), ledger.listExpenseCategories()]).then(
      ([lines, shops, categories]) => setState({ status: 'ready', loaded: { lines, shops, categories } }),
      () => setState({ status: 'error' }),
    );
  }, [service, ledger]);
  useFocusEffect(load);

  useStateToast(
    forgotten === null
      ? null
      : {
          key: forgotten,
          message: t('learned.forgotten'),
          tone: 'neutral',
          testID: 'learned-snackbar',
          action: {
            label: t('common.undo'),
            onPress: () => {
              setForgotten(null);
              service.restore(forgotten).then(load, load);
            },
          },
        },
    () => setForgotten(null),
  );

  if (state.status === 'loading') return <StateView loading title={t('learned.title')} />;
  if (state.status === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('learned.error')}
        action={
          <Button mode="contained" onPress={load}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  const { lines, shops, categories } = state.loaded;
  const byId = new Map(categories.map((category) => [category.id, category]));

  const forget = (alias: ItemAlias) => {
    setState({ status: 'ready', loaded: { ...state.loaded, lines: lines.filter((line) => line.id !== alias.id) } });
    service.forget(alias.id).then(
      () => setForgotten(alias.id),
      () => load(),
    );
  };

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]} testID="learned-screen">
      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('learned.intro')}
        </Text>
        {lines.length === 0 && shops.length === 0 ? <StateView icon="school-outline" title={t('learned.emptyTitle')} body={t('learned.empty')} testID="learned-empty" /> : null}
        {lines.length > 0 ? (
          <>
            <Text variant="titleSmall">{t('learned.lines')}</Text>
            <Surface mode="flat" elevation={1} style={styles.card}>
              {lines.map((line, index) => {
                const category = byId.get(line.categoryId);
                return (
                  <MotionView key={line.id} layout={LAYOUT} exiting={EXIT}>
                    {index > 0 ? <Divider /> : null}
                    <List.Item
                      title={line.aliasKey}
                      description={[
                        category ? categoryLabel(category, t, category.name) : t('limits.unknown'),
                        t('learned.count', { n: formatCount(line.useCount, language) }),
                      ].join(' · ')}
                      left={() => (category ? <CategoryBadge icon={category.icon} color={category.color} size={32} /> : null)}
                      right={() => (
                        <Button compact testID={`learned-forget-${line.id}`} onPress={() => forget(line)}>
                          {t('learned.forget')}
                        </Button>
                      )}
                      testID={`learned-line-${line.id}`}
                      style={styles.item}
                    />
                  </MotionView>
                );
              })}
            </Surface>
          </>
        ) : null}
        {shops.length > 0 ? (
          <>
            <Text variant="titleSmall">{t('learned.shops')}</Text>
            <Surface mode="flat" elevation={1} style={styles.card}>
              {shops.map((shop, index) => (
                <View key={shop.id}>
                  {index > 0 ? <Divider /> : null}
                  <List.Item title={shop.merchant} description={t(`learned.shop.${shop.kind}`)} left={(props) => <List.Icon {...props} icon="storefront-outline" />} />
                </View>
              ))}
            </Surface>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, gap: 12 },
  card: { borderRadius: 12, overflow: 'hidden' },
  item: { paddingLeft: 12 },
});
