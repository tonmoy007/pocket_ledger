import type { ComponentProps } from 'react';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { layoutMotion } from './layout-motion';

/**
 * `Animated.View` for every view that has `entering`, `exiting` or `layout`: with reduced motion
 * on, those props are left out (see `layoutMotion`). Use it instead of passing them to
 * `Animated.View` directly; `tests/unit/motion-view.test.ts` checks this.
 */
export function MotionView({ entering, exiting, layout, ...rest }: ComponentProps<typeof Animated.View>) {
  const reduceMotion = useReducedMotion();
  return <Animated.View {...rest} {...layoutMotion(reduceMotion, { entering, exiting, layout })} />;
}
