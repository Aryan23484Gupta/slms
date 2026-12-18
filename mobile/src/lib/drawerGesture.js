/*
 * Swipe-to-close for the left navigation drawer (pure helpers, unit tested).
 * Only a clearly horizontal drag towards the left starts the gesture, so the drawer's vertical
 * scrolling and taps on its items keep working.
 */
export const SWIPE_START_PX = 12;

/** True when a move should become a "close the drawer" swipe. */
export function isCloseSwipe(dx, dy) {
  return dx < -SWIPE_START_PX && Math.abs(dx) > Math.abs(dy) * 1.5;
}

/** Drawer open-progress (1 = fully open, 0 = closed) while the finger has moved dx pixels. */
export function dragProgress(dx, panelWidth) {
  if (!panelWidth) return 1;
  return Math.max(0, Math.min(1, 1 + Math.min(0, dx) / panelWidth));
}

/** On release: close when dragged past a third of the panel, or flicked left fast enough. */
export function shouldCloseOnRelease(dx, vx, panelWidth) {
  if (vx < -0.5 && dx < -SWIPE_START_PX) return true;
  return dx < -(panelWidth || 0) / 3;
}
