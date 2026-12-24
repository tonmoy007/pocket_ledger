import { Directory, Paths } from 'expo-file-system';

import { appModelSession } from '@/ai/llm/app-model';
import { SAFETY_SLOTS } from '@/domain/money/currency-change';

import { SAFETY_COPY_FOLDER, expoSafetyVault } from './expo-safety-vault';
import { BACKUP_CACHE_FOLDERS } from './expo-backup-platform';
import { RECEIPT_PHOTO_FOLDER } from './receipt-image-store';
import type { ResetFiles } from './reset-service';

/** Where the camera, the photo picker and the image resizer leave their temporary copies. */
const PHOTO_CACHE_FOLDERS = ['Camera', 'ImagePicker', 'ImageManipulator'];

function deleteFolder(directory: Directory): void {
  if (directory.exists) directory.delete();
}

/** Deletes every folder even when one fails, then says so. */
function deleteFolders(root: Directory, names: readonly string[]): void {
  let failure: unknown = null;
  for (const name of names) {
    try {
      deleteFolder(new Directory(root, name));
    } catch (error) {
      failure ??= error;
    }
  }
  if (failure !== null) throw failure;
}

export const expoResetFiles: ResetFiles = {
  removals: [
    async () => deleteFolders(Paths.document, [RECEIPT_PHOTO_FOLDER]),
    async () => {
      // The keys first: without them the copy made before a change of currency is unreadable.
      for (const slot of SAFETY_SLOTS) await expoSafetyVault.removeKey(slot);
      deleteFolders(Paths.document, [SAFETY_COPY_FOLDER]);
    },
    async () => deleteFolders(Paths.cache, [...BACKUP_CACHE_FOLDERS, ...PHOTO_CACHE_FOLDERS]),
    // The imported model: unloaded from memory, then its file and record.
    () => appModelSession().remove(),
  ],
};
