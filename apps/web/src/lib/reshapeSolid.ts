/**
 * The exact body of a reshaped part, as the Mintr engine builds it: the part's outline at a
 * few heights, each moved by the reshape, joined from bottom to top; a tube's hole the same
 * way and cut out; and a slope cut along its top line. The viewport bends the mesh by the
 * same `reshapePoint`, so the two agree.
 *
 * Everything is in the part's own millimetres, centred on its base with Y up and the base at
 * y = -height / 2, the frame every plain part is built in.
 */
import type { LoftLoop, LoftPoint, LoftStep, WorkplaneShape } from "@/types/sketchforge";
import { coneUnitBaseScale, coneUnitTopScale, shapeDepth, shapeWidth } from "@/lib/workplaneShapes";
import { flatSideCount } from "@/lib/shapeBounds";
import {
  type FullReshape,
  type ReshapeBox,
  fullReshape,
  reshapeFor,
  reshapeIsExact,
  reshapeNarrows,
  reshapeOutlineAt,
  reshapeSectionHeights,
  reshapeSlopes,
  reshapeTurns,
  slopeTopLine,
} from "@/lib/shapeReshape";

/** A plan outline as edges. A sharp corner ends each edge; `smooth` edges bend through their points. */
type Edge = { points: LoftPoint[]; smooth: boolean };
type Outline = { edges: Edge[]; closedSmooth: boolean };

/** Points round a round outline. Plenty, so the joined curve sits on the true one. */
const ROUND_POINTS = 64;
/** Slices along a curving narrow, as the mesh is sliced. */
const NARROW_SLICES = 32;

export function reshapeBox(shape: WorkplaneShape): ReshapeBox {
  return { width: shapeWidth(shape), height: shape.height, depth: shapeDepth(shape) };
}

function ellipse(rx: number, rz: number): Outline {
  const points: LoftPoint[] = [];
  for (let index = 0; index < ROUND_POINTS; index += 1) {
    const angle = (index / ROUND_POINTS) * Math.PI * 2;
    // The mesh builders draw round parts from the front (+Z) round toward +X.
    points.push([Math.sin(angle) * rx, Math.cos(angle) * rz]);
  }
  return { edges: [{ points, smooth: true }], closedSmooth: true };
}

function corners(points: LoftPoint[]): Outline {
  return { edges: points.map((point, index) => ({ points: [point, points[(index + 1) % points.length]], smooth: false })), closedSmooth: false };
}

/** A cylinder's or cone's outline: round, or straight sides when it was given a few. */
function barrelOutline(shape: WorkplaneShape, rx: number, rz: number): Outline {
  const sides = flatSideCount(shape);
  return sides ? regularOutline(sides, rx, rz) : ellipse(rx, rz);
}

function regularOutline(sides: number, rx: number, rz: number): Outline {
  const points: LoftPoint[] = [];
  for (let index = 0; index < sides; index += 1) {
    const angle = (index / sides) * Math.PI * 2;
    points.push([Math.sin(angle) * rx, Math.cos(angle) * rz]);
  }
  return corners(points);
}

/** Thickness of a tube's wall as its mesh draws it. */
function tubeInner(width: number, depth: number, thickness: number) {
  const outerX = width / 2;
  const outerZ = depth / 2;
  const safe = Math.min(Math.max(0.1, Math.min(outerX, outerZ) - 0.1), Math.max(0.1, thickness));
  return { rx: Math.max(0.1, outerX - safe), rz: Math.max(0.1, outerZ - safe) };
}

/**
 * The plain part's outline at height fraction t: its outside, and a tube's hole. Only a cone
 * changes with height. A point stands for an outline that has shrunk to nothing.
 */
function plainOutlines(shape: WorkplaneShape, t: number): { outer: Outline | LoftPoint; inner?: Outline } | null {
  const { width, depth } = reshapeBox(shape);
  switch (shape.kind) {
    case "box":
      return { outer: corners([[-width / 2, -depth / 2], [width / 2, -depth / 2], [width / 2, depth / 2], [-width / 2, depth / 2]]) };
    case "polygon":
      return { outer: regularOutline(Math.max(3, Math.round(shape.sides ?? 6)), width / 2, depth / 2) };
    case "cylinder":
      return { outer: barrelOutline(shape, width / 2, depth / 2) };
    case "tube":
    case "ring": {
      const inner = tubeInner(width, depth, shape.bevel ?? 4);
      return { outer: ellipse(width / 2, depth / 2), inner: ellipse(inner.rx, inner.rz) };
    }
    case "cone": {
      const scale = coneUnitBaseScale(shape) + (coneUnitTopScale(shape) - coneUnitBaseScale(shape)) * t;
      if (scale * Math.min(width, depth) < 1e-3) return { outer: [0, 0] };
      return { outer: barrelOutline(shape, (width / 2) * scale, (depth / 2) * scale) };
    }
    default:
      return null;
  }
}

/** Cut points where an edge crosses the slices a curving or late-starting narrow needs. */
function narrowCuts(spec: FullReshape, box: ReshapeBox): { axis: 0 | 1; at: number[] } | null {
  if (!reshapeNarrows(spec)) return null;
  const axis = spec.narrow.side === "left" || spec.narrow.side === "right" ? 0 : 1;
  const span = axis === 0 ? box.width : box.depth;
  const at: number[] = [];
  const curved = Math.abs(spec.narrow.curve) > 1e-6 || reshapeTurns(spec);
  if (curved) for (let index = 1; index < NARROW_SLICES; index += 1) at.push(-span / 2 + (index * span) / NARROW_SLICES);
  if (spec.narrow.start > 0) {
    const toward = spec.narrow.side === "right" || spec.narrow.side === "front" ? 1 : -1;
    at.push(toward * ((spec.narrow.start / 100) * span - span / 2));
  }
  return at.length ? { axis, at: at.sort((a, b) => a - b) } : null;
}

/** A straight edge gets a point everywhere it crosses one of the narrow's slices. */
function splitEdge(edge: Edge, cuts: { axis: 0 | 1; at: number[] } | null): Edge {
  if (!cuts || edge.smooth || edge.points.length !== 2) return edge;
  const [a, b] = edge.points;
  const from = a[cuts.axis];
  const to = b[cuts.axis];
  if (Math.abs(to - from) < 1e-9) return edge;
  const inside = cuts.at
    .map((value) => (value - from) / (to - from))
    .filter((t) => t > 1e-6 && t < 1 - 1e-6)
    .sort((x, y) => x - y);
  if (!inside.length) return edge;
  const points: LoftPoint[] = [a, ...inside.map((t): LoftPoint => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]), b];
  return { points, smooth: false };
}

const sub = (a: LoftPoint, b: LoftPoint): LoftPoint => [a[0] - b[0], a[1] - b[1]];
const add = (a: LoftPoint, b: LoftPoint): LoftPoint => [a[0] + b[0], a[1] + b[1]];
const times = (a: LoftPoint, k: number): LoftPoint => [a[0] * k, a[1] * k];
const same = (a: LoftPoint, b: LoftPoint) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;

/** A smooth curve through points (Catmull-Rom), as cubic steps. `closed` wraps round. */
function smoothSteps(points: LoftPoint[], closed: boolean): LoftStep[] {
  const count = points.length;
  const at = (index: number) => {
    if (closed) return points[((index % count) + count) % count];
    return points[Math.min(count - 1, Math.max(0, index))];
  };
  const steps: LoftStep[] = [];
  const spans = closed ? count : count - 1;
  for (let index = 0; index < spans; index += 1) {
    const p0 = at(index - 1);
    const p1 = at(index);
    const p2 = at(index + 1);
    const p3 = at(index + 2);
    steps.push({ kind: "bezier", c1: add(p1, times(sub(p2, p0), 1 / 6)), c2: sub(p2, times(sub(p3, p1), 1 / 6)), to: p2 });
  }
  return steps;
}

/** One outline, moved to height fraction t, as a loop the engine traces. */
function movedLoop(outline: Outline, spec: FullReshape, t: number, box: ReshapeBox, curvedSides: boolean): LoftLoop | null {
  if (outline.closedSmooth) {
    const points = reshapeOutlineAt(spec, outline.edges[0].points, t, box);
    return { start: points[0], steps: smoothSteps(points, true) };
  }
  const steps: LoftStep[] = [];
  let start: LoftPoint | null = null;
  let last: LoftPoint | null = null;
  for (const edge of outline.edges) {
    const points = reshapeOutlineAt(spec, edge.points, t, box);
    if (!start) start = points[0];
    if (curvedSides && points.length > 2) {
      steps.push(...smoothSteps(points, false));
      last = points[points.length - 1];
      continue;
    }
    for (const point of points.slice(1)) {
      // A narrow down to a point folds two corners into one: skip the step that goes nowhere.
      if (last && same(last, point)) continue;
      if (!last && same(points[0], point)) continue;
      steps.push({ kind: "line", to: point });
      last = point;
    }
  }
  if (!start || steps.length < 2) return null;
  // The loop closes itself; a last step back onto the start is left out.
  const final = steps[steps.length - 1];
  if (final.kind === "line" && same(final.to, start)) steps.pop();
  return { start, steps };
}

export type ReshapeSection = { y: number; loop?: LoftLoop; point?: LoftPoint };
export type ReshapeSolidJob = {
  /** Outlines up the part, bottom first, in the part's frame (base at -height/2). */
  sections: ReshapeSection[];
  /** Bend through the outlines rather than run straight between them. */
  smooth: boolean;
  /** A tube's hole, joined the same way and cut out. */
  core?: ReshapeSection[];
  /** The slope: cut along this line, pushed straight across the part. Points are [along the axis, y]. */
  cut?: { axis: "x" | "z"; points: [number, number][]; smooth: boolean };
};

function sectionsFor(shape: WorkplaneShape, spec: FullReshape, box: ReshapeBox, pick: "outer" | "inner"): ReshapeSection[] | null {
  const cuts = narrowCuts(spec, box);
  const curvedSides = reshapeNarrows(spec) && Math.abs(spec.narrow.curve) > 1e-6;
  const sections: ReshapeSection[] = [];
  for (const t of reshapeSectionHeights(spec)) {
    const plain = plainOutlines(shape, t);
    const outline = pick === "outer" ? plain?.outer : plain?.inner;
    if (!outline) return null;
    const y = -box.height / 2 + t * box.height;
    // A top or bottom sized down to nothing is a point: a pyramid, or one standing on its tip.
    const size = spec.bottom + (spec.top - spec.bottom) * t;
    if (size < 1e-6) {
      sections.push({ y, point: reshapeOutlineAt(spec, [[0, 0]], t, box)[0] });
      continue;
    }
    if (!("edges" in outline)) {
      const [x, z] = reshapeOutlineAt(spec, [outline as LoftPoint], t, box)[0];
      sections.push({ y, point: [x, z] });
      continue;
    }
    const split: Outline = outline.closedSmooth ? outline : { edges: outline.edges.map((edge) => splitEdge(edge, cuts)), closedSmooth: false };
    const loop = movedLoop(split, spec, t, box, curvedSides);
    // A box narrowed to a point at one end has collapsed to a line there: no solid.
    if (!loop) return null;
    sections.push({ y, loop });
  }
  return sections.filter((section) => section.loop).length >= 1 ? sections : null;
}

/** The slope's cut line in the part's frame: along X or Z, from the full end to the low end. */
function slopeCut(spec: FullReshape, box: ReshapeBox): ReshapeSolidJob["cut"] {
  const sideways = spec.slope.side === "left" || spec.slope.side === "right";
  const toward = spec.slope.side === "right" || spec.slope.side === "front" ? 1 : -1;
  const curved = Math.abs(spec.slope.curve) > 1e-6;
  const points = slopeTopLine(spec, box, 24).map(([along, height]): [number, number] => [toward * along, -box.height / 2 + height]);
  // From the full end to the low end, whichever way that runs along the axis.
  return { axis: sideways ? "x" : "z", points, smooth: curved };
}

/**
 * What the engine needs to build the reshaped part exactly, or null when the part is plain,
 * or bent in a way only its mesh follows (a slope together with a size change, turn or lean).
 */
export function reshapeSolidJob(shape: WorkplaneShape): ReshapeSolidJob | null {
  const spec = reshapeFor(shape);
  if (!spec || !reshapeIsExact(spec)) return null;
  const box = reshapeBox(shape);
  const sections = sectionsFor(shape, spec, box, "outer");
  if (!sections || sections.every((section) => !section.loop)) return null;
  const job: ReshapeSolidJob = { sections, smooth: sections.length > 2 };
  if (shape.kind === "tube" || shape.kind === "ring") {
    const core = sectionsFor(shape, spec, box, "inner");
    if (!core) return null;
    job.core = core;
  }
  if (reshapeSlopes(spec)) job.cut = slopeCut(spec, box);
  return job;
}

/** A plain cone with a few flat sides, as outlines the engine joins with flat faces. */
export function flatSidedConeJob(shape: WorkplaneShape): ReshapeSolidJob | null {
  if (shape.kind !== "cone" || !flatSideCount(shape)) return null;
  const box = reshapeBox(shape);
  const plain = fullReshape();
  const sections: ReshapeSection[] = [];
  for (const t of [0, 1]) {
    const outline = plainOutlines(shape, t)?.outer;
    if (!outline) return null;
    const y = -box.height / 2 + t * box.height;
    if (!("edges" in outline)) {
      sections.push({ y, point: outline });
      continue;
    }
    const loop = movedLoop(outline, plain, t, box, false);
    if (!loop) return null;
    sections.push({ y, loop });
  }
  return sections.some((section) => section.loop) ? { sections, smooth: false } : null;
}

function hashText(text: string) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** Everything the reshaped body depends on, as a short key; null for a part not reshaped. */
export function reshapeBuildKey(shape: WorkplaneShape): string | null {
  const spec = reshapeFor(shape);
  if (!spec) return null;
  const box = reshapeBox(shape);
  const text = JSON.stringify([
    shape.kind,
    [box.width, box.height, box.depth].map((value) => Math.round(value * 1000) / 1000),
    shape.sides ?? null,
    shape.bevel ?? null,
    shape.kind === "cone" ? [coneUnitBaseScale(shape), coneUnitTopScale(shape)].map((value) => Math.round(value * 1e5) / 1e5) : null,
    spec,
    // Bodies stored before flat sides were built exactly are round: build those again.
    ...(flatSideCount(shape) ? ["flat"] : []),
  ]);
  return `reshape-${hashText(text)}-${text.length}`;
}

/** Whether the stored exact body still matches the part as it is now. */
export function reshapeBrepIsCurrent(shape: WorkplaneShape) {
  const key = reshapeBuildKey(shape);
  return Boolean(key && shape.reshapeBrep && shape.reshapeBuilt === key);
}

/** The engine should build this part's exact body: reshaped, built exactly, and not stored yet. */
export function reshapeBuildPending(shape: WorkplaneShape) {
  const key = reshapeBuildKey(shape);
  if (!key || shape.reshapeBuilt === key) return false;
  return reshapeSolidJob(shape) !== null;
}

/** Job for the engine (`type: "buildReshape"`). */
export function serializeReshapeJob(shape: WorkplaneShape) {
  const key = reshapeBuildKey(shape);
  const solid = reshapeSolidJob(shape);
  if (!key || !solid) return null;
  return { type: "buildReshape" as const, name: shape.name, key, reshape: solid };
}

/**
 * Where the stored exact body sits: it was built centred on the part's base, at the size the
 * part had then. Matches `cadBrepFrame`, so the usual move, turn and resize apply to it.
 */
export function reshapeBrepFrame(shape: WorkplaneShape) {
  const box = reshapeBox(shape);
  return { x: 0, z: 0, elevation: -box.height / 2, width: box.width, depth: box.depth, height: box.height };
}

/** Build the exact body in the Mintr engine; null where there is no engine. */
export async function buildReshapeBrep(shape: WorkplaneShape): Promise<{ cadBrep: string; key: string } | null> {
  if (typeof window === "undefined") return null;
  const { lastOcctKernelError, runOcctKernelInWorker } = await import("@/lib/occtKernelClient");
  const built = await runOcctKernelInWorker({ type: "reshape", shape });
  const message = built ? null : lastOcctKernelError();
  if (message) throw new Error(message);
  return built;
}
