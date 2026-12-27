import { useEffect, useState } from 'react';
import { BackHandler, Image, StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { FadeIn, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MotionView } from '@/components/motion-view';
import type { Crop } from '@/domain/receipt/photo-crop';
import type { StripPhoto } from '@/domain/receipt/scan-session';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { PreparedImage } from '@/services/receipt-scanner';
import { DURATION } from '@/theme/motion';
import { useAppColors } from '@/theme/theme';

import { CropFrame } from './crop-frame';

export interface PhotoEditorProps {
  readonly photo: StripPhoto;
  readonly image: PreparedImage;
  /** Position in the receipt, from 1. */
  readonly number: number;
  readonly onCrop: (crop: Crop) => void;
  readonly onRetake: () => void;
  readonly onRemove: () => void;
  readonly onClose: () => void;
}

/** One photo of the scan, large: move its top and bottom edges, take it again, or remove it. */
export function PhotoEditor({ photo, image, number, onCrop, onRetake, onRemove, onClose }: PhotoEditorProps) {
  const { t, language } = useTranslation();
  const colors = useAppColors();
  const insets = useSafeAreaInsets();
  const [area, setArea] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [onClose]);

  const scale = Math.min(area.width / Math.max(1, image.width), area.height / Math.max(1, image.height));
  const shown = { width: image.width * scale, height: image.height * scale };

  return (
    <MotionView
      entering={FadeIn.duration(DURATION.sheet).reduceMotion(ReduceMotion.System)}
      style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}
      accessibilityViewIsModal
      testID="capture-editor">
      <View style={styles.header}>
        <Text variant="titleMedium">{t('capture.editor.title', { n: formatCount(number, language) })}</Text>
        <Text variant="bodySmall" style={[styles.centred, { color: colors.onSurfaceVariant }]}>
          {t('capture.editor.body')}
        </Text>
      </View>
      <View style={styles.area} onLayout={({ nativeEvent }) => setArea(nativeEvent.layout)}>
        {shown.height > 0 ? (
          <View style={shown}>
            <Image source={{ uri: image.uri }} style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />
            <CropFrame crop={photo.crop} height={shown.height} onChange={onCrop} testID="capture-editor-frame" />
          </View>
        ) : null}
      </View>
      <Text variant="labelLarge" style={styles.centred} accessibilityLiveRegion="polite" testID="capture-editor-lines">
        {photo.rowCount === 0 ? t('capture.editor.unread') : t('capture.editor.lines', { n: formatCount(photo.rowCount, language) })}
      </Text>
      <View style={styles.actions}>
        <Button mode="text" icon="delete-outline" textColor={colors.error} testID="capture-editor-remove" onPress={onRemove}>
          {t('capture.editor.remove')}
        </Button>
        <Button mode="outlined" icon="camera-retake" testID="capture-editor-retake" onPress={onRetake}>
          {t('capture.editor.retake')}
        </Button>
        <Button mode="contained" testID="capture-editor-close" onPress={onClose}>
          {t('capture.editor.close')}
        </Button>
      </View>
    </MotionView>
  );
}

const styles = StyleSheet.create({
  screen: { ...StyleSheet.absoluteFill, gap: 12, paddingHorizontal: 16 },
  header: { alignItems: 'center', gap: 4 },
  centred: { textAlign: 'center' },
  area: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 8 },
});
