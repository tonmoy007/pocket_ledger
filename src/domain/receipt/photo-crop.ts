import { z } from 'zod';

import type { ReceiptRow, RowBox } from './types';

/**
 * The part of a photo that is read: from `top` to `bottom`, as shares of the photo's height.
 * The photo itself is never cut, so the edges can be moved again later without a new photo.
 */
export interface Crop {
  readonly top: number;
  readonly bottom: number;
}

export type CropEdge = keyof Crop;

interface Size {
  readonly width: number;
  readonly height: number;
}

/** What the camera screen showed when a photo was taken: the frame, as shares of the preview's height. */
export interface CameraFrame {
  readonly crop: Crop;
  readonly view: Size;
}

/** Closer edges would hold too few rows to join a photo to the next one. */
export const MIN_CROP_HEIGHT = 0.2;
export const FULL_CROP: Crop = { top: 0, bottom: 1 };
const MIN_CAMERA_HEIGHT = 0.3;

export const cropSchema = z
  .object({ top: z.number().min(0).max(1), bottom: z.number().min(0).max(1) })
  .strict()
  .refine((crop) => crop.bottom - crop.top >= MIN_CROP_HEIGHT - 1e-6, 'Edges too close');

/** Moves one edge, keeping it inside `limits` and the two edges apart. */
export function moveCropEdge(crop: Crop, edge: CropEdge, to: number, limits: Crop = FULL_CROP): Crop {
  if (!Number.isFinite(to)) return crop;
  return edge === 'top'
    ? { ...crop, top: Math.max(limits.top, Math.min(to, crop.bottom - MIN_CROP_HEIGHT)) }
    : { ...crop, bottom: Math.min(limits.bottom, Math.max(to, crop.top + MIN_CROP_HEIGHT)) };
}

/**
 * The camera frame until the user moves it: what the screen's own buttons leave uncovered.
 * `covered` is the height of the controls above and below, in the same unit as `viewHeight`.
 */
export function defaultCameraCrop(viewHeight: number, covered: { readonly top: number; readonly bottom: number }): Crop {
  if (!(viewHeight > 0)) return FULL_CROP;
  const top = Math.min(1 - MIN_CAMERA_HEIGHT, Math.max(0, covered.top / viewHeight));
  return { top, bottom: Math.min(1, Math.max(top + MIN_CAMERA_HEIGHT, 1 - covered.bottom / viewHeight)) };
}

/**
 * Where the camera screen's frame lies on the photo. The preview fills the screen and hides what
 * does not fit, evenly on both sides, so a photo can hold more than the screen showed.
 */
export function cropOnPhoto(frame: CameraFrame, photo: Size): Crop {
  const { crop, view } = frame;
  if (!(view.width > 0 && view.height > 0 && photo.width > 0 && photo.height > 0)) return crop;
  const shownHeight = photo.height * Math.max(view.width / photo.width, view.height / photo.height);
  const hiddenAbove = (shownHeight - view.height) / 2;
  const place = (edge: number) => Math.min(1, Math.max(0, (edge * view.height + hiddenAbove) / shownHeight));
  return { top: place(crop.top), bottom: place(crop.bottom) };
}

/** The rows whose middle lies inside the crop. A row is kept or left out whole, never cut. */
export function rowsInCrop(rows: readonly ReceiptRow[], crop: Crop, photoHeight: number): readonly ReceiptRow[] {
  return rows.filter((row) => {
    if (!row.origin) return true;
    const middle = (row.origin.box.top + row.origin.box.bottom) / 2;
    return middle >= crop.top * photoHeight && middle <= crop.bottom * photoHeight;
  });
}

/** A strip shows at least this share of the photo's width, so a short piece such as "0 00" keeps the print around it. */
const MIN_STRIP_WIDTH = 0.7;
const STRIP_PAD_ROWS = 1.2;

/** The part of a photo shown to check a line against the print: the line, some rows around it, never hugely enlarged. */
export function stripAround(box: RowBox, photo: { readonly width: number; readonly height: number }): RowBox {
  const rowHeight = Math.max(1, box.bottom - box.top);
  const width = Math.min(photo.width, Math.max(box.right - box.left + rowHeight * 2, photo.width * MIN_STRIP_WIDTH));
  const left = Math.min(photo.width - width, Math.max(0, (box.left + box.right - width) / 2));
  return {
    left,
    right: left + width,
    top: Math.max(0, box.top - rowHeight * STRIP_PAD_ROWS),
    bottom: Math.min(photo.height, box.bottom + rowHeight * STRIP_PAD_ROWS),
  };
}
