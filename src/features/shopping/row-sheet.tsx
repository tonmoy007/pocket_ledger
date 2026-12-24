import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, HelperText, Text, TextInput } from 'react-native-paper';

import { SelectChip } from '@/components/select-chip';
import { ActionButton, type ActionStatus } from '@/components/action-button';
import { BottomSheet } from '@/components/bottom-sheet';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { formatAmountForInput, parseAmountToMinor } from '@/domain/money/money';
import { amountNumber, ITEM_UNITS, parseItemAmount, type ItemUnit } from '@/domain/shopping/amount';
import { itemDisplayName } from '@/domain/shopping/item-list';
import { useTranslation } from '@/localization/i18n';
import type { RowView } from '@/services/shopping-service';
import { useShoppingService } from '@/services/use-services';

/** Amount first; brand and expected price sit behind "More" (docs/ui-rules.md §7.8). */
export function RowSheet({ row, onClose, onSaved, onRemove, onOpenItem }: { row: RowView | null; onClose: () => void; onSaved: () => void; onRemove: (row: RowView) => void; onOpenItem: (row: RowView) => void }) {
  const { t } = useTranslation();
  // The last row stays drawn while the sheet slides out.
  const [shown, setShown] = useState(row);
  if (row !== null && row !== shown) setShown(row);
  return (
    <BottomSheet visible={row !== null} onDismiss={onClose} testID="shopping-row-sheet" accessibilityLabel={t('common.close')}>
      {shown === null ? null : <RowForm key={shown.id} row={shown} onSaved={onSaved} onRemove={onRemove} onOpenItem={onOpenItem} />}
    </BottomSheet>
  );
}

function RowForm({ row, onSaved, onRemove, onOpenItem }: { row: RowView; onSaved: () => void; onRemove: (row: RowView) => void; onOpenItem: (row: RowView) => void }) {
  const { t, language, moneyFormat } = useTranslation();
  const service = useShoppingService();
  const [number, setNumber] = useState(() => (row.amount === null ? '' : amountNumber(row.amount)));
  const [unit, setUnit] = useState<ItemUnit>(row.amount?.unit ?? row.item.usualUnit ?? 'piece');
  const [brand, setBrand] = useState(row.brand ?? '');
  const [price, setPrice] = useState(() => (row.expectedMinor === null ? '' : formatAmountForInput(row.expectedMinor)));
  const [more, setMore] = useState(row.brand !== null || row.expectedMinor !== null);
  const [status, setStatus] = useState<ActionStatus>('idle');

  const amount = number.trim().length === 0 ? null : parseItemAmount(number, unit);
  const amountBad = number.trim().length > 0 && amount === null;
  const priceMinor = price.trim().length === 0 ? null : parseAmountToMinor(price);
  const priceBad = price.trim().length > 0 && (priceMinor === null || priceMinor <= 0);

  const save = () => {
    setStatus('busy');
    service.updateRow(row.id, { amount, brand: brand.length === 0 ? null : brand, expectedMinor: priceMinor }).then(onSaved, () => setStatus('failed'));
  };

  return (
    <KeyboardScreen style={styles.body}>
      <Text variant="titleLarge" accessibilityRole="header">
        {itemDisplayName(row.item, language)}
      </Text>
      <TextInput mode="outlined" label={t('shopping.row.amount')} value={number} keyboardType="decimal-pad" error={amountBad} testID="shopping-row-amount" onChangeText={setNumber} />
      {amountBad ? <HelperText type="error">{t('shopping.row.amountBad')}</HelperText> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.units}>
        {ITEM_UNITS.map((option) => (
          <SelectChip key={option} mode={option === unit ? 'flat' : 'outlined'} selected={option === unit} showSelectedCheck={false} style={option === unit ? undefined : styles.unpicked} accessibilityState={{ selected: option === unit }} testID={`shopping-unit-${option}`} onPress={() => setUnit(option)}>
            {t(`shopping.unit.${option}`)}
          </SelectChip>
        ))}
      </ScrollView>
      {more ? (
        <>
          <TextInput mode="outlined" dense label={t('shopping.row.brand')} value={brand} maxLength={60} testID="shopping-row-brand" onChangeText={setBrand} />
          <TextInput
            mode="outlined"
            dense
            label={t('shopping.row.price')}
            value={price}
            keyboardType="decimal-pad"
            left={<TextInput.Affix text={moneyFormat.symbol} />}
            error={priceBad}
            testID="shopping-row-price"
            onChangeText={setPrice}
          />
        </>
      ) : (
        <Button style={styles.start} icon="chevron-down" testID="shopping-row-more" onPress={() => setMore(true)}>
          {t('shopping.row.more')}
        </Button>
      )}
      <ActionButton label={t('common.save')} busyLabel={t('action.saving')} failedLabel={t('action.saveFailed')} kind="leave" status={status} disabled={amountBad || priceBad} testID="shopping-row-save" onPress={save} />
      <View style={styles.links}>
        {row.state === 'open' ? (
          <Button icon="delete-outline" testID="shopping-row-remove" onPress={() => onRemove(row)}>
            {t('shopping.row.remove')}
          </Button>
        ) : null}
        <Button testID="shopping-row-item" onPress={() => onOpenItem(row)}>
          {t('shopping.row.item')}
        </Button>
      </View>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12 },
  units: { gap: 8 },
  unpicked: { backgroundColor: 'transparent' },
  start: { alignSelf: 'flex-start' },
  links: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap' },
});
