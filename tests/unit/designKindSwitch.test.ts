import { afterEach, describe, expect, it, vi } from "vitest";
import { designKindControl, designSwitchPlan, loadSwitchAsk, printOnlyShapeNames, saveSwitchAsk, switchDesignKind, tutorialKindNote } from "@/lib/designKindSwitch";
import { builtinGuideSession, PLATE_GUIDE_ID, POCKET_GUIDE_ID } from "@/lib/builtinGuides";

const BUILTIN_GUIDE_IDS = [PLATE_GUIDE_ID, POCKET_GUIDE_ID];
import { sceneMatchesGuide } from "@/lib/mintrGuide";
import { makeShapeFromAsset, toolbarShapeAssets } from "@/lib/shapeCatalog";
import type { WorkplaneShape } from "@/types/sketchforge";
import { DEFAULT_WORKPLANE_WORKSPACE, normalizeWorkspaceSettings } from "@/lib/workplaneSettings";

function shape(id: string) {
  const asset = toolbarShapeAssets.find((entry) => entry.id === id);
  if (!asset) throw new Error(`No shape ${id}`);
  return makeShapeFromAsset(asset, { x: 0, z: 0 });
}

const print = normalizeWorkspaceSettings({ ...DEFAULT_WORKPLANE_WORKSPACE, designKind: "print" });
const laser = normalizeWorkspaceSettings({ ...DEFAULT_WORKPLANE_WORKSPACE, designKind: "laser" });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("switching a design between 3D print and laser cut", () => {
  it("changes the kind and nothing about the laser or the sheet", () => {
    const toLaser = switchDesignKind({ ...print, materialPreset: "acrylic-5", materialThickness: 5 }, "laser");
    expect(toLaser.designKind).toBe("laser");
    expect([toLaser.materialPreset, toLaser.materialThickness]).toEqual(["acrylic-5", 5]);
    const back = switchDesignKind(toLaser, "print");
    expect(back.designKind).toBe("print");
    expect([back.materialPreset, back.materialThickness, back.printerPreset]).toEqual(["acrylic-5", 5, print.printerPreset]);
  });

  it("grows the plate to hold the laser bed and returns the same workspace when nothing changes", () => {
    const toLaser = switchDesignKind({ ...print, width: 200, depth: 200 }, "laser");
    expect(toLaser.width).toBeGreaterThanOrEqual(toLaser.laserWidth);
    expect(toLaser.depth).toBeGreaterThanOrEqual(toLaser.laserDepth);
    expect(switchDesignKind(print, "print")).toBe(print);
    expect(switchDesignKind(laser, "laser")).toBe(laser);
  });

  it("finds every print-only shape in the catalog by name", () => {
    const printOnly = toolbarShapeAssets.filter((asset) => asset.printOnly);
    expect(printOnly.length).toBeGreaterThan(0);
    for (const asset of printOnly) {
      const made = makeShapeFromAsset(asset, { x: 0, z: 0 });
      // A Name Plate and a Picture Keychain carry their settings once they are built; here a plain plate stands in.
      const built = asset.toolboxLabel
        ? { ...made, toolboxLabel: {} as NonNullable<WorkplaneShape["toolboxLabel"]> }
        : asset.pictureKeychain
          ? { ...made, pictureKeychain: {} as NonNullable<WorkplaneShape["pictureKeychain"]> }
          : made;
      expect(printOnlyShapeNames([built]), asset.name).toEqual([asset.name]);
    }
    for (const asset of toolbarShapeAssets.filter((entry) => !entry.printOnly)) {
      expect(printOnlyShapeNames([makeShapeFromAsset(asset, { x: 0, z: 0 })]), asset.name).toEqual([]);
    }
    expect(printOnlyShapeNames([shape("dice"), shape("box"), shape("dice"), shape("thread")])).toEqual(["Dice", "Threads"]);
  });

  it("switches an empty design without asking", () => {
    expect(designSwitchPlan([], print, "laser").ask).toBe(false);
    expect(designSwitchPlan([], laser, "print").ask).toBe(false);
    expect(designSwitchPlan([shape("box")], print, "laser").ask).toBe(true);
  });

  it("says the parts stay and what a laser does with them", () => {
    const plan = designSwitchPlan([shape("box")], print, "laser", { canSendToLaser: true });
    expect(plan.title).toBe("Switch this design to laser cut?");
    expect(plan.points[0]).toBe("Your parts stay just as they are. Nothing is deleted.");
    expect(plan.points.join(" ")).toContain("outline seen from above");
    expect(plan.points.join(" ")).toContain("3 mm plywood");
    expect(plan.points.at(-1)).toBe("You can switch back any time.");
    expect(plan.note).toContain("Send to laser");
    expect([plan.confirm, plan.cancel]).toEqual(["Switch to laser cut", "Stay on 3D print"]);
  });

  it("names the 3D-print-only shapes that stay", () => {
    const one = designSwitchPlan([shape("box"), shape("dice")], print, "laser").points.join(" ");
    expect(one).toContain("Dice is made for 3D printing. It stays in your design");
    const two = designSwitchPlan([shape("dice"), shape("thread")], print, "laser").points.join(" ");
    expect(two).toContain("Dice and Threads are made for 3D printing. They stay in your design");
    expect(designSwitchPlan([shape("box")], print, "laser").points.join(" ")).not.toContain("made for 3D printing");
  });

  it("leaves the sheet out when the laser design engraves inside crystal", () => {
    const crystal = { ...print, materialPreset: "k9-crystal" };
    const text = designSwitchPlan([shape("box")], normalizeWorkspaceSettings(crystal), "laser").points.join(" ");
    expect(text).not.toContain("outline seen from above");
    expect(text).not.toContain("as thick as your sheet");
  });

  it("says score and engrave choices are kept when going back to 3D print", () => {
    const plain = designSwitchPlan([shape("box")], laser, "print");
    expect(plain.title).toBe("Switch this design to 3D print?");
    expect(plain.points).toHaveLength(3);
    expect(plain.note).toBeNull();
    const scored = designSwitchPlan([{ ...shape("box"), laserJob: "score" as const }], laser, "print");
    expect(scored.points.join(" ")).toContain("cut, score and engrave choices are kept");
  });

  it("explains the switch until Don't show this again is ticked, and Settings brings it back", () => {
    const store = new Map<string, string>();
    const sent: boolean[] = [];
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
      },
      dispatchEvent: (event: { detail: boolean }) => sent.push(event.detail) > 0,
    });
    vi.stubGlobal("CustomEvent", class {
      detail: boolean;
      constructor(_type: string, init: { detail: boolean }) {
        this.detail = init.detail;
      }
    });
    expect(loadSwitchAsk()).toBe(true);
    saveSwitchAsk(false);
    expect(loadSwitchAsk()).toBe(false);
    saveSwitchAsk(true);
    expect(loadSwitchAsk()).toBe(true);
    expect(store.size).toBe(0);
    expect(sent).toEqual([false, true]);
  });

  it("explains the switch when the choice can't be read", () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => { throw new Error("blocked"); } } });
    expect(loadSwitchAsk()).toBe(true);
  });

  it("shows the switch only to people with a laser, and a plain label in a tutorial", () => {
    expect(designKindControl("print", { hasLaser: false, tutorial: false })).toBe("hidden");
    expect(designKindControl("print", { hasLaser: false, tutorial: true })).toBe("hidden");
    expect(designKindControl("print", { hasLaser: true, tutorial: false })).toBe("switch");
    expect(designKindControl("laser", { hasLaser: false, tutorial: false })).toBe("switch");
    expect(designKindControl("print", { hasLaser: true, tutorial: true })).toBe("label");
    expect(designKindControl("laser", { hasLaser: true, tutorial: true })).toBe("label");
    expect(tutorialKindNote("print")).toContain("This tutorial is a 3D print design");
    expect(tutorialKindNote("laser")).toContain("laser cut design");
  });

  it("is kept out of tutorials because a laser design's sheet-thick parts fail a tutorial's steps", () => {
    const box = toolbarShapeAssets.find((entry) => entry.id === "box")!;
    const asTaught = makeShapeFromAsset(box, { x: 0, z: 0 });
    const onSheet = makeShapeFromAsset(box, { x: 0, z: 0 }, undefined, 3);
    expect(sceneMatchesGuide([makeShapeFromAsset(box, { x: 0, z: 0 })], [asTaught])).toBe(true);
    expect(sceneMatchesGuide([onSheet], [asTaught])).toBe(false);
  });

  it("ships tutorials with no laser-only parts in them, so they are all 3D print designs", () => {
    expect(BUILTIN_GUIDE_IDS.length).toBeGreaterThan(0);
    for (const id of BUILTIN_GUIDE_IDS) {
      const session = builtinGuideSession(id);
      expect(session, id).not.toBeNull();
      for (const entry of session!.history) {
        for (const made of entry.shapes) {
          expect(made.laserJob, `${id}: ${made.name}`).toBeUndefined();
          expect(made.laserLink, `${id}: ${made.name}`).toBeUndefined();
        }
      }
    }
  });
});
