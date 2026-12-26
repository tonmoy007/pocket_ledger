import { useRef } from 'react';
import { Image, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { Icon, Text, TouchableRipple } from 'react-native-paper';
import { FadeIn, ReduceMotion } from 'react-native-reanimated';

import { MotionView } from '@/components/motion-view';
import type { StripPhoto } from '@/domain/receipt/scan-session';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { PreparedImage } from '@/services/receipt-scanner';
import { DURATION } from '@/theme/motion';
import { useAppColors } from '@/theme/theme';

const TILE_HEIGHT = 64;
const TILE_WIDTH = 48;

export interface PhotoStripProps {
  readonly photos: readonly StripPhoto[];
  readonly imageOf: (id: string) => PreparedImage | null;
  /** The shop's name was not read, so the top of the receipt may be missing. */
  readonly topMissing: boolean;
  readonly disabled: boolean;
  readonly onPhoto: (id: string) => void;
  /** Asks for a photo to go before the photo at `index`. */
  readonly onMissing: (index: number) => void;
}

/**
 * The photos taken so far, in receipt order, with a marked place wherever a part is missing. It
 * answers "how much is scanned" and "what was missed", and each tile is the way to fix it.
 */
export function PhotoStrip({ photos, imageOf, topMissing, disabled, onPhoto, onMissing }: PhotoStripProps) {
  const { t, language } = useTranslation();
  const colors = useAppColors();
  const scroll = useRef<ScrollViewInstance>(null);
  const number = (value: number) => formatCount(value, language);

  const missing = (index: number, label: string, spoken: string) => (
    <TouchableRipple
      key={`missing-${index}`}
      borderless
      disabled={disabled}
      style={[styles.missing, { backgroundColor: colors.pendingContainer, borderColor: colors.pending }]}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      testID={`capture-missing-${index}`}
      onPress={() => onMissing(index)}>
      <View style={styles.missingInner}>
        <Icon source="camera-plus" size={18} color={colors.onPendingContainer} />
        <Text variant="labelSmall" maxFontSizeMultiplier={1.2} numberOfLines={2} style={[styles.missingText, { color: colors.onPendingContainer }]}>
          {label}
        </Text>
      </View>
    </TouchableRipple>
  );

  return (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.strip}
      contentContainerStyle={styles.content}
      onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
      testID="capture-strip">
      {topMissing && photos.length > 0 ? missing(0, t('capture.strip.top'), t('capture.strip.top.label')) : null}
      {photos.map((photo, index) => {
        const image = imageOf(photo.id);
        const scale = image ? TILE_WIDTH / Math.max(1, image.width) : 1;
        const unread = photo.rowCount === 0;
        return [
          photo.gapAbove
            ? missing(index, t('capture.strip.gap'), t('capture.strip.gap.label', { above: number(index), below: number(index + 1) }))
            : null,
          <MotionView key={photo.id} entering={FadeIn.duration(DURATION.list).reduceMotion(ReduceMotion.System)}>
            <TouchableRipple
              borderless
              disabled={disabled}
              style={[styles.photo, { borderColor: unread ? colors.pending : colors.outline, backgroundColor: colors.surfaceVariant }]}
              accessibilityRole="button"
              accessibilityLabel={t(unread ? 'capture.strip.photo.unread' : 'capture.strip.photo', { n: number(index + 1), lines: number(photo.rowCount) })}
              testID={`capture-photo-${index}`}
              onPress={() => onPhoto(photo.id)}>
              <View style={styles.photoInner}>
                {image ? (
                  <Image
                    source={{ uri: image.uri }}
                    accessibilityIgnoresInvertColors
                    style={[
                      styles.image,
                      { width: TILE_WIDTH, height: image.height * scale, top: -photo.crop.top * image.height * scale },
                    ]}
                  />
                ) : null}
                <View style={[styles.badge, { backgroundColor: unread ? colors.pendingContainer : colors.surface }]}>
                  {unread ? (
                    <Icon source="alert" size={14} color={colors.onPendingContainer} />
                  ) : (
                    <Text variant="labelSmall" maxFontSizeMultiplier={1.2} style={[styles.number, { color: colors.onSurface }]}>
                      {number(index + 1)}
                    </Text>
                  )}
                </View>
              </View>
            </TouchableRipple>
          </MotionView>,
        ];
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  strip: { flexGrow: 0, alignSelf: 'stretch' },
  content: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: 6 },
  photo: { width: TILE_WIDTH, height: TILE_HEIGHT, borderRadius: 8, borderWidth: 1, overflow: 'hidden' },
  photoInner: { flex: 1, overflow: 'hidden' },
  image: { position: 'absolute', left: 0 },
  badge: { position: 'absolute', left: 3, bottom: 3, minWidth: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  number: { fontVariant: ['tabular-nums'] },
  missing: { width: 72, height: TILE_HEIGHT, borderRadius: 8, borderWidth: 1, borderStyle: 'dashed' },
  missingInner: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 4 },
  missingText: { textAlign: 'center' },
});
