/**
 * Returns `color` with the given opacity (0 to 1).
 *
 * Paper's MD3 colours are `rgba(r, g, b, a)` strings, the brand colours are hex. Appending a hex
 * alpha suffix (`color + '1F'`) only works for hex, and turns an `rgba(...)` colour into an invalid
 * one that Android draws as an opaque fill. Unknown formats are returned unchanged.
 */
export function withAlpha(color: string, alpha: number): string {
  const a = Math.min(1, Math.max(0, alpha));
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(color.trim());
  if (hex) {
    let digits = hex[1] ?? '';
    if (digits.length === 3) {
      digits = digits
        .split('')
        .map((d) => d + d)
        .join('');
    }
    const rgb = digits.slice(0, 6);
    const suffix = Math.round(a * 255)
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
    return `#${rgb}${suffix}`;
  }
  const fn = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*[\d.]+\s*)?\)$/i.exec(color.trim());
  if (fn) {
    return `rgba(${fn[1] ?? 0}, ${fn[2] ?? 0}, ${fn[3] ?? 0}, ${Number(a.toFixed(3))})`;
  }
  return color;
}
