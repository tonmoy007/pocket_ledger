import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Chip, HelperText, Portal, Text, useTheme } from 'react-native-paper';

import { SelectChip } from '@/components/select-chip';
import type { MoneyPlace, MoneyPlaceKind } from '@/domain/habit/pocket-check';
import { useTranslation } from '@/localization/i18n';

import type { WalletChoice } from './use-wallet-choice';
import { WalletDialog } from './wallet-dialog';
import { WALLET_ICON } from './wallet-icon';

/** Offered while there is no wallet at all: one tap makes it and chooses it. */
const STARTERS = ['cash', 'bkash', 'nagad', 'bank'] as const satisfies readonly MoneyPlaceKind[];

/**
 * "Paid from" or "Received in" (D-263): one chip per wallet, none chosen means "Not set". A tap on
 * the chosen chip clears it. `line` keeps the chips on one sideways-scrolling line for sheets.
 */
export function WalletPicker({
  label,
  wallets,
  line = false,
  keep,
  testID = 'wallet',
}: {
  label: string;
  wallets: WalletChoice;
  line?: boolean;
  /** A removed wallet the entry already names: still shown, so editing something else keeps it. */
  keep?: Pick<MoneyPlace, 'id' | 'name' | 'kind'> | null;
  testID?: string;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [adding, setAdding] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!wallets.ready) return null;
  const { value } = wallets;
  const offered = keep != null && !wallets.places.some((place) => place.id === keep.id) ? [...wallets.places, keep] : wallets.places;
  const add = (wallet: { readonly id: string; readonly name: string; readonly kind: MoneyPlaceKind }) => {
    setAdding(false);
    setFailed(false);
    void wallets.add(wallet).then((ok) => setFailed(!ok));
  };

  const chips =
    offered.length === 0
      ? STARTERS.map((kind) => (
          <Chip key={kind} mode="outlined" icon="plus" testID={`${testID}-start-${kind}`} onPress={() => add({ id: randomUUID(), name: t(`pocket.kind.${kind}`), kind })}>
            {t(`pocket.kind.${kind}`)}
          </Chip>
        ))
      : offered.map((place, index) => (
          <SelectChip
            key={place.id}
            mode="outlined"
            icon={WALLET_ICON[place.kind]}
            selected={place.id === value}
            accessibilityState={{ selected: place.id === value }}
            testID={`${testID}-${index}`}
            onPress={() => wallets.choose(place.id === value ? null : place.id)}>
            {place.name}
          </SelectChip>
        ));

  return (
    <View style={styles.field} testID={`${testID}-picker`}>
      <View style={styles.title}>
        <Text variant={line ? 'labelLarge' : 'titleSmall'}>{label}</Text>
        {value === null ? (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID={`${testID}-none`}>
            {t('wallet.notSet')}
          </Text>
        ) : null}
      </View>
      {line ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.line} contentContainerStyle={styles.lineContent}>
          {chips}
        </ScrollView>
      ) : (
        <View style={styles.chips}>
          {chips}
          {offered.length > 0 ? (
            <Chip mode="outlined" icon="plus" testID={`${testID}-add`} onPress={() => setAdding(true)}>
              {t('wallet.add')}
            </Chip>
          ) : null}
        </View>
      )}
      {failed ? <HelperText type="error">{t('wallet.saveFailed')}</HelperText> : null}
      <Portal>{adding ? <WalletDialog wallet={null} onDismiss={() => setAdding(false)} onSave={add} /> : null}</Portal>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  title: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  line: { flexGrow: 0 },
  lineContent: { gap: 8 },
});
