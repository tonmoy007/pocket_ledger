import type { Migration } from './types';

/**
 * Long receipts are photographed in several parts, so a receipt can have several images.
 * `receipts.image_path` stays as the first part, for a quick thumbnail.
 * `rounding_minor` keeps a printed rounding line so the stored figures still reconcile.
 */
export const receiptParts: Migration = {
  version: 3,
  name: 'receipt-parts',
  up: `
CREATE TABLE receipt_images (
  id TEXT PRIMARY KEY NOT NULL,
  receipt_id TEXT NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
  part_no INTEGER NOT NULL CHECK (part_no >= 1),
  path TEXT NOT NULL CHECK (length(path) > 0),
  width INTEGER NOT NULL CHECK (width > 0),
  height INTEGER NOT NULL CHECK (height > 0),
  created_at TEXT NOT NULL,
  UNIQUE (receipt_id, part_no)
) STRICT;

ALTER TABLE receipts ADD COLUMN part_count INTEGER NOT NULL DEFAULT 0 CHECK (part_count >= 0);
ALTER TABLE receipts ADD COLUMN rounding_minor INTEGER;
`,
};
