import { Image, StyleSheet, View } from 'react-native';

import type { RowBox } from '@/domain/receipt/types';
import type { PreparedImage } from '@/services/receipt-scanner';

const PAD_ROWS = 1.2;
const MAX_HEIGHT = 140;

/**
 * The strip of a receipt photo that a line was read from, with the line outlined, so the user
 * can check it against the print without finding the paper or zooming a whole photo.
 */
export function RowCrop({ image, box, width, outline }: { image: PreparedImage; box: RowBox; width: number; outline: string }) {
  const rowHeight = Math.max(1, box.bottom - box.top);
  const padY = rowHeight * PAD_ROWS;
  const padX = rowHeight;
  const left = Math.max(0, box.left - padX);
  const right = Math.min(image.width, box.right + padX);
  const top = Math.max(0, box.top - padY);
  const bottom = Math.min(image.height, box.bottom + padY);
  const scale = width / Math.max(1, right - left);
  const height = Math.min(MAX_HEIGHT, (bottom - top) * scale);

  return (
    <View style={[styles.frame, { width, height }]} accessibilityIgnoresInvertColors importantForAccessibility="no-hide-descendants">
      <Image
        source={{ uri: image.uri }}
        style={{
          position: 'absolute',
          width: image.width * scale,
          height: image.height * scale,
          left: -left * scale,
          top: -top * scale,
        }}
      />
      <View
        style={[
          styles.outline,
          {
            borderColor: outline,
            left: (box.left - left) * scale - 3,
            top: (box.top - top) * scale - 3,
            width: (box.right - box.left) * scale + 6,
            height: rowHeight * scale + 6,
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
    borderRadius: 8,
    backgroundColor: '#000000',
  },
  outline: {
    position: 'absolute',
    borderWidth: 2,
    borderRadius: 4,
  },
});
