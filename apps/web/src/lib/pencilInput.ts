/**
 * Apple Pencil (or any pen) on a tablet. The Pencil arrives as pointer type "pen" and works like
 * a precise mouse: it picks, drags and draws. Fingers then keep to moving the view.
 *
 * - Once the Pencil has been used, a single finger no longer draws, and only moves a part that is
 *   already picked, so a hand resting on the screen cannot change the design. Before that,
 *   fingers do everything.
 * - A palm is any finger on the screen while the Pencil is down, including a hand that was
 *   already resting there when the Pencil landed. Its whole touch is swallowed page-wide, on the
 *   way down, before any tool or the camera sees it. Whatever it had started is cancelled by
 *   the views through `onPencilDown`.
 */

type PointerLike = { pointerType: string; pointerId: number; type: string; isPrimary?: boolean; buttons?: number };

let pencilSeen = false;
const pensDown = new Set<number>();
const touchesDown = new Set<number>();
const palms = new Set<number>();
const pencilDownListeners = new Set<() => void>();
let watching = false;

const ends = (type: string) => type === "pointerup" || type === "pointercancel";

/**
 * Updates the Pencil and finger state for one pointer event. Returns true when the event is a
 * palm and must go no further.
 */
export function notePointer(event: PointerLike): boolean {
  const { pointerType, pointerId, type } = event;
  if (pointerType === "pen") {
    if (type === "pointerdown") {
      pencilSeen = true;
      pensDown.add(pointerId);
      // Every finger already on the screen is the hand holding the Pencil.
      for (const touch of touchesDown) palms.add(touch);
      for (const listener of pencilDownListeners) listener();
    } else if (ends(type)) {
      pensDown.delete(pointerId);
    } else if (type === "pointermove" && event.buttons === 0) {
      // Hovering means the tip is off the screen, even if its lift was never seen.
      pensDown.delete(pointerId);
    }
    return false;
  }
  if (pointerType !== "touch") return false;
  if (type === "pointerdown") {
    // The first finger of a new touch means no other finger is down, whatever was missed before.
    if (event.isPrimary) {
      touchesDown.clear();
      palms.clear();
    }
    touchesDown.add(pointerId);
    if (pensDown.size > 0) palms.add(pointerId);
  }
  const palm = palms.has(pointerId);
  if (ends(type)) {
    touchesDown.delete(pointerId);
    palms.delete(pointerId);
  }
  return palm;
}

/** Calls `listener` whenever the Pencil touches down, so a view can cancel what a resting hand began. */
export function onPencilDown(listener: () => void) {
  pencilDownListeners.add(listener);
  return () => {
    pencilDownListeners.delete(listener);
  };
}

/** Forget every pointer: a dialog, another app or a lost window can swallow the lifts. */
export function resetPointers() {
  pensDown.clear();
  touchesDown.clear();
  palms.clear();
}

const POINTER_TYPES = ["pointerdown", "pointermove", "pointerup", "pointercancel", "gotpointercapture", "lostpointercapture"] as const;

/** Starts watching the page. Safe to call many times. */
export function watchPencil() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  const filter = (event: PointerEvent) => {
    if (notePointer(event)) event.stopPropagation();
  };
  for (const type of POINTER_TYPES) window.addEventListener(type, filter, { capture: true });
  window.addEventListener("blur", resetPointers);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") resetPointers();
  });
}

/** True once the Pencil has been used: fingers then move the view, and parts already picked. */
export function pencilInUse() {
  return pencilSeen;
}

/** True while the Pencil touches the screen. */
export function pencilIsDown() {
  return pensDown.size > 0;
}

/** For tests: forget the Pencil entirely. */
export function resetPencil() {
  pencilSeen = false;
  resetPointers();
  pencilDownListeners.clear();
}
