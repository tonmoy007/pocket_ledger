import { scaleStep } from '@/domain/money/currency';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, HelperText, Icon, IconButton, Text, TextInput, useTheme } from 'react-native-paper';
import { FadeIn, LinearTransition, ReduceMotion } from 'react-native-reanimated';
import { z } from 'zod';

import { ActionButton } from '@/components/action-button';
import { MotionView } from '@/components/motion-view';
import { StateView } from '@/components/state-view';
import { POT_NAME_MAX, sameAsLast, setPotAmount, type Allocation, type Pot, type PotKind } from '@/domain/habit/pots';
import { formatAmount, formatAmountForInput, parseAmountToMinor } from '@/domain/money/money';
import { shortDate } from '@/features/bills/bill-text';
import { AnimatedBar } from '@/features/dashboard/motion';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { HabitError, type SplitStart } from '@/services/habit-service';
import { useHabitService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';

const LAYOUT = LinearTransition.duration(200).reduceMotion(ReduceMotion.System);
/** One tap on − or + moves a pot by ৳500. */
const STEP_MINOR = 50_000;
const paramsSchema = z.object({ incomeId: z.string().min(1).max(64) });

export const POT_ICON: Record<PotKind, string> = {
  bills: 'file-document-outline',
  family: 'home-heart',
  giving: 'hand-heart-outline',
  occasion: 'party-popper',
  personal: 'account-outline',
  custom: 'shape-outline',
};

const STARTER_NAME: Partial<Record<PotKind, TranslationKey>> = {
  bills: 'plan.pot.starter.bills',
  family: 'plan.pot.starter.family',
  personal: 'plan.pot.starter.personal',
};

type State = { status: 'loading' } | { status: 'error' } | { status: 'not_found' } | { status: 'ready'; start: SplitStart };

/**
 * Beton Din 60 (SRS §23.5.3): one screen, pre-filled. The user adjusts and confirms, or taps
 * "Same as last time". The total always equals the income; the rest goes to the personal pot.
 * Pots are labels: the copy never says money was moved or saved.
 */
export function SplitScreen() {
  const { t, language, moneyFormat } = useTranslation();
  const step = scaleStep(STEP_MINOR, moneyFormat.currency);
  const theme = useTheme();
  const router = useRouter();
  const service = useHabitService();
  const raw = useLocalSearchParams();
  const params = paramsSchema.safeParse({ incomeId: raw.incomeId });
  const incomeId = params.success ? params.data.incomeId : null;
  const openingBalance = useSettingsStore((state) => state.openingBalance);
  const handSetIncomeDate = useSettingsStore((state) => state.nextIncomeDate);
  const [state, setState] = useState<State>({ status: 'loading' });
  const [pots, setPots] = useState<Pot[]>([]);
  const [allocations, setAllocations] = useState<Allocation[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const money = (minor: number) => formatAmount(minor, moneyFormat);

  const load = useCallback(() => {
    if (incomeId === null) return;
    service.splitStart(incomeId, { handSetIncomeDate, openingBalance }).then(
      (start) => {
        setPots(start.pots.map((pot) => (start.starter ? { ...pot, name: t(STARTER_NAME[pot.kind] ?? 'plan.pot.starter.personal') } : pot)));
        setAllocations([...(start.existing ?? start.prefill)]);
        setState({ status: 'ready', start });
      },
      (cause) => setState(cause instanceof HabitError && cause.code === 'NOT_FOUND' ? { status: 'not_found' } : { status: 'error' }),
    );
  }, [service, incomeId, handSetIncomeDate, openingBalance, t]);

  useEffect(load, [load]);

  const shown: State = incomeId === null ? { status: 'not_found' } : state;
  if (shown.status === 'loading') return <StateView loading title={t('split.title')} />;
  if (shown.status !== 'ready') {
    return (
      <StateView
        tone={shown.status === 'error' ? 'error' : 'default'}
        icon="alert-circle-outline"
        title={t(shown.status === 'error' ? 'split.loadError' : 'split.notFound')}
        action={
          <Button mode="contained" onPress={() => router.back()}>
            {t('common.close')}
          </Button>
        }
      />
    );
  }

  const { start } = shown;
  const income = start.income.amountMinor;
  const amountOf = (potId: string) => allocations.find((allocation) => allocation.potId === potId)?.amountMinor ?? 0;
  const personal = pots.find((pot) => pot.kind === 'personal');
  const total = allocations.reduce((sum, allocation) => sum + allocation.amountMinor, 0);

  const change = (potId: string, amountMinor: number) => {
    const next = setPotAmount(allocations, pots, potId, Math.max(0, amountMinor));
    if (next !== null) {
      setAllocations(next);
      void Haptics.selectionAsync().catch(() => undefined);
    }
  };

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await service.saveSplit({
        incomeTransactionId: start.income.id,
        incomeAmountMinor: income,
        newPots: start.starter ? pots.map((pot) => ({ id: pot.id, name: pot.name.trim() || t('plan.pot.unnamed'), kind: pot.kind })) : [],
        allocations,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      router.back();
    } catch (cause) {
      setError(t(cause instanceof HabitError && cause.code === 'INCOME_CHANGED' ? 'split.incomeChanged' : 'split.saveFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={{ backgroundColor: theme.colors.background }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID="split-screen">
        <View style={styles.header}>
          <Text variant="labelLarge" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('split.arrived', { date: shortDate(start.income.date, language, start.income.date) })}
          </Text>
          <Text variant="displaySmall" style={styles.big} testID="split-income">
            {money(income)}
          </Text>
          <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
            {start.nextIncomeDate !== null ? t('split.intro', { date: shortDate(start.nextIncomeDate, language, start.income.date) }) : t('split.introNoDate')}
          </Text>
        </View>

        {start.last !== null ? (
          <Button
            mode="contained-tonal"
            icon="history"
            style={styles.start}
            testID="split-same"
            onPress={() => {
              if (start.last !== null) setAllocations(sameAsLast(income, pots, start.last));
            }}>
            {t('split.same')}
          </Button>
        ) : null}

        {pots.map((pot, index) => {
          const amount = amountOf(pot.id);
          const share = income > 0 ? Number((BigInt(amount) * 100n) / BigInt(income)) : 0;
          const isPersonal = pot.kind === 'personal';
          return (
            <MotionView key={pot.id} layout={LAYOUT} entering={FadeIn.delay(index * 40).reduceMotion(ReduceMotion.System)}>
              <Card mode="contained" testID={`split-pot-${index}`}>
                <Card.Content style={styles.card}>
                  <View style={styles.row}>
                    <Icon source={POT_ICON[pot.kind]} size={22} color={theme.colors.primary} />
                    {start.starter ? (
                      <TextInput
                        mode="flat"
                        dense
                        style={[styles.flex, styles.nameInput]}
                        value={pot.name}
                        maxLength={POT_NAME_MAX}
                        accessibilityLabel={t('split.potName')}
                        testID={`split-pot-name-${index}`}
                        onChangeText={(name) => setPots((current) => current.map((item) => (item.id === pot.id ? { ...item, name } : item)))}
                      />
                    ) : (
                      <Text variant="titleMedium" style={styles.flex}>
                        {pot.name}
                      </Text>
                    )}
                    {isPersonal ? (
                      <Text variant="titleMedium" style={styles.amount} testID={`split-pot-amount-${index}`}>
                        {money(amount)}
                      </Text>
                    ) : editing === pot.id ? null : (
                      <Text variant="titleMedium" style={styles.amount} testID={`split-pot-amount-${index}`} onPress={() => setEditing(pot.id)}>
                        {money(amount)}
                      </Text>
                    )}
                  </View>
                  <AnimatedBar percent={share} color={theme.colors.primary} track={theme.colors.surfaceVariant} />
                  {isPersonal ? (
                    <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                      {t('split.personalHelp')}
                    </Text>
                  ) : editing === pot.id ? (
                    <AmountEditor
                      initial={amount}
                      max={amount + amountOf(personal?.id ?? '')}
                      onDone={(value) => {
                        setEditing(null);
                        if (value !== null) change(pot.id, value);
                      }}
                    />
                  ) : (
                    <View style={styles.row}>
                      {pot.kind === 'bills' ? (
                        <Text variant="bodySmall" style={[styles.flex, { color: theme.colors.onSurfaceVariant }]}>
                          {t('split.billsHelp', { amount: money(start.billsDueMinor) })}
                        </Text>
                      ) : (
                        <View style={styles.flex} />
                      )}
                      <IconButton
                        hitSlop={8}
                        icon="minus"
                        mode="contained-tonal"
                        size={18}
                        disabled={amount === 0}
                        accessibilityLabel={t('split.less', { name: pot.name })}
                        testID={`split-pot-less-${index}`}
                        onPress={() => change(pot.id, amount - step)}
                      />
                      <IconButton
                        hitSlop={8}
                        icon="plus"
                        mode="contained-tonal"
                        size={18}
                        disabled={amountOf(personal?.id ?? '') === 0}
                        accessibilityLabel={t('split.more', { name: pot.name })}
                        testID={`split-pot-more-${index}`}
                        onPress={() => change(pot.id, amount + Math.min(step, amountOf(personal?.id ?? '')))}
                      />
                    </View>
                  )}
                </Card.Content>
              </Card>
            </MotionView>
          );
        })}

        <View style={styles.row}>
          <Icon source={total === income ? 'check-circle-outline' : 'alert-circle-outline'} size={18} color={theme.colors.onSurfaceVariant} />
          <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }} testID="split-total">
            {t('split.total', { amount: money(total), income: money(income) })}
          </Text>
        </View>
        {error !== null ? <HelperText type="error">{error}</HelperText> : null}
        <ActionButton
          kind="leave"
          icon="check"
          label={t('split.confirm')}
          busyLabel={t('action.saving')}
          failedLabel={t('action.saveFailed')}
          reason={error ?? undefined}
          status={busy ? 'busy' : error !== null ? 'failed' : 'idle'}
          disabled={total !== income}
          contentStyle={styles.saveContent}
          testID="split-confirm"
          onPress={() => void confirm()}
        />
        <Button
          testID="split-later"
          onPress={() => {
            service.dismissCard(`split:${start.income.id}`).finally(() => router.back());
          }}>
          {t('common.notNow')}
        </Button>
        <Text variant="bodySmall" style={[styles.center, { color: theme.colors.onSurfaceVariant }]}>
          {t('split.labelsNote')}
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function AmountEditor({ initial, max, onDone }: { initial: number; max: number; onDone: (value: number | null) => void }) {
  const { t, moneyFormat } = useTranslation();
  const [text, setText] = useState(formatAmountForInput(initial));
  const parsed = text.trim() === '' ? 0 : parseAmountToMinor(text);
  const valid = parsed !== null && parsed >= 0 && parsed <= max;
  return (
    <View style={styles.row}>
      <TextInput
        mode="outlined"
        dense
        style={styles.flex}
        value={text}
        autoFocus
        keyboardType="decimal-pad"
        left={<TextInput.Affix text={moneyFormat.symbol} />}
        error={!valid}
        testID="split-amount-input"
        onChangeText={setText}
        onSubmitEditing={() => onDone(valid ? parsed : null)}
      />
      <Button mode="contained-tonal" disabled={!valid} testID="split-amount-done" onPress={() => onDone(valid ? parsed : null)}>
        {t('common.done')}
      </Button>
      {!valid ? <HelperText type="error">{t('split.tooMuch', { amount: formatAmount(max, moneyFormat) })}</HelperText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 12,
    paddingBottom: 40,
  },
  header: {
    gap: 4,
    marginBottom: 4,
  },
  big: {
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  card: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  flex: {
    flex: 1,
  },
  nameInput: {
    backgroundColor: 'transparent',
  },
  amount: {
    fontVariant: ['tabular-nums'],
  },
  start: {
    alignSelf: 'flex-start',
  },
  saveContent: {
    paddingVertical: 6,
  },
  center: {
    textAlign: 'center',
  },
});
