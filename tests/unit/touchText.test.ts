import { describe, expect, it } from "vitest";
import { pickTouchText, touchText, touchWords } from "@/lib/touchText";
import { TOOL_DESCRIPTIONS } from "@/lib/toolDescriptions";
import { lookupSageGuide } from "@/lib/sageGuides";

describe("touchText", () => {
  it("keeps the desktop wording exactly as it is off the iPad", () => {
    const desktop = "Click a point, Shift-click several. Esc cancels.";
    expect(pickTouchText(false, desktop)).toBe(desktop);
    expect(pickTouchText(false, desktop, "Tap points.")).toBe(desktop);
    // In node there is no document, so the iPad layout is never on.
    expect(touchText(desktop)).toBe(desktop);
  });

  it("uses the iPad wording given, or the word-by-word one", () => {
    expect(pickTouchText(true, "Click it", "Tap it now")).toBe("Tap it now");
    expect(pickTouchText(true, "Click it")).toBe("Tap it");
  });
});

describe("touchWords", () => {
  it("turns mouse words into finger words, keeping capitals", () => {
    expect(touchWords("Right-click for help")).toBe("Press and hold for help");
    expect(touchWords("right-click the step")).toBe("press and hold the step");
    expect(touchWords("Click a face. Then click Apply.")).toBe("Tap a face. Then tap Apply.");
    expect(touchWords("Double-click a step to open it.")).toBe("Double-tap a step to open it.");
    expect(touchWords("Click and drag to place a square.")).toBe("Drag to place a square.");
    expect(touchWords("Hover a button to read what it is for.")).toBe("Press and hold a button to read what it is for.");
    expect(touchWords("A click inside a shape copies it.")).toBe("A tap inside a shape copies it.");
  });

  it("drops hints that need a key held down, and keeps the rest", () => {
    expect(touchWords("Esc to cancel")).toBe("");
    expect(touchWords("Adjust, then Create. Esc cancels")).toBe("Adjust, then Create.");
    expect(touchWords("Click highlighted model edges to toggle them. Hold Shift to add or remove a single edge."))
      .toBe("Tap highlighted model edges to toggle them.");
    expect(touchWords("Draw straight line segments. Type 50<30 for a length and angle, or hold Shift to snap in 15° steps."))
      .toBe("Draw straight line segments. Type 50<30 for a length and angle.");
    expect(touchWords("The cut covered the whole part, so nothing is left. Press Ctrl+Z to undo."))
      .toBe("The cut covered the whole part, so nothing is left. Tap Undo to bring it back.");
    expect(touchWords("Click Undo, or press the shortcut.")).toBe("Tap Undo.");
  });

  it("swaps a modifier for the touch way where there is one", () => {
    expect(touchWords("Group needs both selected. Click the hole, then hold Shift and click the box. Ctrl+A selects everything."))
      .toBe("Group needs both selected. Tap the hole, then press and hold the box to add it.");
    expect(touchWords("Click the object, click again on any part it missed, and Shift-click shadows."))
      .toBe("Tap the object, tap again on any part it missed, and press and hold shadows.");
    expect(touchWords("Select a body with a sketch feature, or Alt-click a feature then Edit sketch"))
      .toBe("Select a body with a sketch feature, or pick a feature in the Parts tab, then Edit sketch");
  });

  it("does not split numbers or touch copy with nothing to change", () => {
    expect(touchWords("Each pixel is 0.25 mm. Hold Shift for a straight stroke.")).toBe("Each pixel is 0.25 mm.");
    expect(touchWords("Sent the file to xTool F1.")).toBe("Sent the file to xTool F1.");
    expect(touchWords("")).toBe("");
  });

  it("leaves no mouse or key words in the tool help and Sage", () => {
    const leftovers = /\b(click|clicks|hover|right-click|Shift|Ctrl|Alt|Esc)\b/i;
    for (const text of Object.values(TOOL_DESCRIPTIONS)) {
      expect(touchWords(text), text).not.toMatch(leftovers);
    }
    for (const key of ["sage", "undo", "smooth shape", "trace photo", "line"]) {
      const guide = lookupSageGuide(key);
      expect(guide, key).not.toBeNull();
      for (const text of [guide!.what, ...guide!.steps]) {
        expect(touchWords(text), text).not.toMatch(leftovers);
      }
    }
  });
});
