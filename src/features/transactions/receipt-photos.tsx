import { useMemo, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Icon, IconButton, Text, useTheme } from 'react-native-paper';
import { FadeIn, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MotionView } from '@/components/motion-view';
import type { ReceiptPhoto } from '@/domain/transaction/transaction';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { receiptPhotoUri } from '@/services/receipt-image-store';

interface ResolvedPhoto extends ReceiptPhoto {
  readonly uri: string | null;
}

/**
 * The photos a receipt entry was read from, as a strip of thumbnails; tap one to see it full size
 * and step through the others. Photos are private files, never shared from here.
 */
export function ReceiptPhotos({ photos, partCount }: { photos: readonly ReceiptPhoto[]; partCount: number }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const [open, setOpen] = useState<number | null>(null);
  const resolved = useMemo<ResolvedPhoto[]>(() => photos.map((photo) => ({ ...photo, uri: receiptPhotoUri(photo.path) })), [photos]);

  if (resolved.length === 0) {
    return (
      <View style={styles.note} testID="detail-receipt-no-photos">
        <Icon source="image-off-outline" size={16} color={theme.colors.onSurfaceVariant} />
        <Text variant="bodySmall" style={[styles.flex, { color: theme.colors.onSurfaceVariant }]}>
          {partCount > 0 ? t('detail.photos.notKept') : t('detail.photos.none')}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.block}>
      <Text variant="labelLarge" style={{ color: theme.colors.onSurfaceVariant }}>
        {t(resolved.length === 1 ? 'detail.photos.title.one' : 'detail.photos.title', { n: formatCount(resolved.length, language) })}
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip} testID="detail-receipt-photos">
        {resolved.map((photo, index) => {
          const label = t('detail.photos.part', { n: formatCount(photo.partNo, language), total: formatCount(resolved.length, language) });
          return (
            <Pressable
              key={photo.path}
              accessibilityRole="imagebutton"
              accessibilityLabel={label}
              accessibilityHint={t('detail.photos.openHint')}
              disabled={photo.uri === null}
              testID={`detail-receipt-photo-${photo.partNo}`}
              onPress={() => setOpen(index)}
              style={[styles.thumb, { backgroundColor: theme.colors.surfaceVariant, borderColor: theme.colors.outlineVariant }]}>
              {photo.uri !== null ? (
                <Image source={{ uri: photo.uri }} style={styles.thumbImage} resizeMode="cover" accessibilityIgnoresInvertColors />
              ) : (
                <View style={styles.missing}>
                  <Icon source="image-broken-variant" size={22} color={theme.colors.onSurfaceVariant} />
                  <Text variant="labelSmall" style={[styles.center, { color: theme.colors.onSurfaceVariant }]}>
                    {t('detail.photos.missing')}
                  </Text>
                </View>
              )}
              <View style={[styles.badge, { backgroundColor: theme.colors.inverseSurface }]}>
                <Text variant="labelSmall" style={{ color: theme.colors.inverseOnSurface }}>
                  {formatCount(photo.partNo, language)}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
      <PhotoViewer photos={resolved} index={open} onIndex={setOpen} />
    </View>
  );
}

function PhotoViewer({ photos, index, onIndex }: { photos: readonly ResolvedPhoto[]; index: number | null; onIndex: (index: number | null) => void }) {
  const { t, language } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const photo = index === null ? undefined : photos[index];
  const close = () => onIndex(null);
  const step = (by: number) => {
    if (index === null) return;
    const next = index + by;
    if (next >= 0 && next < photos.length) onIndex(next);
  };
  // Fit the photo inside the screen, keeping its shape.
  const maxWidth = width;
  const maxHeight = height - insets.top - insets.bottom - 128;
  const scale = photo ? Math.min(maxWidth / photo.width, maxHeight / photo.height) : 1;

  return (
    <Modal visible={photo !== undefined} animationType="fade" onRequestClose={close} statusBarTranslucent transparent={false}>
      <View style={[styles.viewer, { paddingTop: insets.top, paddingBottom: insets.bottom }]} testID="detail-photo-viewer">
        <View style={styles.viewerBar}>
          <Text variant="titleMedium" style={styles.viewerText}>
            {photo && index !== null
              ? t('detail.photos.part', { n: formatCount(index + 1, language), total: formatCount(photos.length, language) })
              : ''}
          </Text>
          <IconButton hitSlop={8} icon="close" iconColor="#fff" accessibilityLabel={t('common.close')} testID="detail-photo-close" onPress={close} />
        </View>
        <View style={styles.viewerBody}>
          {photo?.uri ? (
            <MotionView key={photo.path} entering={FadeIn.duration(180).reduceMotion(ReduceMotion.System)}>
              <Image
                source={{ uri: photo.uri }}
                style={{ width: photo.width * scale, height: photo.height * scale }}
                resizeMode="contain"
                accessibilityIgnoresInvertColors
                accessibilityLabel={t('detail.photos.part', { n: formatCount((index ?? 0) + 1, language), total: formatCount(photos.length, language) })}
              />
            </MotionView>
          ) : null}
        </View>
        <View style={styles.viewerBar}>
          <IconButton
            hitSlop={8}
            icon="chevron-left"
            iconColor="#fff"
            disabled={index === null || index === 0}
            accessibilityLabel={t('detail.photos.previous')}
            testID="detail-photo-previous"
            onPress={() => step(-1)}
          />
          <IconButton
            hitSlop={8}
            icon="chevron-right"
            iconColor="#fff"
            disabled={index === null || index >= photos.length - 1}
            accessibilityLabel={t('detail.photos.next')}
            testID="detail-photo-next"
            onPress={() => step(1)}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  block: { gap: 8 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  strip: { gap: 8, paddingVertical: 2 },
  thumb: { width: 72, height: 96, borderRadius: 12, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  thumbImage: { width: '100%', height: '100%' },
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, padding: 4 },
  badge: { position: 'absolute', right: 4, bottom: 4, minWidth: 20, paddingHorizontal: 5, borderRadius: 10, alignItems: 'center' },
  viewer: { flex: 1, backgroundColor: '#000' },
  viewerBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, minHeight: 56 },
  viewerText: { color: '#fff', paddingLeft: 12 },
  viewerBody: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
