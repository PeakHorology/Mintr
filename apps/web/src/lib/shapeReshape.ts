/**
 * Reshape: a part's top made bigger or smaller than its bottom, turned, leaned, sloped down
 * toward one end, or narrowed toward one end seen from above. Every setting starts at "no
 * change", and a part without one is built exactly as before.
 *
 * The part keeps its Length, Width and Height. Reshape works inside that box: a point of the
 * plain part (centred on the origin, Y up) moves by `reshapePoint`. The viewport bends the
 * plain part's mesh that way; the exact bodies are built from outlines moved the same way.
 */
import type { ShapeReshape, ShapeReshapeSide, WorkplaneShape } from "@/types/sketchforge";

export const RESHAPE_LIMITS = {
  size: { min: 0, max: 100 },
  turn: { min: -720, max: 720 },
  lean: { min: -60, max: 60 },
  end: { min: 0, max: 100 },
  start: { min: 0, max: 90 },
  curve: { min: -100, max: 100 },
} as const;

export const RESHAPE_SIDES: readonly ShapeReshapeSide[] = ["right", "left", "front", "back"];

const clamp = (value: unknown, min: number, max: number, fallback: number) => {
  const number = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, number));
};

const side = (value: unknown): ShapeReshapeSide => (RESHAPE_SIDES.includes(value as ShapeReshapeSide) ? (value as ShapeReshapeSide) : "right");

/** Every field filled in and in range. */
export type FullReshape = Required<Omit<ShapeReshape, "slope" | "narrow">> & {
  slope: Required<NonNullable<ShapeReshape["slope"]>>;
  narrow: Required<NonNullable<ShapeReshape["narrow"]>>;
};

export function fullReshape(spec?: ShapeReshape | null): FullReshape {
  const { size, turn, lean, end, start, curve } = RESHAPE_LIMITS;
  return {
    top: clamp(spec?.top, size.min, size.max, 100),
    bottom: clamp(spec?.bottom, size.min, size.max, 100),
    turn: clamp(spec?.turn, turn.min, turn.max, 0),
    leanX: clamp(spec?.leanX, lean.min, lean.max, 0),
    leanZ: clamp(spec?.leanZ, lean.min, lean.max, 0),
    slope: {
      side: side(spec?.slope?.side),
      end: clamp(spec?.slope?.end, end.min, end.max, 100),
      curve: clamp(spec?.slope?.curve, curve.min, curve.max, 0),
    },
    narrow: {
      side: side(spec?.narrow?.side),
      end: clamp(spec?.narrow?.end, end.min, end.max, 100),
      start: clamp(spec?.narrow?.start, start.min, start.max, 0),
      curve: clamp(spec?.narrow?.curve, curve.min, curve.max, 0),
    },
  };
}

const EPS = 1e-6;

export const reshapeTapers = (spec: FullReshape) => Math.abs(spec.top - 100) > EPS || Math.abs(spec.bottom - 100) > EPS;
export const reshapeTurns = (spec: FullReshape) => Math.abs(spec.turn) > EPS;
export const reshapeLeans = (spec: FullReshape) => Math.abs(spec.leanX) > EPS || Math.abs(spec.leanZ) > EPS;
export const reshapeSlopes = (spec: FullReshape) => spec.slope.end < 100 - EPS;
export const reshapeNarrows = (spec: FullReshape) => spec.narrow.end < 100 - EPS;

export function reshapeDoesSomething(spec: FullReshape) {
  return reshapeTapers(spec) || reshapeTurns(spec) || reshapeLeans(spec) || reshapeSlopes(spec) || reshapeNarrows(spec);
}

/**
 * The spec as it should be stored: only what changes the part, so a part put back to plain
 * carries nothing and is built (and saved) exactly as before.
 */
export function compactReshape(spec?: ShapeReshape | null): ShapeReshape | undefined {
  if (!spec) return undefined;
  const full = fullReshape(spec);
  const next: ShapeReshape = {};
  if (Math.abs(full.top - 100) > EPS) next.top = full.top;
  if (Math.abs(full.bottom - 100) > EPS) next.bottom = full.bottom;
  if (reshapeTurns(full)) next.turn = full.turn;
  if (Math.abs(full.leanX) > EPS) next.leanX = full.leanX;
  if (Math.abs(full.leanZ) > EPS) next.leanZ = full.leanZ;
  if (reshapeSlopes(full)) next.slope = { ...full.slope };
  if (reshapeNarrows(full)) next.narrow = { ...full.narrow };
  return Object.keys(next).length ? next : undefined;
}

/** The shape's reshape, or null when it has none that changes anything. */
export function activeReshape(shape: Pick<WorkplaneShape, "reshape">): FullReshape | null {
  if (!shape.reshape) return null;
  const full = fullReshape(shape.reshape);
  return reshapeDoesSomething(full) ? full : null;
}

/** A short key for caches: empty for a plain part, so plain parts keep their old keys. */
export function reshapeKey(shape: Pick<WorkplaneShape, "reshape">): string {
  const spec = compactReshape(shape.reshape);
  return spec ? JSON.stringify(spec) : "";
}

// --------------------------------------------------------------------------------
// Which parts can be reshaped
// --------------------------------------------------------------------------------

/** Parts built straight up from an outline: the top is the bottom moved up. */
const UPRIGHT_KINDS = new Set<WorkplaneShape["kind"]>(["box", "cylinder", "polygon", "tube", "ring", "cone"]);

export type ReshapeSupport = {
  /** Top size and bottom size. */
  size: boolean;
  turn: boolean;
  lean: boolean;
  slope: boolean;
  narrow: boolean;
};

const NONE: ReshapeSupport = { size: false, turn: false, lean: false, slope: false, narrow: false };

/**
 * Still the plain part its settings describe: not filleted, grouped, baked to a mesh or
 * made into something else. Only such a part is bent by its reshape; a fillet keeps the
 * reshaped body it was made on, and the settings stay behind for Undo.
 */
export function shapeIsPlainUpright(shape: WorkplaneShape) {
  if (!UPRIGHT_KINDS.has(shape.kind)) return false;
  if (shape.groupedShapes?.length || shape.csg || shape.importedMesh || shape.cadBrep) return false;
  if (shape.features?.length || shape.featureBase || shape.edgeTreatments?.length) return false;
  if (shape.kind === "box" && (shape.radius ?? 0) > 0) return false;
  // A picture plate keeps its picture on a flat top.
  if (shape.imagePlate) return false;
  return true;
}

/**
 * What a part can do. Tubes and rings leave out Narrow: their wall would get thinner across
 * than along. A cone has its own top size already, so it turns, leans and slopes.
 */
export function reshapeSupport(shape: WorkplaneShape): ReshapeSupport {
  if (shape.holeSpec || shape.construction) return NONE;
  if (!shapeIsPlainUpright(shape)) return NONE;
  if (shape.kind === "cone") return { size: false, turn: true, lean: true, slope: true, narrow: false };
  if (shape.kind === "tube" || shape.kind === "ring") return { size: true, turn: true, lean: true, slope: true, narrow: false };
  return { size: true, turn: true, lean: true, slope: true, narrow: true };
}

export function canReshape(shape: WorkplaneShape) {
  return Object.values(reshapeSupport(shape)).some(Boolean);
}

/** The reshape to bend this part by: only what the part supports, or null for a plain part. */
export function reshapeFor(shape: WorkplaneShape): FullReshape | null {
  const spec = activeReshape(shape);
  if (!spec) return null;
  const support = reshapeSupport(shape);
  const fitted: FullReshape = {
    ...spec,
    top: support.size ? spec.top : 100,
    bottom: support.size ? spec.bottom : 100,
    turn: support.turn ? spec.turn : 0,
    leanX: support.lean ? spec.leanX : 0,
    leanZ: support.lean ? spec.leanZ : 0,
    slope: support.slope ? spec.slope : { ...spec.slope, end: 100 },
    narrow: support.narrow ? spec.narrow : { ...spec.narrow, end: 100 },
  };
  return reshapeDoesSomething(fitted) ? fitted : null;
}

// --------------------------------------------------------------------------------
// Moving a point
// --------------------------------------------------------------------------------

export type ReshapeBox = { width: number; height: number; depth: number };

/**
 * Bends a 0..1 ramp. 0 is straight; above 0 the change comes late (a bulge: the top stays
 * high, or the sides stay wide, for longer); below 0 it comes early (drawn in). Ends stay put.
 */
export function curvedRamp(u: number, curve: number) {
  const k = Math.min(1, Math.max(-1, curve / 100));
  const t = Math.min(1, Math.max(0, u));
  return t - k * t * (1 - t);
}

/** Where a point sits along a side, 0 at the far end and 1 at the named side. */
function along(sideName: ShapeReshapeSide, x: number, z: number, box: ReshapeBox) {
  switch (sideName) {
    case "right":
      return x / box.width + 0.5;
    case "left":
      return 0.5 - x / box.width;
    case "front":
      return z / box.depth + 0.5;
    case "back":
      return 0.5 - z / box.depth;
  }
}

/** How much of the part's width is left at a point along the Narrow side: 1 to `end`. */
export function narrowFactor(spec: FullReshape, x: number, z: number, box: ReshapeBox) {
  if (!reshapeNarrows(spec)) return 1;
  const u = along(spec.narrow.side, x, z, box);
  const start = spec.narrow.start / 100;
  const t = start >= 1 ? 0 : (u - start) / (1 - start);
  if (t <= 0) return 1;
  return 1 - (1 - spec.narrow.end / 100) * curvedRamp(t, spec.narrow.curve);
}

/** How much of the part's height is left at a point along the Slope side: 1 to `end`. */
export function slopeFactor(spec: FullReshape, x: number, z: number, box: ReshapeBox) {
  if (!reshapeSlopes(spec)) return 1;
  const u = along(spec.slope.side, x, z, box);
  return 1 - (1 - spec.slope.end / 100) * curvedRamp(u, spec.slope.curve);
}

/** Narrow squeezes across the side it runs to: across X for left and right, across Z for front and back. */
function narrowPlan(spec: FullReshape, x: number, z: number, box: ReshapeBox): [number, number] {
  const factor = narrowFactor(spec, x, z, box);
  if (factor === 1) return [x, z];
  return spec.narrow.side === "left" || spec.narrow.side === "right" ? [x, z * factor] : [x * factor, z];
}

/** Size, turn and lean at height fraction `t` (0 bottom, 1 top) for a plan point. */
function sectionPlan(spec: FullReshape, x: number, z: number, t: number, box: ReshapeBox): [number, number] {
  const scale = (spec.bottom + (spec.top - spec.bottom) * t) / 100;
  let px = x * scale;
  let pz = z * scale;
  if (reshapeTurns(spec)) {
    // Positive turns the top counter-clockwise seen from above.
    const angle = (spec.turn * Math.PI * t) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    [px, pz] = [px * cos + pz * sin, -px * sin + pz * cos];
  }
  px += Math.tan((spec.leanX * Math.PI) / 180) * box.height * t;
  pz += Math.tan((spec.leanZ * Math.PI) / 180) * box.height * t;
  return [px, pz];
}

/**
 * Where a point of the plain part goes. The part is centred on the origin with Y up, so its
 * bottom is at -height/2. The bottom stays on the plate; Slope lowers the top only.
 */
export function reshapePoint(spec: FullReshape, point: [number, number, number], box: ReshapeBox): [number, number, number] {
  const [x0, y0, z0] = point;
  const bottom = -box.height / 2;
  const rise = y0 - bottom;
  const t = box.height > 0 ? Math.min(1, Math.max(0, rise / box.height)) : 0;
  const [nx, nz] = narrowPlan(spec, x0, z0, box);
  // The slope follows where a point is once narrowed, as a straight cut down through it would.
  const lift = slopeFactor(spec, nx, nz, box);
  // The section a point lands in follows where it ends up after the slope, so a sloped part's
  // low end tapers and turns as far as its own top reaches, and the sides stay straight.
  const tAfter = t * lift;
  const [x, z] = sectionPlan(spec, nx, nz, tAfter, box);
  return [x, bottom + rise * lift, z];
}

/** The plan box the reshaped part fills, for the selection box and placement. */
export function reshapedFootprint(spec: FullReshape, box: ReshapeBox, outline: readonly [number, number][]) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    for (const [x, z] of outline) {
      const [px, , pz] = reshapePoint(spec, [x, -box.height / 2 + t * box.height, z], box);
      minX = Math.min(minX, px);
      maxX = Math.max(maxX, px);
      minZ = Math.min(minZ, pz);
      maxZ = Math.max(maxZ, pz);
    }
  }
  return { minX, maxX, minZ, maxZ };
}

// --------------------------------------------------------------------------------
// Exact bodies
// --------------------------------------------------------------------------------

/**
 * Whether the exact body can be built from outlines: a loft through the part's outline at a
 * few heights, then cut along the slope. A slope together with a size change, turn or lean
 * bends the sides in a way no loft follows, so that part is built from its mesh instead.
 */
export function reshapeIsExact(spec: FullReshape) {
  return !(reshapeSlopes(spec) && (reshapeTapers(spec) || reshapeTurns(spec) || reshapeLeans(spec)));
}

/** A twist is lofted through an outline every this many degrees, so it turns smoothly. */
const TURN_STEP_DEGREES = 15;

/** Heights (0..1) the exact body is lofted through. Two for a straight taper or lean. */
export function reshapeSectionHeights(spec: FullReshape) {
  const rows = reshapeTurns(spec) ? Math.min(48, Math.ceil(Math.abs(spec.turn) / TURN_STEP_DEGREES)) + 1 : 2;
  return Array.from({ length: rows }, (_, index) => index / (rows - 1));
}

/** One plan outline moved to height fraction `t`, narrowing included. Points in mm. */
export function reshapeOutlineAt(spec: FullReshape, outline: readonly [number, number][], t: number, box: ReshapeBox): [number, number][] {
  return outline.map(([x, z]) => {
    const [nx, nz] = narrowPlan(spec, x, z, box);
    return sectionPlan(spec, nx, nz, t, box);
  });
}

/**
 * The slope's top line seen from the side it runs along: points (along, height) in mm, from
 * the far end (along = -half) to the low end (along = +half), heights from the part's bottom.
 * The exact body is cut by this line pushed straight across the part.
 */
export function slopeTopLine(spec: FullReshape, box: ReshapeBox, samples = 24): [number, number][] {
  const sideways = spec.slope.side === "left" || spec.slope.side === "right";
  const span = sideways ? box.width : box.depth;
  const count = Math.abs(spec.slope.curve) > EPS ? samples : 1;
  const points: [number, number][] = [];
  for (let i = 0; i <= count; i += 1) {
    const u = i / count;
    points.push([-span / 2 + u * span, box.height * (1 - (1 - spec.slope.end / 100) * curvedRamp(u, spec.slope.curve))]);
  }
  return points;
}
