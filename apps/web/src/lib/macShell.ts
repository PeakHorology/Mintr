// Mintr on a Mac. The Mac runs the iPad app (apps/ipad), and the app says so before the page loads
// by setting window.mintrShell.mac. Everything here does nothing anywhere else: Windows, a web
// browser and the iPad itself never see it.
//
// Two things the Mac needs help with:
//  - The scroll wheel and trackpad. The app's web view never passes them to the page, so the app
//    reads them itself and calls window.mintrShell.wheel(...); this turns each one into the same
//    "wheel" event a browser would send, which the 3D view and the sketch already understand.
//  - The Edit menu. The Mac's menu bar takes ⌘Z, ⌘C and friends before the page sees the keys, so
//    the app calls window.mintrShell.edit("undo") and so on, and this presses the key for it.

type MacShellGlobal = {
  mac?: boolean;
  wheel?: (input: MacWheelInput) => void;
  middle?: (input: MacMiddleInput) => void;
  edit?: (command: string) => MacEditResult;
};

function shell(): MacShellGlobal | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { mintrShell?: MacShellGlobal }).mintrShell;
}

/** True when this is the Mintr app running on a Mac. */
export function mintrOnMac(): boolean {
  return Boolean(shell()?.mac);
}

// ---------------------------------------------------------------------------------------------
// Shortcut names

/** ⌘ with these keys belongs to the Mac itself (Hide, Minimise, Quit, Close, Settings). */
const MAC_SYSTEM_KEYS = new Set(["h", "m", "q", "w", ","]);

/** True when ⌘ + this key never reaches Mintr on a Mac, so the Control key is the one to press. */
export function macKeepsCommandKey(key: string, extraModifiers: boolean): boolean {
  return !extraModifiers && MAC_SYSTEM_KEYS.has(key.toLowerCase());
}

/**
 * Rewrites a shortcut written for Windows ("Ctrl + Z", "Press Ctrl+Z to undo.") the way a Mac
 * keyboard reads: ⌘ for Ctrl, Option for Alt. Text is returned untouched off the Mac.
 */
export function macShortcutText(text: string, mac: boolean = mintrOnMac()): string {
  if (!mac) return text;
  return text
    .replace(/\bCtrl(\s*\+\s*)((?:(?:Shift|Alt)\s*\+\s*)*)([A-Za-z0-9]+|\S)/g, (_match, plus: string, modifiers: string, key: string) =>
      `${macKeepsCommandKey(key, modifiers.length > 0) ? "Control" : "⌘"}${plus}${modifiers}${key}`)
    .replace(/\bCtrl\b/g, "⌘")
    .replace(/\bAlt\b/g, "Option");
}

// ---------------------------------------------------------------------------------------------
// Scroll wheel and trackpad

/** What the app sends for each scroll or pinch step. */
export type MacWheelInput = {
  /** Where the pointer is, in page pixels. */
  x: number;
  y: number;
  /** How far the content would have moved, in points (scroll only). Down and right are positive. */
  dx?: number;
  dy?: number;
  /** True for a mouse wheel that moves in clicks, false for a trackpad or Magic Mouse. */
  discrete?: boolean;
  /** Trackpad pinch: how much bigger (above 1) or smaller (below 1) since the last step. */
  scale?: number;
  shift?: boolean;
  alt?: boolean;
  ctrl?: boolean;
  meta?: boolean;
};

/** One click of a mouse wheel counts for at least this much, and at most MAX, in wheel pixels. */
export const MAC_WHEEL_CLICK_MIN = 40;
export const MAC_WHEEL_CLICK_MAX = 240;
export const MAC_WHEEL_CLICK_GAIN = 8;
/** Wheel pixels for a pinch that doubles the size. Browsers send pinch as a wheel with Ctrl held. */
export const MAC_PINCH_WHEEL_PER_E = 300;

type WheelInit = {
  clientX: number;
  clientY: number;
  deltaX: number;
  deltaY: number;
  deltaMode: 0;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  bubbles: true;
  cancelable: true;
  composed: true;
};

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

function wheelClick(delta: number): number {
  if (delta === 0) return 0;
  const size = Math.min(MAC_WHEEL_CLICK_MAX, Math.max(MAC_WHEEL_CLICK_MIN, Math.abs(delta) * MAC_WHEEL_CLICK_GAIN));
  return Math.sign(delta) * size;
}

/**
 * The "wheel" event for one scroll or pinch step, or null when there is nothing to send.
 * Content moving up (fingers pushed away, or the wheel rolled towards you) is a scroll down,
 * which browsers report as a positive deltaY. A pinch is a wheel with ctrlKey, as in Chrome and Safari.
 */
export function macWheelEventInit(input: MacWheelInput): WheelInit | null {
  if (!input || !finite(input.x) || !finite(input.y)) return null;
  const base = {
    clientX: input.x,
    clientY: input.y,
    deltaMode: 0 as const,
    shiftKey: Boolean(input.shift),
    altKey: Boolean(input.alt),
    metaKey: Boolean(input.meta),
    bubbles: true as const,
    cancelable: true as const,
    composed: true as const,
  };
  if (input.scale !== undefined) {
    if (!finite(input.scale) || input.scale <= 0 || input.scale === 1) return null;
    return { ...base, deltaX: 0, deltaY: -Math.log(input.scale) * MAC_PINCH_WHEEL_PER_E, ctrlKey: true };
  }
  const dx = finite(input.dx) ? input.dx : 0;
  const dy = finite(input.dy) ? input.dy : 0;
  if (dx === 0 && dy === 0) return null;
  return {
    ...base,
    deltaX: -(input.discrete ? wheelClick(dx) : dx),
    deltaY: -(input.discrete ? wheelClick(dy) : dy),
    ctrlKey: Boolean(input.ctrl),
  };
}

/**
 * How much the flat sketch zooms for one wheel event on the Mac. A trackpad sends many small
 * steps, so the zoom follows the distance scrolled: 100 pixels is one click of a Windows wheel
 * (0.88 out, about 1.14 in). A pinch zooms by exactly what the fingers did.
 */
export function macSketchZoomFactor(deltaY: number, pinch: boolean): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 1;
  const factor = pinch ? Math.exp(-deltaY / MAC_PINCH_WHEEL_PER_E) : Math.pow(0.88, deltaY / 100);
  return Math.min(1.5, Math.max(1 / 1.5, factor));
}

// ---------------------------------------------------------------------------------------------
// The Edit menu

export type MacEditCommand = "undo" | "redo" | "cut" | "copy" | "paste" | "selectAll";
/** "native": the app should do the Mac's own cut, copy, paste or select all (text is being edited). */
export type MacEditResult = "done" | "native";

const EDIT_KEYS: Record<MacEditCommand, { key: string; code: string; shift?: boolean }> = {
  undo: { key: "z", code: "KeyZ" },
  redo: { key: "z", code: "KeyZ", shift: true },
  cut: { key: "x", code: "KeyX" },
  copy: { key: "c", code: "KeyC" },
  paste: { key: "v", code: "KeyV" },
  selectAll: { key: "a", code: "KeyA" },
};

export function isMacEditCommand(command: string): command is MacEditCommand {
  return Object.prototype.hasOwnProperty.call(EDIT_KEYS, command);
}

export type MacEditPlan =
  | { kind: "native" }
  /** Undo or redo the typing in a text box. */
  | { kind: "text"; command: "undo" | "redo" }
  /** Press the shortcut for Mintr, as if it had been typed. */
  | { kind: "key"; key: string; code: string; shift: boolean };

/**
 * What a menu command should do. While someone is typing (or has text highlighted to copy), the
 * command belongs to the text. Otherwise it is Mintr's: undo a step, copy a shape, and so on.
 */
export function macEditPlan(command: MacEditCommand, focus: { typing: boolean; textSelected: boolean }): MacEditPlan {
  if (focus.typing) {
    if (command === "undo" || command === "redo") return { kind: "text", command };
    return { kind: "native" };
  }
  if (command === "copy" && focus.textSelected) return { kind: "native" };
  const { key, code, shift } = EDIT_KEYS[command];
  return { kind: "key", key, code, shift: Boolean(shift) };
}

/** How close together a real key press and the menu's copy of it count as one press. */
export const MAC_EDIT_ECHO_MS = 150;

type KeyStamp = { key: string; shift: boolean; at: number };

/** True when `stamp` is the same shortcut as `key`/`shift`, pressed within the echo window of `now`. */
export function macEditEcho(stamp: KeyStamp | null, key: string, shift: boolean, now: number): boolean {
  return stamp !== null && stamp.key === key.toLowerCase() && stamp.shift === shift && Math.abs(now - stamp.at) <= MAC_EDIT_ECHO_MS;
}

function typingIn(element: Element | null): boolean {
  if (!element) return false;
  if (element instanceof HTMLTextAreaElement) return !element.readOnly && !element.disabled;
  if (element instanceof HTMLInputElement) {
    const notText = ["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"];
    return !element.readOnly && !element.disabled && !notText.includes(element.type);
  }
  return element instanceof HTMLElement && element.isContentEditable;
}

/** Where the page last saw the pointer, from its own mouse events. */
export type MacPointer = { x: number; y: number; id: number };

/**
 * Where a wheel step is aimed. The page's own idea of where the pointer is wins over the app's:
 * the two measure from slightly different places on a Mac, and aiming the zoom at the app's point
 * made the view creep upwards while zooming.
 */
export function macWheelAim(init: WheelInit, pointer: MacPointer | null): WheelInit {
  return pointer ? { ...init, clientX: pointer.x, clientY: pointer.y } : init;
}

/** A middle-button drag, sent by the app: the Mac never passes the middle button to the page. */
export type MacMiddleInput = {
  phase: "began" | "changed" | "ended" | "cancelled";
  /** How far the pointer has moved since the drag began, in points. */
  dx?: number;
  dy?: number;
};

type PointerInit = {
  pointerId: number;
  pointerType: "mouse";
  isPrimary: true;
  clientX: number;
  clientY: number;
  button: number;
  buttons: number;
  bubbles: true;
  cancelable: true;
  composed: true;
};

/** The pointer event a browser sends for each step of a middle-button drag (button 1, buttons 4). */
export function macMiddleEventInit(input: MacMiddleInput, start: MacPointer): { type: string; init: PointerInit } | null {
  const dx = finite(input?.dx) ? input.dx : 0;
  const dy = finite(input?.dy) ? input.dy : 0;
  const base = { pointerId: start.id, pointerType: "mouse" as const, isPrimary: true as const, clientX: start.x + dx, clientY: start.y + dy, bubbles: true as const, cancelable: true as const, composed: true as const };
  switch (input?.phase) {
    case "began":
      return { type: "pointerdown", init: { ...base, clientX: start.x, clientY: start.y, button: 1, buttons: 4 } };
    case "changed":
      return { type: "pointermove", init: { ...base, button: -1, buttons: 4 } };
    case "ended":
    case "cancelled":
      return { type: "pointerup", init: { ...base, button: 1, buttons: 0 } };
    default:
      return null;
  }
}

let installed = false;

/**
 * Gives the Mac app its wheel and Edit-menu hooks. Safe to call more than once, and does nothing
 * unless this is the Mintr app on a Mac.
 */
export function installMacShell(): void {
  const host = shell();
  if (installed || !host?.mac || typeof document === "undefined") return;
  installed = true;
  document.documentElement.dataset.shell = "mac";

  // If the web view ever does pass a real wheel event to something, that thing is left to it,
  // so nothing zooms twice.
  const realWheelTargets = new WeakSet<EventTarget>();
  window.addEventListener(
    "wheel",
    (event) => {
      if (event.isTrusted && event.target) realWheelTargets.add(event.target);
    },
    { capture: true, passive: true },
  );

  // Where the pointer is, as the page measures it.
  let pointer: MacPointer | null = null;
  let realMiddle = false;
  const notePointer = (event: PointerEvent) => {
    if (!event.isTrusted || event.pointerType !== "mouse") return;
    pointer = { x: event.clientX, y: event.clientY, id: event.pointerId };
    if (event.type === "pointerdown" && event.button === 1) realMiddle = true;
  };
  window.addEventListener("pointermove", notePointer, { capture: true, passive: true });
  window.addEventListener("pointerdown", notePointer, { capture: true, passive: true });

  host.wheel = (input) => {
    const made = macWheelEventInit(input);
    if (!made) return;
    const init = macWheelAim(made, pointer);
    const target = document.elementFromPoint(init.clientX, init.clientY);
    if (!target || realWheelTargets.has(target)) return;
    target.dispatchEvent(new WheelEvent("wheel", { ...init, view: window }));
  };

  // Middle-button drag moves the view, as on Windows. Sent as the pointer events a browser would
  // send, starting where the page last saw the pointer. Left alone if the button ever arrives itself.
  let middle: { start: MacPointer; target: EventTarget } | null = null;
  host.middle = (input) => {
    if (realMiddle) return;
    if (input?.phase === "began") {
      if (!pointer) return;
      const target = document.elementFromPoint(pointer.x, pointer.y);
      if (!target) return;
      middle = { start: { ...pointer }, target };
    }
    if (!middle) return;
    const step = macMiddleEventInit(input, middle.start);
    if (!step) return;
    middle.target.dispatchEvent(new PointerEvent(step.type, { ...step.init, view: window }));
    if (step.type === "pointerup") middle = null;
  };

  // The same shortcut must never run twice, whichever arrives first: the real key or the menu.
  let realKey: KeyStamp | null = null;
  let menuKey: KeyStamp | null = null;
  window.addEventListener(
    "keydown",
    (event) => {
      if (!event.isTrusted || !event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (macEditEcho(menuKey, key, event.shiftKey, performance.now())) {
        menuKey = null;
        event.stopImmediatePropagation();
        event.preventDefault();
        return;
      }
      realKey = { key, shift: event.shiftKey, at: performance.now() };
    },
    true,
  );

  host.edit = (command) => {
    if (!isMacEditCommand(command)) return "native";
    const active = document.activeElement;
    const selection = typeof window.getSelection === "function" ? window.getSelection() : null;
    const plan = macEditPlan(command, {
      typing: typingIn(active),
      textSelected: Boolean(selection && !selection.isCollapsed && selection.toString().trim()),
    });
    if (plan.kind === "native") return "native";
    if (plan.kind === "text") {
      document.execCommand(plan.command);
      return "done";
    }
    const now = performance.now();
    if (macEditEcho(realKey, plan.key, plan.shift, now)) {
      realKey = null;
      return "done";
    }
    menuKey = { key: plan.key, shift: plan.shift, at: now };
    (active ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key: plan.key, code: plan.code, metaKey: true, shiftKey: plan.shift, bubbles: true, cancelable: true, composed: true, view: window }),
    );
    return "done";
  };
}
