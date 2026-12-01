import { afterEach, describe, expect, it, vi } from "vitest";
import { FINGER_DRAG_START, FINGER_SHAPE_DRAG_EVENT, fingerDragStarts, sendFingerShapeDrag } from "@/lib/shapeAssetDrag";
import { numberInputMode } from "@/lib/numberKeyboard";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("dragging a shape out of the catalog with a finger", () => {
  it("drags only once the finger has moved sideways far enough", () => {
    expect(fingerDragStarts(0, 0)).toBe(false);
    expect(fingerDragStarts(-(FINGER_DRAG_START - 1), 0)).toBe(false);
    expect(fingerDragStarts(-FINGER_DRAG_START, 0)).toBe(true);
    expect(fingerDragStarts(-30, 10)).toBe(true);
    expect(fingerDragStarts(30, -5)).toBe(true);
  });

  it("leaves an up-and-down move to scroll the catalog", () => {
    expect(fingerDragStarts(0, 40)).toBe(false);
    expect(fingerDragStarts(5, -40)).toBe(false);
    expect(fingerDragStarts(20, 20)).toBe(false);
  });

  it("tells the 3D view where the finger is", () => {
    const sent: unknown[] = [];
    const target = new EventTarget();
    target.addEventListener(FINGER_SHAPE_DRAG_EVENT, (event) => sent.push((event as CustomEvent).detail));
    vi.stubGlobal("window", target);
    sendFingerShapeDrag({ phase: "move", x: 10, y: 20 });
    sendFingerShapeDrag({ phase: "drop", x: 12, y: 22 });
    expect(sent).toEqual([{ phase: "move", x: 10, y: 20 }, { phase: "drop", x: 12, y: 22 }]);
  });
});

describe("the keyboard a number box asks for", () => {
  it("asks for number keys on an iPad and a computer, even where words are allowed", () => {
    expect(numberInputMode(false, false)).toBe("decimal");
    expect(numberInputMode(true, false)).toBe("decimal");
  });

  it("gives a phone the full keyboard only where a box takes words", () => {
    expect(numberInputMode(false, true)).toBe("decimal");
    expect(numberInputMode(true, true)).toBe("text");
  });
});
