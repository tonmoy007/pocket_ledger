import { SWIPE } from '@/theme/motion';

/**
 * What a row does when the finger lets go (D-254). `offset` is how far it was moved, negative to
 * the left. Only a long swipe, past most of the row, runs the action; a quick short one just shows
 * it, so a careless flick never deletes.
 */
export function swipeRelease(offset: number, velocityX: number, width: number): 'closed' | 'open' | 'run' {
  'worklet';
  const moved = -offset;
  if (moved >= width * SWIPE.runShare) return 'run';
  if (velocityX >= SWIPE.flick) return 'closed';
  return moved >= SWIPE.open / 2 ? 'open' : 'closed';
}
