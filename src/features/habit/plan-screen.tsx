import { randomUUID } from 'expo-crypto';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Dialog, HelperText, Icon, Portal, Text, TextInput, TouchableRipple, useTheme } from 'react-native-paper';
import { FadeOut, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { FormDialog, FormDialogScroll } from '@/components/form-dialog';
import { SelectChip } from '@/components/select-chip';
import { MotionView } from '@/components/motion-view';
import { StateView } from '@/components/state-view';
import { POT_KINDS, POT_NAME_MAX, type PotKind } from '@/domain/habit/pots';
import { formatAmount, formatAmountForInput, parseAmountToMinor } from '@/domain/money/money';
import { positiveAmount } from '@/domain/recurring/bill';
import type { Frequency } from '@/domain/recurring/schedule';
import { perLabel, shortDate } from '@/features/bills/bill-text';
import { PlanBills } from '@/features/bills/plan-bills';
import { AnimatedBar, Reveal } from '@/features/dashboard/motion';
import { categoryLabel } from '@/features/receipt/category-label';
import { formatCount, formatWeekdayShort } from '@/localization/format';
import { PlanHub, ZakatHelper } from '@/features/loop/plan-hub';
import { PlanWallets } from '@/features/wallets/plan-wallets';
import { useWalletChoice } from '@/features/wallets/use-wallet-choice';
import { WalletPicker } from '@/features/wallets/wallet-picker';
import { useTranslation } from '@/localization/i18n';
import type { PlanOverview, PotOverview } from '@/services/habit-service';
import { useHabitService, useRecurringService, useSettingsService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';

import { POT_ICON } from './split-screen';

type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; plan: PlanOverview };
const LAYOUT = LinearTransition.duration(200).reduceMotion(ReduceMotion.System);
const EXIT = FadeOut.duration(160).reduceMotion(ReduceMotion.System);
/** Bills asked about at once in "Still using these?"; the rest wait behind "Show more" (D-281). */
const SUBSCRIPTION_ROWS = 3;
/** Saturday first, as the week is usually counted in Bangladesh; values are the setting's 0 = Sunday numbers. */
const WEEKDAYS = [6, 0, 1, 2, 3, 4, 5] as const;

/**
 * The Plan hub (SRS §23.6, P8.2): labelled groups on one screen — savings goals (pots with
 * planned against actual), wallets with their balances (D-262), salary allocation (the split and the Pocket Check day), bills, shopping plan
 * (the 48-hour list) and commitments (Baki Khata, money lent, the "Still using it?" check of
 * subscriptions, the family pot suggestion) — then the quieter planning tools.
 */
export function PlanScreen() {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const service = useHabitService();
  const recurring = useRecurringService();
  const settings = useSettingsService();
  const openingBalance = useSettingsStore((state) => state.openingBalance);
  const handSetIncomeDate = useSettingsStore((state) => state.nextIncomeDate);
  const pocketCheckDay = useSettingsStore((state) => state.pocketCheckDay);
  const subscriptionsCheckedOn = useSettingsStore((state) => state.subscriptionsCheckedOn);
  const [state, setState] = useState<State>({ status: 'loading' });
  const [editing, setEditing] = useState<PotOverview | 'new' | null>(null);
  const [repay, setRepay] = useState<PlanOverview['lent'][number] | null>(null);
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const [allSubscriptions, setAllSubscriptions] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const money = (minor: number) => formatAmount(minor, moneyFormat);

  const load = useCallback(() => {
    const token = ++request.current;
    service.plan({ handSetIncomeDate, openingBalance, subscriptionsCheckedOn }).then(
      (plan) => {
        if (token === request.current) setState({ status: 'ready', plan });
      },
      () => {
        if (token === request.current) setState({ status: 'error' });
      },
    );
  }, [service, handSetIncomeDate, openingBalance, subscriptionsCheckedOn]);
  useFocusEffect(load);

  if (state.status === 'loading') return <StateView loading title={t('plan.title')} />;
  if (state.status === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('plan.loadError')}
        action={
          <Button mode="contained" onPress={load}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  const { plan } = state;
  const outline = { borderColor: theme.colors.outlineVariant };
  const date = (value: string) => shortDate(value, language, plan.today);
  const pendingSubscriptions = plan.subscriptions.filter((item) => !answered.has(item.billId));
  // The next ones move up as these are answered.
  const shownSubscriptions = allSubscriptions ? pendingSubscriptions : pendingSubscriptions.slice(0, SUBSCRIPTION_ROWS);

  const answer = (billId: string, stillUsing: boolean) => {
    const next = new Set(answered).add(billId);
    const done = () => {
      setAnswered(next);
      if (plan.subscriptions.every((item) => next.has(item.billId))) settings.markSubscriptionsChecked().catch(() => undefined);
    };
    if (stillUsing) done();
    else recurring.endBill(billId).then(done, () => setError(t('plan.saveFailed')));
  };

  return (
    <View style={styles.fill}>
      <ScrollView style={{ backgroundColor: theme.colors.background }} contentContainerStyle={styles.content} testID="plan-screen">
        <Reveal index={0}>
          <TouchableRipple
            borderless
            style={[styles.todayLink, { backgroundColor: theme.colors.secondaryContainer }]}
            accessibilityRole="button"
            testID="plan-today"
            onPress={() => router.push('/today')}>
            <View style={styles.row}>
              <Icon source="weather-sunset-up" size={20} color={theme.colors.onSecondaryContainer} />
              <Text variant="titleSmall" style={[styles.flex, { color: theme.colors.onSecondaryContainer }]}>
                {t('plan.todayLink')}
              </Text>
              <Icon source="chevron-right" size={20} color={theme.colors.onSecondaryContainer} />
            </View>
          </TouchableRipple>
        </Reveal>

        <Reveal index={1} style={styles.section}>
          <View style={styles.row}>
            <Text variant="titleMedium" accessibilityRole="header" style={styles.flex}>
              {t('plan.group.savings')}
            </Text>
            <Button compact icon="plus" testID="plan-pot-add" onPress={() => setEditing('new')}>
              {t('plan.pots.add')}
            </Button>
          </View>
          {plan.pots.length === 0 ? (
            <Card mode="outlined" style={outline}>
              <Card.Content>
                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                  {t('plan.pots.empty')}
                </Text>
              </Card.Content>
            </Card>
          ) : (
            plan.pots.map((item, index) => (
              <MotionView key={item.pot.id} layout={LAYOUT} exiting={EXIT}>
                <PotCard item={item} money={money} index={index} onPress={() => setEditing(item)} />
              </MotionView>
            ))
          )}
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('split.labelsNote')}
          </Text>
          {plan.pots.some((item) => item.pot.kind === 'giving') ? <ZakatHelper /> : null}
        </Reveal>

        <Reveal index={2}>
          <PlanWallets money={money} />
        </Reveal>

        <Reveal index={2} style={styles.section}>
          <Text variant="titleMedium" accessibilityRole="header">
            {t('plan.group.salary')}
          </Text>
          {plan.split !== null ? (
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('plan.pots.from', { amount: money(plan.split.incomeMinor), date: date(plan.split.incomeDate) })}
            </Text>
          ) : null}
          {plan.split?.stale === true ? (
            <Button
              mode="contained-tonal"
              icon="chart-donut"
              style={styles.start}
              testID="plan-split-again"
              onPress={() => router.push({ pathname: '/plan/split', params: { incomeId: plan.split?.incomeId ?? '' } })}>
              {t('plan.pots.splitAgain')}
            </Button>
          ) : null}
          <Card mode="outlined" style={outline}>
            <Card.Content style={styles.card}>
              <Text variant="titleSmall">{t('pocket.title')}</Text>
              <Text variant="bodyMedium">
                {plan.lastCheck === null ? t('plan.pocket.never') : t('plan.pocket.last', { date: date(plan.lastCheck.asOfDate), amount: money(plan.lastCheck.totalMinor) })}
              </Text>
              <Text variant="labelLarge">{t('plan.pocket.day')}</Text>
              <View style={styles.days}>
                {WEEKDAYS.map((day) => (
                  <SelectChip
                    key={day}
                    compact
                    selected={pocketCheckDay === day}
                    showSelectedCheck={false}
                    style={styles.day}
                    textStyle={styles.dayText}
                    testID={`plan-pocket-day-${day}`}
                    onPress={() => settings.setPocketCheckDay(day).catch(() => undefined)}>
                    {formatWeekdayShort(day, language)}
                  </SelectChip>
                ))}
              </View>
              <Button mode="contained" icon="calculator-variant-outline" style={styles.start} testID="plan-pocket-now" onPress={() => router.push('/pocket-check')}>
                {t('pocket.card.action')}
              </Button>
            </Card.Content>
          </Card>
        </Reveal>

        <Reveal index={3}>
          <PlanBills money={money} />
        </Reveal>

        <Reveal index={3} style={styles.section}>
          <Text variant="titleMedium" accessibilityRole="header">
            {t('plan.group.shopping')}
          </Text>
          <PlanHub only={['shopping', 'items', 'wishes']} />
        </Reveal>

        <Reveal index={4} style={styles.section}>
          <Text variant="titleMedium" accessibilityRole="header">
            {t('plan.group.commitments')}
          </Text>
          <PlanHub only={['baki']} />
          {plan.lent.length > 0 ? (
            <Card mode="outlined" style={outline}>
              <Card.Content style={styles.card}>
                <Text variant="titleSmall">{t('plan.lent.title')}</Text>
                {plan.lent.map((row) => (
                  <View key={row.partyId} style={styles.row}>
                    <Icon source="account-arrow-right-outline" size={20} color={theme.colors.onSurfaceVariant} />
                    <Text variant="bodyMedium" style={styles.flex}>
                      {row.name}
                    </Text>
                    <Text variant="bodyMedium" style={styles.amount}>
                      {money(row.outstandingMinor)}
                    </Text>
                    <Button compact testID={`plan-lent-back-${row.partyId}`} onPress={() => setRepay(row)}>
                      {t('plan.lent.back')}
                    </Button>
                  </View>
                ))}
              </Card.Content>
            </Card>
          ) : null}
          {plan.subscriptionsCheckDue && pendingSubscriptions.length > 0 ? (
            <Card mode="outlined" style={outline} testID="plan-subs">
              <Card.Content style={styles.card}>
                <View>
                  <Text variant="titleSmall">{t('plan.subs.title')}</Text>
                  <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                    {t('plan.subs.note')}
                  </Text>
                </View>
                <View>
                  {shownSubscriptions.map((item, index) => {
                    const amounts =
                      item.frequency === 'yearly'
                        ? `${money(item.yearlyMinor)} ${t('bills.per.yearly')}`
                        : t('plan.subs.amounts', {
                            amount: money(item.usualMinor),
                            per: perLabel(item.frequency as Frequency, null, t, language),
                            yearly: money(item.yearlyMinor),
                          });
                    const question = `${item.name}. ${t('plan.subs.question')}`;
                    return (
                      <MotionView
                        key={item.billId}
                        layout={LAYOUT}
                        exiting={EXIT}
                        style={[styles.sub, index > 0 ? { borderTopColor: theme.colors.outlineVariant, borderTopWidth: StyleSheet.hairlineWidth } : null]}>
                        <View style={styles.flex}>
                          <Text variant="bodyMedium" numberOfLines={1}>
                            {item.name}
                          </Text>
                          <Text variant="bodySmall" style={[styles.amount, { color: theme.colors.onSurfaceVariant }]}>
                            {amounts}
                          </Text>
                        </View>
                        <Button compact accessibilityLabel={`${question} ${t('common.no')}`} testID={`plan-subs-no-${item.billId}`} onPress={() => answer(item.billId, false)}>
                          {t('common.no')}
                        </Button>
                        <Button compact mode="contained-tonal" accessibilityLabel={`${question} ${t('common.yes')}`} testID={`plan-subs-yes-${item.billId}`} onPress={() => answer(item.billId, true)}>
                          {t('common.yes')}
                        </Button>
                      </MotionView>
                    );
                  })}
                </View>
                {pendingSubscriptions.length > shownSubscriptions.length ? (
                  <Button compact icon="chevron-down" style={styles.start} testID="plan-subs-more" onPress={() => setAllSubscriptions(true)}>
                    {t('plan.subs.more', { n: formatCount(pendingSubscriptions.length - shownSubscriptions.length, language) })}
                  </Button>
                ) : null}
              </Card.Content>
            </Card>
          ) : null}
          {plan.pots.some((item) => item.pot.kind === 'family') ? null : (
            <Card mode="outlined" style={outline} testID="plan-family-suggest">
              <Card.Content style={styles.card}>
                <View style={styles.row}>
                  <Icon source="home-heart" size={22} color={theme.colors.primary} />
                  <Text variant="bodyMedium" style={styles.flex}>
                    {t('family.suggest')}
                  </Text>
                </View>
                <Button compact mode="contained-tonal" style={styles.start} testID="plan-family-add" onPress={() => setEditing('new')}>
                  {t('family.suggest.add')}
                </Button>
              </Card.Content>
            </Card>
          )}
        </Reveal>

        <Reveal index={5} style={styles.section}>
          <Text variant="titleMedium" accessibilityRole="header">
            {t('hub.title')}
          </Text>
          <PlanHub only={['occasions', 'rule', 'story', 'how']} />
        </Reveal>
        {error !== null ? <HelperText type="error">{error}</HelperText> : null}
      </ScrollView>

      <Portal>
        {editing !== null ? (
          <PotDialog
            item={editing === 'new' ? null : editing}
            plan={plan}
            onDismiss={() => setEditing(null)}
            onChanged={() => {
              setEditing(null);
              load();
            }}
            onError={() => setError(t('plan.saveFailed'))}
          />
        ) : null}
        {repay !== null ? (
          <RepayDialog
            row={repay}
            onDismiss={() => setRepay(null)}
            onSave={(amountMinor, moneyPlaceId) => {
              const target = repay;
              setRepay(null);
              service.recordRepaid(target.partyId, amountMinor, randomUUID(), moneyPlaceId).then(load, () => setError(t('plan.saveFailed')));
            }}
          />
        ) : null}
      </Portal>
    </View>
  );
}

function PotCard({ item, money, index, onPress }: { item: PotOverview; money: (minor: number) => string; index: number; onPress: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const outline = { borderColor: theme.colors.outlineVariant };
  const planned = item.plannedMinor;
  const percent = planned > 0 ? Number((BigInt(Math.min(item.actualMinor, planned)) * 100n) / BigInt(planned)) : 0;
  return (
    <Card mode="outlined" style={outline} onPress={onPress} testID={`plan-pot-${index}`}>
      <Card.Content style={styles.card}>
        <View style={styles.row}>
          <Icon source={POT_ICON[item.pot.kind]} size={22} color={theme.colors.primary} />
          <Text variant="titleMedium" style={styles.flex}>
            {item.pot.name}
          </Text>
          <Icon source="pencil-outline" size={18} color={theme.colors.onSurfaceVariant} />
        </View>
        {planned > 0 ? (
          <>
            <AnimatedBar percent={percent} color={theme.colors.primary} track={theme.colors.surfaceVariant} />
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('plan.pot.progress', { actual: money(item.actualMinor), planned: money(planned) })}
            </Text>
          </>
        ) : (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {item.actualMinor > 0 ? t('plan.pot.actualOnly', { actual: money(item.actualMinor) }) : t('plan.pot.noPlan')}
          </Text>
        )}
        {item.categoryIds.length + item.billIds.length === 0 && item.pot.kind !== 'personal' ? (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('plan.pot.noLinks')}
          </Text>
        ) : null}
      </Card.Content>
    </Card>
  );
}

function PotDialog({
  item,
  plan,
  onDismiss,
  onChanged,
  onError,
}: {
  item: PotOverview | null;
  plan: PlanOverview;
  onDismiss: () => void;
  onChanged: () => void;
  onError: () => void;
}) {
  const { t } = useTranslation();
  const service = useHabitService();
  const [name, setName] = useState(item?.pot.name ?? '');
  const [kind, setKind] = useState<PotKind>(item?.pot.kind ?? 'custom');
  const clean = name.trim();
  const hasPersonal = plan.pots.some((pot) => pot.pot.kind === 'personal');
  const kinds = POT_KINDS.filter((option) => option !== 'personal' || !hasPersonal);
  const linkedHere = new Set(item === null ? [] : [...item.categoryIds, ...item.billIds]);
  const run = (task: Promise<unknown>) => task.then(onChanged, onError);

  return (
    <FormDialog visible onDismiss={onDismiss} testID="plan-pot-dialog">
      <Dialog.Title>{t(item === null ? 'plan.pots.add' : 'plan.pot.edit')}</Dialog.Title>
      <Dialog.ScrollArea style={styles.dialogArea}>
        <FormDialogScroll contentContainerStyle={styles.card}>
          <TextInput mode="outlined" label={t('split.potName')} value={name} maxLength={POT_NAME_MAX} testID="plan-pot-name" onChangeText={setName} />
          {item === null ? (
            <View style={styles.chips}>
              {kinds.map((option) => (
                <SelectChip key={option} icon={POT_ICON[option]} selected={kind === option} onPress={() => setKind(option)}>
                  {t(`plan.kind.${option}`)}
                </SelectChip>
              ))}
            </View>
          ) : item.pot.kind !== 'personal' ? (
            <>
              <Text variant="labelLarge">{t('plan.pot.linkTitle')}</Text>
              <Text variant="bodySmall">{t('plan.pot.linkHelp')}</Text>
              <View style={styles.chips}>
                {plan.categories.map((category) => {
                  const link = plan.links.find((candidate) => candidate.categoryId === category.id);
                  const here = linkedHere.has(category.id);
                  return (
                    <SelectChip
                      key={category.id}
                      icon={category.icon}
                      selected={here}
                      onPress={() =>
                        run(here && link !== undefined ? service.unlink(link.id) : service.linkToPot(item.pot.id, { categoryId: category.id }))
                      }>
                      {categoryLabel(category, t, category.name)}
                    </SelectChip>
                  );
                })}
                {plan.bills.map((bill) => {
                  const link = plan.links.find((candidate) => candidate.recurringId === bill.id);
                  const here = linkedHere.has(bill.id);
                  return (
                    <SelectChip
                      key={bill.id}
                      icon="calendar-check-outline"
                      selected={here}
                      onPress={() => run(here && link !== undefined ? service.unlink(link.id) : service.linkToPot(item.pot.id, { recurringId: bill.id }))}>
                      {bill.name}
                    </SelectChip>
                  );
                })}
              </View>
            </>
          ) : null}
        </FormDialogScroll>
      </Dialog.ScrollArea>
      <Dialog.Actions>
        {item !== null ? (
          <Button testID="plan-pot-archive" onPress={() => run(service.archivePot(item.pot.id))}>
            {t('plan.pot.archive')}
          </Button>
        ) : null}
        <Button onPress={onDismiss}>{t('common.cancel')}</Button>
        <Button
          mode="contained"
          disabled={clean.length === 0}
          testID="plan-pot-save"
          onPress={() =>
            run(item === null ? service.addPot({ id: randomUUID(), name: clean, kind }) : clean === item.pot.name ? Promise.resolve() : service.renamePot(item.pot.id, clean))
          }>
          {t('common.save')}
        </Button>
      </Dialog.Actions>
    </FormDialog>
  );
}

function RepayDialog({ row, onDismiss, onSave }: { row: PlanOverview['lent'][number]; onDismiss: () => void; onSave: (amountMinor: number, moneyPlaceId: string | null) => void }) {
  const { t, moneyFormat } = useTranslation();
  const [text, setText] = useState(formatAmountForInput(row.outstandingMinor));
  const wallets = useWalletChoice('income');
  const amount = positiveAmount(parseAmountToMinor(text));
  const valid = amount !== null && amount <= row.outstandingMinor;
  return (
    <FormDialog visible onDismiss={onDismiss} testID="plan-repay-dialog">
      <Dialog.Title>{t('plan.lent.backTitle', { name: row.name })}</Dialog.Title>
      <Dialog.Content style={styles.card}>
        <TextInput mode="outlined" label={t('entry.amount')} value={text} autoFocus keyboardType="decimal-pad" left={<TextInput.Affix text={moneyFormat.symbol} />} testID="plan-repay-amount" onChangeText={setText} />
        <HelperText type={valid ? 'info' : 'error'} visible>
          {t('plan.lent.outstanding', { amount: formatAmount(row.outstandingMinor, moneyFormat) })}
        </HelperText>
        {wallets.places.length > 0 ? <WalletPicker line label={t('wallet.receivedIn')} wallets={wallets} testID="plan-repay-wallet" /> : null}
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={onDismiss}>{t('common.cancel')}</Button>
        <Button mode="contained" disabled={!valid} testID="plan-repay-save" onPress={() => amount !== null && onSave(amount, wallets.value)}>
          {t('common.save')}
        </Button>
      </Dialog.Actions>
    </FormDialog>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 24,
    paddingBottom: 40,
  },
  section: {
    gap: 8,
  },
  card: {
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flex: {
    flex: 1,
  },
  amount: {
    fontVariant: ['tabular-nums'],
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  days: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  day: {
    minWidth: 48,
  },
  dayText: {
    marginHorizontal: 0,
    textAlign: 'center',
  },
  start: {
    alignSelf: 'flex-start',
  },
  todayLink: {
    borderRadius: 16,
    padding: 14,
  },
  sub: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 56,
    paddingVertical: 4,
  },
  dialogArea: {
    maxHeight: 420,
    paddingHorizontal: 24,
  },
});
