import { reconcileReceipt } from '@/domain/receipt/reconcile';

import { settleParts, type Converter } from './convert';
import { sumMinor } from './money';

/**
 * Which converted amounts need a cent more or less so that what added up before still adds up after
 * (D-207). Every amount is first converted on its own; this only names the exceptions.
 */

export interface LedgerParts {
  readonly receipts: readonly {
    readonly id: string;
    readonly subtotalMinor: number | null;
    readonly taxMinor: number | null;
    readonly discountMinor: number | null;
    readonly roundingMinor: number | null;
    readonly totalMinor: number | null;
  }[];
  readonly receiptItems: readonly { readonly id: string; readonly receiptId: string; readonly totalMinor: number }[];
  /** Live links between entries and receipts. */
  readonly links: readonly { readonly id: string; readonly entryId: string; readonly receiptId: string; readonly amountMinor: number | null }[];
  /** Entries that have a receipt, or that a shop-credit record belongs to. */
  readonly entries: readonly { readonly id: string; readonly amountMinor: number }[];
  /** Live records of lending and borrowing. */
  readonly debts: readonly {
    readonly id: string;
    readonly partyId: string;
    readonly kind: 'lent' | 'borrowed' | 'shop_credit' | 'repaid_to_me' | 'repaid_by_me';
    readonly amountMinor: number;
    readonly entryId: string | null;
  }[];
  readonly pocketChecks: readonly { readonly id: string; readonly totalMinor: number; readonly expectedMinor: number | null }[];
  readonly snapshots: readonly { readonly checkId: string; readonly amountMinor: number }[];
  readonly allocations: readonly { readonly id: string; readonly incomeId: string; readonly amountMinor: number; readonly incomeAmountMinor: number }[];
}

/** One exact value to write instead of the plain conversion. */
export interface ExactAmount {
  readonly table: 'receipts' | 'receipt_items' | 'transaction_receipts' | 'transactions' | 'iou_entries' | 'pocket_checks' | 'pot_allocations';
  readonly column: string;
  readonly id: string;
  readonly minor: number;
}

function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group === undefined) groups.set(key(row), [row]);
    else group.push(row);
  }
  return groups;
}

/** `toleranceMinor`: the receipt rounding allowance of the currency the amounts are in now. */
export function exactAmounts(parts: LedgerParts, convert: Converter, toleranceMinor: number): ExactAmount[] {
  const exact: ExactAmount[] = [];
  const unit = convert.unitMinor;
  const set = (table: ExactAmount['table'], column: string, id: string, before: number, minor: number) => {
    if (minor !== convert.amount(before)) exact.push({ table, column, id, minor });
  };
  const orNull = (minor: number | null) => (minor === null ? null : convert.amount(minor));

  // Receipts: the total is what was paid, so the subtotal and then the lines follow it.
  const items = groupBy(parts.receiptItems, (item) => item.receiptId);
  const linksOfReceipt = groupBy(parts.links, (link) => link.receiptId);
  const receiptTotal = new Map<string, { readonly before: number | null; readonly after: number | null }>();
  for (const receipt of parts.receipts) {
    const lines = items.get(receipt.id) ?? [];
    const shares = (linksOfReceipt.get(receipt.id) ?? []).flatMap((link) => (link.amountMinor === null ? [] : [{ id: link.id, amountMinor: link.amountMinor }]));
    const total = receipt.totalMinor === null ? null : Math.max(convert.amount(receipt.totalMinor), shares.length * unit);
    if (receipt.totalMinor !== null && total !== null) set('receipts', 'total_minor', receipt.id, receipt.totalMinor, total);
    receiptTotal.set(receipt.id, { before: receipt.totalMinor, after: total });

    const check = reconcileReceipt({ ...receipt, itemTotalsMinor: lines.map((line) => line.totalMinor) }, toleranceMinor);
    let subtotal = orNull(receipt.subtotalMinor);
    let linesTarget: number | null = null;
    if (total !== null && check.total.base !== null && check.total.expectedMinor !== null) {
      const base = check.total.base === 'subtotal' ? (receipt.subtotalMinor ?? 0) : check.itemsSumMinor;
      const tax = receipt.taxMinor ?? 0;
      const taxAdded = check.total.expectedMinor === base - (receipt.discountMinor ?? 0) + (receipt.roundingMinor ?? 0) + tax;
      const fitted =
        total -
        convert.difference(check.total.differenceMinor) +
        (orNull(receipt.discountMinor) ?? 0) -
        (orNull(receipt.roundingMinor) ?? 0) -
        (taxAdded ? (orNull(receipt.taxMinor) ?? 0) : 0);
      if (check.total.base === 'subtotal') subtotal = fitted;
      else linesTarget = fitted;
    }
    if (receipt.subtotalMinor !== null && subtotal !== null) {
      set('receipts', 'subtotal_minor', receipt.id, receipt.subtotalMinor, subtotal);
      linesTarget = subtotal + convert.difference(check.items.differenceMinor);
    }
    if (linesTarget !== null && lines.length > 0) {
      const settled = settleParts(lines.map((line) => convert.amount(line.totalMinor)), linesTarget, unit);
      lines.forEach((line, index) => set('receipt_items', 'total_minor', line.id, line.totalMinor, settled[index] ?? 0));
    }
  }

  // Links: shares that covered the whole receipt still do, and shares never come to more than it.
  const linkAfter = new Map<string, number>();
  for (const [receiptId, links] of linksOfReceipt) {
    const total = receiptTotal.get(receiptId);
    const shares = links.flatMap((link) => (link.amountMinor === null ? [] : [{ id: link.id, amountMinor: link.amountMinor }]));
    let settled = shares.map((share) => convert.amount(share.amountMinor));
    if (total?.before != null && total.after !== null) {
      const whole = sumMinor(shares.map((share) => share.amountMinor)) === total.before;
      if (whole || sumMinor(settled) > total.after) settled = settleParts(settled, total.after, unit);
    }
    shares.forEach((share, index) => {
      const minor = settled[index] ?? unit;
      linkAfter.set(share.id, minor);
      set('transaction_receipts', 'amount_minor', share.id, share.amountMinor, minor);
    });
  }

  // Entries: one that equalled its receipts still does.
  const linksOfEntry = groupBy(parts.links, (link) => link.entryId);
  const entryAfter = new Map<string, { readonly before: number; readonly after: number }>();
  for (const entry of parts.entries) {
    let after = convert.amount(entry.amountMinor);
    const links = linksOfEntry.get(entry.id) ?? [];
    if (links.length > 0) {
      const before = sumMinor(links.map((link) => link.amountMinor ?? receiptTotal.get(link.receiptId)?.before ?? 0));
      const covered = sumMinor(links.map((link) => linkAfter.get(link.id) ?? receiptTotal.get(link.receiptId)?.after ?? 0));
      if (covered > 0 && (before === entry.amountMinor || (before < entry.amountMinor && covered > after))) after = covered;
    }
    entryAfter.set(entry.id, { before: entry.amountMinor, after });
    set('transactions', 'amount_minor', entry.id, entry.amountMinor, after);
  }

  // Lending: what is still open is the converted open amount, so a settled debt stays settled.
  const sides = [
    { owed: ['lent'], repaid: ['repaid_to_me'] },
    { owed: ['borrowed', 'shop_credit'], repaid: ['repaid_by_me'] },
  ];
  for (const records of groupBy(parts.debts, (debt) => debt.partyId).values()) {
    for (const side of sides) {
      const owed = records.filter((record) => side.owed.includes(record.kind));
      const repaid = records.filter((record) => side.repaid.includes(record.kind));
      let owedAfter = owed.map((record) => {
        const entry = record.entryId === null ? undefined : entryAfter.get(record.entryId);
        return entry !== undefined && entry.before === record.amountMinor ? entry.after : convert.amount(record.amountMinor);
      });
      let repaidAfter = repaid.map((record) => convert.amount(record.amountMinor));
      if (owed.length > 0 && repaid.length > 0) {
        const open = sumMinor(owed.map((record) => record.amountMinor)) - sumMinor(repaid.map((record) => record.amountMinor));
        const openAfter = convert.amount(open);
        repaidAfter = settleParts(repaidAfter, sumMinor(owedAfter) - openAfter, unit);
        // Many tiny repayments cannot go below one cent each; then the amounts owed go up instead.
        const free = owed.flatMap((record, index) => (record.entryId === null ? [index] : []));
        const missing = sumMinor(repaidAfter) + openAfter - sumMinor(owedAfter);
        if (missing > 0 && free.length > 0) {
          const raised = settleParts(free.map((index) => owedAfter[index] ?? 0), sumMinor(free.map((index) => owedAfter[index] ?? 0)) + missing, unit);
          owedAfter = owedAfter.map((minor, index) => (free.includes(index) ? (raised[free.indexOf(index)] ?? minor) : minor));
        }
      }
      owed.forEach((record, index) => set('iou_entries', 'amount_minor', record.id, record.amountMinor, owedAfter[index] ?? unit));
      repaid.forEach((record, index) => set('iou_entries', 'amount_minor', record.id, record.amountMinor, repaidAfter[index] ?? unit));
    }
  }

  // Pocket Checks: the total is the places added up, and the difference is the converted difference.
  const places = groupBy(parts.snapshots, (snapshot) => snapshot.checkId);
  for (const check of parts.pocketChecks) {
    const counted = places.get(check.id) ?? [];
    const adds = counted.length > 0 && sumMinor(counted.map((place) => place.amountMinor)) === check.totalMinor;
    const total = adds ? sumMinor(counted.map((place) => convert.amount(place.amountMinor))) : convert.amount(check.totalMinor);
    set('pocket_checks', 'total_minor', check.id, check.totalMinor, total);
    if (check.expectedMinor !== null) set('pocket_checks', 'expected_minor', check.id, check.expectedMinor, total - convert.amount(check.totalMinor - check.expectedMinor));
  }

  // Splits: an income that was shared out completely still is.
  for (const shares of groupBy(parts.allocations, (share) => share.incomeId).values()) {
    const income = shares[0]?.incomeAmountMinor ?? 0;
    const incomeAfter = convert.amount(income);
    let settled = shares.map((share) => convert.amount(share.amountMinor));
    const whole = sumMinor(shares.map((share) => share.amountMinor)) === income;
    if (whole || sumMinor(settled) > incomeAfter) settled = settleParts(settled, incomeAfter, 0);
    shares.forEach((share, index) => set('pot_allocations', 'amount_minor', share.id, share.amountMinor, settled[index] ?? 0));
  }
  return exact;
}
