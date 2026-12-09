import type { Migration } from './types';

/**
 * Category management: an order the user sets and pins. Existing rows keep the order they had
 * (seeded order, then creation order). Rows seeded later start at 0 and sort by rowid.
 */
export const categoryOrder: Migration = {
  version: 4,
  name: 'category-order',
  up: `
ALTER TABLE categories ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE categories ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1));
UPDATE categories SET sort_order = rowid;
`,
};
