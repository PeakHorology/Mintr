import { describe, expect, it } from "vitest";
import {
  appendEditorHistorySnapshot,
  designKindAtHistoryIndex,
  designKindHistoryEntry,
  editorHistoryEntry,
  hydrateEditorHistoryState,
  type EditorHistoryEntry,
} from "@/lib/editorHistory";
import { plateGuideSession, pocketGuideSession } from "@/lib/builtinGuides";
import { compactGuideForFile, EMPTY_GUIDE_LOG, syncGuideLog } from "@/lib/guideLog";
import {
  DESIGN_KIND_CUE,
  describeGuideStep,
  guideLessonGroups,
  guidePrompt,
  guideStartKind,
  guideStepDefaultReason,
  proposeGuideSteps,
  type MintrGuide,
} from "@/lib/mintrGuide";
import { buildPeakcadDocument, parsePeakcadDocument, serializeMintrGuide } from "@/lib/peakcadDocument";
import { sceneShape } from "@/lib/shapeCatalog";
import type { WorkplaneShape } from "@/types/sketchforge";

function box(id: string, patch: Partial<WorkplaneShape> = {}) {
  return sceneShape({ name: id, kind: "box", color: "#d41721", width: 20, depth: 20, height: 20, ...patch, id });
}

const QUIET = {
  sketchMode: false,
  pickingFace: false,
  sketching: false,
  sketchingOffPart: false,
  sketchClosed: false,
  extrudeOpen: false,
  sketchPoints: [],
};

/** A design made the way the editor records it: a box, a switch to laser, then a second box. */
function switchedHistory() {
  const a = box("a");
  const b = box("b", { x: 60, height: 3 });
  let state = { entries: [editorHistoryEntry([], [])], index: 0 };
  const push = (entry: EditorHistoryEntry) => {
    const next = appendEditorHistorySnapshot(state.entries, state.index, entry);
    state = { entries: next.entries, index: next.index };
    return next.changed;
  };
  push(editorHistoryEntry([a], [], "Box added"));
  push(designKindHistoryEntry([a], [], "laser"));
  push(editorHistoryEntry([a, b], [], "Box added"));
  return { a, b, history: state.entries, push, state: () => state };
}

function guideFor(history: readonly EditorHistoryEntry[]): MintrGuide {
  return { title: "Tag", author: "Sam", summary: "", steps: proposeGuideSteps(history, history.length - 1) };
}

const PROJECT = { id: "p", name: "Tag", createdAt: 1, updatedAt: 1, accent: "cyan", shapes: 2 };

describe("switching 3D print and Laser cut inside a guide", () => {
  it("records the switch as a step of its own, with the same parts as the step before", () => {
    const { history } = switchedHistory();
    expect(history).toHaveLength(4);
    expect(history[2].designKind).toBe("laser");
    expect(history[2].label).toBe("Switched to Laser cut");
    expect(history[2].shapes).toEqual(history[1].shapes);
    expect(history[2].fingerprint).not.toBe(history[1].fingerprint);
  });

  it("does not add a step when only the selection changes right after a switch", () => {
    const { a, push, state } = switchedHistory();
    const before = state().entries.length;
    // Back on the switch step, the way undo leaves it.
    const onSwitch = { entries: state().entries.slice(0, 3), index: 2 };
    const same = appendEditorHistorySnapshot(onSwitch.entries, onSwitch.index, editorHistoryEntry([a], ["a"]));
    expect(same.changed).toBe(false);
    expect(same.entries).toHaveLength(3);
    expect(push(designKindHistoryEntry(state().entries.at(-1)!.shapes, [], "print"))).toBe(true);
    expect(state().entries).toHaveLength(before + 1);
  });

  it("knows which kind a design is at every step, for undo, redo and the History panel", () => {
    const { history } = switchedHistory();
    expect([0, 1, 2, 3].map((index) => designKindAtHistoryIndex(history, index))).toEqual(["print", "print", "laser", "laser"]);
    expect(designKindAtHistoryIndex(history.slice(0, 2), 1)).toBeNull();
    expect(designKindAtHistoryIndex(pocketGuideSession().history, 0)).toBeNull();
  });

  it("keeps the switch when a design is reopened", () => {
    const { a, b, history } = switchedHistory();
    const reopened = hydrateEditorHistoryState([a, b], JSON.parse(JSON.stringify(history)), 3);
    expect(reopened.entries.map((entry) => entry.designKind)).toEqual([undefined, undefined, "laser", undefined]);
    const onSwitch = hydrateEditorHistoryState([a], JSON.parse(JSON.stringify(history)), 2);
    expect(onSwitch.index).toBe(2);
    expect(onSwitch.entries[2].designKind).toBe("laser");
  });

  it("offers the switch as a guide step in plain words", () => {
    const { history } = switchedHistory();
    const steps = proposeGuideSteps(history, history.length - 1);
    expect(steps.map((step) => [step.cue, step.included])).toEqual([["box", true], [DESIGN_KIND_CUE, true], ["box", true]]);
    expect(steps[1].label).toBe("Switch to Laser cut");
    expect(describeGuideStep(steps[1], history, steps).title).toBe("Switch this design to Laser cut");
    expect(guideLessonGroups({ ...guideFor(history), steps }, history)).toHaveLength(3);
    expect(guideStepDefaultReason({ ...steps[1], included: false }, history)).toBe("Skipped: the learner is not asked to switch.");
  });

  it("opens the guide as the kind it starts as", () => {
    const { history } = switchedHistory();
    const steps = proposeGuideSteps(history, history.length - 1);
    expect(guideStartKind(history, steps)).toBe("print");
    const skipped = steps.map((step) => (step.cue === DESIGN_KIND_CUE ? { ...step, included: false } : step));
    expect(guideStartKind(history, skipped)).toBeNull();
    for (const session of [plateGuideSession(), pocketGuideSession()]) {
      expect(guideStartKind(session.history, session.guide.steps)).toBeNull();
    }
  });

  it("asks for the switch at the right point and passes once the design is that kind", () => {
    const { a, b, history } = switchedHistory();
    const guide = guideFor(history);
    const ask = (shapes: WorkplaneShape[], designKind: "print" | "laser") => guidePrompt({ ...QUIET, guide, history, shapes, designKind });

    expect(ask([], "print")).toMatchObject({ step: 1, total: 3, cue: "box" });
    const switchStep = ask([a], "print");
    expect(switchStep).toMatchObject({ step: 2, cue: DESIGN_KIND_CUE, title: "Switch this design to Laser cut", switchTo: "laser", complete: false });
    expect(switchStep?.body).toContain("Switch to Laser cut");
    expect(ask([a], "laser")).toMatchObject({ step: 3, cue: "box" });
    expect(ask([a], "laser")?.switchTo).toBeUndefined();
    expect(ask([a, b], "laser")?.complete).toBe(true);
    // Switched back by undo: the step is asked for again.
    expect(ask([a, b], "print")).toMatchObject({ step: 2, switchTo: "laser" });
  });

  it("follows a guide that switches there and back", () => {
    const { a, b, push, state } = switchedHistory();
    push(designKindHistoryEntry([a, b], [], "print"));
    const full = state().entries;
    const guide = guideFor(full);
    const ask = (shapes: WorkplaneShape[], designKind: "print" | "laser") => guidePrompt({ ...QUIET, guide, history: full, shapes, designKind });
    expect(guideStartKind(full, guide.steps)).toBe("print");
    expect(ask([a], "print")).toMatchObject({ step: 2, switchTo: "laser" });
    expect(ask([a], "laser")).toMatchObject({ step: 3, cue: "box" });
    expect(ask([a, b], "laser")).toMatchObject({ step: 4, switchTo: "print", title: "Switch this design to 3D print" });
    expect(ask([a, b], "print")?.complete).toBe(true);
  });

  it("carries the switch through the longer guide log and a saved .mintrguide file", () => {
    const { a, history } = switchedHistory();
    const log = syncGuideLog(EMPTY_GUIDE_LOG, history, history.length - 1);
    expect(log.entries.map((entry) => entry.designKind)).toEqual([undefined, undefined, "laser", undefined]);
    const steps = proposeGuideSteps(log.entries, log.entries.length - 1);
    const packed = compactGuideForFile(log.entries, steps);
    const text = serializeMintrGuide(buildPeakcadDocument({
      project: PROJECT,
      shapes: packed.history.at(-1)!.shapes,
      history: packed.history,
      historyIndex: packed.history.length - 1,
      guide: { title: "Tag", author: "Sam", summary: "", steps: packed.steps },
    }));
    const opened = parsePeakcadDocument(text);
    expect(opened.history?.map((entry) => entry.designKind)).toEqual([undefined, undefined, "laser", undefined]);
    expect(opened.guide?.steps.map((step) => step.cue)).toEqual(["box", DESIGN_KIND_CUE, "box"]);
    expect(guideStartKind(opened.history!, opened.guide!.steps)).toBe("print");
    expect(guidePrompt({ ...QUIET, guide: opened.guide!, history: opened.history!, shapes: [a], designKind: "print" })?.switchTo).toBe("laser");
  });

  it("drops a kind a file made up", () => {
    const { history } = switchedHistory();
    const forged = history.map((entry, index) => (index === 1 ? { ...entry, designKind: "plasma" as unknown as "laser" } : entry));
    const text = serializeMintrGuide(buildPeakcadDocument({
      project: PROJECT,
      shapes: [],
      history: forged,
      historyIndex: forged.length - 1,
      guide: guideFor(history),
    }));
    expect(parsePeakcadDocument(text).history?.[1].designKind).toBeUndefined();
  });

  it("leaves guides saved before the switch existed exactly as they were", () => {
    for (const session of [plateGuideSession(), pocketGuideSession()]) {
      const end = session.history.at(-1)!.shapes;
      const input = { ...QUIET, guide: session.guide, history: session.history };
      expect(session.guide.steps.some((step) => step.cue === DESIGN_KIND_CUE)).toBe(false);
      for (const shapes of [[], end]) {
        const plain = guidePrompt({ ...input, shapes });
        expect(guidePrompt({ ...input, shapes, designKind: "print" })).toEqual(plain);
        expect(guidePrompt({ ...input, shapes, designKind: "laser" })).toEqual(plain);
        expect(plain?.switchTo).toBeUndefined();
      }
    }
  });
});
