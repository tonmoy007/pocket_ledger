import { launchImageLibraryAsync } from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useCallback } from 'react';

import { MAX_RECEIPT_PARTS } from '@/domain/receipt/receipt-input';
import type { ScanOutcome } from '@/services/receipt-scanner';
import { useReceiptServices } from '@/services/use-services';
import { useReceiptScanStore } from '@/stores/receipt-scan-store';

export type GalleryResult = 'started' | 'cancelled' | 'trimmed' | 'error';

interface ScanFlow {
  /**
   * Reads the photos and opens the review screen.
   * `reorder` lets the photos be put in top-to-bottom order from what they share.
   * `from` says whether the review screen replaces the current one (the camera).
   */
  start(photoUris: readonly string[], options: { reorder: boolean; from: 'tab' | 'camera' }): void;
  /** Lets the user choose receipt photos, then starts the scan. */
  pickFromGallery(from: 'tab' | 'camera'): Promise<GalleryResult>;
  /** Opens the review on a scan that was already read, replacing the camera. */
  review(outcome: ScanOutcome): void;
  /** Drops the scan in progress or under review, with its temporary photos. */
  abandon(): void;
  /** Like `abandon`, but the review then opens the camera again for the same entry. */
  retake(): void;
}

export function useScanFlow(): ScanFlow {
  const router = useRouter();
  const { scanner, images } = useReceiptServices();

  const start = useCallback<ScanFlow['start']>(
    (photoUris, options) => {
      const store = useReceiptScanStore.getState();
      const session = store.begin(photoUris.length, photoUris);
      if (options.from === 'camera') router.replace('/receipt/review');
      else router.push('/receipt/review');

      void scanner.scan(photoUris, { reorder: options.reorder }).then(async (outcome) => {
        const prepared = new Set(outcome.images.map((image) => image.uri));
        // The originals are no longer needed; only the prepared copies are kept for review.
        await images.discard(photoUris.filter((uri) => !prepared.has(uri)));
        if (!useReceiptScanStore.getState().complete(session, outcome)) {
          await images.discard([...prepared]);
        }
      });
    },
    [images, router, scanner],
  );

  const pickFromGallery = useCallback<ScanFlow['pickFromGallery']>(
    async (from) => {
      try {
        const result = await launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsMultipleSelection: true,
          orderedSelection: true,
          selectionLimit: MAX_RECEIPT_PARTS,
          quality: 1,
          exif: false,
        });
        if (result.canceled || result.assets.length === 0) return 'cancelled';
        const uris = result.assets.map((asset) => asset.uri);
        const used = uris.slice(0, MAX_RECEIPT_PARTS);
        await images.discard(uris.slice(MAX_RECEIPT_PARTS));
        // A gallery selection can arrive in any order, so the order is worked out from the text.
        start(used, { reorder: true, from });
        return uris.length > used.length ? 'trimmed' : 'started';
      } catch {
        return 'error';
      }
    },
    [images, start],
  );

  const review = useCallback<ScanFlow['review']>(
    (outcome) => {
      const store = useReceiptScanStore.getState();
      store.complete(store.begin(outcome.images.length, outcome.images.map((image) => image.uri)), outcome);
      router.replace('/receipt/review');
    },
    [router],
  );

  const end = useCallback(
    (how: 'reset' | 'retake') => {
      const store = useReceiptScanStore.getState();
      const temporary = store.outcome?.images.map((image) => image.uri) ?? [];
      store[how]();
      void images.discard(temporary);
    },
    [images],
  );
  const abandon = useCallback(() => end('reset'), [end]);
  const retake = useCallback(() => end('retake'), [end]);

  return { start, pickFromGallery, review, abandon, retake };
}
