import { useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { Button, HelperText, Icon, Text, useTheme } from 'react-native-paper';

import { BottomSheet } from '@/components/bottom-sheet';
import { ITEM_ICONS } from '@/domain/shopping/item-icons';
import { itemDisplayName } from '@/domain/shopping/item-list';
import { defaultPicture, isItemPicture, ITEM_PICTURES, type PicturedItem } from '@/domain/shopping/item-pictures';
import { PressableScale } from '@/features/dashboard/motion';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { pickItemPhoto } from '@/services/expo-item-photo';
import { useShoppingService } from '@/services/use-services';

import { ItemPicture } from './item-picture';
import { PICTURE_FILES } from './picture-files';

/** A line icon with the name of a picture shows as that picture, also for who picked it before. */
const CHOICES = [...ITEM_PICTURES, ...ITEM_ICONS.filter((icon) => !isItemPicture(icon))];

/** A picture from the set (D-296), a line icon, the item's own default, or a photo (D-219). A tap saves at once. */
export function IconSheet({ item, image, visible, onClose, onChanged }: { item: PicturedItem & { readonly id: string }; image: string | null; visible: boolean; onClose: () => void; onChanged: () => void }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const service = useShoppingService();
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const [busy, setBusy] = useState(false);
  const plain = { ...item, icon: null };
  const picked = image === null ? (item.icon ?? defaultPicture(plain)) : null;
  const plainPicked = image === null && item.icon === null;

  const run = (work: () => Promise<TranslationKey | null>) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    work()
      .then(setProblem, () => setProblem('shopping.icon.error'))
      .finally(() => setBusy(false));
  };
  const setIcon = (icon: string | null) =>
    run(async () => {
      await service.setIcon(item.id, icon);
      onChanged();
      return null;
    });
  const setPhoto = (from: 'camera' | 'library') =>
    run(async () => {
      const photo = await pickItemPhoto(from);
      if (photo.status === 'cancelled') return null;
      if (photo.status !== 'ready') return photo.status === 'no_camera' ? 'shopping.icon.noCamera' : 'shopping.icon.photoError';
      await service.setImage(item.id, photo.jpegBase64);
      onChanged();
      return null;
    });

  return (
    <BottomSheet visible={visible} onDismiss={onClose} testID="shopping-icon-sheet" accessibilityLabel={t('common.close')}>
      <Text variant="titleLarge" accessibilityRole="header">
        {t('shopping.icon.title', { name: itemDisplayName(item, language) })}
      </Text>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.grid}>
        <View style={styles.cell}>
        <PressableScale
          style={[styles.tile, { borderColor: plainPicked ? theme.colors.primary : theme.colors.outlineVariant }]}
          accessibilityRole="button"
          accessibilityLabel={t('shopping.icon.default')}
          accessibilityState={{ selected: plainPicked }}
          testID="shopping-icon-default"
          onPress={() => setIcon(null)}>
          <ItemPicture item={plain} size={36} />
        </PressableScale>
        </View>
        {CHOICES.map((icon, index) => {
          const selected = !plainPicked && icon === picked;
          return (
            <View key={icon} style={styles.cell}>
            <PressableScale
              style={[styles.tile, { borderColor: selected ? theme.colors.primary : theme.colors.outlineVariant, backgroundColor: selected ? theme.colors.primaryContainer : theme.colors.surface }]}
              accessibilityRole="button"
              accessibilityLabel={t('shopping.icon.option', { n: String(index + 1), name: icon.replace(/-/g, ' ') })}
              accessibilityState={{ selected }}
              testID={`shopping-icon-${icon}`}
              onPress={() => setIcon(icon)}>
              {isItemPicture(icon) ? <Image source={PICTURE_FILES[icon]} style={styles.choice} /> : <Icon source={icon} size={26} color={theme.colors.onSurface} />}
            </PressableScale>
            </View>
          );
        })}
      </ScrollView>
      {problem !== null ? (
        <HelperText type="error" testID="shopping-icon-error">
          {t(problem)}
        </HelperText>
      ) : null}
      <View style={styles.photos}>
        <Button mode="outlined" icon="camera-outline" style={styles.flex} disabled={busy} testID="shopping-photo-take" onPress={() => setPhoto('camera')}>
          {t('shopping.icon.take')}
        </Button>
        <Button mode="outlined" icon="image-outline" style={styles.flex} disabled={busy} testID="shopping-photo-choose" onPress={() => setPhoto('library')}>
          {t('shopping.icon.choose')}
        </Button>
      </View>
      <Button testID="shopping-icon-done" onPress={onClose}>
        {t('common.done')}
      </Button>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0, maxHeight: 300, marginVertical: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  /** `PressableScale` fills its parent, so the cell gives it its size. */
  cell: { width: 50, height: 50 },
  tile: { width: 50, height: 50, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  choice: { width: 32, height: 32 },
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 },
  flex: { flexGrow: 1 },
});
