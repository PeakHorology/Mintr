import { describe, expect, it } from "vitest";
import { formatHotkeyBinding, formatHotkeyChord } from "@/lib/hotkeys";
import {
  MAC_EDIT_ECHO_MS,
  MAC_PINCH_WHEEL_PER_E,
  MAC_WHEEL_CLICK_MAX,
  MAC_WHEEL_CLICK_MIN,
  installMacShell,
  isMacEditCommand,
  macEditEcho,
  macEditPlan,
  macMiddleEventInit,
  macWheelAim,
  macKeepsCommandKey,
  macShortcutText,
  macSketchZoomFactor,
  macWheelEventInit,
  mintrOnMac,
} from "@/lib/macShell";

describe("Mintr on a Mac", () => {
  it("is off everywhere but the Mac app", () => {
    // Tests run with no window at all, like the server build.
    expect(mintrOnMac()).toBe(false);
    expect(() => installMacShell()).not.toThrow();
    const holder = globalThis as unknown as { window?: unknown };
    try {
      holder.window = { mintrShell: { mac: false } };
      expect(mintrOnMac()).toBe(false);
      // The iPad app itself, and the Windows app, never set it.
      holder.window = { Capacitor: { isNativePlatform: () => true } };
      expect(mintrOnMac()).toBe(false);
      holder.window = { peakcadWindow: {} };
      expect(mintrOnMac()).toBe(false);
      holder.window = { mintrShell: { mac: true } };
      expect(mintrOnMac()).toBe(true);
    } finally {
      delete holder.window;
    }
  });

  it("leaves shortcut names alone off the Mac", () => {
    expect(macShortcutText("Ctrl + Shift + S", false)).toBe("Ctrl + Shift + S");
    expect(macShortcutText("Press Ctrl+Z to undo.")).toBe("Press Ctrl+Z to undo.");
    expect(formatHotkeyChord({ key: "z", ctrl: true, shift: true })).toBe("Ctrl + Shift + Z");
    expect(formatHotkeyChord({ key: "h", ctrl: true }, false)).toBe("Ctrl + H");
    expect(formatHotkeyChord({ key: "d", alt: true })).toBe("Alt + D");
    expect(formatHotkeyBinding([{ key: "z", ctrl: true, shift: true }, { key: "y", ctrl: true }])).toBe("Ctrl + Shift + Z  or  Ctrl + Y");
  });

  it("names shortcuts the way a Mac keyboard does", () => {
    expect(macShortcutText("Ctrl + Z", true)).toBe("⌘ + Z");
    expect(macShortcutText("Ctrl + Shift + S", true)).toBe("⌘ + Shift + S");
    expect(macShortcutText("Press Ctrl+Z to undo.", true)).toBe("Press ⌘+Z to undo.");
    expect(macShortcutText("Undo (Ctrl+Z)", true)).toBe("Undo (⌘+Z)");
    expect(macShortcutText("Ctrl + Alt + Home", true)).toBe("⌘ + Option + Home");
    expect(macShortcutText("F11", true)).toBe("F11");
    expect(formatHotkeyChord({ key: "z", ctrl: true, shift: true }, true)).toBe("⌘ + Shift + Z");
    expect(formatHotkeyChord({ key: "arrowup", ctrl: true }, true)).toBe("⌘ + ↑");
    expect(formatHotkeyChord({ key: "d", alt: true }, true)).toBe("Option + D");
    expect(formatHotkeyChord({ key: "f1" }, true)).toBe("F1");
  });

  it("points at the Control key where the Mac keeps ⌘ for itself", () => {
    expect(macKeepsCommandKey("h", false)).toBe(true);
    expect(macKeepsCommandKey("h", true)).toBe(false);
    expect(macKeepsCommandKey("z", false)).toBe(false);
    expect(formatHotkeyChord({ key: "h", ctrl: true }, true)).toBe("Control + H");
    expect(formatHotkeyChord({ key: "h", ctrl: true, shift: true }, true)).toBe("⌘ + Shift + H");
    expect(macShortcutText("Ctrl + ,", true)).toBe("Control + ,");
    expect(macShortcutText("H alone; Ctrl+H hides instead.", true)).toBe("H alone; Control+H hides instead.");
    // "Home" starts with H but is not ⌘H.
    expect(macShortcutText("Ctrl + Home", true)).toBe("⌘ + Home");
  });
});

describe("Mac scroll wheel and trackpad", () => {
  it("turns a trackpad scroll into a wheel event at the pointer", () => {
    // Content moving up 12 points is a scroll down: positive deltaY, as browsers report it.
    expect(macWheelEventInit({ x: 300, y: 200, dx: 0, dy: -12 })).toMatchObject({
      clientX: 300,
      clientY: 200,
      deltaY: 12,
      deltaMode: 0,
      ctrlKey: false,
      bubbles: true,
      cancelable: true,
    });
    expect(macWheelEventInit({ x: 1, y: 1, dx: 5, dy: 3, shift: true, meta: true })).toMatchObject({ deltaX: -5, deltaY: -3, shiftKey: true, metaKey: true });
  });

  it("gives each click of a mouse wheel a useful size", () => {
    expect(macWheelEventInit({ x: 0, y: 0, dy: -1, discrete: true })?.deltaY).toBe(MAC_WHEEL_CLICK_MIN);
    expect(macWheelEventInit({ x: 0, y: 0, dy: 10, discrete: true })?.deltaY).toBe(-80);
    expect(macWheelEventInit({ x: 0, y: 0, dy: 500, discrete: true })?.deltaY).toBe(-MAC_WHEEL_CLICK_MAX);
    expect(Math.abs(macWheelEventInit({ x: 0, y: 0, dx: 0, dy: 10, discrete: true })!.deltaX)).toBe(0);
  });

  it("sends a pinch as a wheel with Ctrl, like a browser", () => {
    const bigger = macWheelEventInit({ x: 10, y: 20, scale: 2 });
    expect(bigger?.ctrlKey).toBe(true);
    expect(bigger?.deltaY).toBeCloseTo(-Math.log(2) * MAC_PINCH_WHEEL_PER_E);
    expect(macWheelEventInit({ x: 10, y: 20, scale: 0.5 })?.deltaY).toBeGreaterThan(0);
  });

  it("sends nothing when there is nothing to send", () => {
    expect(macWheelEventInit({ x: 0, y: 0, dx: 0, dy: 0 })).toBeNull();
    expect(macWheelEventInit({ x: 0, y: 0 })).toBeNull();
    expect(macWheelEventInit({ x: Number.NaN, y: 0, dy: 4 })).toBeNull();
    expect(macWheelEventInit({ x: 0, y: 0, scale: 1 })).toBeNull();
    expect(macWheelEventInit({ x: 0, y: 0, scale: 0 })).toBeNull();
    expect(macWheelEventInit({ x: 0, y: 0, scale: Number.POSITIVE_INFINITY })).toBeNull();
    expect(macWheelEventInit(undefined as never)).toBeNull();
  });

  it("zooms the sketch by how far the wheel moved", () => {
    // 100 pixels is one click of a Windows wheel.
    expect(macSketchZoomFactor(100, false)).toBeCloseTo(0.88);
    expect(macSketchZoomFactor(-100, false)).toBeCloseTo(1 / 0.88);
    expect(macSketchZoomFactor(4, false)).toBeGreaterThan(0.99);
    expect(macSketchZoomFactor(0, false)).toBe(1);
    expect(macSketchZoomFactor(Number.NaN, false)).toBe(1);
    // A pinch zooms by exactly what the fingers did.
    const pinch = macWheelEventInit({ x: 0, y: 0, scale: 1.2 });
    expect(macSketchZoomFactor(pinch!.deltaY, true)).toBeCloseTo(1.2);
    // One wild event never throws the view across the page.
    expect(macSketchZoomFactor(5000, false)).toBeCloseTo(1 / 1.5);
    expect(macSketchZoomFactor(-5000, false)).toBeCloseTo(1.5);
  });
});

describe("Mac Edit menu", () => {
  const idle = { typing: false, textSelected: false };

  it("knows its commands", () => {
    expect(isMacEditCommand("undo")).toBe(true);
    expect(isMacEditCommand("selectAll")).toBe(true);
    expect(isMacEditCommand("toString")).toBe(false);
    expect(isMacEditCommand("quit")).toBe(false);
  });

  it("presses Mintr's shortcut when nobody is typing", () => {
    expect(macEditPlan("undo", idle)).toEqual({ kind: "key", key: "z", code: "KeyZ", shift: false });
    expect(macEditPlan("redo", idle)).toEqual({ kind: "key", key: "z", code: "KeyZ", shift: true });
    expect(macEditPlan("copy", idle)).toEqual({ kind: "key", key: "c", code: "KeyC", shift: false });
    expect(macEditPlan("paste", idle)).toEqual({ kind: "key", key: "v", code: "KeyV", shift: false });
    expect(macEditPlan("selectAll", idle)).toEqual({ kind: "key", key: "a", code: "KeyA", shift: false });
  });

  it("leaves text to the Mac while someone is typing", () => {
    const typing = { typing: true, textSelected: false };
    expect(macEditPlan("copy", typing)).toEqual({ kind: "native" });
    expect(macEditPlan("cut", typing)).toEqual({ kind: "native" });
    expect(macEditPlan("paste", typing)).toEqual({ kind: "native" });
    expect(macEditPlan("selectAll", typing)).toEqual({ kind: "native" });
    expect(macEditPlan("undo", typing)).toEqual({ kind: "text", command: "undo" });
    expect(macEditPlan("redo", typing)).toEqual({ kind: "text", command: "redo" });
  });

  it("copies highlighted words rather than a shape", () => {
    expect(macEditPlan("copy", { typing: false, textSelected: true })).toEqual({ kind: "native" });
    expect(macEditPlan("paste", { typing: false, textSelected: true }).kind).toBe("key");
  });

  it("never runs one press twice", () => {
    const stamp = { key: "z", shift: false, at: 1000 };
    expect(macEditEcho(stamp, "z", false, 1000 + MAC_EDIT_ECHO_MS)).toBe(true);
    expect(macEditEcho(stamp, "Z", false, 990)).toBe(true);
    expect(macEditEcho(stamp, "z", false, 1001 + MAC_EDIT_ECHO_MS)).toBe(false);
    expect(macEditEcho(stamp, "z", true, 1000)).toBe(false);
    expect(macEditEcho(stamp, "c", false, 1000)).toBe(false);
    expect(macEditEcho(null, "z", false, 1000)).toBe(false);
  });

  it("aims the wheel where the page sees the pointer, so zooming doesn't creep upwards", () => {
    const init = macWheelEventInit({ x: 100, y: 140, dy: -3, discrete: true })!;
    expect(macWheelAim(init, { x: 100, y: 112, id: 1 })).toMatchObject({ clientX: 100, clientY: 112, deltaY: init.deltaY });
    expect(macWheelAim(init, null)).toBe(init);
  });

  it("turns a middle-button drag into the pointer events a browser sends", () => {
    const start = { x: 200, y: 150, id: 1 };
    expect(macMiddleEventInit({ phase: "began" }, start)).toMatchObject({ type: "pointerdown", init: { button: 1, buttons: 4, clientX: 200, clientY: 150, pointerId: 1, pointerType: "mouse" } });
    expect(macMiddleEventInit({ phase: "changed", dx: 30, dy: -10 }, start)).toMatchObject({ type: "pointermove", init: { buttons: 4, clientX: 230, clientY: 140 } });
    expect(macMiddleEventInit({ phase: "ended", dx: 30, dy: -10 }, start)).toMatchObject({ type: "pointerup", init: { button: 1, buttons: 0 } });
    expect(macMiddleEventInit({ phase: "cancelled" }, start)?.type).toBe("pointerup");
    expect(macMiddleEventInit({ phase: "changed", dx: Number.NaN }, start)?.init.clientX).toBe(200);
  });
});
