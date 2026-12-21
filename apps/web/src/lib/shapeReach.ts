import { meshForShape } from "@/lib/editorShapeMesh";
import { worldAabb, type Aabb } from "@/lib/shapeBounds";
import { reshapeFor } from "@/lib/shapeReshape";
import type { WorkplaneShape } from "@/types/sketchforge";

type Point = [number, number, number];
const reaches = new WeakMap<WorkplaneShape, Point[] | null>();

/**
 * The real corners of a reshaped part, where it stands. A lean or a twist carries a part past its
 * width and depth, so its box alone is too small. Null for a part that is not reshaped.
 */
export function reshapedReach(shape: WorkplaneShape): Point[] | null {
  let reach = reaches.get(shape);
  if (reach === undefined) {
    reach = null;
    if (reshapeFor(shape)) {
      try {
        const { vertices } = meshForShape(shape);
        if (vertices.length > 0) reach = vertices;
      } catch {
        // Not drawable yet; its box has to do.
      }
    }
    reaches.set(shape, reach);
  }
  return reach;
}

/** The box that holds all of a part, lean and twist included, for telling whether two parts can touch. */
export function reachAabb(shape: WorkplaneShape): Aabb {
  const reach = reshapedReach(shape);
  if (!reach) return worldAabb(shape);
  const min: Point = [Infinity, Infinity, Infinity];
  const max: Point = [-Infinity, -Infinity, -Infinity];
  for (const point of reach) {
    for (let axis = 0; axis < 3; axis += 1) {
      min[axis] = Math.min(min[axis], point[axis]);
      max[axis] = Math.max(max[axis], point[axis]);
    }
  }
  return { min, max };
}
