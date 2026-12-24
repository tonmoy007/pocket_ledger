import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Checkbox, HelperText, Icon, List, Text, TextInput, useTheme } from 'react-native-paper';
import { FadeIn, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/action-button';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { MotionView } from '@/components/motion-view';
import { StateView } from '@/components/state-view';
import { createConverter, parseRate, type RateDirection } from '@/domain/money/convert';
import { CURRENCIES, CURRENCY_CODES, smallestUnitMinor, type CurrencyCode } from '@/domain/money/currency';
import { rateSides } from '@/domain/money/currency-change';
import { formatAmount, type MoneyFormat } from '@/domain/money/money';
import { formatCount } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import type { ConversionCheck, CurrencyChange, CurrencyOverview } from '@/services/currency-service';
import { useCurrencyService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';
import { useToastStore } from '@/stores/toast-store';

import { currencyErrorKey, currencyNameKey } from './currency-labels';
import { GoBackCard } from './go-back-card';

const APPEAR = FadeIn.duration(200).reduceMotion(ReduceMotion.System);
/** Shown when the only amounts are in other lists, so there is no entry to take an example from. */
const EXAMPLE_MINOR = 45_000;
const RATE_CHECK_DELAY_MS = 250;

type Step = 'pick' | 'choose' | 'convert' | 'relabel' | 'start_fresh';

/**
 * Settings › Currency › Change currency (D-206 to D-208). With nothing saved it changes at once. With
 * amounts saved it first says so, and asks what should happen to them: convert at a typed rate, keep the
 * same numbers, or start fresh. Nothing changes before the last button, and it can be undone for a week.
 */
export function CurrencyScreen() {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const service = useCurrencyService();
  const copy = useSettingsStore((state) => state.currencySafetyCopy);
  const [overview, setOverview] = useState<CurrencyOverview | 'loading' | 'error'>('loading');
  const [step, setStep] = useState<Step>('pick');
  const [to, setTo] = useState<CurrencyCode | null>(null);
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const load = useCallback(() => {
    service.overview().then(setOverview, () => setOverview('error'));
  }, [service]);
  useEffect(load, [load]);

  const show = useCallback((next: Step) => {
    setStatus('idle');
    setProblem(null);
    setStep(next);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, []);

  const clearProblem = () => {
    setStatus('idle');
    setProblem(null);
  };

  const back = useCallback(() => show(step === 'convert' || step === 'relabel' || step === 'start_fresh' ? 'choose' : 'pick'), [show, step]);

  // Back goes one step back. During the change it does nothing: nobody should type a new entry in the
  // old currency meanwhile, and the change cannot be stopped halfway.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (status === 'busy') return true;
        if (step === 'pick') return false;
        back();
        return true;
      });
      return () => subscription.remove();
    }, [status, step, back]),
  );

  if (overview === 'loading') return <StateView loading title={t('currency.title')} />;
  if (overview === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('currency.loadError')}
        action={
          <Button mode="contained" onPress={load}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }

  const run = (change: CurrencyChange) => {
    setStatus('busy');
    setProblem(null);
    service.change(change).then(
      () => {
        useToastStore.getState().show({ message: t(overview.empty ? 'currency.done.empty' : 'currency.done', { currency: t(currencyNameKey(change.to)) }), tone: 'neutral', testID: 'currency-changed' });
        router.dismissTo('/');
      },
      (error: unknown) => {
        setStatus('failed');
        setProblem(currencyErrorKey(error));
      },
    );
  };

  const from = overview.current.code;
  const sampleMinor = overview.sample?.amountMinor ?? EXAMPLE_MINOR;
  const target: MoneyFormat | null = to === null ? null : { language, symbol: CURRENCIES[to].symbols[0], currency: to };
  const names = { from: t(currencyNameKey(from)), to: to === null ? '' : t(currencyNameKey(to)) };
  const before = (minor: number) => formatAmount(minor, moneyFormat, { alwaysShowFraction: true });
  const after = (minor: number) => (target === null ? '' : formatAmount(minor, target, { alwaysShowFraction: true }));
  const entries = formatCount(overview.counts.entries, language);
  const sampleLabel = overview.sample?.label ?? t('currency.sample');

  const action = (label: string, icon: string, change: CurrencyChange | null, danger = false) => (
    <>
      <ActionButton
        kind="confirm"
        mode="contained"
        icon={icon}
        danger={danger}
        label={label}
        busyLabel={t('currency.working')}
        status={status}
        disabled={change === null}
        testID="currency-apply"
        onPress={() => {
          if (change !== null) run(change);
        }}
      />
      {problem !== null ? (
        <HelperText type="error" testID="currency-error">
          {t(problem)}
        </HelperText>
      ) : null}
      <Button mode="text" disabled={status === 'busy'} testID="currency-back" onPress={back}>
        {t('common.back')}
      </Button>
    </>
  );

  return (
    <KeyboardScreen style={[styles.flex, { backgroundColor: theme.colors.background }]}>
      <Stack.Screen options={{ headerBackVisible: status !== 'busy', gestureEnabled: status !== 'busy' }} />
      <ScrollView ref={scroll} contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]} keyboardShouldPersistTaps="handled" testID="currency-screen">
        {step === 'pick' ? (
          <>
            <GoBackCard />
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              {t(overview.empty ? 'currency.pick.empty' : 'currency.pick.body')}
            </Text>
            <Card mode="outlined">
              {CURRENCY_CODES.map((code) => {
                const current = code === from;
                return (
                  <List.Item
                    key={code}
                    title={t(currencyNameKey(code))}
                    description={current ? `${code} · ${t('currency.pick.current')}` : code}
                    left={(props) => (
                      <Text {...props} variant="titleMedium" style={[styles.sign, { color: current ? theme.colors.primary : theme.colors.onSurfaceVariant }]}>
                        {CURRENCIES[code].symbols[0]}
                      </Text>
                    )}
                    right={(props) => <List.Icon {...props} icon={current ? 'check' : 'chevron-right'} />}
                    disabled={current || status === 'busy'}
                    accessibilityState={{ selected: current, disabled: current }}
                    testID={`currency-pick-${code}`}
                    onPress={() => {
                      setTo(code);
                      if (overview.empty) run({ kind: 'relabel', to: code });
                      else show('choose');
                    }}
                  />
                );
              })}
            </Card>
            {problem !== null ? (
              <HelperText type="error" testID="currency-error">
                {t(problem)}
              </HelperText>
            ) : null}
          </>
        ) : null}

        {step === 'choose' && to !== null ? (
          <MotionView entering={APPEAR} style={styles.stack}>
            <View style={[styles.warning, { backgroundColor: theme.colors.tertiaryContainer }]} testID="currency-warning">
              <Icon source="alert-outline" size={24} color={theme.colors.onTertiaryContainer} />
              <View style={styles.flex}>
                <Text variant="titleMedium" style={{ color: theme.colors.onTertiaryContainer }}>
                  {t('currency.choose.title', names)}
                </Text>
                <Text variant="bodyMedium" style={{ color: theme.colors.onTertiaryContainer }}>
                  {t(overview.counts.entries === 1 ? 'currency.choose.body.one' : 'currency.choose.body', { ...names, n: entries })}
                </Text>
              </View>
            </View>
            <Choice
              icon="swap-horizontal"
              title={t('currency.convert.title')}
              body={t('currency.convert.body', names)}
              example={t('currency.convert.example', { amount: before(sampleMinor), ...names })}
              testID="currency-choose-convert"
              onPress={() => show('convert')}
            />
            <Choice
              icon="format-letter-matches"
              title={t('currency.relabel.title')}
              body={t('currency.relabel.body', names)}
              example={`${before(sampleMinor)} → ${after(relabelled(sampleMinor, from, to))}`}
              testID="currency-choose-relabel"
              onPress={() => show('relabel')}
            />
            <Choice
              icon="eraser"
              title={t('currency.erase.title')}
              body={t('currency.erase.body')}
              testID="currency-choose-erase"
              onPress={() => show('start_fresh')}
            />
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('currency.choose.copy')}
              {copy === null ? '' : ` ${t('currency.choose.replacesCopy', { currency: t(currencyNameKey(copy.from.code)) })}`}
            </Text>
            <Button mode="text" testID="currency-cancel" onPress={() => show('pick')}>
              {t('common.cancel')}
            </Button>
          </MotionView>
        ) : null}

        {step === 'convert' && to !== null ? (
          <ConvertStep from={from} to={to} sampleMinor={sampleMinor} sampleLabel={sampleLabel} before={before} after={after} busy={status === 'busy'} onEdit={clearProblem}>
            {(change) => action(t('currency.convert.action'), 'swap-horizontal', change)}
          </ConvertStep>
        ) : null}

        {step === 'relabel' && to !== null ? (
          <MotionView entering={APPEAR} style={styles.stack}>
            <Text variant="titleMedium">{t('currency.relabel.title')}</Text>
            <Text variant="bodyMedium">{t('currency.relabel.warning', names)}</Text>
            <Example label={sampleLabel} before={before(sampleMinor)} after={after(relabelled(sampleMinor, from, to))} />
            {smallestUnitMinor(to) > smallestUnitMinor(from) ? <HelperText type="info">{t('currency.relabel.rounds', names)}</HelperText> : null}
            {action(t('currency.relabel.action', names), 'format-letter-matches', { kind: 'relabel', to })}
          </MotionView>
        ) : null}

        {step === 'start_fresh' && to !== null ? (
          <EraseStep counts={overview.counts} busy={status === 'busy'} onBackup={() => router.push('/settings/backup')}>
            {(agreed) =>
              action(
                overview.counts.entries === 0 ? t('currency.erase.action.none') : t(overview.counts.entries === 1 ? 'currency.erase.action.one' : 'currency.erase.action', { n: entries }),
                'eraser',
                agreed ? { kind: 'start_fresh', to } : null,
                true,
              )
            }
          </EraseStep>
        ) : null}
      </ScrollView>
    </KeyboardScreen>
  );
}

/** "Keep the same numbers" rounds only when the new currency has no cents. */
function relabelled(minor: number, from: CurrencyCode, to: CurrencyCode): number {
  return smallestUnitMinor(to) > smallestUnitMinor(from) ? createConverter({ direction: 'per_old', text: '1' }, to).amount(minor) : minor;
}

function Choice({ icon, title, body, example, testID, onPress }: { icon: string; title: string; body: string; example?: string; testID: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Card mode="outlined" accessibilityRole="button" testID={testID} onPress={onPress}>
      <Card.Content style={styles.choice}>
        <Icon source={icon} size={24} color={theme.colors.primary} />
        <View style={styles.flex}>
          <Text variant="titleSmall">{title}</Text>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {body}
          </Text>
          {example === undefined ? null : (
            <Text variant="bodyMedium" style={[styles.tabular, styles.example]}>
              {example}
            </Text>
          )}
        </View>
        <Icon source="chevron-right" size={20} color={theme.colors.onSurfaceVariant} />
      </Card.Content>
    </Card>
  );
}

function Example({ label, before, after }: { label: string; before: string; after: string }) {
  const theme = useTheme();
  return (
    <Card mode="outlined" testID="currency-example">
      <Card.Content style={styles.exampleCard}>
        <Text variant="bodySmall" numberOfLines={1} style={{ color: theme.colors.onSurfaceVariant }}>
          {label}
        </Text>
        <View style={styles.exampleRow}>
          <Text variant="titleMedium" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
            {before}
          </Text>
          <Icon source="arrow-right" size={20} color={theme.colors.onSurfaceVariant} />
          <Text variant="titleLarge" style={styles.tabular} testID="currency-example-after">
            {after}
          </Text>
        </View>
      </Card.Content>
    </Card>
  );
}

interface ConvertStepProps {
  from: CurrencyCode;
  to: CurrencyCode;
  sampleMinor: number;
  sampleLabel: string;
  before: (minor: number) => string;
  after: (minor: number) => string;
  busy: boolean;
  onEdit: () => void;
  children: (change: CurrencyChange | null) => React.ReactNode;
}

function ConvertStep({ from, to, sampleMinor, sampleLabel, before, after, busy, onEdit, children }: ConvertStepProps) {
  const { t, language } = useTranslation();
  const service = useCurrencyService();
  // The stronger currency goes on the left, so the rate is a number like 122.50 and not 0.008163.
  const [direction, setDirection] = useState<RateDirection>(CURRENCIES[to].stepDivisor >= CURRENCIES[from].stepDivisor ? 'per_new' : 'per_old');
  const [text, setText] = useState('');
  const [checked, setChecked] = useState<{ readonly key: string; readonly result: ConversionCheck } | null>(null);
  const rate = parseRate(text, direction);
  const key = rate === null ? null : `${direction}:${rate.text}`;
  const { one, other } = rateSides({ from, to, direction });
  const invalid = text.trim().length > 0 && rate === null;
  const result = checked !== null && checked.key === key ? checked.result : null;

  useEffect(() => {
    if (key === null) return;
    const [way, value] = key.split(':') as [RateDirection, string];
    let cancelled = false;
    const timer = setTimeout(() => {
      service.checkRate({ direction: way, text: value }, to).then(
        (found) => {
          if (!cancelled) setChecked({ key, result: found });
        },
        // The change itself checks again, so a failed look here only hides the note.
        () => undefined,
      );
    }, RATE_CHECK_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, service, to]);

  return (
    <MotionView entering={APPEAR} style={styles.stack}>
      <Text variant="titleMedium">{t('currency.rate.title')}</Text>
      <Text variant="bodyMedium">{t('currency.rate.body')}</Text>
      <View style={styles.rate}>
        <TextInput
          mode="outlined"
          style={styles.flex}
          contentStyle={styles.tabular}
          label={`1 ${one} =`}
          value={text}
          keyboardType="decimal-pad"
          maxLength={16}
          disabled={busy}
          error={invalid || result?.tooLarge === true}
          right={<TextInput.Affix text={other} />}
          testID="currency-rate"
          onChangeText={(value) => {
            onEdit();
            setText(value);
          }}
        />
        <Button
          mode="outlined"
          icon="swap-horizontal"
          disabled={busy}
          accessibilityLabel={t('currency.rate.swap')}
          testID="currency-rate-swap"
          onPress={() => {
            onEdit();
            setDirection(direction === 'per_new' ? 'per_old' : 'per_new');
          }}>
          {`1 ${other} =`}
        </Button>
      </View>
      <HelperText type={invalid || result?.tooLarge === true ? 'error' : 'info'} testID="currency-rate-help">
        {t(invalid ? 'currency.rate.invalid' : result?.tooLarge === true ? 'currency.rate.tooLarge' : 'currency.rate.hint')}
      </HelperText>
      {rate !== null && result?.tooLarge !== true ? (
        <MotionView entering={APPEAR} style={styles.stack}>
          <Example label={sampleLabel} before={before(sampleMinor)} after={after(createConverter(rate, to).amount(sampleMinor))} />
          <Text variant="bodySmall">{t('currency.rate.check')}</Text>
          {result !== null && result.raisedEntries > 0 ? (
            <HelperText type="info" testID="currency-rate-raised">
              {t(result.raisedEntries === 1 ? 'currency.rate.raised.one' : 'currency.rate.raised', {
                n: formatCount(result.raisedEntries, language),
                amount: after(smallestUnitMinor(to)),
              })}
            </HelperText>
          ) : null}
        </MotionView>
      ) : null}
      {children(rate === null || result?.tooLarge === true ? null : { kind: 'convert', to, rate })}
    </MotionView>
  );
}

function EraseStep({ counts, busy, onBackup, children }: { counts: CurrencyOverview['counts']; busy: boolean; onBackup: () => void; children: (agreed: boolean) => React.ReactNode }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const [agreed, setAgreed] = useState(false);
  const lost = (Object.keys(LOST) as (keyof typeof LOST)[]).filter((key) => counts[key] > 0);
  return (
    <MotionView entering={APPEAR} style={styles.stack}>
      <Text variant="titleMedium">{t('currency.erase.title')}</Text>
      <Text variant="bodyMedium">{t('currency.erase.warning')}</Text>
      {lost.length > 0 ? (
        <Card mode="outlined" testID="currency-erase-counts">
          <Card.Content style={styles.counts}>
            {lost.map((key) => (
              <View key={key} style={styles.countRow}>
                <Text variant="bodyMedium" style={styles.flex}>
                  {t(LOST[key])}
                </Text>
                <Text variant="bodyMedium" style={styles.tabular}>
                  {formatCount(counts[key], language)}
                </Text>
              </View>
            ))}
          </Card.Content>
        </Card>
      ) : null}
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('currency.erase.kept')}
      </Text>
      <Button mode="outlined" icon="cloud-lock-outline" disabled={busy} testID="currency-erase-backup" onPress={onBackup}>
        {t('currency.erase.backup')}
      </Button>
      <Checkbox.Item
        label={t('currency.erase.agree')}
        status={agreed ? 'checked' : 'unchecked'}
        position="leading"
        mode="android"
        labelStyle={styles.agreeLabel}
        disabled={busy}
        testID="currency-erase-agree"
        onPress={() => setAgreed(!agreed)}
      />
      {children(agreed)}
    </MotionView>
  );
}

const LOST = {
  entries: 'currency.erase.count.entries',
  receipts: 'currency.erase.count.receipts',
  bills: 'currency.erase.count.bills',
  limits: 'currency.erase.count.limits',
  debts: 'currency.erase.count.debts',
  wishes: 'currency.erase.count.wishes',
  pocketChecks: 'currency.erase.count.pocketChecks',
} as const satisfies Record<keyof CurrencyOverview['counts'], TranslationKey>;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, gap: 16 },
  stack: { gap: 12 },
  sign: { minWidth: 48, textAlign: 'center', alignSelf: 'center', paddingLeft: 12 },
  warning: { flexDirection: 'row', gap: 12, padding: 16, borderRadius: 16 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  example: { marginTop: 6 },
  exampleCard: { gap: 6 },
  exampleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  rate: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  counts: { gap: 8 },
  countRow: { flexDirection: 'row', gap: 12 },
  agreeLabel: { textAlign: 'left' },
  tabular: { fontVariant: ['tabular-nums'] },
});
