import { cadModifierRequestTimeoutMs } from "@/lib/cadModifierRuntime";
import { hasNativeOcctKernel, requestNativeKernelJob, toNativeKernelSolids } from "@/lib/nativeKernelProtocol";
import { meshForShape } from "@/lib/editorShapeMesh";
import { reshapeFor } from "@/lib/shapeReshape";
import { flatSideCount } from "@/lib/shapeBounds";
import { preservesEdgeTreatmentSize, shapeDepth, shapeWidth } from "@/lib/workplaneShapes";
import type { WorkplaneShape } from "@/types/sketchforge";

export type ShapeMeasure = {
  volume: number;
  area: number;
  source: "kernel" | "mesh";
};

function meshMeasure(shape: WorkplaneShape): ShapeMeasure | null {
  const mesh = shape.importedMesh;
  if (!mesh || mesh.positions.length < 9) return null;
  // Kept fillets move the points unevenly, so measure the part as it is drawn.
  if (preservesEdgeTreatmentSize(shape)) return drawnMeasure(shape);
  // The stored points are the size the part came in at; it may have been resized since.
  return trianglesMeasure(mesh.positions, mesh.indices, [
    shapeWidth(shape) / Math.max(0.001, mesh.baseWidth),
    shape.height / Math.max(0.001, mesh.baseHeight),
    shapeDepth(shape) / Math.max(0.001, mesh.baseDepth),
  ]);
}

/** Measured from the mesh the part is drawn and exported with. */
function drawnMeasure(shape: WorkplaneShape): ShapeMeasure | null {
  const mesh = meshForShape(shape);
  return trianglesMeasure(mesh.vertices.flat(), mesh.faces.flat());
}

/** A reshaped part is measured from the bent mesh it is drawn with. */
function reshapedMeasure(shape: WorkplaneShape): ShapeMeasure | null {
  if (!reshapeFor(shape)) return null;
  return drawnMeasure(shape);
}

function trianglesMeasure(
  positions: ArrayLike<number>,
  indices: ArrayLike<number> | undefined,
  [sx, sy, sz]: readonly [number, number, number] = [1, 1, 1],
): ShapeMeasure | null {
  if (positions.length < 9) return null;
  // Kernel meshes share vertices through `indices`; reading them as a triangle
  // soup counted a sliver of the body. Fall back to soup order without indices.
  const indexed = Boolean(indices && indices.length >= 3);
  const triangleCount = indexed ? Math.floor(indices!.length / 3) : Math.floor(positions.length / 9);
  const vertex = (triangle: number, corner: number) => (indexed ? indices![triangle * 3 + corner] * 3 : triangle * 9 + corner * 3);
  let volume = 0;
  let area = 0;
  for (let t = 0; t < triangleCount; t += 1) {
    const a = vertex(t, 0);
    const b = vertex(t, 1);
    const c = vertex(t, 2);
    if (c + 2 >= positions.length || b + 2 >= positions.length || a + 2 >= positions.length) continue;
    const ax = positions[a] * sx;
    const ay = positions[a + 1] * sy;
    const az = positions[a + 2] * sz;
    const bx = positions[b] * sx;
    const by = positions[b + 1] * sy;
    const bz = positions[b + 2] * sz;
    const cx = positions[c] * sx;
    const cy = positions[c + 1] * sy;
    const cz = positions[c + 2] * sz;
    const abx = bx - ax;
    const aby = by - ay;
    const abz = bz - az;
    const acx = cx - ax;
    const acy = cy - ay;
    const acz = cz - az;
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const mag = Math.hypot(nx, ny, nz);
    if (mag < 1e-12) continue;
    area += mag * 0.5;
    volume += (ax * nx + ay * ny + az * nz) / 6;
  }
  if (!(area > 0)) return null;
  return { volume: Math.abs(volume), area, source: "mesh" };
}

function primitiveMeasure(shape: WorkplaneShape): ShapeMeasure | null {
  const width = shapeWidth(shape);
  const depth = shapeDepth(shape);
  const height = shape.height;
  if (!(width > 0 && depth > 0 && height > 0)) return null;
  if (shape.kind === "box") {
    if ((shape.radius ?? 0) > 0) return drawnMeasure(shape);
    return {
      volume: width * depth * height,
      area: 2 * (width * depth + width * height + depth * height),
      source: "mesh",
    };
  }
  if (shape.kind === "cylinder") {
    if (flatSideCount(shape)) return drawnMeasure(shape);
    const rx = width / 2;
    const rz = depth / 2;
    // Ramanujan's length round an ellipse; exact for a circle.
    const h = ((rx - rz) / (rx + rz)) ** 2;
    const around = Math.PI * (rx + rz) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
    return {
      volume: Math.PI * rx * rz * height,
      area: 2 * Math.PI * rx * rz + around * height,
      source: "mesh",
    };
  }
  if (shape.kind === "sphere") {
    if (Math.max(width, depth, height) - Math.min(width, depth, height) > 1e-6) {
      const drawn = drawnMeasure(shape);
      return drawn && { ...drawn, volume: (Math.PI / 6) * width * depth * height };
    }
    const r = width / 2;
    return {
      volume: (4 / 3) * Math.PI * r * r * r,
      area: 4 * Math.PI * r * r,
      source: "mesh",
    };
  }
  return null;
}

export async function measureWorkplaneShape(shape: WorkplaneShape): Promise<ShapeMeasure | null> {
  if (hasNativeOcctKernel()) {
    const solids = toNativeKernelSolids([shape]);
    if (solids) {
      const reply = await requestNativeKernelJob(
        { id: Date.now(), type: "measure", solids },
        cadModifierRequestTimeoutMs(),
      );
      const volume = Number(reply?.volume);
      const area = Number(reply?.area);
      if (reply?.ok && Number.isFinite(volume) && Number.isFinite(area) && volume > 0 && area > 0) {
        return { volume, area, source: "kernel" };
      }
    }
  }
  return reshapedMeasure(shape) ?? meshMeasure(shape) ?? primitiveMeasure(shape);
}
