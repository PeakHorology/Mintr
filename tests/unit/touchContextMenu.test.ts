import { describe, expect, it } from "vitest";
import {
  installTouchHoldContextMenu,
  TOUCH_MENU_HOLD_MS,
  TOUCH_MENU_SKIP_SELECTOR,
  TOUCH_MENU_SLOP_PX,
  TOUCH_MENU_SWALLOW_MS,
  touchMenuHeld,
  touchMenuPointer,
  touchMenuStill,
  touchMenuSwallows,
} from "@/lib/touchContextMenu";

const press = { pointerId: 1, x: 100, y: 200, startedAt: 1000 };

describe("press and hold as right-click", () => {
  it("counts fingers and the pencil, not a mouse", () => {
    expect(touchMenuPointer("touch")).toBe(true);
    expect(touchMenuPointer("pen")).toBe(true);
    expect(touchMenuPointer("mouse")).toBe(false);
  });

  it("is a hold only after resting long enough", () => {
    expect(TOUCH_MENU_HOLD_MS).toBe(500);
    expect(touchMenuHeld(press, 1000)).toBe(false);
    expect(touchMenuHeld(press, 1499)).toBe(false);
    expect(touchMenuHeld(press, 1500)).toBe(true);
  });

  it("lets a resting finger wander a little", () => {
    expect(TOUCH_MENU_SLOP_PX).toBe(8);
    expect(touchMenuStill(press, 100, 200)).toBe(true);
    expect(touchMenuStill(press, 105, 205)).toBe(true);
    expect(touchMenuStill(press, 109, 200)).toBe(false);
    expect(touchMenuStill(press, 100, 190)).toBe(false);
  });

  it("swallows only the tap that comes with the release", () => {
    expect(touchMenuSwallows(null, 5000)).toBe(false);
    expect(touchMenuSwallows(5000, 5000)).toBe(true);
    expect(touchMenuSwallows(5000, 5000 + TOUCH_MENU_SWALLOW_MS - 1)).toBe(true);
    expect(touchMenuSwallows(5000, 5000 + TOUCH_MENU_SWALLOW_MS)).toBe(false);
    expect(touchMenuSwallows(5000, 4000)).toBe(false);
  });

  it("leaves the 3D view, the sketch and text boxes alone", () => {
    for (const host of [".three-workplane-host", ".sketch-plate", "canvas", "input", "textarea"]) {
      expect(TOUCH_MENU_SKIP_SELECTOR).toContain(host);
    }
  });

  it("does nothing without a page, so desktop and server builds are untouched", () => {
    const stop = installTouchHoldContextMenu();
    expect(typeof stop).toBe("function");
    stop();
  });
});
