import { describe, expect, it } from "vitest";
import {
  activeReshape,
  compactReshape,
  curvedRamp,
  fullReshape,
  reshapeIsExact,
  reshapeKey,
  reshapePoint,
  reshapeSectionHeights,
  slopeTopLine,
} from "@/lib/shapeReshape";

const box = { width: 40, height: 20, depth: 10 };
const close = (actual: number[], expected: number[]) => actual.forEach((value, index) => expect(value).toBeCloseTo(expected[index], 6));

describe("reshape settings", () => {
  it("stores nothing for a plain part, so plain parts are built as before", () => {
    expect(compactReshape({ top: 100, bottom: 100, turn: 0, slope: { side: "right", end: 100 } })).toBeUndefined();
    expect(activeReshape({ reshape: { top: 100 } })).toBeNull();
    expect(reshapeKey({})).toBe("");
    expect(reshapeKey({ reshape: { turn: 0 } })).toBe("");
  });

  it("keeps only what changes the part, in range", () => {
    expect(compactReshape({ top: 150, turn: 9999, bottom: 100 })).toEqual({ turn: 720 });
    expect(compactReshape({ top: 40, leanX: 10 })).toEqual({ top: 40, leanX: 10 });
    expect(fullReshape({ narrow: { side: "nowhere" as never, end: 50 } }).narrow.side).toBe("right");
  });
});

describe("moving a point", () => {
  it("leaves the bottom where it is when only the top changes size", () => {
    const spec = fullReshape({ top: 50 });
    close(reshapePoint(spec, [20, -10, 5], box), [20, -10, 5]);
    close(reshapePoint(spec, [20, 10, 5], box), [10, 10, 2.5]);
  });

  it("shrinks the bottom too, for a cup or a funnel", () => {
    const spec = fullReshape({ bottom: 25 });
    close(reshapePoint(spec, [20, -10, 5], box), [5, -10, 1.25]);
    close(reshapePoint(spec, [20, 10, 5], box), [20, 10, 5]);
  });

  it("turns the top a quarter round", () => {
    const spec = fullReshape({ turn: 90 });
    close(reshapePoint(spec, [20, 10, 0], box), [0, 10, -20]);
    close(reshapePoint(spec, [20, -10, 0], box), [20, -10, 0]);
  });

  it("leans the top by the angle over the height", () => {
    const spec = fullReshape({ leanX: 45 });
    close(reshapePoint(spec, [0, 10, 0], box), [20, 10, 0]);
    close(reshapePoint(spec, [0, 0, 0], box), [10, 0, 0]);
  });

  it("slopes the top down toward the named end and keeps the far end's height", () => {
    const spec = fullReshape({ slope: { side: "right", end: 25 } });
    close(reshapePoint(spec, [-20, 10, 0], box), [-20, 10, 0]);
    close(reshapePoint(spec, [20, 10, 0], box), [20, -5, 0]);
    close(reshapePoint(spec, [20, -10, 0], box), [20, -10, 0]);
  });

  it("narrows across the part toward the named end, from where it starts", () => {
    const spec = fullReshape({ narrow: { side: "right", end: 0, start: 50 } });
    close(reshapePoint(spec, [-20, 0, 5], box), [-20, 0, 5]);
    close(reshapePoint(spec, [0, 0, 5], box), [0, 0, 5]);
    close(reshapePoint(spec, [10, 0, 5], box), [10, 0, 2.5]);
    close(reshapePoint(spec, [20, 0, 5], box), [20, 0, 0]);
    const front = fullReshape({ narrow: { side: "front", end: 50 } });
    close(reshapePoint(front, [20, 0, 5], box), [10, 0, 5]);
  });

  it("bends a ramp without moving its ends", () => {
    expect(curvedRamp(0, 80)).toBe(0);
    expect(curvedRamp(1, -80)).toBe(1);
    expect(curvedRamp(0.5, 100)).toBeLessThan(0.5);
    expect(curvedRamp(0.5, -100)).toBeGreaterThan(0.5);
  });
});

describe("exact bodies", () => {
  it("lofts a straight taper through two outlines and a turn through many", () => {
    expect(reshapeSectionHeights(fullReshape({ top: 50 }))).toEqual([0, 1]);
    expect(reshapeSectionHeights(fullReshape({ turn: 90 }))).toHaveLength(7);
  });

  it("builds a slope exactly on its own, and from the mesh with a taper", () => {
    expect(reshapeIsExact(fullReshape({ slope: { side: "left", end: 50 }, narrow: { side: "right", end: 50 } }))).toBe(true);
    expect(reshapeIsExact(fullReshape({ slope: { side: "left", end: 50 }, top: 80 }))).toBe(false);
  });

  it("draws the slope's top line from the full end to the low end", () => {
    const line = slopeTopLine(fullReshape({ slope: { side: "right", end: 50 } }), box);
    expect(line).toEqual([
      [-20, 20],
      [20, 10],
    ]);
  });
});
