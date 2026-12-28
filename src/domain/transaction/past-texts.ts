import type { LocalDate } from '@/domain/date/local-date';
import { toMerchantKey } from '@/domain/merchant/merchant-key';
import { itemNameKey } from '@/domain/shopping/item-name';
import { rankTyped } from '@/domain/suggest/name-match';
import { recencyWeight } from '@/domain/suggest/recency';

/**
 * What the user wrote on earlier entries, offered while typing a payee or what it was for (D-275).
 * Pure. An offer only fills its field.
 */
export interface PastEntryText {
  readonly merchant: string | null;
  readonly description: string | null;
  readonly categoryId: string | null;
  readonly moneyPlaceId: string | null;
  readonly date: LocalDate;
}

export interface TextQuery {
  readonly text: string;
  readonly today: LocalDate;
  /** The category the user chose, or null while it is only a guess. */
  readonly categoryId: string | null;
  readonly limit: number;
}

interface Group {
  /** As written the last time. */
  readonly text: string;
  readonly names: Set<string>;
  uses: number;
  score: number;
  sameCategory: number;
  atPayee: number;
}

/** A text used under the chosen category counts up to this many times more. */
const CATEGORY_BOOST = 3;
/** With nothing typed, a text seen only once is offered only where it was used. */
const USUAL_USES = 2;

function groupTexts(
  entries: readonly PastEntryText[],
  read: (entry: PastEntryText) => { readonly key: string | null; readonly text: string | null },
  { today, categoryId }: TextQuery,
  payee: string | null,
): Map<string, Group> {
  const groups = new Map<string, Group>();
  for (const entry of entries) {
    const { key, text } = read(entry);
    const name = text === null ? null : itemNameKey(text);
    if (key === null || text === null || name === null) continue;
    let group = groups.get(key);
    if (group === undefined) {
      group = { text: text.trim(), names: new Set(), uses: 0, score: 0, sameCategory: 0, atPayee: 0 };
      groups.set(key, group);
    }
    const weight = recencyWeight(entry.date, today);
    group.names.add(name);
    group.uses += 1;
    group.score += weight;
    if (categoryId !== null && entry.categoryId === categoryId) group.sameCategory += weight;
    if (payee !== null && toMerchantKey(entry.merchant) === payee) group.atPayee += weight;
  }
  return groups;
}

function pick(groups: Map<string, Group>, typedKey: string | null, { text, limit }: TextQuery): string[] {
  const typed = itemNameKey(text) !== null;
  return [...groups]
    .flatMap(([key, group]) => {
      const rank = rankTyped(group.names, text);
      if (rank === null || key === typedKey) return [];
      if (!typed && group.uses < USUAL_USES && group.sameCategory === 0 && group.atPayee === 0) return [];
      return [{ key, group, rank, score: group.score + CATEGORY_BOOST * group.sameCategory }];
    })
    .sort((a, b) => a.rank - b.rank || b.group.atPayee - a.group.atPayee || b.score - a.score || (a.key < b.key ? -1 : 1))
    .slice(0, limit)
    .map(({ group }) => group.text);
}

/** Who was paid before. `entries` come newest first and are all of one type. */
export function offerPayees(entries: readonly PastEntryText[], query: TextQuery): string[] {
  return pick(
    groupTexts(entries, ({ merchant }) => ({ key: toMerchantKey(merchant), text: merchant }), query, null),
    toMerchantKey(query.text),
    query,
  );
}

/** What entries were for before: what was written for this payee first. */
export function offerDescriptions(entries: readonly PastEntryText[], query: TextQuery & { readonly merchant: string }): string[] {
  return pick(
    groupTexts(entries, ({ description }) => ({ key: description === null ? null : itemNameKey(description), text: description }), query, toMerchantKey(query.merchant)),
    itemNameKey(query.text),
    query,
  );
}

/** How many of the payee's latest entries say which wallet is usual there. */
const WALLET_ENTRIES = 5;

/** The wallet this payee is usually paid from: most of the latest entries, and at least two. */
export function usualWallet(entries: readonly PastEntryText[], merchant: string): string | null {
  const payee = toMerchantKey(merchant);
  if (payee === null) return null;
  const latest = entries.flatMap((entry) => (entry.moneyPlaceId !== null && toMerchantKey(entry.merchant) === payee ? [entry.moneyPlaceId] : [])).slice(0, WALLET_ENTRIES);
  return latest.find((id) => {
    const uses = latest.filter((other) => other === id).length;
    return uses >= 2 && uses * 2 > latest.length;
  }) ?? null;
}
