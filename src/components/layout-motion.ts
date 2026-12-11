/** The layout animation props of an animated view. */
export type LayoutMotion<Entering, Exiting, Layout> = {
  entering?: Entering;
  exiting?: Exiting;
  layout?: Layout;
};

/**
 * Drops the layout animations when the system asks for reduced motion.
 *
 * On Android, with "Remove animations" on, Reanimated 4.7 can leave a view at the first frame of
 * its `entering` animation (opacity 0): rows of a list and result lines stayed invisible and out of
 * the accessibility tree. Without the props there is nothing to get stuck: the view just appears.
 */
export function layoutMotion<Entering, Exiting, Layout>(
  reduceMotion: boolean,
  motion: LayoutMotion<Entering, Exiting, Layout>,
): LayoutMotion<Entering, Exiting, Layout> {
  if (reduceMotion) return {};
  return motion;
}
