/** How far each level of the outline is indented. */
export const INDENT_STEP = 15;
/** How long a scroll to a row takes. */
export const GLIDE_MS = 260;
/** Rows that appear this soon after their parent opens fade in. */
export const ENTER_WINDOW_MS = 450;
/** Skeleton rows wait this long for the children, so a quick or prefetched
 * read shows the rows themselves, without a flash of placeholders. */
export const SKELETON_DELAY_MS = 90;
/** How long the pointer, or the keyboard focus, rests on a closed row before
 * its children are read ahead. */
export const PREFETCH_INTENT_MS = 120;
/** How long after a row opens its children may still be scrolled into view
 * as they arrive. */
export const REVEAL_WINDOW_MS = 2000;
/** The loading bar waits this long, so a quick navigation does not flash it. */
export const PENDING_BAR_DELAY_MS = 120;
