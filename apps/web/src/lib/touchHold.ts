/**
 * Touch and hold in the 3D view. A finger has no Shift key, so holding still for a moment is how
 * it picks more than one part: hold a part to add it to the selection or take it out, or hold
 * empty space and then drag to draw a box around parts.
 */

/** How long a finger rests before it counts as a hold. */
export const TOUCH_HOLD_MS = 450;

/** How far a resting finger may wander, in pixels, and still be holding. */
export const TOUCH_HOLD_SLOP = 10;

/** True while the finger is still close enough to where it landed. */
export function touchHoldStill(startX: number, startY: number, x: number, y: number) {
  return Math.hypot(x - startX, y - startY) < TOUCH_HOLD_SLOP;
}

/**
 * The selection after holding a part, or null when the hold changes nothing.
 * `before` is what was selected when the finger landed.
 *
 * - A part outside the selection joins it.
 * - A part inside a selection of several leaves it.
 * - With nothing else selected there is nothing to add to or take from, so a slow start to an
 *   ordinary drag never loses the part under the finger.
 */
export function touchHoldSelection(before: readonly string[], id: string): string[] | null {
  if (before.includes(id)) {
    return before.length > 1 ? before.filter((entry) => entry !== id) : null;
  }
  return before.length > 0 ? [...before, id] : null;
}
