import type { Migration } from './types';

/**
 * Migration 017, item lists typed by hand (D-271). A typed list is kept like a receipt nobody
 * scanned: the same lines, link and triggers count it by category, match it to items and back it up.
 * `receipts.typed` keeps it apart wherever a real receipt is meant. Existing rows are all receipts.
 */
export const typedItems: Migration = {
  version: 17,
  name: 'typed-items',
  up: `
ALTER TABLE receipts ADD COLUMN typed INTEGER NOT NULL DEFAULT 0 CHECK (typed IN (0, 1));
`,
};
