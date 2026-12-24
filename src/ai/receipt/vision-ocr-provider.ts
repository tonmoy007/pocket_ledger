import { requireOptionalNativeModule } from 'expo';

import type { OcrProvider } from '@/services/receipt-scanner';

import { toOcrPage } from './vision-page';

interface ReceiptTextModule {
  recognize(uri: string): Promise<unknown>;
}

/** Apple Vision through our own module `modules/receipt-text`. Null where the app has no such module. */
const receiptText = requireOptionalNativeModule<ReceiptTextModule>('ReceiptText');

/**
 * Apple's on-device text recognition, part of iOS. It needs no model in the app, no Apple
 * Intelligence and no connection (SRS §3, constraint 11).
 */
export const visionOcrProvider: OcrProvider | null = receiptText && {
  id: 'apple-vision-latin',
  available: true,
  recognize: async (image) => toOcrPage(await receiptText.recognize(image.uri)),
};
