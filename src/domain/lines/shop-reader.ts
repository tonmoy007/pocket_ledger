import { toAsciiDigits } from '@/domain/money/money';

import { matchShopList, type KnownShop, type ShopList, type ShopType } from './builtin-list';

/**
 * Reads which shop a receipt is from (D-119), rules only. Order:
 *
 * 1. memory: a BIN / VAT number, phone number or printed name the user confirmed before;
 * 2. the bundled shop list (chains and their shop type);
 * 3. a header parser: the first lines, skipping greetings ("WELCOME TO", "BISMILLAH", "THANK
 *    YOU") and address or meta lines, with prefixes such as "M/S" and "PROP:" removed;
 * 4. otherwise the user picks from header chips (the first few name-like lines), or types it.
 *
 * Output is a suggestion. The typed shop field always wins.
 */

export const MERCHANT_ALIAS_KINDS = ['bin', 'phone', 'name'] as const;
export type MerchantAliasKind = (typeof MERCHANT_ALIAS_KINDS)[number];

export interface ShopIds {
  /** A 9 to 13 digit BIN / VAT registration number printed near "BIN" or "VAT REG". */
  readonly bin: string | null;
  /** A Bangladeshi mobile (01XXXXXXXXX) or a land line with its area code, digits only. */
  readonly phone: string | null;
}

/** How many lines from the top count as the header. */
export const HEADER_LINES = 8;
/** At most this many chips are offered when nothing is sure. */
export const MAX_HEADER_CHIPS = 3;

const GREETING = /^\W*(welcome(\s+to)?|bismillah\w*|thank\s*you\w*|thanks|assalamu\s*alaikum|cash\s*memo|tax\s*invoice|invoice|retail\s*invoice|bill)\b\W*/i;
const PREFIX = /^\W*(m\s*\/\s*s\.?|messrs\.?|prop(rietor)?\.?\s*:?|shop\s*name\s*:?|store\s*:?)\s*/i;
const META =
  /\b(bin|vat|mushak|tin|tel|phone|mobile|cell|hotline|helpline|fax|email|e-mail|road|rd|house(?=\W*(?:no\b|#|\d))|floor|level|plot|block|sector|avenue|branch|outlet|date|time|invoice|cashier|counter|terminal|token|www|dhaka|chattogram|chittagong|sylhet|khulna|rajshahi|barishal|rangpur|mymensingh|bangladesh)\b|\.com|@|\d{3,}/i;

export function readShopIds(lines: readonly string[]): ShopIds {
  let bin: string | null = null;
  let phone: string | null = null;
  for (const raw of lines) {
    const line = toAsciiDigits(raw);
    if (bin === null && /\b(bin|vat\s*reg\w*|vat\s*no|mushak)\b/i.test(line)) {
      const digits = line.replace(/[^\d]/g, '');
      const match = /\d{9,13}/.exec(digits);
      if (match) bin = match[0];
    }
    if (phone === null) {
      const compact = line.replace(/[\s-]/g, '');
      const mobile = /(?:\+?880)?(01[3-9]\d{8})/.exec(compact);
      if (mobile?.[1]) phone = mobile[1];
      else if (/\b(tel|phone|hotline|ph)\b/i.test(line)) {
        const land = /(0\d{6,10})/.exec(compact);
        if (land?.[1]) phone = land[1];
      }
    }
  }
  return { bin, phone };
}

/** A header line with greeting and prefix words removed, or null when nothing shop-like is left. */
export function cleanHeaderLine(line: string): string | null {
  let text = line.normalize('NFKC').replace(/\s+/g, ' ').trim();
  for (let pass = 0; pass < 2; pass += 1) text = text.replace(GREETING, '').replace(PREFIX, '').trim();
  text = text.replace(/[\s:;,.\-*=_|]+$/g, '').replace(/^[\s:;,.\-*=_|]+/g, '');
  const letters = (text.match(/\p{L}/gu) ?? []).length;
  if (letters < 3 || META.test(text)) return null;
  return text.length > 80 ? text.slice(0, 80).trim() : text;
}

/** Name-like header lines, top first, without repeats: the chips the user can tap. */
export function headerChips(lines: readonly string[]): string[] {
  const chips: string[] = [];
  for (const line of lines.slice(0, HEADER_LINES)) {
    const clean = cleanHeaderLine(line);
    if (clean !== null && !chips.some((chip) => chip.toLowerCase() === clean.toLowerCase())) chips.push(clean);
    if (chips.length === MAX_HEADER_CHIPS) break;
  }
  return chips;
}

export interface RememberedShop {
  readonly merchant: string;
  readonly kind: MerchantAliasKind;
}

export type ShopSource = 'memory' | 'list' | 'header' | 'none';

export interface ShopReading {
  readonly merchant: string | null;
  readonly source: ShopSource;
  /** The shop type when the shop is a known chain. */
  readonly shopType: ShopType | null;
  /** Offered when the reading is not sure (header or none). */
  readonly chips: readonly string[];
  readonly ids: ShopIds;
}

export interface ShopReadInput {
  /** The receipt text, top first. Only the header is read. */
  readonly lines: readonly string[];
  /** The parser's own merchant guess, used as a header line. */
  readonly parsedMerchant: string | null;
  /** Looks up a confirmed alias. */
  readonly remembered: (kind: MerchantAliasKind, value: string) => RememberedShop | null;
  readonly list?: ShopList;
}

export function readShop(input: ShopReadInput): ShopReading {
  const header = input.lines.slice(0, HEADER_LINES);
  const ids = readShopIds(input.lines.slice(0, HEADER_LINES * 2));
  const chips = headerChips(input.parsedMerchant === null ? header : [input.parsedMerchant, ...header]);
  const typeOf = (name: string): ShopType | null => matchShopList(name, input.list)?.type ?? null;

  const byId = (ids.bin !== null ? input.remembered('bin', ids.bin) : null) ?? (ids.phone !== null ? input.remembered('phone', ids.phone) : null);
  if (byId !== null) return { merchant: byId.merchant, source: 'memory', shopType: typeOf(byId.merchant), chips: [], ids };
  for (const chip of chips) {
    const byName = input.remembered('name', nameAliasValue(chip));
    if (byName !== null) return { merchant: byName.merchant, source: 'memory', shopType: typeOf(byName.merchant), chips: [], ids };
  }

  for (const line of [...(input.parsedMerchant === null ? [] : [input.parsedMerchant]), ...header]) {
    const known: KnownShop | null = matchShopList(line, input.list);
    if (known !== null) return { merchant: known.name, source: 'list', shopType: known.type, chips: [], ids };
  }

  const first = chips[0];
  if (first !== undefined) return { merchant: first, source: 'header', shopType: null, chips, ids };
  return { merchant: null, source: 'none', shopType: null, chips: [], ids };
}

/** How a printed name is stored as a name alias: lower case, letters and digits, single spaces. */
export function nameAliasValue(name: string): string {
  return name
    .normalize('NFKC')
    .toLocaleLowerCase('en')
    .replace(/[^\p{L}\p{M}\d]+/gu, ' ')
    .trim()
    .slice(0, 80);
}
