import { Directory, File, Paths } from 'expo-file-system';

import type { CatalogModel } from '@/ai/models/catalog';

import type { ModelFiles } from './model-session';

const DIRECTORY = 'models';
const SAFE_NAME = /^[A-Za-z0-9._-]+\.gguf$/;

function safe(model: CatalogModel): string {
  if (!SAFE_NAME.test(model.fileName)) throw new Error('Unsafe model file name');
  return model.fileName;
}

const bundledFile = (model: CatalogModel) => new File(Paths.bundle, DIRECTORY, safe(model));
const copiedFile = (model: CatalogModel) => new File(Paths.document, DIRECTORY, safe(model));
/** The copy while it is being written: a copy cut short never sits under the real name. */
const partFile = (model: CatalogModel) => new File(Paths.document, DIRECTORY, `${safe(model)}.part`);

/**
 * The bundled model (D-160): an uncompressed APK asset (`assets/models/`, plugins/with-bundled-model.js),
 * copied once into private storage so llama.rn can map it. Private storage is outside every backup
 * (`allowBackup: false`, and the app's backups hold the database only).
 */
export const expoModelFiles: ModelFiles = {
  bundled(model) {
    try {
      return bundledFile(model).exists;
    } catch {
      return false;
    }
  },
  copiedSize(model) {
    try {
      const file = copiedFile(model);
      return file.exists ? file.size : null;
    } catch {
      return null;
    }
  },
  path(model) {
    return copiedFile(model).uri;
  },
  freeBytes() {
    return Paths.availableDiskSpace;
  },
  async copy(model) {
    new Directory(Paths.document, DIRECTORY).create({ intermediates: true, idempotent: true });
    const target = copiedFile(model);
    const part = partFile(model);
    if (target.exists) target.delete();
    if (part.exists) part.delete();
    await bundledFile(model).copy(part);
    await part.move(target);
  },
  async remove(model) {
    for (const file of [copiedFile(model), partFile(model)]) if (file.exists) file.delete();
  },
};
