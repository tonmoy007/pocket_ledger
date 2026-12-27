import type { LocalDate } from '@/domain/date/local-date';
import type { MoneyMove } from '@/domain/habit/money-on-hand';
import type { TransferSnapshot, WalletTransfer } from '@/domain/habit/wallets';
import type { TransactionType } from '@/domain/transaction/transaction';

import type { SqlExecutor } from '../sql-executor';

/** One entry or lending record of a wallet, with what a row needs to name it. */
export interface WalletRecord {
  readonly id: string;
  readonly record: 'entry' | 'debt';
  readonly kind: MoneyMove['kind'];
  readonly amountMinor: number;
  readonly date: LocalDate;
  readonly createdAt: string;
  readonly merchant: string | null;
  readonly description: string | null;
  readonly categoryId: string | null;
  readonly categoryName: string | null;
  readonly categoryIcon: string | null;
  readonly categoryIsDefault: boolean;
  /** The person or shop of a lending record. */
  readonly partyId: string | null;
}

interface TransferRow {
  id: string;
  from_place_id: string;
  to_place_id: string;
  amount_minor: number;
  transfer_date: string;
  note: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface RecordRow {
  id: string;
  record: 'entry' | 'debt';
  kind: MoneyMove['kind'];
  amount_minor: number;
  date: string;
  created_at: string;
  merchant: string | null;
  description: string | null;
  category_id: string | null;
  category_name: string | null;
  category_icon: string | null;
  category_is_default: number | null;
  party_id: string | null;
}

const TRANSFER_COLUMNS = 'id, from_place_id, to_place_id, amount_minor, transfer_date, note, created_at, updated_at, deleted_at';

export interface WalletRepository {
  /** A wallet still in use, or null. */
  isActive(placeId: string): Promise<boolean>;
  /** The wallet of the newest live entry of this type, if it is still in use. */
  lastUsed(type: TransactionType): Promise<string | null>;
  /** The wallet that last paid this bill, if it is still in use. */
  lastUsedForBill(recurringId: string): Promise<string | null>;
  /** Live transfers dated in `[from, to]`. */
  transfers(from: LocalDate, to: LocalDate): Promise<WalletTransfer[]>;
  /** The newest entries and lending records of one wallet, dated on or before `to`. */
  records(placeId: string, to: LocalDate, limit: number): Promise<WalletRecord[]>;
  /** The newest live transfers in or out of one wallet, dated on or before `to`. */
  transfersOf(placeId: string, to: LocalDate, limit: number): Promise<WalletTransfer[]>;
  findTransfer(id: string): Promise<TransferSnapshot | null>;
  insertTransfer(transfer: Omit<TransferSnapshot, 'updatedAt' | 'deletedAt'>, now: string): Promise<void>;
  updateTransfer(transfer: Omit<TransferSnapshot, 'updatedAt' | 'deletedAt'>, now: string): Promise<void>;
  setTransferDeleted(id: string, deletedAt: string | null, now: string): Promise<void>;
}

function toTransfer(row: TransferRow): WalletTransfer {
  return {
    id: row.id,
    fromPlaceId: row.from_place_id,
    toPlaceId: row.to_place_id,
    amountMinor: row.amount_minor,
    date: row.transfer_date,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createWalletRepository(db: SqlExecutor): WalletRepository {
  return {
    async isActive(placeId) {
      return (await db.getFirst('SELECT 1 AS found FROM money_places WHERE id = ? AND archived_at IS NULL', [placeId])) !== null;
    },

    async lastUsed(type) {
      const row = await db.getFirst<{ id: string }>(
        `SELECT p.id FROM transactions t JOIN money_places p ON p.id = t.money_place_id
          WHERE t.deleted_at IS NULL AND t.type = ? AND p.archived_at IS NULL
          ORDER BY t.created_at DESC, t.rowid DESC LIMIT 1`,
        [type],
      );
      return row?.id ?? null;
    },

    async lastUsedForBill(recurringId) {
      const row = await db.getFirst<{ id: string }>(
        `SELECT p.id FROM recurring_occurrences o
           JOIN transactions t ON t.id = o.transaction_id
           JOIN money_places p ON p.id = t.money_place_id
          WHERE o.recurring_id = ? AND o.state = 'paid' AND t.deleted_at IS NULL AND p.archived_at IS NULL
          ORDER BY o.due_date DESC LIMIT 1`,
        [recurringId],
      );
      return row?.id ?? null;
    },

    async transfers(from, to) {
      const rows = await db.getAll<TransferRow>(
        `SELECT ${TRANSFER_COLUMNS} FROM wallet_transfers
          WHERE deleted_at IS NULL AND transfer_date >= ? AND transfer_date <= ? ORDER BY transfer_date, created_at`,
        [from, to],
      );
      return rows.map(toTransfer);
    },

    async records(placeId, to, limit) {
      const rows = await db.getAll<RecordRow>(
        `SELECT t.id, 'entry' AS record, t.type AS kind, t.amount_minor, t.transaction_date AS date, t.created_at AS created_at,
                t.merchant, t.description, t.category_id, c.name AS category_name, c.icon AS category_icon,
                c.is_default AS category_is_default, NULL AS party_id
           FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
          WHERE t.deleted_at IS NULL AND t.money_place_id = ? AND t.transaction_date <= ?
         UNION ALL
         SELECT i.id, 'debt', i.kind, i.amount_minor, i.entry_date, i.created_at, p.name, i.note, NULL, NULL, NULL, NULL, p.id
           FROM iou_entries i JOIN parties p ON p.id = i.party_id
          WHERE i.deleted_at IS NULL AND i.money_place_id = ? AND i.entry_date <= ?
          ORDER BY date DESC, created_at DESC LIMIT ?`,
        [placeId, to, placeId, to, limit],
      );
      return rows.map((row) => ({
        id: row.id,
        record: row.record,
        kind: row.kind,
        amountMinor: row.amount_minor,
        date: row.date,
        createdAt: row.created_at,
        merchant: row.merchant,
        description: row.description,
        categoryId: row.category_id,
        categoryName: row.category_name,
        categoryIcon: row.category_icon,
        categoryIsDefault: row.category_is_default === 1,
        partyId: row.party_id,
      }));
    },

    async transfersOf(placeId, to, limit) {
      const rows = await db.getAll<TransferRow>(
        `SELECT ${TRANSFER_COLUMNS} FROM wallet_transfers
          WHERE deleted_at IS NULL AND (from_place_id = ? OR to_place_id = ?) AND transfer_date <= ?
          ORDER BY transfer_date DESC, created_at DESC LIMIT ?`,
        [placeId, placeId, to, limit],
      );
      return rows.map(toTransfer);
    },

    async findTransfer(id) {
      const row = await db.getFirst<TransferRow>(`SELECT ${TRANSFER_COLUMNS} FROM wallet_transfers WHERE id = ?`, [id]);
      if (row === null) return null;
      const { createdAt: _createdAt, ...transfer } = toTransfer(row);
      return { ...transfer, deletedAt: row.deleted_at };
    },

    async insertTransfer(transfer, now) {
      await db.run(
        `INSERT INTO wallet_transfers (id, from_place_id, to_place_id, amount_minor, transfer_date, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [transfer.id, transfer.fromPlaceId, transfer.toPlaceId, transfer.amountMinor, transfer.date, transfer.note, now, now],
      );
    },

    async updateTransfer(transfer, now) {
      await db.run(
        `UPDATE wallet_transfers SET from_place_id = ?, to_place_id = ?, amount_minor = ?, transfer_date = ?, note = ?, updated_at = ? WHERE id = ?`,
        [transfer.fromPlaceId, transfer.toPlaceId, transfer.amountMinor, transfer.date, transfer.note, now, transfer.id],
      );
    },

    async setTransferDeleted(id, deletedAt, now) {
      await db.run('UPDATE wallet_transfers SET deleted_at = ?, updated_at = ? WHERE id = ?', [deletedAt, now, id]);
    },
  };
}
