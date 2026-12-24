import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, HelperText, Icon, Text, TextInput, TouchableRipple, useTheme } from 'react-native-paper';

import { ActionButton, type ActionStatus } from '@/components/action-button';
import { BottomSheet } from '@/components/bottom-sheet';
import { KeyboardScreen } from '@/components/keyboard-screen';
import type { LocalDate } from '@/domain/date/local-date';
import { formatAmount, formatAmountForInput, parseAmountToMinor } from '@/domain/money/money';
import type { BasketEstimate, RowPrice } from '@/domain/shopping/basket';
import { itemDisplayName } from '@/domain/shopping/item-list';
import { shortDate } from '@/features/bills/bill-text';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { BasketView } from '@/services/shopping-service';
import { useSettingsService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';
import { SUBTLE_RIPPLE } from '@/theme/motion';

/** "About ৳1,450 for 6 of 8 items", and how that compares with the budget if there is one (D-236, D-238). */
function useBasketTexts({ aboutMinor, priced, total }: BasketEstimate): { readonly about: string; readonly budget: string | null } {
  const { t, language, moneyFormat } = useTranslation();
  const budgetMinor = useSettingsStore((state) => state.shoppingBudgetMinor);
  const count = (value: number) => formatCount(value, language);
  const missing = total - priced;
  const params = { amount: formatAmount(aboutMinor, moneyFormat), n: count(priced), total: count(total) };
  const about = t(missing > 0 ? 'shopping.basket.about' : total === 1 ? 'shopping.basket.about.one' : 'shopping.basket.about.all', params);
  if (budgetMinor === null) return { about, budget: null };
  const limit = formatAmount(budgetMinor, moneyFormat);
  const left = budgetMinor - aboutMinor;
  const compared = t(left >= 0 ? 'shopping.basket.budget.left' : 'shopping.basket.budget.above', { amount: formatAmount(Math.abs(left), moneyFormat), limit });
  if (missing === 0) return { about, budget: compared };
  return { about, budget: `${compared} ${t(missing === 1 ? 'shopping.basket.budget.missing.one' : 'shopping.basket.budget.missing', { n: count(missing) })}` };
}

/** One line above the rows; a tap shows what it is made of. */
export function BasketLine({ estimate, onPress }: { estimate: BasketEstimate; onPress: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { about, budget } = useBasketTexts(estimate);
  return (
    <TouchableRipple
      rippleColor={SUBTLE_RIPPLE}
      borderless
      accessibilityRole="button"
      accessibilityHint={t('shopping.basket.open')}
      style={[styles.card, { borderColor: theme.colors.outlineVariant }]}
      testID="shopping-basket"
      onPress={onPress}>
      <View style={styles.cardRow}>
        <View style={styles.flex}>
          <Text variant="titleSmall" style={styles.tabular} testID="shopping-basket-about">
            {about}
          </Text>
          {budget !== null ? (
            <Text variant="bodySmall" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]} testID="shopping-basket-budget">
              {budget}
            </Text>
          ) : null}
        </View>
        <Icon source="chevron-right" size={22} color={theme.colors.onSurfaceVariant} />
      </View>
    </TouchableRipple>
  );
}

export function BasketSheet({ basket, visible, onClose }: { basket: BasketView; visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <BottomSheet visible={visible} onDismiss={onClose} testID="shopping-basket-sheet" accessibilityLabel={t('common.close')}>
      <BasketDetails basket={basket} onClose={onClose} />
    </BottomSheet>
  );
}

function BasketDetails({ basket, onClose }: { basket: BasketView; onClose: () => void }) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const { about } = useBasketTexts(basket.estimate);
  const muted = { color: theme.colors.onSurfaceVariant };
  return (
    <KeyboardScreen style={styles.body}>
      <Text variant="titleLarge" accessibilityRole="header" style={styles.tabular}>
        {about}
      </Text>
      <Text variant="bodyMedium" style={muted}>
        {t('shopping.basket.body')}
      </Text>
      <ScrollView style={styles.lines} keyboardShouldPersistTaps="handled">
        {basket.lines.map(({ row, price }) => (
          <View key={row.id} style={[styles.line, { borderColor: theme.colors.outlineVariant }]} testID={`shopping-basket-line-${row.id}`}>
            <View style={styles.flex}>
              <Text variant="bodyLarge">{itemDisplayName(row.item, language)}</Text>
              <SourceText price={price} today={basket.today} />
            </View>
            {price !== null ? (
              <Text variant="bodyLarge" style={styles.tabular}>
                {formatAmount(price.totalMinor, moneyFormat)}
              </Text>
            ) : null}
          </View>
        ))}
      </ScrollView>
      <BudgetForm onSaved={onClose} />
    </KeyboardScreen>
  );
}

/** Where a price comes from, so a guess never looks like a fact. */
function SourceText({ price, today }: { price: RowPrice | null; today: LocalDate }) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  let text: string;
  if (price === null) text = t('shopping.basket.source.none');
  else if (price.source === 'paid') text = t('shopping.basket.source.paid');
  else if (price.source === 'own') text = t('shopping.basket.source.own');
  else {
    const date = shortDate(price.boughtOn, language, today);
    text =
      price.per === null
        ? t('shopping.basket.source.last', { date })
        : t('shopping.basket.source.per', { price: formatAmount(price.per.priceMinor, moneyFormat), per: t(`shopping.report.per.${price.per.unit}`), date });
  }
  return (
    <Text variant="bodySmall" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
      {text}
    </Text>
  );
}

function BudgetForm({ onSaved }: { onSaved: () => void }) {
  const { t, moneyFormat } = useTranslation();
  const settings = useSettingsService();
  const saved = useSettingsStore((state) => state.shoppingBudgetMinor);
  const [text, setText] = useState(() => (saved === null ? '' : formatAmountForInput(saved)));
  const [status, setStatus] = useState<ActionStatus>('idle');
  const amountMinor = parseAmountToMinor(text);
  const bad = text.trim().length > 0 && (amountMinor === null || amountMinor <= 0);
  const save = (budget: number | null) => {
    setStatus('busy');
    settings.setShoppingBudget(budget).then(onSaved, () => setStatus('failed'));
  };
  return (
    <>
      <TextInput
        mode="outlined"
        dense
        label={t('shopping.basket.budget.label')}
        value={text}
        keyboardType="decimal-pad"
        error={bad}
        left={<TextInput.Affix text={moneyFormat.symbol} />}
        testID="shopping-budget-input"
        onChangeText={(value) => {
          setText(value);
          setStatus('idle');
        }}
      />
      {bad ? <HelperText type="error">{t('shopping.basket.budget.bad')}</HelperText> : null}
      <ActionButton
        label={t('shopping.basket.budget.save')}
        busyLabel={t('action.saving')}
        failedLabel={t('action.saveFailed')}
        kind="leave"
        status={status}
        disabled={amountMinor === null || amountMinor <= 0 || amountMinor === saved}
        testID="shopping-budget-save"
        onPress={() => save(amountMinor)}
      />
      {saved !== null ? (
        <Button testID="shopping-budget-remove" onPress={() => save(null)}>
          {t('shopping.basket.budget.remove')}
        </Button>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { borderRadius: 16, borderWidth: 1, marginBottom: 8 },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 10 },
  body: { gap: 12 },
  lines: { maxHeight: 280, flexGrow: 0 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 56, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  tabular: { fontVariant: ['tabular-nums'] },
});
