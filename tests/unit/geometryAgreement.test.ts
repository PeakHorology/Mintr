import * as THREE from "three";
import { afterAll, describe, expect, it } from "vitest";
import { createShapeObject } from "@/components/viewport/shapeObjects";
import { cadModifierPrimitiveForAnalyticCone, cadModifierPrimitiveForAnalyticCylinder } from "@/lib/cadBakeMetadata";
import { meshForShape } from "@/lib/editorShapeMesh";
import { toNativeKernelSolids } from "@/lib/nativeKernelProtocol";
import { footprintYawDegrees, shapeYawDegrees } from "@/lib/shapeBounds";
import { measureWorkplaneShape } from "@/lib/shapeMeasure";
import type { WorkplaneShape } from "@/types/sketchforge";
import { hasNativeKernelExe, spawnNativeKernelClient } from "../helpers/nativeKernelChild";

/** What is on screen, what the files hold and what the exact engine builds must be one shape. */

function part(extra: Partial<WorkplaneShape> = {}): WorkplaneShape {
  return {
    id: "p", name: "Part", kind: "box", color: "#888888", x: 0, z: 0, elevation: 0,
    size: 20, width: 20, depth: 20, height: 20, rotation: 0, locked: false, hidden: false, ...extra,
  };
}

function tie(children: WorkplaneShape[]): WorkplaneShape {
  return part({
    id: "tie", kind: "group" as WorkplaneShape["kind"], width: 60, size: 60, csg: { op: "assemble" },
    groupedBaseWidth: 60, groupedBaseDepth: 20, groupedBaseHeight: 20, groupedShapes: children,
  });
}

const boundsOf = (points: ArrayLike<number>) => {
  const box = new THREE.Box3();
  for (let i = 0; i + 2 < points.length; i += 3) box.expandByPoint(new THREE.Vector3(points[i], points[i + 1], points[i + 2]));
  return [...box.min.toArray(), ...box.max.toArray()];
};
const onScreen = (shape: WorkplaneShape) => {
  const box = new THREE.Box3().setFromObject(createShapeObject(shape), true);
  return [...box.min.toArray(), ...box.max.toArray()];
};
/** The mesh STL and 3MF are written from. */
const inFile = (shape: WorkplaneShape) => boundsOf(meshForShape(shape).vertices.flat());
const expectSame = (a: number[], b: number[], digits = 2) => a.forEach((value, i) => expect(value, `bound ${i}`).toBeCloseTo(b[i], digits));

const HEX = (radius: number) => (3 * Math.sqrt(3) * radius * radius) / 2;
const leaning = part({ kind: "cylinder", rotation: 90, reshape: { leanX: 30 } });
const TURNED: Record<string, WorkplaneShape> = {
  "a leaning cylinder": leaning,
  "a leaning tube": part({ kind: "tube", bevel: 3, rotation: 90, reshape: { leanX: 30 } }),
  "a leaning cone": part({ kind: "cone", baseRadius: 10, topRadius: 4, rotation: 90, reshape: { leanZ: -20 } }),
  "a sloped cylinder": part({ kind: "cylinder", rotation: 40, reshape: { slope: { side: "right", end: 30 } } }),
  "a narrowed cylinder": part({ kind: "cylinder", rotation: 90, reshape: { narrow: { side: "right", end: 20 } } }),
  "a leaning cylinder, mirrored": part({ kind: "cylinder", rotation: 90, mirrorZ: true, reshape: { leanX: 30 } }),
  "a leaning cylinder in a tie": tie([part({ id: "left", x: -20 }), { ...leaning, id: "right", x: 20 }]),
};

describe("a turned part points the same way in files as on screen", () => {
  for (const [name, shape] of Object.entries(TURNED)) {
    it(name, () => expectSame(inFile(shape), onScreen(shape)));
  }

  it("keeps the turn of a leaning part that was then filleted, and of any stored body", () => {
    expect(shapeYawDegrees(part({ kind: "cylinder", rotation: 90, cadBrep: "body", reshape: { leanX: 30 } }))).toBe(90);
  });

  it("still leaves a plain round part square on", () => {
    expect(shapeYawDegrees(part({ kind: "cylinder", rotation: 30 }))).toBe(0);
    expect(shapeYawDegrees(part({ kind: "cylinder", rotation: 30, reshape: { top: 50 } }))).toBe(0);
    // The box round a filleted round part, which snapping uses, does not grow when it turns.
    expect(footprintYawDegrees(part({ kind: "cylinder", rotation: 45, cadBrep: "body" }))).toBe(0);
  });
});

describe("a cylinder or cone given a few sides", () => {
  it("is prepared for fillets with flat sides, turned as drawn", () => {
    expect(cadModifierPrimitiveForAnalyticCylinder(part({ kind: "cylinder", sides: 6, rotation: 30 })))
      .toMatchObject({ kind: "polygon", sides: 6, width: 20, depth: 20, transform: expect.any(Array) });
    expect(cadModifierPrimitiveForAnalyticCone(part({ kind: "cone", sides: 6 }))).toBeNull();
    expect(cadModifierPrimitiveForAnalyticCylinder(part({ kind: "cylinder", sides: 64 }))).toMatchObject({ kind: "cylinder" });
  });
});

/** Volume a closed mesh encloses. */
function meshVolume(positions: number[], indices?: number[]) {
  const order = indices?.length ? indices : positions.slice(0, positions.length / 3).map((_, index) => index);
  let volume = 0;
  for (let at = 0; at + 2 < order.length; at += 3) {
    const [a, b, c] = [order[at] * 3, order[at + 1] * 3, order[at + 2] * 3];
    const [ax, ay, az] = positions.slice(a, a + 3);
    const [bx, by, bz] = positions.slice(b, b + 3);
    const [cx, cy, cz] = positions.slice(c, c + 3);
    volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  return Math.abs(volume);
}

describe("volume without the desktop engine", () => {
  const volume = async (extra: Partial<WorkplaneShape>) => (await measureWorkplaneShape(part(extra)))!;
  it("measures a stretched sphere, a rounded box and a hexagon as they are", async () => {
    expect((await volume({ kind: "sphere", width: 40, size: 40 })).volume).toBeCloseTo((Math.PI / 6) * 40 * 20 * 20, 3);
    const rounded = (await volume({ radius: 5 })).volume;
    expect(Math.abs(rounded - 6879.8) / 6879.8).toBeLessThan(0.002);
    const hex = await volume({ kind: "cylinder", sides: 6 });
    expect(hex.volume).toBeCloseTo(HEX(10) * 20, 1);
    expect(hex.area).toBeCloseTo(2 * HEX(10) + 6 * 10 * 20, 1);
  });

  it("follows a resized import", async () => {
    const mesh = meshForShape(part());
    const soup = mesh.faces.flat().flatMap((index) => {
      const [x, y, z] = mesh.vertices[index];
      return [x, y, z];
    });
    const imported = {
      kind: "mesh" as const,
      importedMesh: { positions: soup, baseWidth: 20, baseDepth: 20, baseHeight: 20, triangleCount: 12, sourceFormat: "stl" as const },
    };
    expect(await volume(imported)).toMatchObject({ volume: expect.closeTo(8000, 2), area: expect.closeTo(2400, 2) });
    expect(await volume({ ...imported, width: 40, size: 40, rotation: 30, mirrorX: true }))
      .toMatchObject({ volume: expect.closeTo(16000, 2), area: expect.closeTo(4000, 2) });
  });
});

describe.runIf(hasNativeKernelExe)("the exact engine agrees with the screen", () => {
  const client = spawnNativeKernelClient();
  let id = 1;
  const send = (job: Record<string, unknown>) => client.request({ ...job, id: ++id, requestId: id }, 60000);
  afterAll(() => client.close());

  const exact: Record<string, WorkplaneShape> = {
    "six-sided cylinder": part({ kind: "cylinder", sides: 6, rotation: 20 }),
    "six-sided cylinder with a smaller top": part({ kind: "cylinder", sides: 6, reshape: { top: 50 } }),
    "five-sided cone": part({ kind: "cone", sides: 5, baseRadius: 10, topRadius: 0 }),
    "six-sided cone with a flat top": part({ kind: "cone", sides: 6, baseRadius: 10, topRadius: 4, rotation: 10 }),
  };
  for (const [name, shape] of Object.entries(exact)) {
    it(name, async () => {
      const reply = await send({ type: "boolean", op: "union", solids: toNativeKernelSolids([shape]) });
      expect(reply.ok, String(reply.message)).toBe(true);
      expectSame(reply.bounds as number[], onScreen(shape));
      const measured = await send({ type: "measure", solids: toNativeKernelSolids([shape]) });
      expect(Number(measured.volume)).toBeCloseTo((await measureWorkplaneShape(shape.kind === "cone" ? { ...shape, reshape: { leanX: 1e-5 } } : shape))!.volume, 0);
    }, 60000);
  }

  it("cuts a six-sided hole, not a round one", async () => {
    const hole = part({ id: "hole", kind: "cylinder", sides: 6, width: 10, depth: 10, size: 10, height: 30, elevation: -5, hole: true });
    const cut = await send({ type: "boolean", op: "subtract", solids: toNativeKernelSolids([part(), hole]) });
    expect(cut.ok, String(cut.message)).toBe(true);
    expect(meshVolume(cut.positions as number[], cut.indices as number[] | undefined)).toBeCloseTo(8000 - HEX(5) * 20, 0);
    // Six flats: the bottom and top of the cube, its four sides, and the hole's six walls.
    const back = await send({ type: "importStep", step: (await send({ type: "exportStep", solids: toNativeKernelSolids([hole].map((shape) => ({ ...shape, hole: false }))) })).step, fileName: "hole.step" });
    const normals = (back.bodies as Array<{ normals: number[] }>)[0].normals;
    const facing = new Set<string>();
    for (let i = 0; i + 2 < normals.length; i += 3) facing.add([0, 1, 2].map((axis) => (Math.round(normals[i + axis] * 100) / 100 + 0).toFixed(2).replace("-0.00", "0.00")).join());
    expect(facing.size).toBe(8);
  }, 60000);

  it("leaves a hidden part of a tie out of the STEP file and the volume", async () => {
    const shown = tie([part({ id: "left", x: -20 }), part({ id: "right", x: 20 })]);
    const hidden = tie([part({ id: "left", x: -20 }), part({ id: "right", x: 20, hidden: true })]);
    const bodies = async (shape: WorkplaneShape) => {
      const step = await send({ type: "exportStep", solids: toNativeKernelSolids([shape]) });
      return ((await send({ type: "importStep", step: step.step, fileName: "tie.step" })).bodies as unknown[]).length;
    };
    expect(await bodies(shown)).toBe(2);
    expect(await bodies(hidden)).toBe(1);
    // Nested, and a tie with nothing showing beside a real part.
    expect(await bodies(tie([part({ id: "solo" }), { ...hidden, id: "inner", width: 60 }]))).toBe(2);
    const nothing = tie([part({ id: "a", hidden: true })]);
    expect(toNativeKernelSolids([nothing, part()])).toHaveLength(1);
    expect(toNativeKernelSolids([nothing])).toBeNull();
    // Hidden parts that already shaped a cut stay in it.
    const cut = { ...tie([part({ id: "a" }), part({ id: "b", hole: true, hidden: true, width: 5 })]), csg: { op: "subtract" as const } };
    expect(toNativeKernelSolids([cut])?.[0].children).toHaveLength(2);
  }, 60000);
});
