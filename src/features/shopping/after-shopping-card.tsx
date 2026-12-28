import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { Button, Card, Text, TextInput, useTheme } from 'react-native-paper';

import { SelectChip } from '@/components/select-chip';
import { toLocalDate } from '@/domain/date/local-date';
import { formatAmount } from '@/domain/money/money';
import { itemDisplayName } from '@/domain/shopping/item-list';
import { RATINGS, SHOP_NOTE_MAX, type Rating } from '@/domain/shopping/shops';
import { shortDate } from '@/features/bills/bill-text';
import { useLoaded } from '@/features/loop/use-loaded';
import { useTranslation } from '@/localization/i18n';
import type { ShopQuestion } from '@/services/shop-service';
import { useShopService } from '@/services/use-services';
import { useReloadOnShoppingChange, useShoppingStore } from '@/stores/shopping-store';
import { useToastStore } from '@/stores/toast-store';
import { systemClock } from '@/utils/clock';

/**
 * "How were these?" about the latest shopping (D-311): at most three items, each once per shop. A
 * card that waits, not a dialog, so it never stands between the user and Undo. Shows nothing when
 * there is nothing to ask or it cannot be read.
 */
export function AfterShoppingCard({ style, version = 0 }: { style?: ViewStyle; /** Goes up when entries change, such as Undo of a saved receipt. */ version?: number }) {
  const service = useShopService();
  const load = useCallback(() => service.question(), [service]);
  const { state, reload } = useLoaded(load);
  useReloadOnShoppingChange(reload);
  useEffect(reload, [reload, version]);
  if (state.status !== 'ready' || state.value === null) return null;
  const question = state.value;
  return <QuestionCard key={`${question.shop.key} ${question.shop.lastOn}`} question={question} style={style} />;
}

function QuestionCard({ question, style }: { question: ShopQuestion; style: ViewStyle | undefined }) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const service = useShopService();
  const changed = useShoppingStore((state) => state.changed);
  const [ratings, setRatings] = useState<Readonly<Record<string, Rating | undefined>>>({});
  const [reasons, setReasons] = useState<Readonly<Record<string, string>>>({});
  const [busy, setBusy] = useState(false);
  const { shop, items } = question;
  const muted = { color: theme.colors.onSurfaceVariant };
  const failed = () => useToastStore.getState().show({ message: t('shopping.error.save'), tone: 'error' });

  const send = (skip: boolean) => {
    if (busy) return;
    setBusy(true);
    const answers = new Map<string, unknown>();
    for (const { item } of skip ? [] : items) {
      const rating = ratings[item.id];
      if (rating !== undefined) answers.set(item.id, { rating, note: rating === 'avoid' ? (reasons[item.id] ?? '') : '' });
    }
    service
      .answer(question, answers)
      .then(() => {
        changed();
        if (skip) return;
        useToastStore.getState().show({
          message: t('shopping.ask.saved', { shop: shop.name }),
          tone: 'neutral',
          testID: 'shopping-toast',
          action: { label: t('common.undo'), testID: 'shopping-undo', onPress: () => void service.undoAnswer(question).then(changed, failed) },
        });
      }, failed)
      .finally(() => setBusy(false));
  };

  return (
    <Card mode="outlined" style={style} testID="shopping-ask">
      <Card.Content style={styles.content}>
        <View>
          <Text variant="titleMedium" accessibilityRole="header">
            {t('shopping.ask.title')}
          </Text>
          <Text variant="bodySmall" style={[styles.tabular, muted]}>
            {t('shopping.ask.shop', { shop: shop.name, date: shortDate(shop.lastOn, language, toLocalDate(systemClock())) })}
          </Text>
        </View>
        {items.map(({ item, unit, priceMinor }, index) => {
          const name = itemDisplayName(item, language);
          return (
            <View key={item.id} style={styles.item}>
              <View style={styles.name}>
                <Text variant="bodyLarge" style={styles.flex}>
                  {name}
                </Text>
                {priceMinor !== null && unit !== null ? (
                  <Text variant="bodySmall" style={[styles.tabular, muted]}>
                    {`${formatAmount(priceMinor, moneyFormat)} ${t(`shopping.report.per.${unit}`)}`}
                  </Text>
                ) : null}
              </View>
              <View style={styles.chips}>
                {RATINGS.map((rating) => {
                  const selected = ratings[item.id] === rating;
                  return (
                    <SelectChip
                      key={rating}
                      mode="outlined"
                      selected={selected}
                      accessibilityLabel={`${name}, ${t(`shopping.note.${rating}`)}`}
                      testID={`shopping-ask-${index}-${rating}`}
                      onPress={() => setRatings({ ...ratings, [item.id]: selected ? undefined : rating })}>
                      {t(`shopping.note.${rating}`)}
                    </SelectChip>
                  );
                })}
              </View>
              {ratings[item.id] === 'avoid' ? (
                <TextInput
                  mode="outlined"
                  dense
                  label={t('shopping.ask.why', { item: name })}
                  value={reasons[item.id] ?? ''}
                  maxLength={SHOP_NOTE_MAX}
                  testID={`shopping-ask-why-${index}`}
                  onChangeText={(text) => setReasons({ ...reasons, [item.id]: text })}
                />
              ) : null}
            </View>
          );
        })}
        <View style={styles.actions}>
          <Button disabled={busy} testID="shopping-ask-skip" onPress={() => send(true)}>
            {t('shopping.ask.skip')}
          </Button>
          <Button mode="contained" disabled={busy || !items.some(({ item }) => ratings[item.id] !== undefined)} testID="shopping-ask-save" onPress={() => send(false)}>
            {t('common.save')}
          </Button>
        </View>
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { gap: 16 },
  item: { gap: 6 },
  name: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  tabular: { fontVariant: ['tabular-nums'] },
});
