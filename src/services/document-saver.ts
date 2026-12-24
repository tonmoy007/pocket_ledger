import { requireOptionalNativeModule } from 'expo';

/** The Android side of "Save to phone" (`modules/pocket-files`). */
export interface DocumentSaver {
  /**
   * Opens Android's "save as" screen, then copies the file from the app's cache to the place the user
   * chose. Resolves with the final file name once it is written, or null when the user cancelled.
   */
  saveCopy(path: string, name: string, mimeType: string): Promise<{ readonly name: string } | null>;
}

/** Null on iOS, where the share sheet itself offers "Save to Files", and in a build made before this module. */
export const documentSaver: DocumentSaver | null = requireOptionalNativeModule<DocumentSaver>('PocketFiles');
