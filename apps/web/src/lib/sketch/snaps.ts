import type { SketchProfile } from "@/types/sketchforge";
import type { SketchDoc, SketchSnapResult, SketchVec2 } from "./types";

const DEFAULT_PIXEL_TOL = 10;

/** Circle and arc outlines are drawn as chords. Those samples are not corners. */
function isDisplayStandIn(id: string) {
  return /-[ps]\d+$/.test(id);
}

function dist(a: SketchVec2, b: SketchVec2) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function projectPointOnSegment(p: SketchVec2, a: SketchVec2, b: SketchVec2) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-12) return { ...a, t: 0 };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2));
  return { x: a.x + dx * t, z: a.z + dz * t, t };
}

type Curve = { p0: SketchVec2; p1: SketchVec2; p2: SketchVec2; p3: SketchVec2 };

/** The drawn curve of a segment, or null when it is drawn straight. */
function curveOf(segment: SketchProfile["segments"][number], a: SketchProfile["points"][number], b: SketchProfile["points"][number]): Curve | null {
  if (!segment.kind || segment.kind === "line" || (!a.handleOut && !b.handleIn)) return null;
  return { p0: a, p1: a.handleOut ?? a, p2: b.handleIn ?? b, p3: b };
}

function curvePoint({ p0, p1, p2, p3 }: Curve, t: number): SketchVec2 {
  const s = 1 - t;
  const mix = (a: number, b: number, c: number, d: number) => s * s * s * a + 3 * s * s * t * b + 3 * s * t * t * c + t * t * t * d;
  return { x: mix(p0.x, p1.x, p2.x, p3.x), z: mix(p0.z, p1.z, p2.z, p3.z) };
}

const CURVE_STEPS = 32;

function curveSamples(curve: Curve) {
  return Array.from({ length: CURVE_STEPS + 1 }, (_, index) => curvePoint(curve, index / CURVE_STEPS));
}

/** Halfway along the curve by length. */
function curveMidpoint(curve: Curve) {
  const samples = curveSamples(curve);
  const lengths = samples.slice(1).map((point, index) => dist(samples[index], point));
  let left = lengths.reduce((sum, length) => sum + length, 0) / 2;
  const at = Math.max(0, lengths.findIndex((length) => {
    if (left <= length) return true;
    left -= length;
    return false;
  }));
  return curvePoint(curve, (at + (lengths[at] > 0 ? left / lengths[at] : 0)) / CURVE_STEPS);
}

function projectPointOnCurve(p: SketchVec2, curve: Curve) {
  let best = 0;
  let bestDistance = Infinity;
  for (let index = 0; index <= CURVE_STEPS; index += 1) {
    const d = dist(p, curvePoint(curve, index / CURVE_STEPS));
    if (d < bestDistance) {
      best = index;
      bestDistance = d;
    }
  }
  let low = Math.max(0, best - 1) / CURVE_STEPS;
  let high = Math.min(CURVE_STEPS, best + 1) / CURVE_STEPS;
  for (let round = 0; round < 30; round += 1) {
    const third = (high - low) / 3;
    if (dist(p, curvePoint(curve, low + third)) < dist(p, curvePoint(curve, high - third))) high -= third;
    else low += third;
  }
  const t = (low + high) / 2;
  return { ...curvePoint(curve, t), t };
}

/** Where two segments meet, each straight or curved. */
function segmentHits(a: DrawnSegment, b: DrawnSegment): SketchVec2[] {
  if (!a.curve && !b.curve) {
    const hit = segmentIntersection(a.a, a.b, b.a, b.b);
    return hit ? [hit] : [];
  }
  const at = (line: DrawnSegment, t: number) => line.curve
    ? curvePoint(line.curve, t)
    : { x: line.a.x + (line.b.x - line.a.x) * t, z: line.a.z + (line.b.z - line.a.z) * t };
  const first = a.curve ? CURVE_STEPS : 1;
  const second = b.curve ? CURVE_STEPS : 1;
  const hits: SketchVec2[] = [];
  for (let i = 0; i < first; i += 1) {
    const a1 = at(a, i / first);
    const a2 = at(a, (i + 1) / first);
    for (let j = 0; j < second; j += 1) {
      const b1 = at(b, j / second);
      const b2 = at(b, (j + 1) / second);
      if (Math.max(a1.x, a2.x) < Math.min(b1.x, b2.x) || Math.max(b1.x, b2.x) < Math.min(a1.x, a2.x)
        || Math.max(a1.z, a2.z) < Math.min(b1.z, b2.z) || Math.max(b1.z, b2.z) < Math.min(a1.z, a2.z)) continue;
      const rough = segmentIntersection(a1, a2, b1, b2);
      if (!rough) continue;
      // The short straight pieces find it; these steps bring it onto the curves themselves.
      let t = (i + (dist(a1, a2) > 0 ? dist(a1, rough) / dist(a1, a2) : 0)) / first;
      let u = (j + (dist(b1, b2) > 0 ? dist(b1, rough) / dist(b1, b2) : 0)) / second;
      for (let round = 0; round < 4; round += 1) {
        const p = at(a, t);
        const q = at(b, u);
        const h = 1e-5;
        const pa = at(a, t + h);
        const qb = at(b, u + h);
        const ax = (pa.x - p.x) / h;
        const az = (pa.z - p.z) / h;
        const bx = (qb.x - q.x) / h;
        const bz = (qb.z - q.z) / h;
        const det = bx * az - ax * bz;
        if (Math.abs(det) < 1e-12) break;
        t += (bx * (q.z - p.z) - bz * (q.x - p.x)) / det;
        u += (ax * (q.z - p.z) - az * (q.x - p.x)) / det;
      }
      const exact = at(a, t);
      const hit = dist(exact, rough) < 0.5 && dist(exact, at(b, u)) < 1e-3 ? exact : rough;
      if (!hits.some((known) => dist(known, hit) < 1e-4)) hits.push(hit);
    }
  }
  return hits;
}

type DrawnSegment = { a: SketchVec2; b: SketchVec2; curve: Curve | null };

function segmentIntersection(a1: SketchVec2, a2: SketchVec2, b1: SketchVec2, b2: SketchVec2): SketchVec2 | null {
  const dax = a2.x - a1.x;
  const daz = a2.z - a1.z;
  const dbx = b2.x - b1.x;
  const dbz = b2.z - b1.z;
  const denom = dax * dbz - daz * dbx;
  if (Math.abs(denom) < 1e-12) return null;
  const t = ((b1.x - a1.x) * dbz - (b1.z - a1.z) * dbx) / denom;
  const u = ((b1.x - a1.x) * daz - (b1.z - a1.z) * dax) / denom;
  if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) return null;
  return { x: a1.x + dax * t, z: a1.z + daz * t };
}

type ProfileIntersection = SketchVec2 & { entityId: string };

/**
 * Segment–segment intersections, cached per profile snapshot. Snapping ran the
 * full O(n²) pair scan on every pointer move; a 300-segment imported outline
 * made the cursor stutter. Profiles are replaced, not mutated, so the point and
 * segment array identities are a sound cache key.
 */
const intersectionCache = new WeakMap<SketchProfile["segments"], { points: SketchProfile["points"]; hits: ProfileIntersection[] }>();

function profileIntersections(profile: SketchProfile, pointById: Map<string, SketchProfile["points"][number]>): ProfileIntersection[] {
  const cached = intersectionCache.get(profile.segments);
  if (cached && cached.points === profile.points) return cached.hits;
  const hits: ProfileIntersection[] = [];
  const segments = profile.segments;
  // Bounding boxes first so the pair test only runs on segments that can touch.
  const boxes = segments.map((segment) => {
    const a = pointById.get(segment.startId);
    const b = pointById.get(segment.endId);
    if (!a || !b) return null;
    const curve = curveOf(segment, a, b);
    // A curve stays inside the box round its ends and handles.
    const reach = curve ? [curve.p0, curve.p1, curve.p2, curve.p3] : [a, b];
    const xs = reach.map((point) => point.x);
    const zs = reach.map((point) => point.z);
    return { a, b, curve, minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
  });
  for (let i = 0; i < segments.length; i += 1) {
    const s1 = segments[i];
    const box1 = boxes[i];
    if (!box1) continue;
    for (let j = i + 1; j < segments.length; j += 1) {
      const s2 = segments[j];
      const box2 = boxes[j];
      if (!box2) continue;
      if (box1.maxX < box2.minX || box2.maxX < box1.minX || box1.maxZ < box2.minZ || box2.maxZ < box1.minZ) continue;
      if (isDisplayStandIn(s1.id) || isDisplayStandIn(s2.id)) continue;
      if (s1.startId === s2.startId || s1.startId === s2.endId || s1.endId === s2.startId || s1.endId === s2.endId) continue;
      for (const hit of segmentHits(box1, box2)) hits.push({ x: hit.x, z: hit.z, entityId: s1.id });
    }
  }
  intersectionCache.set(profile.segments, { points: profile.points, hits });
  return hits;
}

export type SnapQuery = {
  cursor: SketchVec2;
  /** Previous point for horiz/vert inference (e.g. line start). */
  from?: SketchVec2 | null;
  /** World units per screen pixel (approx). */
  screenUnit: number;
  gridStep?: number;
  /** Prefer entity snaps over grid when within this many pixels. */
  pixelTolerance?: number;
  /** Point ids to ignore (e.g. the point currently being dragged). */
  excludePointIds?: readonly string[];
  /** Centers of cubes, cylinders, and triangle roofs the sketch plane cuts. */
  centers?: readonly SketchVec2[];
};

/** Entity + inference snaps for a legacy profile (used by SketchWorkspace). */
export function snapSketchPoint(profile: SketchProfile, query: SnapQuery): SketchSnapResult {
  const tol = (query.pixelTolerance ?? DEFAULT_PIXEL_TOL) * Math.max(query.screenUnit, 1e-6);
  const cursor = query.cursor;
  const candidates: SketchSnapResult[] = [];

  const excluded = query.excludePointIds?.length ? new Set(query.excludePointIds) : null;
  for (const point of profile.points) {
    if (excluded?.has(point.id) || isDisplayStandIn(point.id)) continue;
    const d = dist(cursor, point);
    if (d <= tol) {
      candidates.push({
        x: point.x,
        z: point.z,
        kind: "endpoint",
        pointId: point.id,
        inferredConstraints: [{ kind: "coincident", entityIds: [], pointIds: [point.id] }],
      });
    }
  }

  const pointById = new Map(profile.points.map((p) => [p.id, p]));
  for (const segment of profile.segments) {
    if (isDisplayStandIn(segment.id)) continue;
    const a = pointById.get(segment.startId);
    const b = pointById.get(segment.endId);
    if (!a || !b) continue;
    const curve = curveOf(segment, a, b);
    if (curve) {
      // Too far to matter: a curve stays inside the box round its ends and handles.
      const xs = [curve.p0.x, curve.p1.x, curve.p2.x, curve.p3.x];
      const zs = [curve.p0.z, curve.p1.z, curve.p2.z, curve.p3.z];
      if (cursor.x < Math.min(...xs) - tol || cursor.x > Math.max(...xs) + tol || cursor.z < Math.min(...zs) - tol || cursor.z > Math.max(...zs) + tol) continue;
    }
    const mid = curve ? curveMidpoint(curve) : { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    if (dist(cursor, mid) <= tol) {
      candidates.push({
        x: mid.x,
        z: mid.z,
        kind: "midpoint",
        entityId: segment.id,
        inferredConstraints: [{ kind: "midpoint", entityIds: [segment.id] }],
      });
    }
    const proj = curve ? projectPointOnCurve(cursor, curve) : projectPointOnSegment(cursor, a, b);
    if (proj.t > 0.05 && proj.t < 0.95 && dist(cursor, proj) <= tol) {
      candidates.push({
        x: proj.x,
        z: proj.z,
        kind: "nearest",
        entityId: segment.id,
        inferredConstraints: [],
      });
    }
  }

  // Intersections
  for (const hit of profileIntersections(profile, pointById)) {
    if (dist(cursor, hit) <= tol) {
      candidates.push({
        x: hit.x,
        z: hit.z,
        kind: "intersection",
        entityId: hit.entityId,
        inferredConstraints: [],
      });
    }
  }

  // Circle-like closed quads: use centroid as center snap when 4+ points near equal radius
  // (lightweight; full circle entities handled via SketchDoc snap below)

  for (const center of query.centers ?? []) {
    if (dist(cursor, center) <= tol) {
      candidates.push({
        x: center.x,
        z: center.z,
        kind: "center",
        inferredConstraints: [],
      });
    }
  }

  if (query.from) {
    const dx = Math.abs(cursor.x - query.from.x);
    const dz = Math.abs(cursor.z - query.from.z);
    if (dz <= tol && dx > tol) {
      candidates.push({
        x: cursor.x,
        z: query.from.z,
        kind: "horizontal",
        alignTo: [query.from],
        inferredConstraints: [{ kind: "horizontal", entityIds: [] }],
      });
    }
    if (dx <= tol && dz > tol) {
      candidates.push({
        x: query.from.x,
        z: cursor.z,
        kind: "vertical",
        alignTo: [query.from],
        inferredConstraints: [{ kind: "vertical", entityIds: [] }],
      });
    }
  }

  // Line up with another sketch point: same x (vertical) or same z (horizontal).
  let alignX: SketchVec2 | null = null;
  let alignZ: SketchVec2 | null = null;
  let alignXError = tol;
  let alignZError = tol;
  for (const point of profile.points) {
    if (excluded?.has(point.id) || isDisplayStandIn(point.id)) continue;
    const dx = Math.abs(cursor.x - point.x);
    const dz = Math.abs(cursor.z - point.z);
    if (dx <= alignXError && dz > tol) {
      alignX = { x: point.x, z: point.z };
      alignXError = dx;
    }
    if (dz <= alignZError && dx > tol) {
      alignZ = { x: point.x, z: point.z };
      alignZError = dz;
    }
  }
  if (alignX || alignZ) {
    const crossed = alignX && alignZ ? { x: alignX.x, z: alignZ.z } : null;
    const both = crossed !== null && dist(cursor, crossed) <= tol * 1.25;
    candidates.push({
      x: alignX ? alignX.x : cursor.x,
      z: both && alignZ ? alignZ.z : alignZ && !alignX ? alignZ.z : cursor.z,
      kind: alignX ? "vertical" : "horizontal",
      alignTo: both ? [alignX!, alignZ!] : [alignX ?? alignZ!],
      inferredConstraints: [],
    });
  }

  const priority: Record<SketchSnapResult["kind"], number> = {
    endpoint: 0,
    intersection: 1,
    midpoint: 2,
    center: 3,
    quadrant: 4,
    nearest: 5,
    horizontal: 6,
    vertical: 7,
    grid: 8,
  };

  candidates.sort((a, b) => {
    const pa = priority[a.kind];
    const pb = priority[b.kind];
    if (pa !== pb) return pa - pb;
    return dist(cursor, a) - dist(cursor, b);
  });

  const within = (candidate: SketchSnapResult) => dist(cursor, candidate) <= tol * 1.25;
  const feature = candidates.find((candidate) => priority[candidate.kind] <= 4 && within(candidate));
  if (feature) return feature;
  // Lining up with another point beats sticking to the edge you're leaving.
  const aligned = candidates.find((candidate) => candidate.alignTo?.length && within(candidate));
  if (aligned) return aligned;
  const rest = candidates.find((candidate) => within(candidate));
  if (rest) return rest;

  if (query.gridStep && query.gridStep > 0) {
    const step = query.gridStep;
    const gx = Math.round(cursor.x / step) * step;
    const gz = Math.round(cursor.z / step) * step;
    return { x: gx, z: gz, kind: "grid", inferredConstraints: [] };
  }

  return { x: cursor.x, z: cursor.z, kind: "grid", inferredConstraints: [] };
}

/** Snaps against a SketchDoc including circle centers/quadrants. */
export function snapSketchDocPoint(doc: SketchDoc, query: SnapQuery): SketchSnapResult {
  const profile = {
    points: doc.entities
      .filter((e) => e.kind === "point")
      .map((e) => (e.kind === "point" ? { id: e.id, x: e.x, z: e.z, handleIn: e.handleIn, handleOut: e.handleOut } : { id: "", x: 0, z: 0 })),
    segments: doc.entities
      .filter((e) => e.kind === "line" || e.kind === "bezier" || e.kind === "smooth")
      .map((e) =>
        e.kind === "line" || e.kind === "bezier" || e.kind === "smooth"
          ? { id: e.id, startId: e.startId, endId: e.endId, kind: e.kind === "line" ? ("line" as const) : e.kind }
          : { id: "", startId: "", endId: "" },
      ),
  };
  const base = snapSketchPoint(profile, query);
  const tol = (query.pixelTolerance ?? DEFAULT_PIXEL_TOL) * Math.max(query.screenUnit, 1e-6);

  let bestCircle: SketchSnapResult | null = null;
  let bestCircleDist = Infinity;
  for (const entity of doc.entities) {
    if (entity.kind !== "circle") continue;
    const center = doc.entities.find((e) => e.kind === "point" && e.id === entity.centerId);
    if (!center || center.kind !== "point") continue;
    const centerDist = dist(query.cursor, center);
    if (centerDist <= tol && centerDist < bestCircleDist) {
      bestCircleDist = centerDist;
      bestCircle = {
        x: center.x,
        z: center.z,
        kind: "center",
        entityId: entity.id,
        pointId: center.id,
        inferredConstraints: [{ kind: "concentric", entityIds: [entity.id] }],
      };
    }
    const quads: SketchVec2[] = [
      { x: center.x + entity.radius, z: center.z },
      { x: center.x - entity.radius, z: center.z },
      { x: center.x, z: center.z + entity.radius },
      { x: center.x, z: center.z - entity.radius },
    ];
    for (const q of quads) {
      const qDist = dist(query.cursor, q);
      if (qDist <= tol && qDist < bestCircleDist) {
        bestCircleDist = qDist;
        bestCircle = {
          x: q.x,
          z: q.z,
          kind: "quadrant",
          entityId: entity.id,
          inferredConstraints: [],
        };
      }
    }
  }

  if (!bestCircle) return base;

  // Never let center/quadrant win over a closer endpoint/intersection/etc.
  const baseDist = dist(query.cursor, base);
  if (base.kind !== "grid" && baseDist <= bestCircleDist + 1e-9) {
    return base;
  }
  return bestCircle;
}
