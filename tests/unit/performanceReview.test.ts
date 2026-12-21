import { describe, expect, it } from "vitest";
import { designMeshBytes } from "@/lib/closedDesignMemory";
import { meshForShape } from "@/lib/editorShapeMesh";
import { parseLineEntry } from "@/lib/sketch/lineEntry";
import { toStl, toStlForShapes } from "@/lib/stlExport";
import type { WorkplaneShape } from "@/types/sketchforge";

function scan(triangles: number, more: Partial<WorkplaneShape> = {}): WorkplaneShape {
  const positions = Array.from({ length: triangles * 9 }, (_, index) => Math.sin(index * 12.9898) * 10 + 10);
  return {
    id: "scan", name: "Scan", kind: "mesh", color: "#ccc", x: 12, z: -7, elevation: 3, rotation: 0, size: 40, width: 40, depth: 20, height: 30,
    importedMesh: { positions, baseWidth: 20, baseDepth: 20, baseHeight: 20, triangleCount: triangles, sourceFormat: "stl" },
    ...more,
  };
}

describe("exporting a big scan", () => {
  it("writes the very same file a piece at a time, turned, stretched and mirrored included", () => {
    const small: WorkplaneShape = { id: "box", name: "Box", kind: "box", color: "#ccc", x: 80, z: 0, elevation: 0, rotation: 0, size: 5, width: 5, depth: 5, height: 5 };
    for (const more of [{}, { rotation: 37, rotationX: 20 }, { mirrorX: true }, { mirrorX: true, mirrorY: true, rotationZ: 15 }] as Partial<WorkplaneShape>[]) {
      const shapes = [scan(25_003, more), small];
      const pieces = toStlForShapes(shapes);
      expect(pieces.length).toBe(84 + (25_003 + 12) * 50);
      expect(Buffer.compare(pieces, toStl(shapes.map(meshForShape)))).toBe(0);
    }
  });
});

describe("memory held by closed designs", () => {
  it("counts exact solids and earlier bodies, each once", () => {
    const base = scan(100, { cadBrep: "x".repeat(50_000) });
    const shape = scan(100, { importedMesh: undefined, featureBase: base });
    const once = designMeshBytes({ revision: 1, shapes: [shape] });
    expect(once).toBe(100 * 9 * 8 + 50_000);
    expect(designMeshBytes({ revision: 1, shapes: [shape, { ...shape, id: "copy" }] })).toBe(once);
  });
});

describe("typed line lengths", () => {
  it("does not run two numbers together", () => {
    expect(parseLineEntry("1 2")).toBeNull();
    expect(parseLineEntry("50 < 4 5")).toBeNull();
    expect(parseLineEntry(" 20 + 30 < 45 ")).toEqual({ length: 50, angleDeg: 45 });
  });
});
