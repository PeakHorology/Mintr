import { afterAll, describe, expect, it } from "vitest";
import { meshForShape, type MeshData } from "@/lib/editorShapeMesh";
import { toNativeKernelSolid } from "@/lib/nativeKernelProtocol";
import { reshapeBuildKey, reshapeSolidJob, serializeReshapeJob } from "@/lib/reshapeSolid";
import { canReshape } from "@/lib/shapeReshape";
import type { ShapeReshape, WorkplaneShape } from "@/types/sketchforge";
import { hasNativeKernelExe, spawnNativeKernelClient } from "../helpers/nativeKernelChild";

function part(kind: WorkplaneShape["kind"], reshape?: ShapeReshape, extra: Partial<WorkplaneShape> = {}): WorkplaneShape {
  return {
    id: `${kind}-${JSON.stringify(reshape ?? {})}`,
    name: kind,
    kind,
    color: "#2aa77e",
    x: 0,
    z: 0,
    elevation: 0,
    size: 30,
    width: 30,
    depth: 20,
    height: 24,
    rotation: 0,
    // Round parts keep their own smoothness; only a polygon has a count of sides.
    sides: kind === "polygon" ? 6 : undefined,
    bevel: 3,
    reshape,
    ...extra,
  };
}

function volume(mesh: MeshData) {
  let sum = 0;
  for (const [a, b, c] of mesh.faces) {
    const [ax, ay, az] = mesh.vertices[a];
    const [bx, by, bz] = mesh.vertices[b];
    const [cx, cy, cz] = mesh.vertices[c];
    sum += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return sum / 6;
}

/** Every edge of a closed mesh is shared by exactly two triangles, once each way. */
function openEdges(mesh: MeshData) {
  const key = (index: number) => mesh.vertices[index].map((value) => Math.round(value * 1e4)).join(",");
  const edges = new Map<string, number>();
  for (const face of mesh.faces) {
    for (let k = 0; k < 3; k += 1) {
      const a = key(face[k]);
      const b = key(face[(k + 1) % 3]);
      if (a === b) continue;
      const forward = `${a}>${b}`;
      const backward = `${b}>${a}`;
      if (edges.has(backward)) {
        const left = edges.get(backward)! - 1;
        if (left === 0) edges.delete(backward);
        else edges.set(backward, left);
      } else edges.set(forward, (edges.get(forward) ?? 0) + 1);
    }
  }
  return edges.size;
}

function bounds(mesh: MeshData) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const vertex of mesh.vertices) for (let k = 0; k < 3; k += 1) {
    min[k] = Math.min(min[k], vertex[k]);
    max[k] = Math.max(max[k], vertex[k]);
  }
  return { min, max };
}

const CASES: Array<[string, WorkplaneShape]> = [
  ["box, top smaller", part("box", { top: 50 })],
  ["box, bottom smaller", part("box", { bottom: 40 })],
  ["box to a point", part("box", { top: 0 })],
  ["box turned", part("box", { turn: 90 })],
  ["box leaning", part("box", { leanX: 20, leanZ: -10 })],
  ["box sloped", part("box", { slope: { side: "right", end: 30 } })],
  ["box sloped with a curve", part("box", { slope: { side: "back", end: 20, curve: 60 } })],
  ["box narrowed", part("box", { narrow: { side: "left", end: 40 } })],
  ["box narrowed to a point, late", part("box", { narrow: { side: "front", end: 0, start: 40 } })],
  ["box narrowed with a curve and sloped", part("box", { narrow: { side: "right", end: 20, curve: 70 }, slope: { side: "right", end: 40 } })],
  ["box sloped and tapered (mesh only)", part("box", { slope: { side: "right", end: 40 }, top: 70 })],
  ["cylinder, top smaller and turned", part("cylinder", { top: 60, turn: 45 })],
  ["cylinder narrowed", part("cylinder", { narrow: { side: "right", end: 30 } })],
  ["polygon twisted", part("polygon", { turn: 120 })],
  ["polygon leaning, top smaller", part("polygon", { leanZ: 15, top: 70 })],
  ["tube, top bigger than bottom", part("tube", { bottom: 60 })],
  ["tube sloped", part("tube", { slope: { side: "left", end: 50 } })],
  ["cone leaning", part("cone", { leanX: 25 }, { baseRadius: 15, topRadius: 5 })],
];

describe("reshaped meshes", () => {
  it.each(CASES)("%s is closed, keeps its base and is the right way out", (_, shape) => {
    const mesh = meshForShape(shape);
    expect(openEdges(mesh)).toBe(0);
    expect(volume(mesh)).toBeGreaterThan(0);
    const box = bounds(mesh);
    expect(box.min[1]).toBeCloseTo(0, 6);
  });

  it("has the volume of a frustum when the top is half size", () => {
    const mesh = meshForShape(part("box", { top: 50 }));
    const bottom = 30 * 20;
    const top = 15 * 10;
    expect(volume(mesh)).toBeCloseTo((24 / 3) * (bottom + top + Math.sqrt(bottom * top)), 3);
  });

  it("keeps the volume when it only turns or leans", () => {
    const plain = 30 * 20 * 24;
    expect(Math.abs(volume(meshForShape(part("box", { turn: 90 }))) - plain) / plain).toBeLessThan(0.001);
    expect(volume(meshForShape(part("box", { leanX: 30 })))).toBeCloseTo(plain, 3);
  });

  it("halves a box sloped down to nothing", () => {
    expect(volume(meshForShape(part("box", { slope: { side: "right", end: 0 } })))).toBeCloseTo((30 * 20 * 24) / 2, 3);
  });

  it("leans the top over by the height times the angle", () => {
    const box = bounds(meshForShape(part("box", { leanX: 45 })));
    expect(box.max[0]).toBeCloseTo(15 + 24, 4);
    expect(box.min[0]).toBeCloseTo(-15, 4);
  });

  it("leaves a plain part exactly as it was", () => {
    const plain = part("box");
    expect(meshForShape({ ...plain, reshape: { top: 100, turn: 0 } })).toEqual(meshForShape(plain));
    expect(toNativeKernelSolid({ ...plain, reshape: { top: 100 } })?.reshape).toBeUndefined();
    expect(reshapeBuildKey(plain)).toBeNull();
  });

  it("offers reshape only to plain upright parts", () => {
    expect(canReshape(part("box"))).toBe(true);
    expect(canReshape(part("sphere"))).toBe(false);
    expect(canReshape(part("box", undefined, { radius: 2 }))).toBe(false);
    expect(canReshape(part("box", undefined, { edgeTreatments: [{} as never] }))).toBe(false);
  });
});

describe("reshaped exact bodies", () => {
  it("sends a reshaped part to the engine as its outlines", () => {
    const solid = toNativeKernelSolid(part("box", { top: 50 }));
    expect(solid?.kind).toBe("box");
    expect(solid?.reshape?.sections).toHaveLength(2);
    expect(solid?.reshape?.smooth).toBe(false);
  });

  it("lofts a turn smoothly through many outlines", () => {
    const job = reshapeSolidJob(part("box", { turn: 90 }));
    expect(job?.smooth).toBe(true);
    expect(job?.sections.length).toBeGreaterThan(4);
  });

  it("ends a box sized to nothing in a point", () => {
    const job = reshapeSolidJob(part("box", { top: 0 }));
    expect(job?.sections.at(-1)?.point).toEqual([0, 0]);
  });

  it("cuts a tube's hole and a slope", () => {
    const job = reshapeSolidJob(part("tube", { slope: { side: "left", end: 50 } }));
    expect(job?.core).toHaveLength(2);
    expect(job?.cut?.axis).toBe("x");
    // Left: the full end is on the right, the low end on the left.
    expect(job?.cut?.points[0]).toEqual([15, 12]);
    expect(job?.cut?.points.at(-1)).toEqual([-15, 0]);
  });

  it("leaves a slope with a taper to the mesh", () => {
    expect(reshapeSolidJob(part("box", { slope: { side: "right", end: 40 }, top: 70 }))).toBeNull();
    expect(toNativeKernelSolid(part("box", { slope: { side: "right", end: 40 }, top: 70 }))).toBeNull();
  });
});

describe.skipIf(!hasNativeKernelExe)("MintrKernel builds reshaped parts", () => {
  const client = spawnNativeKernelClient();
  afterAll(() => client.close());
  let id = 9000;

  const exact = CASES.filter(([, shape]) => reshapeSolidJob(shape));

  it.each(exact)("%s matches the viewport's volume and size", async (name, shape) => {
    const solid = toNativeKernelSolid({ ...shape, x: 7, z: -3, elevation: 2 });
    expect(solid?.reshape, name).toBeTruthy();
    const measured = await client.request({ id: id++, type: "measure", solids: [solid] });
    expect(measured.ok, `${name}: ${String(measured.message)}`).toBe(true);
    const mesh = meshForShape({ ...shape, x: 7, z: -3, elevation: 2 });
    const expected = volume(mesh);
    // Round parts are drawn with flat sides, so allow a little.
    expect(Math.abs((measured.volume as number) - expected) / expected, name).toBeLessThan(0.02);

    const reply = await client.request({ id: id++, type: "boolean", op: "union", solids: [solid] });
    expect(reply.ok, `${name}: ${String(reply.message)}`).toBe(true);
    const engineBounds = reply.bounds as number[];
    const viewBounds = bounds(mesh);
    for (let k = 0; k < 3; k += 1) {
      expect(Math.abs(engineBounds[k] - viewBounds.min[k]), `${name} min ${k}`).toBeLessThan(0.35);
      expect(Math.abs(engineBounds[k + 3] - viewBounds.max[k]), `${name} max ${k}`).toBeLessThan(0.35);
    }
  }, 60000);

  it("builds and stores the exact body", async () => {
    const job = serializeReshapeJob(part("box", { top: 60, turn: 30 }));
    const reply = await client.request({ id: id++, ...job });
    expect(reply.ok, String(reply.message)).toBe(true);
    expect(String(reply.cadBrep)).toContain("CASCADE Topology");
    expect(reply.key).toBe(job?.key);
  });
});
