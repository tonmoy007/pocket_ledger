import { toLocalDate } from '@/domain/date/local-date';
import { buildReceiptCandidate, type ReceiptCandidate } from '@/domain/receipt/build-candidate';
import { FULL_CROP, cropOnPhoto, type CameraFrame, type Crop } from '@/domain/receipt/photo-crop';
import {
  acceptGap,
  addFrame,
  cropPhoto,
  framesInUse,
  keptFrameIds,
  placePhoto,
  removePhoto,
  startScanSession,
  toCandidate,
  type PhotoPlace,
  type ScanSessionState,
} from '@/domain/receipt/scan-session';
import type { OcrPage } from '@/domain/receipt/types';
import { systemClock, type Clock } from '@/utils/clock';

/** On-device text recognition. Replaceable: nothing outside the adapter knows the engine. */
export interface OcrProvider {
  /** Engine name, stored for diagnostics only. */
  readonly id: string;
  /** False when no approved engine exists on this platform. */
  readonly available: boolean;
  recognize(image: PreparedImage): Promise<OcrPage>;
}

export interface PreparedImage {
  readonly uri: string;
  readonly width: number;
  readonly height: number;
}

/** Brings a photo upright and down to a size that is quick to read and cheap to keep. */
export interface ImagePreparer {
  prepare(uri: string): Promise<PreparedImage>;
}

/**
 * `ok`: text was read. `no_text`: the engine ran but found nothing.
 * `unavailable`: no engine on this platform. `error`: preparing or reading a photo failed.
 */
export type ScanFailure = 'none' | 'no_text' | 'unavailable' | 'error';

export interface ScanOutcome {
  readonly failure: ScanFailure;
  readonly candidate: ReceiptCandidate;
  /** The prepared photos, top to bottom. Temporary files until the receipt is saved. */
  readonly images: readonly PreparedImage[];
}

export interface ReceiptScanner {
  /**
   * Reads one receipt from one or more photos. Never throws.
   * Pass `reorder` for photos that may not be in top-to-bottom order (a gallery selection).
   */
  scan(photoUris: readonly string[], options?: { readonly reorder?: boolean }): Promise<ScanOutcome>;
  startLive(files: TemporaryFiles): LiveScan;
}

export interface TemporaryFiles {
  discard(uris: readonly string[]): Promise<void>;
}

export type LiveFailure = 'none' | 'unavailable' | 'error' | 'closed';

export interface LiveScanStep {
  readonly failure: LiveFailure;
  readonly session: ScanSessionState;
}

export interface LiveScan {
  readonly session: ScanSessionState;
  /** The prepared photo behind a frame id, for showing it. */
  photo(id: string): PreparedImage | null;
  /** Reads a photo the camera took by itself. Only the text inside `frame` counts. */
  add(photoUri: string, frame?: CameraFrame): Promise<LiveScanStep>;
  /** Reads a photo the user took for one place in the receipt. Kept without text where no engine exists. */
  place(photoUri: string, place: PhotoPlace, frame?: CameraFrame): Promise<LiveScanStep>;
  remove(id: string): Promise<ScanSessionState>;
  crop(id: string, crop: Crop): Promise<ScanSessionState>;
  /** Drops every photo and starts from nothing. */
  restart(): Promise<ScanSessionState>;
  continuePastGap(): Promise<ScanSessionState>;
  finish(): Promise<ScanOutcome>;
  abandon(): Promise<void>;
}

export interface ReceiptScannerDeps {
  readonly ocr: OcrProvider;
  readonly preparer: ImagePreparer;
  readonly clock?: Clock;
}

export function createReceiptScanner(deps: ReceiptScannerDeps): ReceiptScanner {
  const clock = deps.clock ?? systemClock;

  return {
    async scan(photoUris, options = {}) {
      const today = toLocalDate(clock());
      const empty = buildReceiptCandidate([], today);

      const images: PreparedImage[] = [];
      try {
        for (const uri of photoUris) {
          images.push(await deps.preparer.prepare(uri));
        }
      } catch {
        // Fall back to the photos as taken so the user can still keep them with a typed-in receipt.
        return { failure: 'error', candidate: empty, images };
      }

      if (!deps.ocr.available) {
        return { failure: 'unavailable', candidate: empty, images };
      }

      const pages: OcrPage[] = [];
      try {
        // One photo at a time: recognition is memory-hungry on low-end phones.
        for (const image of images) {
          pages.push(await deps.ocr.recognize(image));
        }
      } catch {
        return { failure: 'error', candidate: empty, images };
      }

      const candidate = buildReceiptCandidate(pages, today, { reorder: options.reorder === true });
      const ordered = candidate.partOrder.flatMap((index) => images[index] ?? []);
      return { failure: candidate.rows.length === 0 ? 'no_text' : 'none', candidate, images: ordered };
    },

    startLive(files) {
      let session = startScanSession(toLocalDate(clock()));
      const images = new Map<string, PreparedImage>();
      let closed = false;
      let outcome: ScanOutcome | null = null;
      let queue: Promise<unknown> = Promise.resolve();

      const run = <T>(task: () => Promise<T>): Promise<T> => {
        const next = queue.then(task);
        queue = next.catch(() => undefined);
        return next;
      };

      const drop = async (uris: readonly string[]): Promise<void> => {
        if (uris.length === 0) return;
        try {
          await files.discard(uris);
        } catch {
          return;
        }
      };

      const release = async (): Promise<void> => {
        const inUse = new Set(framesInUse(session));
        const unused = [...images.keys()].filter((id) => !inUse.has(id));
        for (const id of unused) images.delete(id);
        await drop(unused);
      };

      const prepare = async (photoUri: string): Promise<PreparedImage | null> => {
        try {
          const image = await deps.preparer.prepare(photoUri);
          if (image.uri !== photoUri) await drop([photoUri]);
          return image;
        } catch {
          await drop([photoUri]);
          return null;
        }
      };

      const recognize = async (image: PreparedImage): Promise<OcrPage | null> => {
        try {
          return await deps.ocr.recognize(image);
        } catch {
          await drop([image.uri]);
          return null;
        }
      };

      const change = (next: () => ScanSessionState): Promise<ScanSessionState> =>
        run(async () => {
          if (closed) return session;
          session = next();
          await release();
          return session;
        });

      const step = (failure: LiveFailure): LiveScanStep => ({ failure, session });

      return {
        get session() {
          return session;
        },

        photo: (id) => images.get(id) ?? null,

        add: (photoUri, frame) =>
          run(async () => {
            if (closed) {
              await drop([photoUri]);
              return step('closed');
            }
            if (!deps.ocr.available) {
              await drop([photoUri]);
              return step('unavailable');
            }
            const image = await prepare(photoUri);
            const page = image && (await recognize(image));
            if (!page) return step('error');
            images.set(image.uri, image);
            session = addFrame(session, image.uri, page, frame ? cropOnPhoto(frame, image) : FULL_CROP);
            await release();
            return step('none');
          }),

        place: (photoUri, place, frame) =>
          run(async () => {
            if (closed) {
              await drop([photoUri]);
              return step('closed');
            }
            const image = await prepare(photoUri);
            if (!image) return step('error');
            // Without text the photo can still be kept, to go with details the user types.
            let page: OcrPage = { width: image.width, height: image.height, lines: [] };
            if (deps.ocr.available) page = await deps.ocr.recognize(image).catch(() => page);
            images.set(image.uri, image);
            session = placePhoto(session, image.uri, page, frame ? cropOnPhoto(frame, image) : FULL_CROP, place);
            await release();
            return step(deps.ocr.available ? 'none' : 'unavailable');
          }),

        remove: (id) => change(() => removePhoto(session, id)),
        crop: (id, crop) => change(() => cropPhoto(session, id, crop)),
        restart: () => change(() => startScanSession(session.today, session.maxParts)),
        continuePastGap: () => change(() => acceptGap(session)),

        finish: () =>
          run(async () => {
            if (outcome) return outcome;
            closed = true;
            const keptIds = keptFrameIds(session);
            const kept = keptIds.flatMap((id) => images.get(id) ?? []);
            await drop([...images.keys()].filter((id) => !keptIds.includes(id)));
            images.clear();
            const failure: ScanFailure = !deps.ocr.available ? 'unavailable' : session.rows.length === 0 ? 'no_text' : 'none';
            outcome = { failure, candidate: toCandidate(session), images: kept };
            return outcome;
          }),

        abandon: () =>
          run(async () => {
            closed = true;
            const leftover = [...images.keys()];
            images.clear();
            await drop(leftover);
          }),
      };
    },
  };
}
