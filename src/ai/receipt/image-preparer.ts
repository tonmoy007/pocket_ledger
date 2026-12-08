import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import type { ImagePreparer } from '@/services/receipt-scanner';

/** Wide enough for small receipt print, small enough to read quickly and store cheaply. */
const MAX_WIDTH = 1600;
const JPEG_QUALITY = 0.85;

export const expoImagePreparer: ImagePreparer = {
  async prepare(uri) {
    // Rendering applies the photo's orientation, so the saved file is upright.
    const upright = await ImageManipulator.manipulate(uri).renderAsync();
    let sized = upright;
    try {
      if (upright.width > MAX_WIDTH) {
        sized = await ImageManipulator.manipulate(upright).resize({ width: MAX_WIDTH }).renderAsync();
      }
      const saved = await sized.saveAsync({ format: SaveFormat.JPEG, compress: JPEG_QUALITY });
      return { uri: saved.uri, width: saved.width, height: saved.height };
    } finally {
      // Full-size bitmaps are large; free them now instead of waiting for garbage collection.
      if (sized !== upright) sized.release();
      upright.release();
    }
  },
};
