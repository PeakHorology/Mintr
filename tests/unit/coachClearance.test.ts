import { describe, expect, it } from "vitest";
import { coachTopClear } from "@/lib/coachClearance";

const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height });

describe("the tutorial card keeps clear of the switch and tool boxes", () => {
  const card = box(110, 100, 310, 180);

  it("stays put when nothing covers it, as on a wide screen", () => {
    expect(coachTopClear(card, [box(600, 90, 200, 40), box(700, 140, 500, 300)])).toBeNull();
  });

  it("moves below the Geometry / Sketch switch on an upright iPad", () => {
    expect(coachTopClear(card, [box(230, 90, 190, 40)])).toBe(142);
  });

  it("moves below the Extrude box, and below the switch above it too", () => {
    expect(coachTopClear(card, [box(230, 90, 190, 40), box(165, 140, 325, 280)])).toBe(432);
  });

  it("ignores boxes beside it or below it", () => {
    expect(coachTopClear(card, [box(430, 100, 200, 200), box(110, 300, 300, 100)])).toBeNull();
  });
});
