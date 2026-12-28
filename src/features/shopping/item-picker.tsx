import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Icon, Text, TextInput, TouchableRipple, useTheme } from 'react-native-paper';

import { BottomSheet } from '@/components/bottom-sheet';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { builtinItem, builtinLabels, itemDisplayName } from '@/domain/shopping/item-list';
import { cleanItemName, ITEM_NAME_MAX, itemNameKey } from '@/domain/shopping/item-name';
import { useTranslation } from '@/localization/i18n';
import type { MatchChoice, MatchGroup } from '@/services/receipt-match-service';
import type { ItemOffer } from '@/services/shopping-service';
import { useShoppingService } from '@/services/use-services';
import { SUBTLE_RIPPLE } from '@/theme/motion';

import { ItemPicture } from './item-picture';
import { useItemImages } from './use-item-images';

/** An answer not saved yet, with the item to show for it. Null when the name is left out. */
export interface Picked {
  readonly choice: MatchChoice;
  readonly item: ItemOffer | null;
}

/** Picks the item a printed name is: one in use, a bundled one, a new one, or none. */
export function ItemPicker({ group, onClose, onPick }: { group: MatchGroup | null; onClose: () => void; onPick: (group: MatchGroup, picked: Picked) => void }) {
  const { t } = useTranslation();
  // The last group stays drawn while the sheet slides out.
  const [shown, setShown] = useState(group);
  if (group !== null && group !== shown) setShown(group);
  return (
    <BottomSheet visible={group !== null} onDismiss={onClose} testID="shopping-picker" accessibilityLabel={t('common.close')}>
      {shown === null ? null : <PickerForm key={shown.key} group={shown} onPick={(picked) => onPick(shown, picked)} />}
    </BottomSheet>
  );
}

function PickerForm({ group, onPick }: { group: MatchGroup; onPick: (picked: Picked) => void }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const service = useShoppingService();
  const images = useItemImages();
  const [text, setText] = useState('');
  const [offers, setOffers] = useState<readonly ItemOffer[]>([]);
  const typed = itemNameKey(text);

  useEffect(() => {
    let cancelled = false;
    const search = typed === null ? service.items().then(({ items }) => items.map(({ item }) => ({ key: item.id, itemId: item.id, builtinKey: item.builtinKey, name: item.name, icon: item.icon, itemKind: item.itemKind }))) : service.offers(text);
    search.then(
      (found) => {
        if (!cancelled) setOffers(found);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [service, text, typed]);

  // A name that is already an item's is that item, never a second one (D-217).
  const known = offers.some((offer) => {
    const builtin = offer.builtinKey === null ? null : builtinItem(offer.builtinKey);
    return [itemDisplayName(offer, language), ...(builtin === null ? [] : builtinLabels(builtin))].some((label) => itemNameKey(label) === typed);
  });
  const name = cleanItemName(text);

  return (
    <KeyboardScreen style={styles.body}>
      <Text variant="titleLarge" accessibilityRole="header">
        {group.printed}
      </Text>
      <TextInput mode="outlined" label={t('shopping.match.search')} value={text} maxLength={ITEM_NAME_MAX} autoCorrect={false} testID="shopping-picker-input" onChangeText={setText} />
      <ScrollView style={styles.choices} keyboardShouldPersistTaps="handled">
        {typed !== null && !known ? (
          <TouchableRipple
            rippleColor={SUBTLE_RIPPLE}
            accessibilityRole="button"
            testID="shopping-picker-new"
            onPress={() => onPick({ choice: { kind: 'name', name }, item: { key: name, itemId: null, builtinKey: null, name, icon: null, itemKind: null } })}>
            <View style={[styles.choice, { borderColor: theme.colors.outlineVariant }]}>
              <View style={styles.plus}>
                <Icon source="plus" size={24} color={theme.colors.primary} />
              </View>
              <Text variant="bodyLarge" style={[styles.flex, { color: theme.colors.primary }]}>
                {t('shopping.match.new', { name })}
              </Text>
            </View>
          </TouchableRipple>
        ) : null}
        {offers.map((offer) => (
          <TouchableRipple
            key={offer.key}
            rippleColor={SUBTLE_RIPPLE}
            accessibilityRole="button"
            testID={`shopping-picker-${offer.builtinKey ?? offer.key}`}
            onPress={() => onPick({ choice: { kind: 'offer', itemId: offer.itemId, builtinKey: offer.builtinKey }, item: offer })}>
            <View style={[styles.choice, { borderColor: theme.colors.outlineVariant }]}>
              <ItemPicture item={offer} image={offer.itemId === null ? undefined : images.get(offer.itemId)} />
              <Text variant="bodyLarge" style={styles.flex}>
                {itemDisplayName(offer, language)}
              </Text>
            </View>
          </TouchableRipple>
        ))}
      </ScrollView>
      <Button icon="eye-off-outline" testID="shopping-picker-leave" onPress={() => onPick({ choice: { kind: 'leave' }, item: null })}>
        {t('shopping.match.leave')}
      </Button>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { gap: 12 },
  choices: { minHeight: 120, maxHeight: 320, flexGrow: 0 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderBottomWidth: StyleSheet.hairlineWidth },
  plus: { width: 36, alignItems: 'center' },
});
