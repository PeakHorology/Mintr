import { describe, expect, it } from "vitest";
import { menuShiftToFit } from "@/lib/menuPlacement";

describe("pop-up menus stay on screen", () => {
  it("leaves a menu that fits", () => {
    expect(menuShiftToFit(300, 510, 1024)).toBe(0);
  });
  it("slides a menu back in from the left edge, like a folder at the far left on an iPad", () => {
    expect(menuShiftToFit(-120, 90, 834)).toBe(128);
  });
  it("slides a menu back in from the right edge", () => {
    expect(menuShiftToFit(700, 900, 834)).toBe(-74);
  });
  it("lines up the left edge when the menu is wider than the screen", () => {
    expect(menuShiftToFit(-50, 400, 300)).toBe(58);
  });
});
