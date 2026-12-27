import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Dialog, HelperText, Portal, Text, TextInput } from 'react-native-paper';

import { FormDialog } from '@/components/form-dialog';
import { formatAmount, formatAmountForInput, parseAmountToMinor } from '@/domain/money/money';
import { useTranslation } from '@/localization/i18n';
import { positiveAmount } from '@/domain/recurring/bill';
import type { DueBill } from '@/services/recurring-service';

import { billText } from './bill-text';

/** "Paid, different amount": the keypad first, the usual amount only as a starting suggestion. */
export function AmountSheet({
  due,
  onDismiss,
  onSave,
}: {
  due: DueBill | null;
  onDismiss: () => void;
  onSave: (due: DueBill, amountMinor: number) => void;
}) {
  return <Portal>{due === null ? null : <AmountDialog key={due.occurrenceId} due={due} onDismiss={onDismiss} onSave={onSave} />}</Portal>;
}

function AmountDialog({ due, onDismiss, onSave }: { due: DueBill; onDismiss: () => void; onSave: (due: DueBill, amountMinor: number) => void }) {
  const { t, moneyFormat } = useTranslation();
  const words = billText(due.bill.type);
  // A variable bill starts empty: the usual amount is only a hint there.
  const [text, setText] = useState(() => (due.usual.isVariable ? '' : formatAmountForInput(due.usual.amountMinor)));
  const [touched, setTouched] = useState(false);
  const amountMinor = positiveAmount(parseAmountToMinor(text));
  const money = (minor: number) => formatAmount(minor, moneyFormat);
  const hint =
    due.usual.isVariable && due.usual.basedOn > 1 && due.usual.minMinor !== due.usual.maxMinor
      ? t('bills.amount.range', { min: money(due.usual.minMinor), max: money(due.usual.maxMinor) })
      : t('bills.amount.usual', { amount: money(due.usual.amountMinor) });

  return (
    <FormDialog visible onDismiss={onDismiss} testID="bills-amount-dialog">
      <Dialog.Title>{t(words.amountTitle)}</Dialog.Title>
      <Dialog.Content style={styles.content}>
        <Text variant="bodyMedium">{due.bill.name}</Text>
        <TextInput
          mode="outlined"
          label={t('entry.amount')}
          value={text}
          autoFocus
          keyboardType="decimal-pad"
          left={<TextInput.Affix text={moneyFormat.symbol} />}
          testID="bills-amount-input"
          onChangeText={(value) => {
            setTouched(true);
            setText(value);
          }}
          onSubmitEditing={() => {
            if (amountMinor !== null) onSave(due, amountMinor);
          }}
        />
        <View>
          <HelperText type={touched && amountMinor === null ? 'error' : 'info'} visible testID="bills-amount-hint">
            {touched && amountMinor === null ? t('bills.editor.amount.invalid') : hint}
          </HelperText>
        </View>
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={onDismiss} testID="bills-amount-cancel">
          {t('common.cancel')}
        </Button>
        <Button
          mode="contained"
          disabled={amountMinor === null}
          testID="bills-amount-save"
          onPress={() => {
            if (amountMinor !== null) onSave(due, amountMinor);
          }}>
          {t(words.amountSave)}
        </Button>
      </Dialog.Actions>
    </FormDialog>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 8,
  },
});
