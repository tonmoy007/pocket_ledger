import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, HelperText, Text, TextInput, useTheme } from 'react-native-paper';

import { BottomSheet } from '@/components/bottom-sheet';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { SelectChip } from '@/components/select-chip';
import { RATINGS, SHOP_NOTE_MAX, type Rating, type ShopNote } from '@/domain/shopping/shops';
import { useTranslation } from '@/localization/i18n';
import { useShopService } from '@/services/use-services';
import { useShoppingStore } from '@/stores/shopping-store';
import { useToastStore } from '@/stores/toast-store';

/** What a note is about: an item at a shop, or with `itemId` null the shop itself. */
export interface NoteTarget {
  readonly itemId: string | null;
  readonly itemName: string;
  readonly shopKey: string;
  readonly shopName: string;
  readonly note: ShopNote | null;
}

const EMPTY: ShopNote = { rating: null, note: null };

/** A note about an item at a shop, or about the shop (D-308, D-309). */
export function NoteSheet({ target, onClose }: { target: NoteTarget | null; onClose: () => void }) {
  const { t } = useTranslation();
  // Kept while the sheet slides out.
  const [shown, setShown] = useState(target);
  if (target !== null && target !== shown) setShown(target);
  return (
    <BottomSheet visible={target !== null} onDismiss={onClose} testID="shopping-note-sheet" accessibilityLabel={t('common.close')}>
      {shown !== null ? <NoteForm key={`${shown.itemId ?? ''} ${shown.shopKey}`} target={shown} onClose={onClose} /> : null}
    </BottomSheet>
  );
}

function NoteForm({ target, onClose }: { target: NoteTarget; onClose: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const service = useShopService();
  const changed = useShoppingStore((state) => state.changed);
  const { itemId, shopKey, shopName, itemName } = target;
  const before = target.note ?? EMPTY;
  const [rating, setRating] = useState<Rating | null>(before.rating);
  const [text, setText] = useState(before.note ?? '');
  const [failed, setFailed] = useState(false);
  const empty = rating === null && text.trim().length === 0;

  const write = (note: ShopNote) => (itemId === null ? service.setShopNote(shopKey, note.note ?? '') : service.setItemNote(itemId, shopKey, { rating: note.rating, note: note.note ?? '' }));
  const save = (note: ShopNote) => {
    write(note).then(() => {
      onClose();
      changed();
      useToastStore.getState().show({
        message: t(note.rating === null && (note.note ?? '').trim().length === 0 ? 'shopping.note.removed' : 'shopping.note.saved'),
        tone: 'neutral',
        testID: 'shopping-toast',
        action: {
          label: t('common.undo'),
          testID: 'shopping-undo',
          onPress: () => void write(before).then(changed, () => useToastStore.getState().show({ message: t('shopping.error.save'), tone: 'error' })),
        },
      });
    }, () => setFailed(true));
  };

  return (
    <KeyboardScreen style={styles.body}>
      <Text variant="titleLarge" accessibilityRole="header">
        {itemId === null ? shopName : t('shopping.note.title', { item: itemName, shop: shopName })}
      </Text>
      {itemId !== null ? (
        <>
          <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('shopping.note.body')}
          </Text>
          <View style={styles.chips}>
            {RATINGS.map((value) => (
              <SelectChip key={value} mode="outlined" selected={rating === value} testID={`shopping-note-${value}`} onPress={() => setRating(rating === value ? null : value)}>
                {t(`shopping.note.${value}`)}
              </SelectChip>
            ))}
          </View>
        </>
      ) : null}
      <TextInput
        mode="outlined"
        label={t('shopping.note.label')}
        placeholder={t(itemId === null ? 'shopping.shop.note.placeholder' : 'shopping.note.placeholder')}
        value={text}
        maxLength={SHOP_NOTE_MAX}
        testID="shopping-note-input"
        onChangeText={(value) => {
          setText(value);
          setFailed(false);
        }}
      />
      {failed ? <HelperText type="error">{t('shopping.error.save')}</HelperText> : null}
      <View style={styles.actions}>
        {target.note !== null ? (
          <Button testID="shopping-note-remove" onPress={() => save(EMPTY)}>
            {t('shopping.note.remove')}
          </Button>
        ) : null}
        <Button mode="contained" disabled={empty} testID="shopping-note-save" onPress={() => save({ rating, note: text })}>
          {t('common.save')}
        </Button>
      </View>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  body: { flexShrink: 1, gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
});
