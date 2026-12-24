export interface Span {
  readonly top: number;
  readonly bottom: number;
}

/**
 * How far to scroll (positive: down) so `target` fits inside `visible`; 0 when it already does.
 * When it is taller than the visible part, its top wins.
 */
export function revealDelta(target: Span, visible: Span): number {
  if (target.top < visible.top) return Math.round(target.top - visible.top);
  if (target.bottom <= visible.bottom) return 0;
  return Math.round(Math.min(target.bottom - visible.bottom, target.top - visible.top));
}
