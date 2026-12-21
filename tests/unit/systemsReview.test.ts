import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ManifoldToplevel } from "manifold-3d";
import { parseDimensionEntryWithUnit } from "@/lib/dimensionEntry";
import { meshForShape } from "@/lib/editorShapeMesh";
import { buildCutLayout, closedGapNotice, type LaserJob } from "@/lib/laser/cutFile";
import { bedFitForShapes, type PrinterBed } from "@/lib/printerBed";
import { reachAabb } from "@/lib/shapeReach";
import { shapeExportQualityHintInScene } from "@/lib/stepQuality";
import { defaultSurfaceTexture } from "@/lib/texture/surfaceTexture";
import { holdSurfaceTextures, printMeshForShape, setSurfaceTextureScene, surfaceTexturesReady, surfaceTextureState, withHeldTextures } from "@/lib/texture/texturedShape";
import type { WorkplaneShape } from "@/types/sketchforge";
import { loadTestManifold } from "../helpers/manifoldWorker";

const worker = vi.hoisted(() => ({ fails: false, builds: 0 }));
vi.mock("@/lib/texture/surfaceTextureClient", () => ({
  textureSurfaceOffThread: async (positions: Float32Array, indices: Uint32Array) => {
    worker.builds += 1;
    if (worker.fails) throw new Error("no memory");
    // One extra triangle stands in for the pattern.
    return { positions, indices: new Uint32Array([...indices, ...indices.slice(0, 3)]) };
  },
}));

function part(overrides: Partial<WorkplaneShape> = {}): WorkplaneShape {
  return { id: "part", name: "Part", kind: "box", color: "#d41721", x: 0, z: 0, elevation: 0, size: 20, width: 20, depth: 20, height: 20, rotation: 0, ...overrides };
}

describe("typed sizes", () => {
  const mm = (text: string) => parseDimensionEntryWithUnit(text, 10)?.value ?? null;

  it("reads a whole number and a fraction as people write them", () => {
    expect(mm("1 1/2 in")).toBeCloseTo(38.1, 9);
    expect(mm("2 3/4\"")).toBeCloseTo(69.85, 9);
    expect(mm("-1 1/2in")).toBeCloseTo(-38.1, 9);
    expect(mm("1\u00a01/2 in")).toBeCloseTo(38.1, 9);
    expect(mm("2 * 1 1/2")).toBeCloseTo(3, 9);
    expect(mm("(1 1/2 + 1) in")).toBeCloseTo(63.5, 9);
    expect(mm("10 + 1 1/4")).toBeCloseTo(11.25, 9);
  });

  it("turns down numbers it could only guess at, and keeps plain sums", () => {
    for (const text of ["1 2mm", "1 11/2 in", "1 1/0 in", "1 1/2 3 in", "1. 5", "1 1/2/2 in"]) expect(mm(text), text).toBeNull();
    expect(mm("1 + 1/2 in")).toBeCloseTo(38.1, 9);
    expect(mm("60 + 12.5")).toBeCloseTo(72.5, 9);
    expect(mm("1/2in")).toBeCloseTo(12.7, 9);
    expect(mm("150 %")).toBeCloseTo(15, 9);
    expect(mm(" 20 mm ")).toBe(20);
  });
});

describe("the bed check", () => {
  const bed = { width: 40, depth: 40, height: 100 } as PrinterBed;
  const leaning = part({ reshape: { leanX: 45 } });

  it("counts how far a leaning part reaches, and leaves guides out", () => {
    expect(bedFitForShapes([part()], bed).message).toBeNull();
    expect(bedFitForShapes([leaning], bed).message).toBe("Past the 40 × 40 mm bed.");
    expect(bedFitForShapes([part({ x: 80, construction: true })], bed).message).toBeNull();
  });

  it("knows a hole reaches the leaning top of a part", () => {
    const top = reachAabb(leaning);
    expect(top.max[0] - top.min[0]).toBeCloseTo(40, 3);
    const cutter = part({ id: "cutter", hole: true, kind: "mesh", x: 25, width: 4, depth: 4, size: 4, height: 60, importedMesh: { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], baseWidth: 1, baseDepth: 1, baseHeight: 1, triangleCount: 1, sourceFormat: "stl" } });
    expect(shapeExportQualityHintInScene(leaning, [leaning, cutter])).toBe("faceted");
  });
});

describe("laser paths", () => {
  let runtime: ManifoldToplevel;
  beforeAll(async () => { runtime = await loadTestManifold(); });
  const layout = (shapes: WorkplaneShape[], kerfMm = 0, job: LaserJob = "cut") => (
    buildCutLayout(runtime, shapes.map((shape) => ({ name: shape.name, job, mesh: meshForShape(shape) })), { kerfMm })
  );

  it("cuts the shared stretch of two sides once", () => {
    expect(layout([part(), part({ x: 20 })]).cutLength).toBeCloseTo(140, 3);
    expect(layout([part(), part({ x: 20, z: 5 })]).cutLength).toBeCloseTo(145, 3);
    expect(layout([part(), part({ x: 15, width: 10, depth: 10, size: 10 })]).cutLength).toBeCloseTo(110, 3);
    expect(layout([part(), part({ x: 20, z: 5 })], 0, "score").scoreLength).toBeCloseTo(145, 3);
    expect(layout([part({ x: 0, rotation: 30 }), part({ x: 20 * Math.cos(Math.PI / 6), z: -20 * Math.sin(Math.PI / 6), rotation: 30 })]).cutLength).toBeCloseTo(140, 2);
  });

  it("leaves parts that share no line alone, corners on a side included", () => {
    const apart = layout([part(), part({ x: 40 })]);
    expect(apart.cutLength).toBeCloseTo(160, 3);
    expect(apart.cut.every((path) => path.closed && path.points.length === 4)).toBe(true);
    // A diamond's corner touching a square's side.
    const touching = layout([part(), part({ x: 10 + Math.SQRT2 * 10, rotation: 45 })]);
    expect(touching.cutLength).toBeCloseTo(160, 2);
  });

  const frame = (gap: number, turn = 0) => {
    const bars = [
      part({ id: "a", width: 20, depth: 10 - gap / 2, z: -5 - gap / 4 }), part({ id: "b", width: 20, depth: 10 - gap / 2, z: 5 + gap / 4 }),
      part({ id: "c", width: 1, depth: 20, x: -9.5 }), part({ id: "d", width: 1, depth: 20, x: 9.5 }),
    ];
    return part({ name: "Frame", kind: "mesh", rotation: turn, groupedShapes: bars, csg: { op: "assemble", version: 1 } });
  };

  it("says when a slot is narrower than the beam", () => {
    for (const turn of [0, 30]) {
      expect(layout([frame(0.15, turn)], 0.1).closed).toEqual([]);
      const lost = layout([frame(0.15, turn)], 0.2);
      expect(lost.closed).toEqual([{ name: "Frame", count: 1 }]);
      expect(closedGapNotice(lost, 0.2)).toContain("a narrow gap in Frame");
    }
    expect(closedGapNotice(layout([frame(0.15)], 0), 0)).toBeNull();
  });

  it("does not mistake round holes, inside corners or touching parts for lost gaps", () => {
    const plate = part({ kind: "tube", bevel: 6, sides: 96 });
    expect(layout([plate, part({ x: 20 })], 0.3).closed).toEqual([]);
    const corner = part({ kind: "mesh", groupedShapes: [part({ id: "a", width: 20, depth: 4 }), part({ id: "b", width: 4, depth: 20 })], csg: { op: "assemble", version: 1 } });
    expect(layout([corner], 0.5).closed).toEqual([]);
  });
});

describe("textures in an export", () => {
  const textured = (index: number, more: Partial<WorkplaneShape> = {}) => part({ id: `t${index}`, name: `Part ${index}`, width: 20 + index, surfaceTexture: defaultSurfaceTexture("knurl"), ...more });
  const faces = (shape: WorkplaneShape) => printMeshForShape(shape).faces.length;
  afterEach(() => { worker.fails = false; });

  it("keeps every texture, however many parts there are", async () => {
    const parts = Array.from({ length: 50 }, (_, index) => textured(index));
    const held = await holdSurfaceTextures(parts);
    expect(held.failed).toEqual([]);
    expect(withHeldTextures(held, () => parts.map(faces))).toEqual(parts.map(() => 13));
  }, 30_000);

  it("stops building once a big design is on screen", async () => {
    const parts = Array.from({ length: 40 }, (_, index) => textured(100 + index));
    setSurfaceTextureScene(parts);
    await holdSurfaceTextures(parts);
    const before = worker.builds;
    for (let draw = 0; draw < 3; draw += 1) expect(parts.every((shape) => surfaceTextureState(shape).status === "ready")).toBe(true);
    expect(worker.builds).toBe(before);
    setSurfaceTextureScene([]);
  }, 30_000);

  it("names the part when a texture fails, never prints it plain, and tries again", async () => {
    worker.fails = true;
    const shape = textured(200);
    const failed = await holdSurfaceTextures([part(), shape]);
    expect(failed.failed).toEqual(["Part 200"]);
    expect(surfaceTexturesReady([shape])).toBe(false);
    expect(() => withHeldTextures(failed, () => printMeshForShape(shape))).toThrow("Could not add the texture to Part 200");
    worker.fails = false;
    const again = await holdSurfaceTextures([shape]);
    expect(again.failed).toEqual([]);
    expect(withHeldTextures(again, () => faces(shape))).toBe(13);
  });

  it("prints the texture of a part inside a Tie", async () => {
    const tie = part({ id: "tie", kind: "mesh", x: 50, csg: { op: "assemble", version: 1 }, groupedShapes: [textured(300), part({ id: "plain", x: 40 })] });
    expect(surfaceTexturesReady([tie])).toBe(false);
    const held = await holdSurfaceTextures([tie]);
    expect(withHeldTextures(held, () => faces(tie))).toBe(25);
  });
});

describe("the clipboard", () => {
  /** Browser storage with a switch for each store. */
  function fakeBrowser() {
    const local = new Map<string, string>();
    const state = { record: undefined as unknown, idbWorks: true, localWorks: true };
    const later = (request: Record<string, unknown>, name: string) => queueMicrotask(() => (request[name] as (() => void) | undefined)?.());
    const indexedDB = {
      open: () => {
        const request: Record<string, unknown> = {
          result: {
            objectStoreNames: { contains: () => true },
            close: () => undefined,
            transaction: (_store: string, mode: string) => {
              const transaction: Record<string, unknown> = { error: null };
              transaction.objectStore = () => ({
                put: (value: unknown) => {
                  if (state.idbWorks) state.record = structuredClone(value);
                  setTimeout(() => (transaction[state.idbWorks ? "oncomplete" : "onabort"] as () => void)(), 0);
                },
                get: () => {
                  const get: Record<string, unknown> = { result: state.record };
                  later(get, "onsuccess");
                  return get;
                },
              });
              if (mode === "readonly") later(transaction, "oncomplete");
              return transaction;
            },
          },
        };
        later(request, "onsuccess");
        return request;
      },
    };
    vi.stubGlobal("window", {
      indexedDB,
      localStorage: {
        getItem: (key: string) => local.get(key) ?? null,
        setItem: (key: string, value: string) => {
          if (!state.localWorks) throw new Error("full");
          local.set(key, value);
        },
      },
    });
    return state;
  }
  afterEach(() => vi.unstubAllGlobals());
  /** A copy of the code with its own memory, as another window has. */
  const openWindow = async () => {
    vi.resetModules();
    return import("@/lib/shapeClipboard");
  };
  const names = (shapes: WorkplaneShape[]) => shapes.map((shape) => shape.name);

  it("pastes the newest copy in another window when the big store is full", async () => {
    const state = fakeBrowser();
    const first = await openWindow();
    await first.writeShapeClipboard([part({ name: "A" })]);
    const second = await openWindow();
    expect(names(await second.readShapeClipboard())).toEqual(["A"]);
    state.idbWorks = false;
    await first.writeShapeClipboard([part({ name: "B" })]);
    expect(names(await second.readShapeClipboard())).toEqual(["B"]);
    expect(names(await first.readShapeClipboard())).toEqual(["B"]);
  });

  it("still pastes in the same window when nothing can be stored, and gives way to a newer copy elsewhere", async () => {
    const state = fakeBrowser();
    const first = await openWindow();
    Object.assign(state, { idbWorks: false, localWorks: false });
    await first.writeShapeClipboard([part({ name: "C" })]);
    expect(names(await first.readShapeClipboard())).toEqual(["C"]);
    Object.assign(state, { idbWorks: true, localWorks: true });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await openWindow();
    await second.writeShapeClipboard([part({ name: "D" })]);
    expect(names(await first.readShapeClipboard())).toEqual(["D"]);
  });
});
