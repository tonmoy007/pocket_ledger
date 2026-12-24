import { Directory, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';

import type { SafetySlot } from '@/domain/money/currency-change';

import type { SafetyVault } from './currency-service';
import { expoBackupPlatform, toPlainPath } from './expo-backup-platform';

/** In documents, not the cache: the system may empty the cache before the seven days are over. */
export const SAFETY_COPY_FOLDER = 'currency-copy';
const options: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const keyId = (slot: SafetySlot) => `pocketledger.currency-copy-key.${slot}`;

export const expoSafetyVault: SafetyVault = {
  files: expoBackupPlatform.files,
  path(slot) {
    const folder = new Directory(Paths.document, SAFETY_COPY_FOLDER);
    folder.create({ intermediates: true, idempotent: true });
    return `${toPlainPath(folder.uri)}/before-${slot}.plbackup`;
  },
  readKey: (slot) => SecureStore.getItemAsync(keyId(slot), options),
  writeKey: (slot, keyHex) => SecureStore.setItemAsync(keyId(slot), keyHex, options),
  removeKey: (slot) => SecureStore.deleteItemAsync(keyId(slot), options),
  randomKeyHex: () => expoBackupPlatform.randomKeyHex(),
  scratchPath: () => expoBackupPlatform.scratchPath(),
  scratchOpener: expoBackupPlatform.scratchOpener,
  appVersion: expoBackupPlatform.appVersion,
};
