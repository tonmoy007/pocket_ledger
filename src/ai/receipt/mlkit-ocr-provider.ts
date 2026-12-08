import TextRecognition, { TextRecognitionScript, type TextLine } from '@react-native-ml-kit/text-recognition';

import type { OcrLine } from '@/domain/receipt/types';
import type { OcrProvider } from '@/services/receipt-scanner';

function angleOf(line: TextLine): number | undefined {
  const [topLeft, topRight] = line.cornerPoints ?? [];
  if (!topLeft || !topRight) return undefined;
  const angle = (Math.atan2(topRight.y - topLeft.y, topRight.x - topLeft.x) * 180) / Math.PI;
  return Number.isFinite(angle) ? angle : undefined;
}

/**
 * Google ML Kit Text Recognition v2, Latin script, with the model bundled in the app.
 * Recognition runs on the device. ML Kit also tries to send usage analytics to Google;
 * Android release builds have no network permission, which is what stops that.
 */
export const mlKitOcrProvider: OcrProvider = {
  id: 'mlkit-latin',
  available: true,
  async recognize(image) {
    const result = await TextRecognition.recognize(image.uri, TextRecognitionScript.LATIN);
    const lines: OcrLine[] = [];
    for (const block of result.blocks) {
      for (const line of block.lines) {
        if (!line.frame) continue;
        const angleDeg = angleOf(line);
        lines.push({
          text: line.text,
          left: line.frame.left,
          top: line.frame.top,
          width: line.frame.width,
          height: line.frame.height,
          ...(angleDeg === undefined ? {} : { angleDeg }),
        });
      }
    }
    return { width: image.width, height: image.height, lines };
  },
};
