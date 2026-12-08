const ZERO_WIDTH = /[\u200B-\u200D\uFEFF]/g;
const SEPARATORS = /[\s\u0021-\u002F\u003A-\u0040\u005B-\u0060\u007B-\u007E\u00A1-\u00BF\u2010-\u205E\u0964\u0965]+/g;
const LEGAL_SUFFIXES: ReadonlySet<string> = new Set([
  'ltd',
  'limited',
  'pvt',
  'plc',
  'inc',
  'llc',
  'লিমিটেড',
  'লিঃ',
]);

export function toMerchantKey(merchant: string | null | undefined): string | null {
  if (!merchant) return null;
  const tokens = merchant
    .normalize('NFKC')
    .replace(ZERO_WIDTH, '')
    .toLowerCase()
    .replace(SEPARATORS, ' ')
    .split(' ')
    .filter((token) => token.length > 0);

  while (tokens.length > 1) {
    const last = tokens[tokens.length - 1];
    if (last === undefined || !LEGAL_SUFFIXES.has(last)) break;
    tokens.pop();
  }
  return tokens.length > 0 ? tokens.join(' ') : null;
}
