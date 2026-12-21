import { describe, expect, it } from "vitest";
import { importedShapeFromStl, importTriangleSoup } from "@/lib/stlImport";
import { toStl } from "@/lib/stlExport";
import { meshAabb, meshForShape } from "@/lib/editorShapeMesh";
import { shadeDisplayNormals } from "@/lib/meshShade";
import { meshFaceComponentCount, meshFaceComponents, separablePartCount } from "@/lib/editorBoolean";
import { buildPickBvh, raycastPickBvh, selectNth } from "@/lib/meshPickBvh";
import type { WorkplaneShape } from "@/types/sketchforge";

/** A wavy dome as a triangle soup: curved everywhere, so no corner is on a flat seat. */
function domeSoup(rings: number, segments: number) {
  const point = (ring: number, segment: number) => {
    const theta = (Math.PI / 2) * (ring / rings);
    const phi = (2 * Math.PI * segment) / segments;
    const radius = 20 + 0.4 * Math.sin(ring * 1.3 + segment * 0.7);
    return [radius * Math.sin(theta) * Math.cos(phi) + 3.21, radius * Math.cos(theta), radius * Math.sin(theta) * Math.sin(phi) - 1.7];
  };
  const positions: number[] = [];
  for (let ring = 0; ring < rings; ring += 1) {
    for (let segment = 0; segment < segments; segment += 1) {
      const a = point(ring, segment);
      const b = point(ring + 1, segment);
      const c = point(ring + 1, segment + 1);
      const d = point(ring, segment + 1);
      positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
  }
  return positions;
}

function stlBuffer(positions: number[]) {
  const vertices: [number, number, number][] = [];
  const faces: [number, number, number][] = [];
  for (let i = 0; i < positions.length; i += 9) {
    const base = vertices.length;
    vertices.push([positions[i], positions[i + 1], positions[i + 2]], [positions[i + 3], positions[i + 4], positions[i + 5]], [positions[i + 6], positions[i + 7], positions[i + 8]]);
    faces.push([base, base + 1, base + 2]);
  }
  const bytes = toStl([{ name: "dome", vertices, faces } as never]);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/** Bounds measured straight from every corner of the posed mesh. */
function bruteBounds(shape: WorkplaneShape) {
  const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const [x, y, z] of meshForShape(shape).vertices) {
    box.minX = Math.min(box.minX, x); box.maxX = Math.max(box.maxX, x);
    box.minY = Math.min(box.minY, y); box.maxY = Math.max(box.maxY, y);
    box.minZ = Math.min(box.minZ, z); box.maxZ = Math.max(box.maxZ, z);
  }
  return box;
}

function expectBoundsClose(actual: ReturnType<typeof bruteBounds>, expected: ReturnType<typeof bruteBounds>) {
  for (const key of Object.keys(expected) as Array<keyof typeof expected>) expect(actual[key]).toBeCloseTo(expected[key], 9);
}

describe("importing a big STL", () => {
  it("stores corners only, rounded to a hundred-thousandth of a millimetre, sat on the floor", () => {
    const shape = importedShapeFromStl("dome.stl", stlBuffer(domeSoup(12, 24)), "keep-orientation");
    const mesh = shape.importedMesh!;
    expect(mesh.normals).toBeUndefined();
    expect(mesh.triangleCount).toBe(12 * 24 * 2);
    expect(mesh.positions).toHaveLength(12 * 24 * 2 * 9);
    for (const value of mesh.positions) expect(Math.abs(value * 1e5 - Math.round(value * 1e5))).toBeLessThan(1e-6);
    const ys = mesh.positions.filter((_, index) => index % 3 === 1);
    expect(Math.min(...ys)).toBeCloseTo(0, 4);
    expect(Math.max(...ys)).toBeCloseTo(shape.height, 4);
    const xs = mesh.positions.filter((_, index) => index % 3 === 0);
    // Centred on its own middle, whatever the file's origin was.
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(0, 4);
    expect(shape.width).toBeCloseTo(Math.max(...xs) - Math.min(...xs), 4);
  });

  it("accepts a typed array of corners without changing it", () => {
    const soup = Float64Array.from(domeSoup(4, 8));
    const before = soup.slice();
    const { shape } = importTriangleSoup("dome.3mf", soup, undefined, "3mf", "keep-orientation");
    expect(soup).toEqual(before);
    expect(shape.importedMesh!.triangleCount).toBe(64);
  });

  it("is still lit smoothly with creases, from the corners alone", () => {
    const shape = importedShapeFromStl("dome.stl", stlBuffer(domeSoup(6, 12)), "keep-orientation");
    const shaded = shadeDisplayNormals(shape.importedMesh!.positions)!;
    expect(shaded).not.toBeNull();
    // A shared corner on the curved dome gets one averaged normal from every triangle around it.
    const positions = shape.importedMesh!.positions;
    const key = (vertex: number) => `${positions[vertex * 3].toFixed(4)},${positions[vertex * 3 + 1].toFixed(4)},${positions[vertex * 3 + 2].toFixed(4)}`;
    // A corner on the third ring, away from the pinched tip where creases are expected.
    const target = key(3 * 12 * 6);
    const normals: string[] = [];
    for (let vertex = 0; vertex < positions.length / 3; vertex += 1) {
      if (key(vertex) === target) normals.push(`${shaded[vertex * 3].toFixed(5)},${shaded[vertex * 3 + 1].toFixed(5)},${shaded[vertex * 3 + 2].toFixed(5)}`);
    }
    expect(normals.length).toBeGreaterThan(1);
    expect(new Set(normals).size).toBe(1);
  });
});

/**
 * The shading as it was before the corner table: facet normals, then corners grouped by a text
 * key and averaged unless they meet past 40 degrees. Kept here as the reference.
 */
function referenceShade(positions: ArrayLike<number>) {
  const vertexCount = positions.length / 3;
  const normals = new Float32Array(vertexCount * 3);
  for (let corner = 0; corner + 2 < vertexCount; corner += 3) {
    const [ia, ib, ic] = [corner, corner + 1, corner + 2];
    const ax = positions[ia * 3], ay = positions[ia * 3 + 1], az = positions[ia * 3 + 2];
    const bx = positions[ib * 3] - ax, by = positions[ib * 3 + 1] - ay, bz = positions[ib * 3 + 2] - az;
    const cx = positions[ic * 3] - ax, cy = positions[ic * 3 + 1] - ay, cz = positions[ic * 3 + 2] - az;
    let nx = by * cz - bz * cy, ny = bz * cx - bx * cz, nz = bx * cy - by * cx;
    const length = Math.hypot(nx, ny, nz);
    if (length < 1e-12) continue;
    nx /= length; ny /= length; nz /= length;
    for (const vertex of [ia, ib, ic]) {
      normals[vertex * 3] = nx; normals[vertex * 3 + 1] = ny; normals[vertex * 3 + 2] = nz;
    }
  }
  const groups = new Map<string, number[]>();
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const key = `${Math.round(positions[vertex * 3] * 10_000)},${Math.round(positions[vertex * 3 + 1] * 10_000)},${Math.round(positions[vertex * 3 + 2] * 10_000)}`;
    const list = groups.get(key);
    if (list) list.push(vertex);
    else groups.set(key, [vertex]);
  }
  const crease = Math.cos((40 * Math.PI) / 180);
  const out = new Float32Array(vertexCount * 3);
  for (const members of groups.values()) {
    const clusters: Array<{ x: number; y: number; z: number; verts: number[] }> = [];
    for (const vertex of members) {
      const x = normals[vertex * 3], y = normals[vertex * 3 + 1], z = normals[vertex * 3 + 2];
      const length = Math.hypot(x, y, z);
      if (length < 1e-8) { out[vertex * 3 + 1] = 1; continue; }
      const cluster = clusters.find((item) => (item.x * x + item.y * y + item.z * z) / ((Math.hypot(item.x, item.y, item.z) || 1) * length) > crease);
      if (cluster) { cluster.x += x; cluster.y += y; cluster.z += z; cluster.verts.push(vertex); }
      else clusters.push({ x, y, z, verts: [vertex] });
    }
    for (const cluster of clusters) {
      const length = Math.hypot(cluster.x, cluster.y, cluster.z) || 1;
      for (const vertex of cluster.verts) {
        out[vertex * 3] = cluster.x / length; out[vertex * 3 + 1] = cluster.y / length; out[vertex * 3 + 2] = cluster.z / length;
      }
    }
  }
  return out;
}

describe("shading a big mesh", () => {
  it("lights every corner exactly as the slower text-key grouping did", () => {
    const positions = domeSoup(30, 40);
    // Spots that round alike from either side of zero, a sharp box corner, and far-off values.
    positions.push(-0.00001, 0, 0, 0.00001, 1, 0, 0, 0, 1);
    positions.push(0, 0, 0, 0.00001, 1e-9, 1, 0, 1, 0);
    positions.push(5e6, -3e6, 2e5, 5e6 + 1, -3e6, 2e5, 5e6, -3e6 + 1, 2e5);
    const shaded = shadeDisplayNormals(positions)!;
    const reference = referenceShade(positions);
    expect(shaded).toHaveLength(reference.length);
    let different = 0;
    for (let index = 0; index < reference.length; index += 1) if (!Object.is(shaded[index], reference[index])) different += 1;
    expect(different).toBe(0);
  });
});

describe("moving a big imported part", () => {
  const scan = importedShapeFromStl("dome.stl", stlBuffer(domeSoup(120, 100)), "keep-orientation");

  it("has the same bounds as measuring every corner, at any spot, turn or mirror", () => {
    const poses: Partial<WorkplaneShape>[] = [
      { x: 0, z: 0, elevation: 0 },
      { x: 37.5, z: -12.25, elevation: 4 },
      { x: -8, z: 3, elevation: 0, rotation: 33, rotationX: 12 },
      { x: 5, z: 5, elevation: 1, rotation: 33, rotationX: 12 },
      { x: 5, z: 5, elevation: 1, mirrorX: true, width: scan.width * 1.5 },
    ];
    for (const pose of poses) {
      const shape = { ...scan, ...pose };
      expectBoundsClose(meshAabb(shape), bruteBounds(shape));
    }
  });

  it("only measures the corners again when the part is turned or resized", () => {
    const first = meshAabb({ ...scan, x: 1 });
    const started = performance.now();
    for (let step = 0; step < 50; step += 1) meshAabb({ ...scan, x: step, z: -step, elevation: step / 10 });
    const moved = meshAabb({ ...scan, x: 11, elevation: 2 });
    // Fifty moves of a 24,000-triangle part would take seconds if each re-read every corner.
    expect(performance.now() - started).toBeLessThan(200);
    expect(moved.minX - first.minX).toBeCloseTo(10, 9);
    expect(moved.minY - first.minY).toBeCloseTo(2, 9);
  });

  it("builds a big part's mesh once for the several steps of one boolean or export", () => {
    const shape = { ...scan, x: 3 };
    expect(scan.importedMesh!.triangleCount).toBeGreaterThanOrEqual(20_000);
    expect(meshForShape(shape)).toBe(meshForShape(shape));
    expect(meshForShape({ ...shape })).not.toBe(meshForShape(shape));
  });
});

describe("counting a big part's pieces", () => {
  it("counts the same pieces as the slower text-key walk", () => {
    const vertices: [number, number, number][] = [];
    const faces: [number, number, number][] = [];
    const addSoup = (soup: number[], dx: number) => {
      for (let i = 0; i < soup.length; i += 9) {
        const base = vertices.length;
        vertices.push([soup[i] + dx, soup[i + 1], soup[i + 2]], [soup[i + 3] + dx, soup[i + 4], soup[i + 5]], [soup[i + 6] + dx, soup[i + 7], soup[i + 8]]);
        faces.push([base, base + 1, base + 2]);
      }
    };
    addSoup(domeSoup(6, 10), 0);
    addSoup(domeSoup(5, 8), 100);
    // A loose triangle, one touching the second dome only within the weld tolerance, and -0.
    addSoup([300, 0, 0, 301, 0, 0, 300, 1, 0], 0);
    addSoup([-0, 0, 0, -0.0001, 2, 0, 0.0001, 2, 1], 400);
    addSoup([0, 0, 0, 0, 2, 0, 0, 2, 1], 400);
    const mesh = { name: "pieces", vertices, faces };
    expect(meshFaceComponentCount(mesh)).toBe(meshFaceComponents(mesh).length);
    expect(meshFaceComponentCount(mesh)).toBe(4);
    expect(meshFaceComponentCount({ name: "empty", vertices: [], faces: [] })).toBe(0);
  });

  it("counts a moved part from memory", () => {
    const scan = importedShapeFromStl("dome.stl", stlBuffer(domeSoup(40, 40)), "keep-orientation");
    expect(separablePartCount(scan)).toBe(1);
    const started = performance.now();
    for (let step = 0; step < 30; step += 1) separablePartCount({ ...scan, x: step });
    expect(performance.now() - started).toBeLessThan(50);
  });
});

describe("the click index of a big part", () => {
  it("puts every smaller key before the chosen spot and every larger one after", () => {
    const keys = Float64Array.from({ length: 5000 }, (_, index) => ((index * 7919) % 1000) / 7);
    for (const nth of [0, 1, 2499, 2500, 4999]) {
      const order = Uint32Array.from({ length: keys.length }, (_, index) => index);
      selectNth(order, keys, 0, keys.length - 1, nth);
      const sorted = [...keys].sort((a, b) => a - b);
      expect(keys[order[nth]]).toBe(sorted[nth]);
      for (let index = 0; index < nth; index += 1) expect(keys[order[index]]).toBeLessThanOrEqual(keys[order[nth]]);
      for (let index = nth + 1; index < keys.length; index += 1) expect(keys[order[index]]).toBeGreaterThanOrEqual(keys[order[nth]]);
      expect(new Set(order).size).toBe(keys.length);
    }
  });

  it("finds the same nearest hit as testing every triangle", () => {
    const soup = Float64Array.from(domeSoup(60, 80));
    const bvh = buildPickBvh(soup)!;
    const all = buildPickBvh(soup.slice(0, soup.length))!;
    for (let ray = 0; ray < 40; ray += 1) {
      const origin = { x: -15 + ray * 0.8, y: 60, z: -10 + (ray % 7) * 3 };
      const direction = { x: 0, y: -1, z: 0 };
      const hit = raycastPickBvh(bvh, origin, direction, true);
      // Brute force: every triangle, nearest first.
      let best = Infinity;
      for (let at = 0; at < soup.length; at += 9) {
        const single = buildPickBvh(soup.subarray(at, at + 9))!;
        const one = raycastPickBvh(single, origin, direction, true);
        if (one && one.t < best) best = one.t;
      }
      if (best === Infinity) expect(hit).toBeNull();
      else expect(hit!.t).toBeCloseTo(best, 9);
      expect(raycastPickBvh(all, origin, direction, true)?.t).toBe(hit?.t);
    }
  });
});

describe("Group failure messages", () => {
  it("always shows, and says when a part is too detailed to cut", async () => {
    const { groupFailureNotice } = await import("@/lib/editorBoolean");
    const { noticeIsActionable, noticeIsFailure } = await import("@/lib/noticePolicy");
    const { cadFailureCopy } = await import("@/lib/cadFailureCopy");
    const tooBig = groupFailureNotice({ hasSolid: true, hasHole: true, triangles: 1_000_000, limit: 150_000 });
    expect(tooBig).toContain("1,000,000 triangles");
    expect(tooBig).toContain("150,000");
    expect(tooBig).toContain("Reduce File Size");
    const messages = [
      tooBig,
      groupFailureNotice({ hasSolid: true, hasHole: true, triangles: 10, limit: 150_000 }),
      groupFailureNotice({ hasSolid: true, hasHole: false, triangles: 10, limit: 150_000 }),
      groupFailureNotice({ hasSolid: true, hasHole: false, triangles: 200_000, limit: 150_000 }),
      cadFailureCopy("Could not cut with this hole mesh"),
    ];
    for (const message of messages) {
      expect(noticeIsActionable(message)).toBe(true);
      expect(noticeIsFailure(message)).toBe(true);
    }
  });
});
