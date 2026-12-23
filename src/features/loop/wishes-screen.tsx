import { randomUUID } from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, HelperText, Icon, IconButton, Text, TextInput, useTheme } from 'react-native-paper';
import { FadeInDown, FadeOut, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { MotionView } from '@/components/motion-view';
import { StateView } from '@/components/state-view';
import { askOn, WISH_NAME_MAX, WISH_NOTE_MAX, type Wish } from '@/domain/habit/wishes';
import { formatAmount, parseAmountToMinor } from '@/domain/money/money';
import { amountInputText } from '@/domain/transaction/manual-entry';
import { shortDate } from '@/features/bills/bill-text';
import { Reveal } from '@/features/dashboard/motion';
import { useTranslation } from '@/localization/i18n';
import { useLoopService } from '@/services/use-services';

import { useLoaded } from './use-loaded';

const LAYOUT = LinearTransition.duration(200).reduceMotion(ReduceMotion.System);
const ENTER = FadeInDown.duration(240).reduceMotion(ReduceMotion.System);
const EXIT = FadeOut.duration(160).reduceMotion(ReduceMotion.System);

/**
 * 48-Ghonta List (SRS §23.5.10): park the want, not the money. A wish is never a transaction and is
 * never in any total. Two days later one card asks "Still want it?".
 */
export function WishesScreen() {
  const params = useLocalSearchParams<{ amount?: string; name?: string }>();
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const loop = useLoopService();
  const load = useCallback(() => loop.wishes(), [loop]);
  const { state, reload } = useLoaded(load);
  const [name, setName] = useState(() => (typeof params.name === 'string' ? params.name : ''));
  const [amount, setAmount] = useState(() => (typeof params.amount === 'string' ? params.amount : ''));
  const [note, setNote] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const money = (minor: number) => formatAmount(minor, moneyFormat);

  const amountMinor = parseAmountToMinor(amount);
  const valid = name.trim().length > 0 && amountMinor !== null && amountMinor > 0;

  const add = () => {
    setShowErrors(true);
    if (!valid || amountMinor === null) return;
    loop.addWish({ id: randomUUID(), name, amountMinor, note: note.length === 0 ? null : note }).then(
      () => {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        setName('');
        setAmount('');
        setNote('');
        setShowErrors(false);
        setError(null);
        reload();
      },
      () => setError(t('wish.error.save')),
    );
  };

  const answer = (wish: Wish, choice: 'not_now' | 'remove') => {
    loop.answerWish(wish.id, choice).then(reload, () => setError(t('wish.error.save')));
  };

  if (state.status === 'loading') return <StateView loading title={t('wish.title')} />;
  if (state.status === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('wish.loadError')}
        action={
          <Button mode="contained" onPress={reload}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  const { waiting, done, today } = state.value;

  return (
    <ScrollView style={{ backgroundColor: theme.colors.background }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID="wishes-screen">
      <Reveal index={0}>
        <Card mode="contained" style={{ backgroundColor: theme.colors.secondaryContainer }}>
          <Card.Content style={styles.form}>
            <View style={styles.row}>
              <Icon source="timer-sand" size={22} color={theme.colors.onSecondaryContainer} />
              <Text variant="titleMedium" style={[styles.flex, { color: theme.colors.onSecondaryContainer }]}>
                {t('wish.add.title')}
              </Text>
            </View>
            <Text variant="bodySmall" style={{ color: theme.colors.onSecondaryContainer }}>
              {t('wish.add.body')}
            </Text>
            <TextInput mode="outlined" dense label={t('wish.add.name')} value={name} maxLength={WISH_NAME_MAX} error={showErrors && name.trim().length === 0} testID="wish-name" onChangeText={setName} />
            <TextInput
              mode="outlined"
              dense
              label={t('wish.add.amount')}
              value={amount}
              keyboardType="decimal-pad"
              left={<TextInput.Affix text={moneyFormat.symbol} />}
              error={showErrors && (amountMinor === null || amountMinor <= 0)}
              testID="wish-amount"
              onChangeText={setAmount}
            />
            <TextInput mode="outlined" dense label={t('wish.add.note')} value={note} maxLength={WISH_NOTE_MAX} testID="wish-note" onChangeText={setNote} />
            {error !== null ? <HelperText type="error">{error}</HelperText> : null}
            <Button mode="contained" icon="timer-sand" testID="wish-save" onPress={add}>
              {t('wish.add.save')}
            </Button>
          </Card.Content>
        </Card>
      </Reveal>

      <Reveal index={1} style={styles.section}>
        <Text variant="titleMedium" accessibilityRole="header">
          {t('wish.waiting')}
        </Text>
        {waiting.length === 0 ? (
          <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }} testID="wish-empty">
            {t('wish.empty')}
          </Text>
        ) : null}
        {waiting.map((wish) => {
          const ready = askOn(wish) <= today;
          return (
            <MotionView key={wish.id} entering={ENTER} exiting={EXIT} layout={LAYOUT}>
              <Card mode="contained" testID={`wish-${wish.id}`}>
                <Card.Content style={styles.wish}>
                  <View style={styles.row}>
                    <View style={styles.flex}>
                      <Text variant="titleSmall">{wish.name}</Text>
                      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                        {ready ? t('wish.ready') : t('wish.askOn', { date: shortDate(askOn(wish), language, today) })}
                        {wish.note === null ? '' : ` · ${wish.note}`}
                      </Text>
                    </View>
                    <Text variant="titleMedium" style={styles.amount}>
                      {money(wish.amountMinor)}
                    </Text>
                  </View>
                  <View style={styles.actions}>
                    <IconButton hitSlop={8} icon="delete-outline" size={20} accessibilityLabel={t('wish.remove')} testID={`wish-remove-${wish.id}`} onPress={() => answer(wish, 'remove')} />
                    <Button compact testID={`wish-later-${wish.id}`} onPress={() => answer(wish, 'not_now')}>
                      {t('wish.notNow')}
                    </Button>
                    <Button
                      compact
                      mode="contained-tonal"
                      icon="cart-check"
                      testID={`wish-bought-${wish.id}`}
                      onPress={() => router.push({ pathname: '/transaction/new', params: { amount: amountInputText(wish.amountMinor), description: wish.name, wishId: wish.id } })}>
                      {t('wish.bought')}
                    </Button>
                  </View>
                </Card.Content>
              </Card>
            </MotionView>
          );
        })}
      </Reveal>

      {done.length > 0 ? (
        <Reveal index={2} style={styles.section}>
          <Text variant="titleMedium" accessibilityRole="header">
            {t('wish.decided')}
          </Text>
          {done.map((wish) => (
            <View key={wish.id} style={styles.row}>
              <Icon source={wish.state === 'bought' ? 'cart-check' : 'pause-circle-outline'} size={18} color={theme.colors.onSurfaceVariant} />
              <Text variant="bodyMedium" style={styles.flex}>
                {wish.name}
              </Text>
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                {t(wish.state === 'bought' ? 'wish.state.bought' : 'wish.state.notNow')}
              </Text>
            </View>
          ))}
        </Reveal>
      ) : null}
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('wish.never')}
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 20 },
  form: { gap: 10 },
  section: { gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  wish: { gap: 4 },
  amount: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 4 },
});
