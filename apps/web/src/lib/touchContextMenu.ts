/**
 * Press and hold does what a right-click does, on the iPad.
 *
 * Mintr puts short help notes and menus (the Parts tree, cards and so on) on right-click through
 * onContextMenu. iOS never fires "contextmenu" for a long press, so this watches for a finger or
 * pencil resting still on something and sends that element a right-click of its own. When
 * something used it (called preventDefault, as every Mintr menu and help note does), the tap that
 * would otherwise follow the release is swallowed, so a button does not also run.
 *
 * Only in the iPad layout, and never over the 3D view or the sketch: lib/touchHold.ts already
 * gives a resting finger its own meaning there.
 */

import { tabletLayoutActive } from "@/lib/tabletLayout";

/** How long a finger rests before it counts as a right-click. */
export const TOUCH_MENU_HOLD_MS = 500;

/** How far a resting finger may wander, in pixels, and still be holding. */
export const TOUCH_MENU_SLOP_PX = 8;

/** How long after a hold the next tap is still the release of that hold. */
export const TOUCH_MENU_SWALLOW_MS = 800;

/**
 * Where a press and hold is left alone: the 3D view and the sketch (touchHold.ts), any canvas
 * (Trace from photo paints on one), text boxes (iOS uses a hold there to place the cursor), and
 * anything marked data-touch-hold="off".
 */
export const TOUCH_MENU_SKIP_SELECTOR = [
  ".three-workplane-host",
  ".sketch-plate",
  "canvas",
  "input",
  "textarea",
  "select",
  "[contenteditable='true']",
  "[data-touch-hold='off']",
].join(", ");

export type TouchPress = { pointerId: number; x: number; y: number; startedAt: number };

/** Only fingers and the pencil. A mouse or trackpad on an iPad has a real right button. */
export function touchMenuPointer(pointerType: string): boolean {
  return pointerType === "touch" || pointerType === "pen";
}

/** True while the finger is still close enough to where it landed. */
export function touchMenuStill(press: TouchPress, x: number, y: number): boolean {
  return Math.hypot(x - press.x, y - press.y) <= TOUCH_MENU_SLOP_PX;
}

/** True once the finger has rested long enough to count as a right-click. */
export function touchMenuHeld(press: TouchPress, now: number): boolean {
  return now - press.startedAt >= TOUCH_MENU_HOLD_MS;
}

/** True when a tap at `now` is still the release of a hold whose finger lifted at `liftedAt`. */
export function touchMenuSwallows(liftedAt: number | null, now: number): boolean {
  return liftedAt !== null && now - liftedAt >= 0 && now - liftedAt < TOUCH_MENU_SWALLOW_MS;
}

function skipped(target: EventTarget | null): target is null {
  if (!(target instanceof Element)) return true;
  return Boolean(target.closest(TOUCH_MENU_SKIP_SELECTOR));
}

/**
 * Starts listening. Returns the function that stops, so it fits a useEffect:
 * `useEffect(() => installTouchHoldContextMenu(), []);`
 * Does nothing outside the iPad layout.
 */
export function installTouchHoldContextMenu(): () => void {
  if (typeof window === "undefined" || !tabletLayoutActive()) return () => {};

  let press: (TouchPress & { target: Element; pointerType: string }) | null = null;
  let timer = 0;
  // Set when a hold opened something: the pointer it came from, and when that finger lifted.
  let fired: { pointerId: number; liftedAt: number | null } | null = null;

  const clear = () => {
    window.clearTimeout(timer);
    timer = 0;
    press = null;
  };

  const fire = () => {
    const held = press;
    clear();
    if (!held || !held.target.isConnected) return;
    const menu = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      button: 2,
      buttons: 0,
      clientX: held.x,
      clientY: held.y,
      screenX: held.x,
      screenY: held.y,
    });
    const handled = !held.target.dispatchEvent(menu);
    if (!handled) return;
    fired = { pointerId: held.pointerId, liftedAt: null };
    // A hold over a label can start iOS's own text selection; the menu replaces it.
    try {
      window.getSelection()?.removeAllRanges();
    } catch {
      // Nothing was selected.
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    clear();
    fired = null;
    if (!event.isPrimary || !touchMenuPointer(event.pointerType) || skipped(event.target)) return;
    press = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      x: event.clientX,
      y: event.clientY,
      startedAt: performance.now(),
      target: event.target as Element,
    };
    timer = window.setTimeout(fire, TOUCH_MENU_HOLD_MS);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (press && press.pointerId === event.pointerId && !touchMenuStill(press, event.clientX, event.clientY)) clear();
  };

  const onPointerEnd = (event: PointerEvent) => {
    if (press && press.pointerId === event.pointerId) clear();
  };

  // The release of a hold that opened a menu: whatever the press would have done is cancelled, so
  // the element hears "pointercancel" instead of "pointerup" and never sees the tap.
  const onPointerUp = (event: PointerEvent) => {
    onPointerEnd(event);
    if (!fired || fired.pointerId !== event.pointerId || !event.isTrusted) return;
    fired.liftedAt = performance.now();
    event.stopImmediatePropagation();
    const target = event.target;
    if (target instanceof Element && typeof PointerEvent === "function") {
      target.dispatchEvent(new PointerEvent("pointercancel", {
        bubbles: true,
        composed: true,
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        isPrimary: event.isPrimary,
        clientX: event.clientX,
        clientY: event.clientY,
      }));
    }
  };

  // The touchend and click that follow the release. A touchend can come before the pointerup.
  const swallow = (event: Event) => {
    if (!fired) return;
    const stillHeld = fired.liftedAt === null && event.type === "touchend";
    if (!stillHeld && !touchMenuSwallows(fired.liftedAt, performance.now())) return;
    if (event.type === "click") fired = null;
    if (event.cancelable) event.preventDefault();
    event.stopImmediatePropagation();
  };

  // A real right-click (a mouse on the iPad, or iOS sending its own) wins over the timer.
  const onNativeMenu = (event: MouseEvent) => {
    if (event.isTrusted) clear();
  };

  const scroll = () => clear();

  window.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("pointermove", onPointerMove, true);
  window.addEventListener("pointerup", onPointerUp, true);
  window.addEventListener("pointercancel", onPointerEnd, true);
  window.addEventListener("touchend", swallow, { capture: true, passive: false });
  window.addEventListener("click", swallow, true);
  window.addEventListener("contextmenu", onNativeMenu, true);
  window.addEventListener("scroll", scroll, true);

  return () => {
    clear();
    window.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("pointermove", onPointerMove, true);
    window.removeEventListener("pointerup", onPointerUp, true);
    window.removeEventListener("pointercancel", onPointerEnd, true);
    window.removeEventListener("touchend", swallow, { capture: true });
    window.removeEventListener("click", swallow, true);
    window.removeEventListener("contextmenu", onNativeMenu, true);
    window.removeEventListener("scroll", scroll, true);
  };
}
