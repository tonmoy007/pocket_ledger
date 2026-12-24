import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Chip, HelperText, Text, TextInput, useTheme } from 'react-native-paper';

import { CURRENCIES, currencySymbolSchema, SYMBOL_MAX_LENGTH } from '@/domain/money/currency';
import { formatAmount } from '@/domain/money/money';
import { currencyNameKey } from '@/features/currency/currency-labels';
import { GoBackCard } from '@/features/currency/go-back-card';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { useSettingsService } from '@/services/use-services';

const PREVIEW_MINOR = 12_500_050;

/** The ledger's currency and the symbol amounts are shown with (D-204). Only "Change currency" can touch saved amounts. */
export function CurrencySection({ onPersist }: { onPersist: (task: Promise<void>) => void }) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const settingsService = useSettingsService();
  const router = useRouter();
  const presets = CURRENCIES[moneyFormat.currency].symbols;
  const currency = t(currencyNameKey(moneyFormat.currency));
  const current = moneyFormat.symbol;
  const isPreset = presets.includes(current);
  /** Text of the "Your own" field; null while it is closed. */
  const [draft, setDraft] = useState<string | null>(null);

  const input = useRef<{ readonly focus: unknown } | null>(null);
  const focusedOnOpen = useRef(false);

  const own = draft === null ? null : currencySymbolSchema.safeParse(draft);
  const invalid = own !== null && !own.success && (draft ?? '').trim().length > 0;
  const shown = own?.success === true ? own.data : current;
  const ownOpen = draft !== null;
  const limit = { n: formatCount(SYMBOL_MAX_LENGTH, language) };

  const use = (symbol: string) => {
    onPersist(settingsService.setCurrencySymbol(symbol).then(() => setDraft(null)));
  };

  return (
    <View style={styles.section} testID="settings-currency">
      <Text variant="titleMedium" accessibilityRole="header">
        {t('settings.currency')}
      </Text>
      <GoBackCard />
      <View style={styles.row}>
        <Text variant="bodyLarge" style={styles.flex} testID="settings-currency-name">
          {`${currency} (${moneyFormat.currency})`}
        </Text>
        <Button mode="outlined" icon="swap-horizontal" testID="settings-currency-change" onPress={() => router.push('/settings/currency')}>
          {t('settings.currency.change')}
        </Button>
      </View>
      <View style={styles.chips}>
        {presets.map((symbol, index) => {
          const selected = !ownOpen && symbol === current;
          return (
            <Chip
              key={symbol}
              mode="outlined"
              showSelectedCheck={false}
              selected={selected}
              style={selected ? { backgroundColor: theme.colors.secondaryContainer } : undefined}
              accessibilityState={{ selected }}
              testID={`settings-currency-symbol-${index}`}
              onPress={() => use(symbol)}>
              {symbol}
            </Chip>
          );
        })}
        <Chip
          mode="outlined"
          showSelectedCheck={false}
          selected={ownOpen || !isPreset}
          style={ownOpen || !isPreset ? { backgroundColor: theme.colors.secondaryContainer } : undefined}
          accessibilityState={{ selected: ownOpen || !isPreset, expanded: ownOpen }}
          testID="settings-currency-own"
          onPress={() => {
            focusedOnOpen.current = false;
            setDraft(ownOpen ? null : isPreset ? '' : current);
          }}>
          {isPreset ? t('settings.currency.own') : `${t('settings.currency.own')}: ${current}`}
        </Chip>
      </View>
      {draft !== null ? (
        <>
          {/* Not autoFocus: Android focuses before the field has a place and scrolls Settings away from it. */}
          <View
            onLayout={() => {
              if (focusedOnOpen.current) return;
              focusedOnOpen.current = true;
              // Paper types the methods of its input as unknown.
              const focus = input.current?.focus;
              if (typeof focus === 'function') focus.call(input.current);
            }}>
            <TextInput
              ref={(field: { readonly focus: unknown } | null) => {
                input.current = field;
              }}
              mode="outlined"
              label={t('settings.currency.own.label')}
              value={draft}
              autoCorrect={false}
              autoCapitalize="none"
              error={invalid}
              testID="settings-currency-own-input"
              onChangeText={setDraft}
            />
          </View>
          <HelperText type={invalid ? 'error' : 'info'}>{t(invalid ? 'settings.currency.own.invalid' : 'settings.currency.own.hint', limit)}</HelperText>
          <Button
            mode="contained-tonal"
            icon="check"
            style={styles.button}
            disabled={own?.success !== true}
            testID="settings-currency-own-save"
            onPress={() => {
              if (own?.success === true) use(own.data);
            }}>
            {t('settings.currency.own.save')}
          </Button>
        </>
      ) : null}
      <Text variant="bodyLarge" style={styles.tabular} testID="settings-currency-preview">
        {t('settings.currency.preview', { amount: formatAmount(PREVIEW_MINOR, { ...moneyFormat, symbol: shown }) })}
      </Text>
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('settings.currency.body', { currency })}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  flex: { flexGrow: 1, flexShrink: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { alignSelf: 'flex-start' },
  tabular: { fontVariant: ['tabular-nums'] },
});
