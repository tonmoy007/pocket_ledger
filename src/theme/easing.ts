import { Easing } from 'react-native-reanimated';

/** The one easing curve for timed motion (docs/ui-rules.md §4): ease out, cubic, no overshoot. */
export const EASE_OUT = Easing.out(Easing.cubic);
