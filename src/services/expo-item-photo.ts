import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync, type ImagePickerOptions } from 'expo-image-picker';

import { expoReceiptImageStore } from './receipt-image-store';
import { MAX_IMAGE_BASE64 } from './shopping-service';

/** Sharp at the largest size an item is drawn (56 dp on a 3x screen is 168 px). */
const SIDE = 256;
/** Tried in order until the photo fits; a square of this side fits at the first one nearly always. */
const QUALITIES = [0.7, 0.5, 0.3] as const;

const OPTIONS: ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1, exif: false };

export type ItemPhotoResult = { readonly status: 'ready'; readonly jpegBase64: string } | { readonly status: 'cancelled' | 'no_camera' | 'error' };

async function shrink(uri: string): Promise<string | null> {
  const upright = await ImageManipulator.manipulate(uri).renderAsync();
  const side = Math.min(upright.width, upright.height);
  const square = await ImageManipulator.manipulate(upright)
    .crop({ originX: Math.floor((upright.width - side) / 2), originY: Math.floor((upright.height - side) / 2), width: side, height: side })
    .resize({ width: SIDE, height: SIDE })
    .renderAsync();
  try {
    for (const compress of QUALITIES) {
      const saved = await square.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
      await expoReceiptImageStore.discard([saved.uri]);
      if (saved.base64 !== undefined && saved.base64.length <= MAX_IMAGE_BASE64) return saved.base64;
    }
    return null;
  } finally {
    square.release();
    upright.release();
  }
}

/**
 * A photo for an item (D-219): taken or chosen by the user, cut to a square and shrunk to 256 px.
 * Only the small copy is kept, inside the encrypted database; the temporary files are removed.
 */
export async function pickItemPhoto(from: 'camera' | 'library'): Promise<ItemPhotoResult> {
  try {
    if (from === 'camera' && !(await requestCameraPermissionsAsync()).granted) return { status: 'no_camera' };
    const result = from === 'camera' ? await launchCameraAsync(OPTIONS) : await launchImageLibraryAsync(OPTIONS);
    const asset = result.canceled ? undefined : result.assets[0];
    if (asset === undefined) return { status: 'cancelled' };
    const jpegBase64 = await shrink(asset.uri);
    await expoReceiptImageStore.discard([asset.uri]);
    return jpegBase64 === null ? { status: 'error' } : { status: 'ready', jpegBase64 };
  } catch {
    return { status: 'error' };
  }
}
