import { describe, expect, it } from "vitest";
import { TOUCH_HOLD_MS, TOUCH_HOLD_SLOP, touchHoldSelection, touchHoldStill } from "@/lib/touchHold";

describe("touch and hold to pick several parts", () => {
  it("adds a held part to what is already selected", () => {
    expect(touchHoldSelection(["a"], "b")).toEqual(["a", "b"]);
    expect(touchHoldSelection(["a", "b"], "c")).toEqual(["a", "b", "c"]);
  });

  it("takes a held part out of a selection of several", () => {
    expect(touchHoldSelection(["a", "b", "c"], "b")).toEqual(["a", "c"]);
    expect(touchHoldSelection(["a", "b"], "a")).toEqual(["b"]);
  });

  it("changes nothing when there is nothing to add to or take from", () => {
    // A slow start to an ordinary drag must not drop the part under the finger.
    expect(touchHoldSelection([], "a")).toBeNull();
    expect(touchHoldSelection(["a"], "a")).toBeNull();
  });

  it("never changes the list it was given", () => {
    const before = ["a", "b"];
    touchHoldSelection(before, "c");
    touchHoldSelection(before, "a");
    expect(before).toEqual(["a", "b"]);
  });

  it("counts a finger as holding only while it stays put", () => {
    expect(touchHoldStill(100, 100, 100, 100)).toBe(true);
    expect(touchHoldStill(100, 100, 104, 103)).toBe(true);
    expect(touchHoldStill(100, 100, 100 + TOUCH_HOLD_SLOP, 100)).toBe(false);
    expect(touchHoldStill(100, 100, 92, 92)).toBe(false);
  });

  it("waits longer than a tap, so a tap still picks one part", () => {
    // A tap is a touch shorter than 350 ms (WorkplaneViewport).
    expect(TOUCH_HOLD_MS).toBeGreaterThan(350);
    expect(TOUCH_HOLD_MS).toBeLessThanOrEqual(600);
  });
});
