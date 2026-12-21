import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { designMeshBytes, designsToLetGo } from "@/lib/closedDesignMemory";
import {
  appendEditorHistorySnapshot,
  editorHistoryEntry,
  expandHistoryShapes,
  hydrateEditorHistoryState,
  projectShapesFingerprint,
} from "@/lib/editorHistory";
import { importedMeshForShape, meshAabb } from "@/lib/editorShapeMesh";
import { buildPickBvh, startPickBvh } from "@/lib/meshPickBvh";
import { getImportedMeshGeometry, patternGeometryCache, patternGeometryKey, revolveSolidGeometry } from "@/components/viewport/shapeObjects";
import type { WorkplaneShape } from "@/types/sketchforge";

function wave(cells = 40, seed = 0) {
  const positions: number[] = [];
  const point = (x: number, y: number) => positions.push(x * 0.137 - 2, Math.sin(x * 0.4 + seed) * Math.cos(y * 0.3) + 1, y * 0.133 - 2);
  for (let y = 0; y < cells; y += 1) for (let x = 0; x < cells; x += 1) {
    point(x, y); point(x + 1, y); point(x + 1, y + 1);
    point(x, y); point(x + 1, y + 1); point(x, y + 1);
  }
  return positions;
}

function scan(patch: Partial<WorkplaneShape> = {}, positions = wave()): WorkplaneShape {
  return {
    id: "scan", name: "Scan", kind: "mesh", color: "#888888", x: 0, z: 0, elevation: 0,
    size: 6, width: 6, depth: 6, height: 2, rotation: 0,
    importedMesh: { positions, baseWidth: 6, baseDepth: 6, baseHeight: 2, triangleCount: positions.length / 9, sourceFormat: "stl" },
    ...patch,
  };
}

/** The same scan with one corner moved, where a spot check of the corners doesn't look. */
function nudged(shape: WorkplaneShape, by = 0.5): WorkplaneShape {
  const positions = shape.importedMesh!.positions.slice();
  positions[10] += by;
  return { ...shape, importedMesh: { ...shape.importedMesh!, positions } };
}

describe("bounds of an imported mesh", () => {
  it("match the mesh that is exported, in every pose", () => {
    const poses: Partial<WorkplaneShape>[] = [
      {}, { rotation: 37 }, { rotationX: 20, rotation: -50, rotationZ: 110 }, { mirrorX: true, rotation: 25 },
      { mirrorY: true, mirrorZ: true, rotationX: 15 }, { width: 14, depth: 3, height: 9, rotation: 80, rotationZ: -30 },
      { x: 31, z: -12, elevation: 4.5, rotationX: 65 },
    ];
    for (const pose of poses) {
      const shape = scan(pose);
      const box = new THREE.Box3().setFromPoints(importedMeshForShape(shape).vertices.map((v) => new THREE.Vector3(...v)));
      const bounds = meshAabb(shape);
      expect([bounds.minX, bounds.minY, bounds.minZ, bounds.maxX, bounds.maxY, bounds.maxZ].map((n) => n.toFixed(9)))
        .toEqual([...box.min.toArray(), ...box.max.toArray()].map((n) => n.toFixed(9)));
    }
  });

  it("fall back to the part's size when a corner isn't a number", () => {
    const positions = wave();
    positions[100] = Number.NaN;
    expect(meshAabb(scan({ x: 5 }, positions))).toEqual({ minX: 2, maxX: 8, minY: 0, maxY: 2, minZ: -3, maxZ: 3 });
  });
});

describe("a small change in a big mesh", () => {
  it("is its own undo step, and undo brings the old corner back", () => {
    const before = scan();
    const after = nudged(before);
    const added = appendEditorHistorySnapshot([editorHistoryEntry([before], [])], 0, editorHistoryEntry([after], []));
    expect(added.changed).toBe(true);
    const undone = expandHistoryShapes(added.entries[0].shapes, added.entries[0].meshVault);
    expect(undone[0].importedMesh!.positions[10]).toBe(before.importedMesh!.positions[10]);
  });

  it("is noticed in the triangles too, but a rounding difference is not a change", () => {
    const base = scan();
    const indexed = (indices: number[]) => ({ ...base, importedMesh: { ...base.importedMesh!, indices } });
    const order = Array.from({ length: 600 }, (_, index) => index);
    const swapped = [...order];
    [swapped[301], swapped[302]] = [swapped[302], swapped[301]];
    expect(projectShapesFingerprint([indexed(order)])).not.toBe(projectShapesFingerprint([indexed(swapped)]));
    expect(projectShapesFingerprint([nudged(base, 1e-9)])).toBe(projectShapesFingerprint([base]));
  });

  it("keeps the undo steps of a design saved by an older Mintr", () => {
    const steps = [scan(), scan({ x: 10 }), scan({ x: 20 })].map((shape) => ({ ...editorHistoryEntry([shape], []), fingerprint: `old:${shape.x}` }));
    const opened = hydrateEditorHistoryState([scan({ x: 10 })], steps, 1);
    expect(opened.index).toBe(1);
    expect(opened.entries.map((entry) => entry.fingerprint)).toEqual([0, 10, 20].map((x) => projectShapesFingerprint([scan({ x })])));
    // Up to date already: the same steps come back, so saving doesn't pack them again.
    const again = hydrateEditorHistoryState([scan({ x: 10 })], opened.entries, 1);
    expect(again.entries.map((entry) => entry.fingerprint)).toEqual(opened.entries.map((entry) => entry.fingerprint));
  });
});

describe("a pattern's shared picture", () => {
  const copy = (shape: WorkplaneShape) => ({ ...shape, patternFeature: { sourceId: "source" } }) as WorkplaneShape;

  it("follows a source rebuilt with as many triangles", () => {
    const first = copy(scan());
    const rebuilt = copy(nudged(scan()));
    const shown = getImportedMeshGeometry(first.importedMesh!, patternGeometryKey(first));
    expect(getImportedMeshGeometry(copy(scan()).importedMesh!, patternGeometryKey(copy(scan())))).toBe(shown);
    const fresh = getImportedMeshGeometry(rebuilt.importedMesh!, patternGeometryKey(rebuilt));
    expect(fresh).not.toBe(shown);
    expect(fresh.getAttribute("position").getY(3) - shown.getAttribute("position").getY(3)).toBeCloseTo(0.5, 4);
  });

  it("doesn't pile up", () => {
    const one = scan();
    const before = patternGeometryCache.size;
    for (let width = 10; width < 110; width += 1) {
      const sized = copy({ ...one, width });
      getImportedMeshGeometry(sized.importedMesh!, patternGeometryKey(sized));
    }
    expect(patternGeometryCache.size).toBeLessThanOrEqual(before + 1);
    for (let seed = 1; seed < 90; seed += 1) {
      const other = copy(scan({}, wave(3, seed)));
      getImportedMeshGeometry(other.importedMesh!, patternGeometryKey(other));
    }
    expect(patternGeometryCache.size).toBeLessThanOrEqual(64);
  });

  it("redraws a revolved part when a point of its outline moves", () => {
    const revolved = (wide: number) => {
      const points = [[2, 0], [wide, 0], [wide, 10], [2, 10]].map(([x, z], index) => ({ id: `p${index}`, x, z }));
      const segments = points.map((point, index) => ({ id: `s${index}`, kind: "line", startId: point.id, endId: points[(index + 1) % 4].id }));
      return { ...scan(), id: "ring", importedMesh: undefined, sketchProfile: { points, segments }, sketchRevolveAxis: { x1: 0, z1: 0, x2: 0, z2: 10 } } as unknown as WorkplaneShape;
    };
    const small = revolveSolidGeometry(revolved(5));
    const large = revolveSolidGeometry(revolved(9));
    expect(small).toBeTruthy();
    expect(large).toBeTruthy();
    const across = (geometry: THREE.BufferGeometry) => {
      geometry.computeBoundingBox();
      return geometry.boundingBox!.getSize(new THREE.Vector3()).x;
    };
    expect(across(large!)).toBeGreaterThan(across(small!) + 7);
  });
});

describe("a click index built in the background", () => {
  it("is the same one, however often it pauses", () => {
    const soup = Float64Array.from(wave(30));
    const whole = buildPickBvh(soup)!;
    const job = startPickBvh(soup)!;
    let pauses = 0;
    let tree = job.run(() => true);
    while (!tree) {
      pauses += 1;
      tree = job.run(() => true);
    }
    expect(pauses).toBeGreaterThan(100);
    expect(tree.order).toEqual(whole.order);
    expect(tree.root).toEqual(whole.root);
  });
});

describe("closed designs in memory", () => {
  const design = (revision: number, triangles: number) => {
    const shape = scan({}, new Array<number>(triangles * 9).fill(0));
    return { revision, shapes: [shape], history: [editorHistoryEntry([shape], []), editorHistoryEntry([{ ...shape, x: 5 }], [])] };
  };
  const size = 1000 * 9 * 8;

  it("count a mesh shared by the undo steps once", () => {
    expect(designMeshBytes(design(1, 1000))).toBe(size);
  });

  it("go oldest first, but never one that is open or not yet stored", () => {
    const designs = { open: design(1, 1000), unsaved: design(2, 1000), old: design(3, 1000), older: design(2.5, 1000), recent: design(4, 1000) };
    const isOpen = (id: string) => id === "open";
    expect(designsToLetGo(designs, { isOpen, isStored: (id) => id !== "unsaved", limit: size * 2 })).toEqual({ letGo: ["older", "old"], waiting: false });
    expect(designsToLetGo(designs, { isOpen, isStored: () => false, limit: size * 2 })).toEqual({ letGo: [], waiting: true });
    expect(designsToLetGo(designs, { isOpen, isStored: () => true, limit: size * 9 })).toEqual({ letGo: [], waiting: false });
  });
});
