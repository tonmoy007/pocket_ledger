import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, HelperText, Text, TextInput, useTheme } from 'react-native-paper';

import { ActionButton } from '@/components/action-button';
import { toLocalDate } from '@/domain/date/local-date';
import { formatAmount } from '@/domain/money/money';
import {
  evaluateOpeningBalance,
  openingBalanceForm,
  type OpeningBalanceForm,
} from '@/domain/settings/opening-balance-form';
import { formatDate } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { useSettingsService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';
import { systemClock } from '@/utils/clock';

/** Set, change or remove the opening balance (SRS §6.1). Saved first, shown after. */
export function OpeningBalanceSection() {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const settingsService = useSettingsService();
  const openingBalance = useSettingsStore((state) => state.openingBalance);
  const [form, setForm] = useState<OpeningBalanceForm | null>(null);
  const [touched, setTouched] = useState(false);
  const [state, setState] = useState<'idle' | 'saving' | 'failed'>('idle');

  const today = toLocalDate(systemClock());
  const evaluation = form === null ? null : evaluateOpeningBalance(form, today);
  const problems = evaluation !== null && !evaluation.ok && touched ? evaluation.problems : new Set<string>();

  const run = (task: Promise<void>) => {
    setState('saving');
    task.then(
      () => {
        setState('idle');
        setForm(null);
        setTouched(false);
      },
      () => setState('failed'),
    );
  };

  const save = () => {
    setTouched(true);
    if (evaluation?.ok === true) run(settingsService.setOpeningBalance(evaluation.value));
  };

  return (
    <View style={styles.section} testID="settings-opening-balance">
      <Text variant="titleMedium" accessibilityRole="header">
        {t('settings.openingBalance')}
      </Text>
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('settings.openingBalance.body')}
      </Text>

      {form === null ? (
        <>
          <Text variant="bodyLarge" testID="settings-opening-balance-value">
            {openingBalance === null
              ? t('settings.openingBalance.notSet')
              : t('settings.openingBalance.current', {
                  amount: formatAmount(openingBalance.amountMinor, moneyFormat, { alwaysShowFraction: true }),
                  date: formatDate(openingBalance.date, language),
                })}
          </Text>
          <View style={styles.row}>
            <Button
              mode="contained-tonal"
              icon={openingBalance === null ? 'plus' : 'pencil'}
              testID="settings-opening-balance-edit"
              onPress={() => {
                setState('idle');
                setForm(openingBalanceForm(openingBalance, today));
              }}>
              {t(openingBalance === null ? 'settings.openingBalance.set' : 'settings.openingBalance.change')}
            </Button>
            {openingBalance !== null ? (
              <Button
                mode="text"
                icon="delete-outline"
                textColor={theme.colors.error}
                disabled={state === 'saving'}
                testID="settings-opening-balance-remove"
                onPress={() => run(settingsService.setOpeningBalance(null))}>
                {t('settings.openingBalance.remove')}
              </Button>
            ) : null}
          </View>
        </>
      ) : (
        <>
          <TextInput
            mode="outlined"
            label={t('settings.openingBalance.amount')}
            value={form.amount}
            keyboardType="numbers-and-punctuation"
            left={<TextInput.Affix text={moneyFormat.symbol} />}
            error={problems.has('amount_invalid')}
            testID="settings-opening-balance-amount"
            onChangeText={(amount) => setForm({ ...form, amount })}
          />
          <HelperText type={problems.has('amount_invalid') ? 'error' : 'info'}>
            {t(problems.has('amount_invalid') ? 'settings.openingBalance.amount.invalid' : 'settings.openingBalance.amount.hint')}
          </HelperText>
          <TextInput
            mode="outlined"
            label={t('entry.date')}
            value={form.date}
            keyboardType="numbers-and-punctuation"
            autoCapitalize="none"
            error={problems.has('date_invalid') || problems.has('date_future')}
            testID="settings-opening-balance-date"
            onChangeText={(date) => setForm({ ...form, date })}
          />
          <HelperText
            type={problems.has('date_invalid') || problems.has('date_future') ? 'error' : 'info'}
            testID="settings-opening-balance-date-help">
            {problems.has('date_invalid')
              ? t('entry.date.invalid')
              : problems.has('date_future')
                ? t('settings.openingBalance.date.future')
                : formatDate(form.date.trim(), language)}
          </HelperText>
          <View style={styles.row}>
            <ActionButton
              kind="stay"
              mode="contained"
              icon="check"
              label={t('settings.openingBalance.save')}
              busyLabel={t('action.saving')}
              failedLabel={t('action.saveFailed')}
              reason={state === 'failed' ? t('settings.saveError') : undefined}
              status={state === 'saving' ? 'busy' : state === 'failed' ? 'failed' : 'idle'}
              testID="settings-opening-balance-save"
              onPress={save}
            />
            <Button
              mode="text"
              disabled={state === 'saving'}
              testID="settings-opening-balance-cancel"
              onPress={() => {
                setForm(null);
                setTouched(false);
                setState('idle');
              }}>
              {t('common.cancel')}
            </Button>
          </View>
        </>
      )}
      <HelperText type="error" visible={state === 'failed'} testID="settings-opening-balance-error">
        {t('settings.saveError')}
      </HelperText>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
});
