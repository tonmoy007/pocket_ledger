import { Platform } from 'react-native';

import type { OcrProvider } from '@/services/receipt-scanner';

import { mlKitOcrProvider } from './mlkit-ocr-provider';
import { visionOcrProvider } from './vision-ocr-provider';

/** Used when the app was built without an engine. The user can still type the receipt in. */
const unavailableOcrProvider: OcrProvider = {
  id: 'none',
  available: false,
  recognize: () => Promise.reject(new Error('No OCR engine is available on this platform')),
};

/**
 * Android reads with ML Kit, iOS with Apple Vision. ML Kit is not used on iOS: it sends usage
 * analytics and iOS has no permission that blocks it (SRS §3, constraint 11).
 */
export function getOcrProvider(): OcrProvider {
  return Platform.OS === 'android' ? mlKitOcrProvider : (visionOcrProvider ?? unavailableOcrProvider);
}
