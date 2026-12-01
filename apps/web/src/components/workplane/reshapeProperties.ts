import type { ShapeReshape, ShapeReshapeSide, WorkplaneShape } from "@/types/sketchforge";
import { compactReshape, fullReshape, RESHAPE_LIMITS, reshapeSupport } from "@/lib/shapeReshape";
import { shapeDepth, shapeWidth } from "@/lib/workplaneShapes";
import type { ShapeInspectorUpdate, ShapePropertyConfig } from "@/components/workplane/shapeProperties";

const SIDE_LABELS: Record<ShapeReshapeSide, string> = { right: "Right", left: "Left", front: "Front", back: "Back" };
const SIDE_BY_LABEL = Object.fromEntries(Object.entries(SIDE_LABELS).map(([side, label]) => [label, side])) as Record<string, ShapeReshapeSide>;

/** The reshape as it would be stored after a change: nothing at all for a plain part. */
export function reshapePatch(shape: WorkplaneShape, change: (spec: ReturnType<typeof fullReshape>) => ShapeReshape): Partial<WorkplaneShape> {
  return { reshape: compactReshape(change(fullReshape(shape.reshape))) };
}

/** Below this, an end counts as a point; the other end is kept at least this big so the part never vanishes. */
const MIN_OTHER_END = 5;
/** Past this lean the overhang needs supports on most printers. */
const SUPPORT_LEAN = 45;
const ROUND_KINDS = new Set<WorkplaneShape["kind"]>(["cylinder", "tube", "ring", "cone"]);

/** A ramp or wedge runs along the part's longer side, so that is where it first points. */
function longSide(shape: WorkplaneShape): ShapeReshapeSide {
  return shapeWidth(shape) >= shapeDepth(shape) ? "right" : "front";
}

function leanHint(value: number, toward: string) {
  return Math.abs(value) > SUPPORT_LEAN
    ? "Leans past 45°, so it will need supports to print."
    : `Slide right to tip the top ${toward}. In degrees.`;
}

/**
 * The rows of the Reshape card. Each starts at "no change". The direction and bend of a slope
 * or narrow only show once there is some slope or narrow, so the card stays short.
 */
export function reshapeProperties(shape: WorkplaneShape, update: ShapeInspectorUpdate): ShapePropertyConfig[] {
  const support = reshapeSupport(shape);
  const spec = fullReshape(shape.reshape);
  const set = (change: (current: typeof spec) => ShapeReshape) => update(reshapePatch(shape, change));
  const rows: ShapePropertyConfig[] = [];
  const { lean, turn, curve, start } = RESHAPE_LIMITS;

  if (support.size) {
    rows.push(
      {
        label: "Top size",
        value: Math.round(spec.top),
        min: 0,
        max: 100,
        step: 1,
        hint: "How big the top is, in %. 0 brings it to a point.",
        onChange: (top) => set((current) => ({ ...current, top, bottom: top < MIN_OTHER_END ? Math.max(current.bottom, MIN_OTHER_END) : current.bottom })),
      },
      {
        label: "Bottom size",
        value: Math.round(spec.bottom),
        min: 0,
        max: 100,
        step: 1,
        hint: "How big the bottom is, in %. Smaller than the top makes a cup or a funnel. 0 stands it on a point, which is hard to print.",
        onChange: (bottom) => set((current) => ({ ...current, bottom, top: bottom < MIN_OTHER_END ? Math.max(current.top, MIN_OTHER_END) : current.top })),
      },
    );
  }
  // A round part twisted on its own looks just the same, so the row only shows when it would show.
  const roundOnly = ROUND_KINDS.has(shape.kind)
    && Math.abs(shapeWidth(shape) - shapeDepth(shape)) < 1e-6
    && spec.slope.end >= 100
    && spec.narrow.end >= 100
    && spec.turn === 0;
  if (support.turn && !roundOnly) {
    rows.push({
      label: "Twist",
      value: Math.round(spec.turn),
      min: -360,
      max: 360,
      typedMax: turn.max,
      step: 1,
      centerDetent: true,
      hint: "Twists the top round while the bottom stays put, in degrees.",
      onChange: (value) => set((current) => ({ ...current, turn: Math.max(turn.min, Math.min(turn.max, value)) })),
    });
  }
  if (support.lean) {
    rows.push(
      {
        label: "Lean left or right",
        value: Math.round(spec.leanX),
        min: lean.min,
        max: lean.max,
        step: 1,
        centerDetent: true,
        hint: leanHint(spec.leanX, "to the right, left to tip it to the left"),
        onChange: (leanX) => set((current) => ({ ...current, leanX })),
      },
      {
        label: "Lean back or front",
        value: Math.round(spec.leanZ),
        min: lean.min,
        max: lean.max,
        step: 1,
        centerDetent: true,
        hint: leanHint(spec.leanZ, "toward the front, left toward the back"),
        onChange: (leanZ) => set((current) => ({ ...current, leanZ })),
      },
    );
  }
  if (support.slope) {
    const amount = Math.round(100 - spec.slope.end);
    rows.push({
      label: "Slope",
      value: amount,
      min: 0,
      max: 100,
      step: 1,
      hint: "Runs the top down toward one side, in % of the height. 100 runs it right down to the bottom.",
      onChange: (value) => set((current) => ({
        ...current,
        slope: { ...current.slope, side: amount === 0 ? longSide(shape) : current.slope.side, end: 100 - value },
      })),
    });
    if (amount > 0) {
      rows.push(
        {
          type: "select",
          label: "Slope down toward",
          value: SIDE_LABELS[spec.slope.side],
          options: Object.values(SIDE_LABELS),
          onChange: (label) => set((current) => ({ ...current, slope: { ...current.slope, side: SIDE_BY_LABEL[label] ?? "right" } })),
        },
        {
          label: "Slope bend",
          value: Math.round(spec.slope.curve),
          min: curve.min,
          max: curve.max,
          step: 1,
          centerDetent: true,
          hint: "0 is a straight ramp. Above 0 it bulges up, like a dome; below 0 it dips, like a slide.",
          onChange: (value) => set((current) => ({ ...current, slope: { ...current.slope, curve: value } })),
        },
      );
    }
  }
  if (support.narrow) {
    const amount = Math.round(100 - spec.narrow.end);
    rows.push({
      label: "Narrow",
      value: amount,
      min: 0,
      max: 100,
      step: 1,
      hint: "Seen from above, draws the part in toward one side, in %. 100 brings that side to a point.",
      onChange: (value) => set((current) => ({
        ...current,
        narrow: { ...current.narrow, side: amount === 0 ? longSide(shape) : current.narrow.side, end: 100 - value },
      })),
    });
    if (amount > 0) {
      rows.push(
        {
          type: "select",
          label: "Narrow toward",
          value: SIDE_LABELS[spec.narrow.side],
          options: Object.values(SIDE_LABELS),
          onChange: (label) => set((current) => ({ ...current, narrow: { ...current.narrow, side: SIDE_BY_LABEL[label] ?? "right" } })),
        },
        {
          label: "Narrow starts at",
          value: Math.round(spec.narrow.start),
          min: start.min,
          max: start.max,
          step: 1,
          hint: "How far along the part the narrowing starts, in %. 0 narrows the whole part; 50 leaves the first half straight.",
          onChange: (value) => set((current) => ({ ...current, narrow: { ...current.narrow, start: value } })),
        },
        {
          label: "Narrow bend",
          value: Math.round(spec.narrow.curve),
          min: curve.min,
          max: curve.max,
          step: 1,
          centerDetent: true,
          hint: "0 runs the sides straight. Above 0 they bulge out, like a boat's bow; below 0 they curve in.",
          onChange: (value) => set((current) => ({ ...current, narrow: { ...current.narrow, curve: value } })),
        },
      );
    }
  }
  return rows;
}
