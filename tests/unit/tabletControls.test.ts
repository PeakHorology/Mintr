import { describe, expect, it } from "vitest";
import { TABLET_CONTROLS } from "@/lib/tabletControls";
import { lookupSageGuide } from "@/lib/sageGuides";
import { SETTING_TIPS } from "@/lib/settingGuides";
import { touchWords } from "@/lib/touchText";

const rows = TABLET_CONTROLS.flatMap((group) => group.rows);

describe("Settings → Controls on the iPad", () => {
  it("covers the view, parts, the Pencil, sketching and help", () => {
    expect(TABLET_CONTROLS.map((group) => group.title)).toEqual([
      "Look around",
      "Pick and move parts",
      "Apple Pencil",
      "Sketching",
      "Help and numbers",
    ]);
    for (const group of TABLET_CONTROLS) expect(group.rows.length, group.title).toBeGreaterThan(0);
  });

  it("names each control once within its group, so the list keys stay unique", () => {
    for (const group of TABLET_CONTROLS) {
      const names = group.rows.map((row) => row.name);
      expect(new Set(names).size, group.title).toBe(names.length);
    }
  });

  it("speaks in touch words, never mouse or keyboard ones", () => {
    const pcWords = /\b(click|hover|scroll|mouse|cursor|wheel|right-click|Shift|Ctrl|Alt|Esc|Enter|shortcut|keyboard)\b/i;
    for (const row of rows) {
      expect(row.name, row.name).not.toMatch(pcWords);
      expect(row.how, row.name).not.toMatch(pcWords);
    }
  });

  it("keeps each line short and finished", () => {
    for (const row of rows) {
      expect(row.how.length, row.name).toBeLessThanOrEqual(150);
      expect(row.how.endsWith("."), row.name).toBe(true);
    }
  });
});

describe("Sage on the iPad, where it has no button", () => {
  it("says Sage is always on and how to ask it", () => {
    const sage = lookupSageGuide("sage")!;
    expect(touchWords(sage.what)).toBe("Explains the tool you press and hold.");
    expect(sage.steps.map(touchWords)).toEqual([
      "Sage is always on, so there is no button for it.",
      "Press and hold a button to read what it is for.",
      "To hide Sage, switch off Show Sage in Settings.",
    ]);
  });

  it("describes Show Sage without a button or a shortcut", () => {
    expect(touchWords(SETTING_TIPS.sageEnabled)).toBe("Show Sage's help cards and Sage search. Switch it off to hide Sage everywhere.");
  });

  it("calls the device an iPad and drops the wheel", () => {
    expect(touchWords("No crash report is saved on this computer.")).toBe("No crash report is saved on this iPad.");
    expect(touchWords("It looks the same on any computer.")).toBe("It looks the same on any computer.");
    expect(touchWords("Drag to move it, and scroll over it to change its size.")).toBe("Drag to move it.");
    expect(touchWords(SETTING_TIPS.zoomSpeed)).not.toMatch(/mouse|wheel|scroll/);
  });
});
