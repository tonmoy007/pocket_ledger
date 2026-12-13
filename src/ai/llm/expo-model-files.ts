import { Directory, File, Paths } from 'expo-file-system';

import type { ByteSource } from '@/ai/models/gguf';
import { importedModelSchema, type ImportedModel } from '@/ai/models/imported-model';

import type { ModelFiles, PickedFile } from './model-session';

/**
 * The imported model's files (D-178): `models/<id>.gguf` and its record `models/model.json` in
 * private storage, outside every backup (`allowBackup: false`, and the app's backups hold the
 * database only). The picked file is read in place through the system picker's grant, then copied
 * to `models/import.part`; the record is written last, so a cut-short import leaves no model.
 */
const DIRECTORY = 'models';
const RECORD = 'model.json';
const PART = 'import.part';

const directory = () => new Directory(Paths.document, DIRECTORY);
const recordFile = () => new File(Paths.document, DIRECTORY, RECORD);
const partFile = () => new File(Paths.document, DIRECTORY, PART);
const modelFile = (model: ImportedModel) => new File(Paths.document, DIRECTORY, `${importedModelSchema.shape.id.parse(model.id)}.gguf`);

/** Reads byte ranges through a file handle, opened per read so nothing stays open after a check. */
function fileSource(file: File): ByteSource {
  return {
    size: file.size,
    async read(offset, length) {
      const handle = file.open();
      try {
        handle.offset = offset;
        return await handle.readBytes(length);
      } finally {
        handle.close();
      }
    },
  };
}

function readRecord(): ImportedModel | null {
  const file = recordFile();
  if (!file.exists) return null;
  const parsed = importedModelSchema.safeParse(JSON.parse(file.textSync()));
  return parsed.success ? parsed.data : null;
}

function deleteIfThere(file: File) {
  if (file.exists) file.delete();
}

export const expoModelFiles: ModelFiles = {
  installed() {
    try {
      const model = readRecord();
      if (model === null) return null;
      const file = modelFile(model);
      return file.exists && file.size === model.sizeBytes ? model : null;
    } catch {
      return null;
    }
  },
  path(model) {
    return modelFile(model).uri;
  },
  freeBytes() {
    return Paths.availableDiskSpace;
  },
  async pick(): Promise<PickedFile | null> {
    // GGUF has no registered MIME type, so any file can be picked; the header check decides.
    const picked = await File.pickFileAsync({ mimeTypes: '*/*' });
    if (picked.canceled) return null;
    const source = picked.result;
    return { name: source.name, source: fileSource(source), token: source };
  },
  async copyToPart(picked) {
    directory().create({ intermediates: true, idempotent: true });
    const part = partFile();
    deleteIfThere(part);
    if (!(picked.token instanceof File)) throw new Error('Not a picked file');
    await picked.token.copy(part);
    return fileSource(part);
  },
  async digestPart() {
    return partFile().digest('SHA-256');
  },
  async commit(model) {
    const part = partFile();
    const target = modelFile(model);
    deleteIfThere(target);
    await part.move(target);
    const record = new File(Paths.document, DIRECTORY, `${RECORD}.part`);
    deleteIfThere(record);
    record.create();
    await record.write(JSON.stringify(model));
    deleteIfThere(recordFile());
    await record.move(recordFile());
    // Only now does the older model go: until the record is written it is still the one in use.
    for (const entry of directory().list()) {
      if (entry instanceof File && entry.uri !== target.uri && entry.uri !== recordFile().uri) entry.delete();
    }
  },
  async discardPart() {
    deleteIfThere(partFile());
  },
  async remove() {
    const folder = directory();
    if (!folder.exists) return;
    for (const entry of folder.list()) if (entry instanceof File) entry.delete();
  },
  leftoverBytes() {
    try {
      const folder = directory();
      if (!folder.exists) return 0;
      const keep = readRecord();
      const keepUri = keep === null ? null : modelFile(keep).uri;
      let total = 0;
      for (const entry of folder.list()) {
        if (entry instanceof File && entry.uri !== keepUri && entry.uri !== recordFile().uri) total += entry.size;
      }
      return total;
    } catch {
      return 0;
    }
  },
};
