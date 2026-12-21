import { afterAll, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import {
  boxedBooleanMeshShape,
  buildGroupedShapeFromSelection,
  canUseBoxBoolean,
  cutFullyConsumesSolids,
  manifoldBooleanMeshShape,
  manifoldUnionMeshShape,
  prepareBooleanOperands,
  punchThroughCutter,
} from "@/lib/editorBoolean";
import { meshForShape } from "@/lib/editorShapeMesh";
import { toNativeKernelSolids } from "@/lib/nativeKernelProtocol";
import type { WorkplaneShape } from "@/types/sketchforge";
import { loadTestManifold } from "../helpers/manifoldWorker";
import { hasNativeKernelExe, spawnNativeKernelClient } from "../helpers/nativeKernelChild";

vi.mock("@/lib/manifoldRuntime", () => ({
  getManifoldRuntime: () => loadTestManifold(),
  manifoldRuntimeIfReady: () => null,
  clearManifoldRuntimeCache: () => undefined,
}));

const cube: WorkplaneShape = { id: "p", name: "Box", kind: "box", width: 20, height: 20, depth: 20, size: 20, x: 0, z: 0, elevation: 0, rotation: 0, color: "#977766" };
const hole: WorkplaneShape = { ...cube, id: "h", hole: true, width: 10, depth: 10, size: 10 };

function volumeOf(vertices: number[][], faces: number[][]) {
  const at = (index: number) => new THREE.Vector3(...(vertices[index] as [number, number, number]));
  return Math.abs(faces.reduce((sum, [a, b, c]) => sum + at(a).dot(at(b).cross(at(c))) / 6, 0));
}
const shapeVolume = (shape: WorkplaneShape) => {
  const mesh = meshForShape(shape);
  return volumeOf(mesh.vertices, mesh.faces);
};

const cases: [string, WorkplaneShape[], number][] = [
  ["a second plate 0.2 mm above", [cube, { ...cube, id: "b", elevation: 20.2 }, hole], 14000],
  ["a second plate touching the first", [cube, { ...cube, id: "b", elevation: 20 }, hole], 14000],
  ["a thin cap over a tall base", [{ ...cube, height: 100 }, { ...cube, id: "b", elevation: 101, height: 0.8 }, { ...hole, height: 100 }], 30320],
  ["a taller part beside the hole's end", [cube, { ...cube, id: "b", x: 10, height: 40 }, hole], 20 * 20 * 20 + 20 * 20 * 20 + 10 * 20 * 20 - 2000],
  ["a hole through both plates", [cube, { ...cube, id: "b", elevation: 20 }, { ...hole, height: 40 }], 12000],
  ["a hole on the part's side", [cube, { ...hole, x: 5 }], 6000],
  ["a hole on the shared side of two parts", [cube, { ...cube, id: "b", x: 20 }, { ...hole, x: 5 }], 14000],
  ["a sloped hole", [cube, { ...hole, reshape: { top: 50 } }], 8000 - (2000 * 1.75) / 3],
  ["a sloped part", [{ ...cube, reshape: { top: 50 } }, { ...hole, width: 4, depth: 4, size: 4 }], 4346.667],
  ["a turned hole", [cube, { ...hole, rotation: 45, width: 8, depth: 8, size: 8 }], 8000 - 1280],
  ["a sideways hole", [cube, { ...hole, elevation: 0, rotationX: 90 }], 6000],
];

describe("a hole removes exactly what it covers", () => {
  const client = hasNativeKernelExe ? spawnNativeKernelClient() : null;
  afterAll(() => client?.close());

  it.each(cases)("%s, in the browser engine", async (_name, selection, expected) => {
    const group = await manifoldBooleanMeshShape(selection, { requireImported: false });
    expect(Math.abs(shapeVolume(group!) - expected)).toBeLessThan(0.5);
  });

  it.skipIf(!client)("in the desktop engine", async () => {
    let id = 900;
    for (const [name, selection, expected] of cases) {
      id += 1;
      const solids = toNativeKernelSolids(prepareBooleanOperands(selection, "subtract"));
      const reply = await client!.request({ id, type: "boolean", op: "subtract", solids: solids! });
      expect(reply.ok, `${name}: ${String(reply.message)}`).toBe(true);
      const positions = reply.positions as number[];
      const corners = Array.from({ length: positions.length / 3 }, (_, index) => positions.slice(index * 3, index * 3 + 3));
      const faces = Array.from({ length: corners.length / 3 }, (_, index) => [index * 3, index * 3 + 1, index * 3 + 2]);
      expect(Math.abs(volumeOf(corners, faces) - expected), name).toBeLessThan(0.5);
    }
  }, 60000);

  it("keeps a slope and rounded corners when parts are joined", async () => {
    const far = { ...cube, id: "far", x: 60 };
    const sloped = await manifoldUnionMeshShape([{ ...cube, reshape: { top: 50 } }, far]);
    expect(Math.abs(shapeVolume(sloped!) - (8000 * 1.75) / 3 - 8000)).toBeLessThan(0.5);
    const rounded = { ...cube, radius: 4 };
    const joined = await manifoldUnionMeshShape([rounded, far]);
    expect(Math.abs(shapeVolume(joined!) - shapeVolume(rounded) - 8000)).toBeLessThan(5);
  });

  it("is the same when the hole is prepared twice", () => {
    for (const [, selection] of cases) {
      const once = prepareBooleanOperands(selection, "subtract");
      expect(prepareBooleanOperands(once, "subtract")).toEqual(once);
    }
    const round = { ...cube, kind: "cylinder" as const };
    const trim = punchThroughCutter({ ...round, id: "trim", hole: true, elevation: 15 }, [round]);
    expect(trim.width).toBeCloseTo(20.04, 6);
    expect(punchThroughCutter(trim, [round])).toEqual(trim);
  });
});

describe("when the main engines can't cut", () => {
  it("only calls a part used up when that is certain", () => {
    const tall = { ...hole, height: 22, elevation: -1 };
    const used = (patch: Partial<WorkplaneShape>) => cutFullyConsumesSolids([cube, { ...tall, ...patch }]);
    expect(used({ kind: "tube", width: 36, depth: 36, size: 36, bevel: 2 })).toBe(false);
    expect(used({ kind: "cylinder", width: 22, depth: 22, size: 22 })).toBe(false);
    expect(used({ width: 32, depth: 32, size: 32, reshape: { top: 20 } })).toBe(false);
    expect(used({ width: 32, depth: 32, size: 32 })).toBe(true);
    expect(used({ width: 32, depth: 32, size: 32, rotation: 30 })).toBe(true);
    expect(used({ kind: "cylinder", width: 30, depth: 30, size: 30 })).toBe(true);
    // One part covered and one not.
    expect(cutFullyConsumesSolids([cube, { ...cube, id: "b", x: 60 }, { ...tall, width: 32, depth: 32, size: 32 }])).toBe(false);
  });

  it("keeps the parts when a tube hole passes round them, and says so when a box hole takes everything", async () => {
    const tube = await buildGroupedShapeFromSelection([cube, { ...hole, kind: "tube", width: 36, depth: 36, size: 36, bevel: 2, height: 22, elevation: -1 }]);
    expect(tube.consumed).toBe(false);
    const box = await buildGroupedShapeFromSelection([cube, { ...hole, width: 32, depth: 32, size: 32, height: 22, elevation: -1 }]);
    expect([box.group, box.consumed]).toEqual([null, true]);
  }, 30000);

  it("uses the plain-box shortcut for plain boxes only", () => {
    expect(shapeVolume(boxedBooleanMeshShape([cube, hole])!)).toBeCloseTo(6000, 3);
    for (const patch of [{ radius: 4 }, { reshape: { top: 50 } }] as Partial<WorkplaneShape>[]) {
      for (const selection of [[{ ...cube, ...patch }, hole], [cube, { ...hole, ...patch }]]) {
        expect(canUseBoxBoolean(selection)).toBe(false);
        expect(boxedBooleanMeshShape(selection)).toBeNull();
      }
    }
  });
});
