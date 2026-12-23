export const AMOUNT_FONT_SIZE = 44;
export const AMOUNT_MIN_FONT_SIZE = 18;
export const AMOUNT_MAX_FONT_SCALE = 1.4;

/** Upper estimates of a bold glyph's width, as a share of the font size. */
const DIGIT_WIDTH = 0.62;
const SEPARATOR_WIDTH = 0.32;
/** Room for the native field's own padding and the cursor. */
const FIELD_INSET = 12;

/**
 * Largest font size at which the typed amount fits the field, so its first digits never scroll away
 * (a wide currency symbol such as "টাকা" leaves less room than "৳"). A text input can't shrink its own text.
 */
export function amountFontSize(value: string, fieldWidth: number | null, fontScale: number): number {
  if (fieldWidth === null || value.length === 0) return AMOUNT_FONT_SIZE;
  let ems = 0;
  for (const char of value) ems += char === '.' || char === ',' ? SEPARATOR_WIDTH : DIGIT_WIDTH;
  const scale = Math.min(fontScale, AMOUNT_MAX_FONT_SCALE);
  const fitted = Math.floor((fieldWidth - FIELD_INSET) / (ems * scale));
  return Math.max(AMOUNT_MIN_FONT_SIZE, Math.min(AMOUNT_FONT_SIZE, fitted));
}
