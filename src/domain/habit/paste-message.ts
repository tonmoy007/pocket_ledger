import { isValidLocalDate, makeLocalDate, type LocalDate } from '@/domain/date/local-date';
import { parseAmountToMinor, toAsciiDigits } from '@/domain/money/money';

/**
 * Paste-a-Message (SRS §23.5.12), templates version 2. The user copies a bKash, Nagad, Rocket or
 * bank confirmation and presses Paste; these templates read it. Pure and deterministic:
 *
 * - An amount is accepted only if it appears in the pasted text exactly as read (checked again
 *   below, whatever the template), so nothing is ever computed or guessed.
 * - The pasted text is never stored or logged; only a SHA-256 of the provider and reference is
 *   kept, to warn about the same message pasted twice (the hash is made by the caller).
 * - A message no template reads returns `unknown`; the user types the entry by hand. A model may
 *   later return character spans for unknown formats (SRS §23.4), behind its helper switch.
 */
export const PASTE_TEMPLATES_VERSION = 2;
/** Longer pastes are not a single confirmation message. */
export const PASTE_MAX_LENGTH = 1_000;

export const PASTE_PROVIDERS = ['bkash', 'nagad', 'rocket', 'upay', 'bank'] as const;
export type PasteProvider = (typeof PASTE_PROVIDERS)[number];

export const PASTE_KINDS = ['payment', 'send_money', 'cash_out', 'received', 'bank_debit', 'bank_credit'] as const;
export type PasteKind = (typeof PASTE_KINDS)[number];

export interface PastedMessage {
  readonly provider: PasteProvider;
  readonly kind: PasteKind;
  readonly amountMinor: number;
  /** The amount exactly as it appears in the text. */
  readonly amountText: string;
  readonly feeMinor: number | null;
  /** A shop name or a phone number, as written. */
  readonly counterparty: string | null;
  readonly date: LocalDate | null;
  /** `provider:REFERENCE`, upper case; the caller hashes it. Null when the message has no reference. */
  readonly reference: string | null;
}

export type PasteResult =
  | { readonly status: 'read'; readonly message: PastedMessage }
  | { readonly status: 'empty' }
  | { readonly status: 'too_long' }
  | { readonly status: 'unknown' };

/** What the entry form is filled with. */
export interface PasteDraft {
  readonly type: 'income' | 'expense';
  readonly amountMinor: number;
  readonly merchant: string | null;
  readonly date: LocalDate | null;
  /** A fee charged on top, offered as a one-tap addition; never added silently. */
  readonly feeMinor: number | null;
  /** Cash out moves the user's own money: only its fee is spending. */
  readonly feeOnly: boolean;
  /** Whose message it is, to pick that wallet (D-264). */
  readonly provider: PasteProvider;
  /**
   * The amount as money moved between the user's own wallets (cash out, a deposit, a bank
   * withdrawal), offered as a transfer. Null for a payment to a shop, which is never one.
   */
  readonly move: { readonly amountMinor: number; readonly chargeMinor: number | null; readonly direction: 'out' | 'in' } | null;
}

const MONTHS: Readonly<Record<string, number>> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const AMOUNT = String.raw`(?:tk\.?|bdt|৳)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)`;

function amountAt(text: string, pattern: RegExp): { minor: number; raw: string } | null {
  const match = pattern.exec(text);
  const raw = match?.[1];
  if (raw === undefined) return null;
  const minor = parseAmountToMinor(raw);
  if (minor === null || minor <= 0) return null;
  return { minor, raw };
}

function feeIn(text: string): number | null {
  const fee = amountAt(text, new RegExp(String.raw`(?:fee|charge)\s*:?\s*${AMOUNT}`, 'i'));
  if (fee !== null) return fee.minor;
  // "Fee Tk 0.00" reads as no fee.
  return /(?:fee|charge)\s*:?\s*(?:tk\.?|bdt|৳)\s*0(?:\.0{1,2})?\b/i.test(text) ? 0 : null;
}

function referenceIn(text: string, provider: PasteProvider): string | null {
  const match = /(?:trx\s*id|txn\s*id|trxid|txnid|transaction\s*id|tran\s*id)\s*[:.]?\s*([A-Z0-9]{6,20})/i.exec(text);
  const value = match?.[1];
  return value === undefined ? null : `${provider}:${value.toUpperCase()}`;
}

/** "10/12/2026", "10-12-2026" (day first, as Bangladeshi providers write) or "10-Dec-2026". */
export function dateIn(text: string): LocalDate | null {
  const numeric = /\b([0-3]?[0-9])[/-]([0-1]?[0-9])[/-](20[0-9]{2})\b/.exec(text);
  if (numeric !== null) {
    const date = makeLocalDate(Number(numeric[3]), Number(numeric[2]), Number(numeric[1]));
    if (date !== null && isValidLocalDate(date)) return date;
  }
  const named = /\b([0-3]?[0-9])[\s-]([A-Za-z]{3})[a-z]*[\s,-]+(20[0-9]{2})\b/.exec(text);
  if (named !== null) {
    const month = MONTHS[(named[2] ?? '').toLowerCase()];
    if (month !== undefined) {
      const date = makeLocalDate(Number(named[3]), month, Number(named[1]));
      if (date !== null) return date;
    }
  }
  return null;
}

function clean(value: string | undefined): string | null {
  if (value === undefined) return null;
  const trimmed = value.replace(/\s+/g, ' ').trim().replace(/[.,;]$/, '');
  return trimmed.length === 0 || trimmed.length > 120 ? null : trimmed;
}

function providerOf(text: string): PasteProvider | null {
  if (/\bnagad\b/i.test(text) || /\bTxnID\b/.test(text)) return 'nagad';
  if (/\brocket\b|\bdbbl\b/i.test(text)) return 'rocket';
  if (/\bupay\b/i.test(text)) return 'upay';
  if (/\bTrxID\b/i.test(text) || /\bbkash\b/i.test(text)) return 'bkash';
  if (/\b(a\/c|acct|account)\b/i.test(text) && /\b(debited|credited)\b/i.test(text)) return 'bank';
  return null;
}

interface Template {
  readonly kind: PasteKind;
  /** Group 1 is the amount; group 2, when present, the counterparty. */
  readonly pattern: RegExp;
}

/** Mobile wallet confirmations: bKash style ("Send Money Tk 500.00 to 017…"). */
const WALLET_TEMPLATES: readonly Template[] = [
  { kind: 'received', pattern: new RegExp(String.raw`(?:you have )?received\s+${AMOUNT}\s+from\s+([^.]+?)(?:\.|\s+ref\b|\s+fee\b)`, 'i') },
  { kind: 'send_money', pattern: new RegExp(String.raw`send\s*money\s+${AMOUNT}\s+to\s+([^.]+?)\s+(?:is\s+)?successful`, 'i') },
  { kind: 'payment', pattern: new RegExp(String.raw`payment\s+${AMOUNT}\s+to\s+([^.]+?)\s+(?:is\s+)?successful`, 'i') },
  { kind: 'cash_out', pattern: new RegExp(String.raw`cash\s*out\s+${AMOUNT}\s+to\s+([^.]+?)\s+(?:is\s+)?successful`, 'i') },
];

/** Nagad style: "Send Money Successful. Amount: Tk 500.00 Receiver: 017…". */
const NAGAD_TEMPLATES: readonly { kind: PasteKind; title: RegExp; party: RegExp | null }[] = [
  { kind: 'received', title: /money\s+received|received\s+money|cash\s*in/i, party: /(?:sender|from)\s*:\s*([^\n]+?)(?=\s+(?:ref|txnid|balance|amount)\b|\n|$)/i },
  { kind: 'send_money', title: /send\s*money/i, party: /(?:receiver|to)\s*:\s*([^\n]+?)(?=\s+(?:ref|txnid|balance|charge|amount)\b|\n|$)/i },
  { kind: 'payment', title: /(?:merchant\s+)?payment/i, party: /(?:merchant|receiver|to)\s*:\s*([^\n]+?)(?=\s+(?:ref|txnid|balance|charge|amount)\b|\n|$)/i },
  { kind: 'cash_out', title: /cash\s*out/i, party: /(?:agent)\s*:\s*([^\n]+?)(?=\s+(?:ref|txnid|balance|charge|amount)\b|\n|$)/i },
];

function readWallet(text: string, provider: PasteProvider): PastedMessage | null {
  for (const template of WALLET_TEMPLATES) {
    const match = template.pattern.exec(text);
    const raw = match?.[1];
    if (raw === undefined) continue;
    const minor = parseAmountToMinor(raw);
    if (minor === null || minor <= 0) continue;
    return {
      provider,
      kind: template.kind,
      amountMinor: minor,
      amountText: raw,
      feeMinor: feeIn(text),
      counterparty: clean(match?.[2]),
      date: dateIn(text),
      reference: referenceIn(text, provider),
    };
  }
  return null;
}

function readNagad(text: string): PastedMessage | null {
  const amount = amountAt(text, new RegExp(String.raw`amount\s*:\s*${AMOUNT}`, 'i'));
  if (amount === null) return null;
  for (const template of NAGAD_TEMPLATES) {
    if (!template.title.test(text)) continue;
    const party = template.party === null ? null : template.party.exec(text);
    return {
      provider: 'nagad',
      kind: template.kind,
      amountMinor: amount.minor,
      amountText: amount.raw,
      feeMinor: feeIn(text),
      counterparty: clean(party?.[1]),
      date: dateIn(text),
      reference: referenceIn(text, 'nagad'),
    };
  }
  return null;
}

function readBank(text: string): PastedMessage | null {
  const debit = new RegExp(String.raw`debited\s+(?:by|with|for)?\s*${AMOUNT}`, 'i').exec(text);
  const credit = new RegExp(String.raw`credited\s+(?:by|with|for)?\s*${AMOUNT}`, 'i').exec(text);
  const match = debit ?? credit;
  const raw = match?.[1];
  if (raw === undefined) return null;
  const minor = parseAmountToMinor(raw);
  if (minor === null || minor <= 0) return null;
  const party = /\b(?:at|to|from|by)\s+([A-Za-z][A-Za-z0-9 &.'-]{2,40}?)(?=\s+on\b|\s+ref\b|\.|,|$)/i.exec(text.slice((match?.index ?? 0) + (match?.[0].length ?? 0)));
  return {
    provider: 'bank',
    kind: debit !== null ? 'bank_debit' : 'bank_credit',
    amountMinor: minor,
    amountText: raw,
    feeMinor: null,
    counterparty: clean(party?.[1]),
    date: dateIn(text),
    reference: referenceIn(text, 'bank'),
  };
}

const STATEMENT_DATE = /^[0-3]?[0-9][\s-][A-Za-z]{3,9}[\s,-]+20[0-9]{2}$/;
const STATEMENT_AMOUNT = new RegExp(String.raw`^${AMOUNT}\s+(deposit|withdrawal|withdrawn)\b`, 'im');
const STATEMENT_BALANCE = new RegExp(String.raw`^${AMOUNT}\s+balance\b`, 'im');

/**
 * Banks that write the amount before the word, one fact per row:
 * "07-Mar-2026 / Tk. 300 Deposit / Tk. 1,850 Balance / A/C: 1111***2222". The balance is never
 * taken for the amount. These messages carry no reference, so the date, amount and balance
 * together stand in for one: that is what tells the same message pasted twice.
 */
function readStatement(text: string): PastedMessage | null {
  const match = STATEMENT_AMOUNT.exec(text);
  const raw = match?.[1];
  if (raw === undefined) return null;
  const minor = parseAmountToMinor(raw);
  if (minor === null || minor <= 0) return null;
  const credit = /deposit/i.test(match?.[2] ?? '');
  const date = dateIn(text);
  const balance = amountAt(text, STATEMENT_BALANCE);
  return {
    provider: 'bank',
    kind: credit ? 'bank_credit' : 'bank_debit',
    amountMinor: minor,
    amountText: raw,
    feeMinor: feeIn(text),
    counterparty: null,
    date,
    reference: date === null || balance === null ? null : `bank:${date}:${credit ? 'IN' : 'OUT'}:${minor}:${balance.minor}`,
  };
}

/** Reads a pasted confirmation message. Bengali digits are read as Latin ones. */
export function readPastedMessage(input: string): PasteResult {
  const trimmed = input.trim();
  if (trimmed.length === 0) return { status: 'empty' };
  if (trimmed.length > PASTE_MAX_LENGTH) return { status: 'too_long' };
  const text = toAsciiDigits(trimmed);
  const provider = providerOf(text);
  let message: PastedMessage | null = readStatement(text);
  if (message !== null) return { status: 'read', message };
  if (provider === 'nagad') message = readNagad(text) ?? readWallet(text, provider);
  else if (provider === 'bank') message = readBank(text);
  else message = readWallet(text, provider ?? 'bkash') ?? readNagad(text) ?? readBank(text);
  // Guard for every template: the amount must be in the text exactly as read.
  if (message === null || !text.includes(message.amountText)) return { status: 'unknown' };
  return { status: 'read', message };
}

/**
 * Splits a paste that holds several of the messages above, each starting with its date on a row of
 * its own. Any other paste is one message.
 */
function splitStatements(text: string): string[] {
  const before: string[] = [];
  const blocks: string[][] = [];
  for (const row of text.split(/\r?\n/)) {
    if (STATEMENT_DATE.test(toAsciiDigits(row).trim())) blocks.push(blocks.length === 0 ? [...before] : []);
    (blocks[blocks.length - 1] ?? before).push(row);
  }
  return blocks.length > 1 ? blocks.map((block) => block.join('\n')) : [text];
}

/** More messages than this in one paste are not offered as a list. */
export const PASTE_MAX_MESSAGES = 10;

export type PasteManyResult =
  | {
      readonly status: 'read';
      /** In the order they were pasted; never empty. */
      readonly messages: readonly PastedMessage[];
      /** Messages in the paste that no template could read. */
      readonly unread: number;
    }
  | Exclude<PasteResult, { readonly status: 'read' }>;

/** Reads a paste that may hold one message or several bank messages copied together. */
export function readPastedMessages(input: string): PasteManyResult {
  if (input.length > PASTE_MAX_LENGTH * PASTE_MAX_MESSAGES) return { status: 'too_long' };
  const parts = splitStatements(input.trim());
  const [only] = parts;
  if (parts.length > PASTE_MAX_MESSAGES) return { status: 'too_long' };
  if (parts.length === 1 && only !== undefined) {
    const result = readPastedMessage(only);
    return result.status === 'read' ? { status: 'read', messages: [result.message], unread: 0 } : result;
  }
  const messages = parts.flatMap((part) => {
    const result = readPastedMessage(part);
    return result.status === 'read' ? [result.message] : [];
  });
  return messages.length === 0 ? { status: 'unknown' } : { status: 'read', messages, unread: parts.length - messages.length };
}

/** The entry the form is filled with. A date after `today` is dropped (the form keeps today). */
export function draftOf(message: PastedMessage, today: LocalDate): PasteDraft {
  const date = message.date !== null && message.date <= today ? message.date : null;
  const income = message.kind === 'received' || message.kind === 'bank_credit';
  const charge = income || message.feeMinor === null || message.feeMinor === 0 ? null : message.feeMinor;
  const move = message.kind === 'payment' ? null : { amountMinor: message.amountMinor, chargeMinor: charge, direction: income ? ('in' as const) : ('out' as const) };
  if (message.kind === 'cash_out') {
    return { type: 'expense', amountMinor: message.feeMinor ?? 0, merchant: message.counterparty, date, feeMinor: null, feeOnly: true, provider: message.provider, move };
  }
  return {
    type: income ? 'income' : 'expense',
    amountMinor: message.amountMinor,
    merchant: message.counterparty,
    date,
    feeMinor: charge,
    feeOnly: false,
    provider: message.provider,
    move,
  };
}
