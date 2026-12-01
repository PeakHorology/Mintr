/**
 * Bends a part's mesh by its Reshape. The plain mesh is first cut along a few flat planes
 * where the bend needs more points (rows up the height for a turn, slices along a slope or
 * narrow that curves, the line where a narrow starts), then every point is moved. Cutting
 * along planes keeps neighbouring triangles sharing their edges, so the mesh stays closed.
 */
import * as THREE from "three";
import { mergeVertices, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  type FullReshape,
  type ReshapeBox,
  reshapeLeans,
  reshapeNarrows,
  reshapePoint,
  reshapeSlopes,
  reshapeTapers,
  reshapeTurns,
} from "@/lib/shapeReshape";

type Axis = 0 | 1 | 2;
type Plane = { axis: Axis; at: number };

/** At most this many cuts along one axis, so a big turn stays quick to draw. */
const MAX_CUTS = 96;
/** Edges between faces bent further than this stay sharp. */
const CREASE = (35 * Math.PI) / 180;

const sideAxis = (side: FullReshape["slope"]["side"]): Axis => (side === "left" || side === "right" ? 0 : 2);
const sideSpan = (axis: Axis, box: ReshapeBox) => (axis === 0 ? box.width : axis === 1 ? box.height : box.depth);

function evenCuts(axis: Axis, count: number, box: ReshapeBox): Plane[] {
  const span = sideSpan(axis, box);
  const cuts = Math.min(MAX_CUTS, Math.max(0, Math.round(count)));
  return Array.from({ length: Math.max(0, cuts - 1) }, (_, index) => ({ axis, at: -span / 2 + ((index + 1) * span) / cuts }));
}

/** The planes the plain mesh is cut along before it is bent. */
export function reshapeCutPlanes(spec: FullReshape, box: ReshapeBox): Plane[] {
  const planes: Plane[] = [];
  const bendsSides = reshapeSlopes(spec) && (reshapeTapers(spec) || reshapeTurns(spec) || reshapeLeans(spec));
  let rows = 1;
  if (reshapeTurns(spec)) rows = Math.max(rows, Math.ceil(Math.abs(spec.turn) / 3));
  if (bendsSides) rows = Math.max(rows, 16);
  planes.push(...evenCuts(1, rows, box));

  const slices = [0, 0, 0];
  if (reshapeSlopes(spec)) {
    const axis = sideAxis(spec.slope.side);
    const curved = Math.abs(spec.slope.curve) > 1e-6;
    slices[axis] = Math.max(slices[axis], curved || bendsSides ? 32 : 1);
  }
  if (reshapeNarrows(spec)) {
    const axis = sideAxis(spec.narrow.side);
    const curved = Math.abs(spec.narrow.curve) > 1e-6;
    // A narrowed part's sides are flat only while the part is upright and keeps its size.
    const bent = curved || reshapeTurns(spec) || reshapeSlopes(spec);
    slices[axis] = Math.max(slices[axis], bent ? 32 : 1);
    if (spec.narrow.start > 0) {
      const span = sideSpan(axis, box);
      const u = spec.narrow.start / 100;
      // Along the named side, u runs from the far end (0) to that side (1).
      const toward = spec.narrow.side === "right" || spec.narrow.side === "front" ? 1 : -1;
      planes.push({ axis, at: toward * (u * span - span / 2) });
    }
  }
  if (reshapeTurns(spec)) {
    // A turned flat side is a twisted strip: slice it across too, or it bulges out.
    const across = bendsSides ? 12 : 6;
    slices[0] = Math.max(slices[0], across);
    slices[2] = Math.max(slices[2], across);
  }
  planes.push(...evenCuts(0, slices[0], box), ...evenCuts(2, slices[2], box));
  return planes;
}

/** Positions and triangles, with shared corners. */
type Indexed = { positions: number[]; indices: number[] };

function toIndexed(geometry: THREE.BufferGeometry): Indexed {
  const bare = new THREE.BufferGeometry();
  bare.setAttribute("position", geometry.getAttribute("position").clone());
  if (geometry.index) bare.setIndex(geometry.index.clone());
  const merged = mergeVertices(bare, 1e-5);
  const position = merged.getAttribute("position");
  const positions = Array.from(position.array as ArrayLike<number>);
  const indices = merged.index ? Array.from(merged.index.array as ArrayLike<number>) : Array.from({ length: position.count }, (_, index) => index);
  return { positions, indices };
}

const ON_PLANE = 1e-7;

/** Cuts every triangle the plane crosses, sharing each new corner between the two triangles of an edge. */
function cutAlongPlane(mesh: Indexed, plane: Plane): Indexed {
  const { positions } = mesh;
  const side = (index: number) => {
    const value = positions[index * 3 + plane.axis] - plane.at;
    return Math.abs(value) < ON_PLANE ? 0 : value;
  };
  const made = new Map<string, number>();
  const cutPoint = (a: number, b: number) => {
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    const known = made.get(key);
    if (known !== undefined) return known;
    const da = side(a);
    const db = side(b);
    const t = da / (da - db);
    const index = positions.length / 3;
    for (let k = 0; k < 3; k += 1) positions.push(positions[a * 3 + k] + (positions[b * 3 + k] - positions[a * 3 + k]) * t);
    // The cut lands exactly on the plane, so later cuts see it there.
    positions[index * 3 + plane.axis] = plane.at;
    made.set(key, index);
    return index;
  };
  const crosses = (a: number, b: number) => {
    const da = side(a);
    const db = side(b);
    return (da < 0 && db > 0) || (da > 0 && db < 0);
  };
  const out: number[] = [];
  const { indices } = mesh;
  for (let i = 0; i < indices.length; i += 3) {
    const tri = [indices[i], indices[i + 1], indices[i + 2]];
    const cutEdges = [0, 1, 2].filter((k) => crosses(tri[k], tri[(k + 1) % 3]));
    if (cutEdges.length === 0) {
      out.push(...tri);
      continue;
    }
    if (cutEdges.length === 1) {
      // One corner sits on the plane: two triangles.
      const k = cutEdges[0];
      const a = tri[k];
      const b = tri[(k + 1) % 3];
      const c = tri[(k + 2) % 3];
      const m = cutPoint(a, b);
      out.push(a, m, c, m, b, c);
      continue;
    }
    // Two edges cut: the lone corner gets a triangle, the other two a quad.
    const lone = [0, 1, 2].find((k) => cutEdges.includes(k) && cutEdges.includes((k + 2) % 3))!;
    const a = tri[lone];
    const b = tri[(lone + 1) % 3];
    const c = tri[(lone + 2) % 3];
    const mab = cutPoint(a, b);
    const mca = cutPoint(c, a);
    out.push(a, mab, mca, mab, b, c, mab, c, mca);
  }
  return { positions, indices: out };
}

/**
 * The plain mesh bent by the reshape. `geometry` is the plain part centred on the origin with
 * Y up, as the mesh builders make it. Returns a new geometry with sharp edges kept sharp.
 */
export function reshapeGeometry(geometry: THREE.BufferGeometry, spec: FullReshape, box: ReshapeBox): THREE.BufferGeometry {
  let mesh = toIndexed(geometry);
  for (const plane of reshapeCutPlanes(spec, box)) mesh = cutAlongPlane(mesh, plane);
  const { positions, indices } = mesh;
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = reshapePoint(spec, [positions[i], positions[i + 1], positions[i + 2]], box);
    positions[i] = x;
    positions[i + 1] = y;
    positions[i + 2] = z;
  }
  const bent = new THREE.BufferGeometry();
  bent.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  bent.setIndex(indices);
  const shaded = toCreasedNormals(bent, CREASE);
  bent.dispose();
  return shaded;
}
