import { Directory, File, Paths } from 'expo-file-system';

import type { ReceiptImageStore } from './receipt-service';

export const RECEIPT_PHOTO_FOLDER = 'receipts';
const SAFE_ID = /^[A-Za-z0-9-]{1,64}$/;

function receiptDirectory(receiptId: string): Directory {
  if (!SAFE_ID.test(receiptId)) {
    throw new Error('Receipt id is not safe to use as a directory name');
  }
  return new Directory(Paths.document, RECEIPT_PHOTO_FOLDER, receiptId);
}

/**
 * Receipt photos in the app's private document directory. They are not encrypted
 * (SRS §8.6) and are excluded from Android backups by `allowBackup: false`.
 */
export const expoReceiptImageStore: ReceiptImageStore = {
  async persist(receiptId, uris) {
    const directory = receiptDirectory(receiptId);
    directory.create({ intermediates: true, idempotent: true });
    const paths: string[] = [];
    for (const [index, uri] of uris.entries()) {
      const name = `part-${index + 1}.jpg`;
      const target = new File(directory, name);
      if (target.exists) target.delete();
      await new File(uri).copy(target);
      paths.push(`${RECEIPT_PHOTO_FOLDER}/${receiptId}/${name}`);
    }
    return paths;
  },

  async remove(receiptId) {
    try {
      const directory = receiptDirectory(receiptId);
      if (directory.exists) directory.delete();
    } catch {
      // Best effort: a leftover private file must not block the user.
    }
  },

  async discard(uris) {
    for (const uri of uris) {
      try {
        const file = new File(uri);
        if (file.exists) file.delete();
      } catch {
        // Best effort: temporary files live in the cache directory.
      }
    }
  },
};

/** Stored receipt photo paths look like `receipts/<receipt id>/part-<n>.jpg`. */
const PHOTO_PATH = /^receipts\/[A-Za-z0-9-]{1,64}\/part-[1-9][0-9]?\.jpg$/;

/**
 * The file URI of a kept receipt photo, or null when the path is not one this app writes (a
 * restored backup is checked like any other input) or the file is gone, for example after a restore
 * on another phone (backups do not carry photos).
 */
export function receiptPhotoUri(path: string): string | null {
  if (!PHOTO_PATH.test(path)) return null;
  try {
    const file = new File(Paths.document, path);
    return file.exists ? file.uri : null;
  } catch {
    return null;
  }
}
