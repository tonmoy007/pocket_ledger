import type { TransactionType } from '@/domain/transaction/transaction';

/**
 * The link a home screen widget opens (D-201): `pocketledger://quick-add?type=income` or
 * `…?item=<preset id>`. It names what to open and never carries an amount, so another app that
 * sends it can only open the sheet, never fill it in.
 */
export interface QuickAddLink {
  readonly type: TransactionType;
  readonly presetId?: string;
}

const LINK = /^(?:pocketledger:\/\/)?\/?quick-add\/?(?:\?(.*))?$/;
const ITEM_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The quick add to open for a system link, or null when the link is for something else. */
export function parseQuickAddLink(path: string): QuickAddLink | null {
  const match = LINK.exec(path);
  if (match === null) return null;
  const params = new URLSearchParams(match[1] ?? '');
  const type: TransactionType = params.get('type') === 'income' ? 'income' : 'expense';
  const item = params.get('item');
  return item !== null && ITEM_ID.test(item) ? { type, presetId: item } : { type };
}
