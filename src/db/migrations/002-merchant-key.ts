import type { Migration } from './types';

export const merchantKey: Migration = {
  version: 2,
  name: 'merchant-key',
  up: `
ALTER TABLE transactions ADD COLUMN merchant_key TEXT;
ALTER TABLE recurring_expenses ADD COLUMN merchant_key TEXT;
CREATE INDEX idx_transactions_merchant_key ON transactions (merchant_key);
CREATE INDEX idx_recurring_merchant_key ON recurring_expenses (merchant_key);
`,
};
