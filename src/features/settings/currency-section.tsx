import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Chip, HelperText, Text, TextInput, useTheme } from 'react-native-paper';

import { currencySymbolSchema, SYMBOL_MAX_LENGTH, SYMBOL_PRESETS } from '@/domain/money/currency';
import { formatAmount } from '@/domain/money/money';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { useSettingsService } from '@/services/use-services';

const PREVIEW_MINOR = 12_500_050;

/** The symbol amounts are shown with (D-204). Changing it never touches a saved amount. */
export function CurrencySection({ onPersist }: { onPersist: (task: Promise<void>) => void }) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const settingsService = useSettingsService();
  const current = moneyFormat.symbol;
  const isPreset = (SYMBOL_PRESETS as readonly string[]).includes(current);
  /** Text of the "Your own" field; null while it is closed. */
  const [draft, setDraft] = useState<string | null>(null);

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
      <Text variant="bodyLarge">{t('settings.currency.name')}</Text>
      <View style={styles.chips}>
        {SYMBOL_PRESETS.map((symbol, index) => {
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
          onPress={() => setDraft(ownOpen ? null : isPreset ? '' : current)}>
          {isPreset ? t('settings.currency.own') : `${t('settings.currency.own')}: ${current}`}
        </Chip>
      </View>
      {draft !== null ? (
        <>
          <TextInput
            mode="outlined"
            label={t('settings.currency.own.label')}
            value={draft}
            autoFocus
            autoCorrect={false}
            autoCapitalize="none"
            error={invalid}
            testID="settings-currency-own-input"
            onChangeText={setDraft}
          />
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
        {t('settings.currency.preview', { amount: formatAmount(PREVIEW_MINOR, { language, symbol: shown }) })}
      </Text>
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('settings.currency.body')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { alignSelf: 'flex-start' },
  tabular: { fontVariant: ['tabular-nums'] },
});
