import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Dialog, TextInput } from 'react-native-paper';

import { FormDialog } from '@/components/form-dialog';
import { SelectChip } from '@/components/select-chip';
import { MONEY_PLACE_KINDS, MONEY_PLACE_NAME_MAX, type MoneyPlaceKind } from '@/domain/habit/pocket-check';
import { useTranslation } from '@/localization/i18n';

import { WALLET_ICON } from './wallet-icon';

export interface WalletDraft {
  readonly id: string;
  readonly name: string;
  readonly kind: MoneyPlaceKind;
}

/** Names a new wallet and its kind, or renames or removes one. Used by Pocket Check, Plan and the entry forms. */
export function WalletDialog<T extends WalletDraft>({
  wallet,
  canRemove = false,
  onDismiss,
  onSave,
  onRemove,
}: {
  /** Null for a new wallet. */
  wallet: T | null;
  canRemove?: boolean;
  onDismiss: () => void;
  onSave: (draft: WalletDraft) => void;
  onRemove?: (wallet: T) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(wallet?.name ?? '');
  const [kind, setKind] = useState<MoneyPlaceKind>(wallet?.kind ?? 'other');
  const clean = name.trim();
  return (
    <FormDialog visible onDismiss={onDismiss} testID="pocket-place-dialog">
      <Dialog.Title>{t(wallet === null ? 'pocket.place.add' : 'pocket.place.editTitle')}</Dialog.Title>
      <Dialog.Content style={styles.content}>
        <TextInput mode="outlined" label={t('pocket.place.name')} value={name} maxLength={MONEY_PLACE_NAME_MAX} autoFocus testID="pocket-place-name" onChangeText={setName} />
        {wallet === null ? (
          <View style={styles.chips}>
            {MONEY_PLACE_KINDS.map((option) => (
              <SelectChip key={option} selected={kind === option} icon={WALLET_ICON[option]} testID={`pocket-place-kind-${option}`} onPress={() => setKind(option)}>
                {t(`pocket.kind.${option}`)}
              </SelectChip>
            ))}
          </View>
        ) : null}
      </Dialog.Content>
      <Dialog.Actions>
        {wallet !== null && canRemove && onRemove !== undefined ? (
          <Button testID="pocket-place-remove" onPress={() => onRemove(wallet)}>
            {t('pocket.place.remove')}
          </Button>
        ) : null}
        <Button onPress={onDismiss}>{t('common.cancel')}</Button>
        <Button mode="contained" disabled={clean.length === 0} testID="pocket-place-save" onPress={() => onSave({ id: wallet?.id ?? randomUUID(), name: clean, kind })}>
          {t('common.save')}
        </Button>
      </Dialog.Actions>
    </FormDialog>
  );
}

const styles = StyleSheet.create({
  content: { gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
