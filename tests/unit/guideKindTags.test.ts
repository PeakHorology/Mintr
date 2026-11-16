import { afterEach, describe, expect, it, vi } from "vitest";
import { plateGuideSession, pocketGuideSession } from "@/lib/builtinGuides";
import { designKindHistoryEntry, editorHistoryEntry, type EditorHistoryEntry } from "@/lib/editorHistory";
import { createLessonProjectMeta, TUTORIALS } from "@/lib/introProject";
import {
  DESIGN_KIND_CUE,
  GUIDE_KINDS_LABEL,
  guideCardKinds,
  guideKinds,
  proposeGuideSteps,
  readGuideCatalog,
  rememberGuideSession,
  type GuideSession,
} from "@/lib/mintrGuide";
import { sceneShape } from "@/lib/shapeCatalog";
import type { WorkplaneShape } from "@/types/sketchforge";

function box(id: string, patch: Partial<WorkplaneShape> = {}) {
  return sceneShape({ name: id, kind: "box", color: "#d41721", width: 20, depth: 20, height: 20, ...patch, id });
}

function session(id: string, switches: boolean): GuideSession {
  const a = box("a");
  const b = box("b", { x: 60 });
  const history: EditorHistoryEntry[] = [
    editorHistoryEntry([], []),
    editorHistoryEntry([a], [], "Box added"),
    ...(switches ? [designKindHistoryEntry([a], [], "laser")] : []),
    editorHistoryEntry([a, b], [], "Box added"),
  ];
  return { id, guide: { title: id, author: "Sam", summary: "", steps: proposeGuideSteps(history, history.length - 1) }, history };
}

function stubStorage(seed: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(seed));
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
  });
  return store;
}

const kindsOf = (id: string) => readGuideCatalog().find((entry) => entry.id === id)?.kinds;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("tags on tutorial cards", () => {
  it("says what each tag means in plain words", () => {
    expect(GUIDE_KINDS_LABEL).toEqual({ print: "3D model", laser: "Laser cut", both: "3D model + Laser" });
  });

  it("works the tag out from the guide: its saved kind, or both when it switches", () => {
    const plain = session("plain", false);
    expect(guideKinds(plain.guide, plain.history, "print")).toBe("print");
    expect(guideKinds(plain.guide, plain.history, "laser")).toBe("laser");
    // A guide from before lasers has no kind saved.
    expect(guideKinds(plain.guide, plain.history)).toBe("print");
    expect(guideKinds(plain.guide, plain.history, null)).toBe("print");

    const switching = session("switching", true);
    expect(guideKinds(switching.guide, switching.history, "laser")).toBe("both");
    expect(guideKinds(switching.guide, switching.history, "print")).toBe("both");
    expect(guideKinds(switching.guide, switching.history)).toBe("both");
  });

  it("is not both when the author left the switch step out", () => {
    const switching = session("switching", true);
    const steps = switching.guide.steps.map((step) => (step.cue === DESIGN_KIND_CUE ? { ...step, included: false } : step));
    expect(guideKinds({ steps }, switching.history, "laser")).toBe("laser");
  });

  it("tags the tutorials that ship with Mintr by the kind they really are", () => {
    expect(TUTORIALS.map((tutorial) => tutorial.kinds)).toEqual(["print", "print", "print"]);
    expect(createLessonProjectMeta().workspace?.designKind).toBe("print");
    for (const shipped of [plateGuideSession(), pocketGuideSession()]) {
      expect(guideKinds(shipped.guide, shipped.history, "print")).toBe("print");
      for (const entry of shipped.history) {
        expect(entry.shapes.some((shape) => shape.laserJob || shape.laserLink)).toBe(false);
      }
    }
  });

  it("stores the tag with the card", () => {
    stubStorage();
    rememberGuideSession(session("guide:print", false), null, "print");
    rememberGuideSession(session("guide:laser", false), null, "laser");
    rememberGuideSession(session("guide:both", true), null, "laser");
    expect([kindsOf("guide:print"), kindsOf("guide:laser"), kindsOf("guide:both")]).toEqual(["print", "laser", "both"]);
  });

  it("keeps a card's tag when the guide is opened again without its kind", () => {
    stubStorage();
    rememberGuideSession(session("guide:laser", false), null, "laser");
    rememberGuideSession(session("guide:laser", false), null);
    expect(kindsOf("guide:laser")).toBe("laser");
    // A kind that is given wins, and a switch always shows.
    rememberGuideSession(session("guide:laser", false), null, "print");
    expect(kindsOf("guide:laser")).toBe("print");
    rememberGuideSession(session("guide:laser", true), null);
    expect(kindsOf("guide:laser")).toBe("both");
    // The switch step was taken out again: it is no longer both.
    rememberGuideSession(session("guide:laser", false), null);
    expect(kindsOf("guide:laser")).toBe("print");
  });

  it("gives a card saved before tags existed the kind of its own design", () => {
    stubStorage({
      "peakcad:guideCatalog": JSON.stringify([
        { id: "guide:old", title: "Old", author: "Sam", summary: "", path: null, steps: 2 },
        { id: "guide:odd", title: "Odd", author: "Sam", summary: "", path: null, steps: 2, kinds: "plasma" },
      ]),
    });
    const [old, odd] = readGuideCatalog();
    expect(old.kinds).toBeUndefined();
    expect(odd.kinds).toBeUndefined();
    expect(guideCardKinds(old)).toBe("print");
    expect(guideCardKinds(old, "print")).toBe("print");
    expect(guideCardKinds(old, "laser")).toBe("laser");
    expect(guideCardKinds({ kinds: "both" }, "print")).toBe("both");
    expect(guideCardKinds({ kinds: "laser" }, "print")).toBe("laser");
  });
});
