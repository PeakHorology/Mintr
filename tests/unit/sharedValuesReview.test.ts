import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyDrivenPatch, editorRebuildEngine } from "@/lib/parametricRebuild";
import { makeShapeFromAsset, sceneShape, toolbarShapeAssets } from "@/lib/shapeCatalog";
import { createValuesController, type ValuesHost } from "@/lib/valuesController";
import type { ShapeValue, WorkplaneShape } from "@/types/sketchforge";

const SRC = path.resolve(__dirname, "../../apps/web/src");

function disc(id: string, more: Partial<WorkplaneShape> = {}): WorkplaneShape {
  return {
    ...sceneShape({ kind: "cylinder", id, name: id, color: "#ffffff", width: 40, depth: 40, height: 5 }),
    values: [{ name: "diameter", expression: "40", shared: true }, { name: "tall", expression: "5" }],
    drivenBy: { Width: "diameter", Length: "diameter", Height: "tall" },
    ...more,
  };
}

function setup(parts: WorkplaneShape[]) {
  const state = { parts, commits: 0, notices: [] as string[] };
  const controller = createValuesController({
    shapes: () => state.parts,
    unitMm: () => 1,
    toolBusy: () => false,
    engine: () => editorRebuildEngine(null),
    commitShapes: (next: WorkplaneShape[]) => { state.parts = next; state.commits += 1; },
    showShapes: () => undefined,
    updateShape: () => undefined,
    notice: (text: string) => { state.notices.push(text); },
    holdSession: () => undefined,
    report: () => undefined,
    reapplyLegacyEdgeSteps: async () => undefined,
  } as unknown as ValuesHost);
  return { state, controller };
}

const withValue = (part: WorkplaneShape, name: string, change: Partial<ShapeValue>) => ({
  ...part,
  values: part.values!.map((value) => (value.name === name ? { ...value, ...change } : value)),
});

describe("Values shared across parts", () => {
  it("keeps every size typed while an earlier one is still being worked out", async () => {
    const { state, controller } = setup([disc("a"), disc("b")]);
    const [a] = state.parts;
    const results = await Promise.all([
      controller.apply(withValue(a, "diameter", { expression: "41" }), "Resize"),
      controller.apply(withValue(a, "tall", { expression: "9" }), "Resize"),
    ]);
    expect(results).toEqual(["committed", "committed"]);
    expect(state.parts.map((part) => [part.width, part.height])).toEqual([[41, 9], [41, 5]]);
  });

  it("lets a part with older problems be fixed one at a time, or unlinked", async () => {
    const broken = disc("a", { drivenBy: { Width: "diameter", Length: "foo", Height: "bar" } });
    const first = setup([broken, disc("b")]);
    expect(await first.controller.apply(withValue(broken, "diameter", { shared: undefined }), "Unlinked")).toBe("committed");
    const second = setup([broken, disc("b")]);
    expect(await second.controller.apply({ ...broken, values: [...broken.values!, { name: "foo", expression: "20" }] }, "Added")).toBe("committed");
    // A new problem still stops the change.
    const third = setup([disc("a"), disc("b")]);
    expect(await third.controller.apply(withValue(third.state.parts[0], "diameter", { expression: "oops" }), "Resize")).toBe("dropped");
    expect(third.state.commits).toBe(0);
  });

  it("keeps a mirrored ready-made shape mirrored when a Value resizes it", () => {
    const plate = makeShapeFromAsset(toolbarShapeAssets.find((asset) => asset.id === "plate")!, { x: 3, z: 4, elevation: 0 });
    const next = applyDrivenPatch({ ...plate, mirrorX: true, rotation: 30 }, { width: 90 });
    expect(next).toMatchObject({ width: 90, mirrorX: true, rotation: 30, x: 3 });
  });
});

describe("the solid check for AI drafts", () => {
  it("loads no screen code, which a background worker cannot run", () => {
    const seen = new Set<string>();
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(/^import (?!type )[^;]*?from "@\/([^"]+)"/gm)) {
        const target = [".ts", ".tsx"].map((end) => path.join(SRC, match[1] + end)).find(existsSync);
        if (target) visit(target);
      }
    };
    visit(path.join(SRC, "workers/modelReview.worker.ts"));
    expect(seen.size).toBeGreaterThan(2);
    expect([...seen].filter((file) => file.endsWith(".tsx") || file.includes("editorBoolean"))).toEqual([]);
  });
});
