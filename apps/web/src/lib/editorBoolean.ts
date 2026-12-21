import { meshDataToManifoldMesh } from "@/lib/manifoldMesh";
import type { ManifoldToplevel } from "manifold-3d";
import { ADDITION, Brush, Evaluator, HOLLOW_INTERSECTION, INTERSECTION, SUBTRACTION, type CSGOperation } from "three-bvh-csg";
import * as THREE from "three";
import { ConvexHull } from "three/examples/jsm/math/ConvexHull.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { shapeUsesImportedMesh } from "@/lib/gridfinity";
import { getManifoldRuntime } from "@/lib/manifoldRuntime";
import {
  resolveHollowCylinderSegments,
  resolveIcosahedronDetail,
  resolveShapeSides,
  resolveShapeSteps,
  withDisplayQuality,
  withDisplayQualityAsync,
} from "@/lib/displayTessellation";
import {
  booleanWorkingQuality,
  isHeavyBooleanSelection,
  shouldSkipLiveOcctBoolean,
} from "@/lib/displayTriangleCount";
import {
  canonicalizeShape,
  cleanNearZero,
  cleanRotationDegrees,
  coneUnitBaseScale,
  coneUnitTopScale,
  fallbackSolidColor,
  groupedChildrenDisplayScale,
  mirroredAxisCount,
  mirrorSign,
  normalizeDegrees,
  preservesEdgeTreatmentSize,
  shapeDepth,
  shapeWidth,
  withHoleMode,
} from "@/lib/workplaneShapes";
import {
  type BooleanCleanupOptions,
  bumpCsgVersion,
  cleanupBooleanPositions,
  csgTreeContainsId,
  expandBooleanOperands,
  faceHoleCutDepthMm,
  faceHoleOvershootMm,
  inferCsgOp,
  markCsgClean,
  replaceLeafInCsgTree,
  viewportCadDisplayEdges,
  withCsgMeta,
} from "@/lib/csgTree";
import type { CsgOp, SmoothCrease, SmoothSpec, SmoothTug } from "@/types/sketchforge";
import { buildSmoothNet, clampSmoothLevel, finishSmooth, meshExtent, polygonize, type PolyMesh, type SmoothNet } from "@/lib/smoothSubdivision";
import { bakeCadMetadataForShapeTransform, cadBrepTransformForShape } from "@/lib/cadBakeMetadata";
import { hardwareProfile } from "@/lib/desktopHardware";
import { meshDataToTransfer, runManifoldBooleanInWorker } from "@/lib/manifoldBooleanClient";
import { createLocalId } from "@/lib/localIds";
import { aabbsOverlap, groupScaleInChildFrame, shapeYawDegrees, worldAabb } from "@/lib/shapeBounds";
import { isFaceHostedSketch, resolveSketchPlane } from "@/lib/sketchPlane";
import { barrelHoleCutDepthMm } from "@/lib/sketchCylinder";
import { sphereTessellation } from "@/lib/sphereTessellation";
import { hasNativeOcctKernel } from "@/lib/nativeKernelProtocol";
import {
  mixedGroupLeftOutNotice,
  occtMeshFallbackNotice,
  selectionSupportsOcctCsg,
  shapeHasExactBrepSource,
} from "@/lib/stepQuality";
import { withExactSketchExtrusionSolid } from "@/lib/sketchExtrusionSolid";
import { axisAlignedRectFromClosedPath, circleFromClosedPath, orderedSketchPaths, pointInSketchPolygon, shapeFromSketchProfile, type OrderedSketchPath } from "@/lib/sketchProfileShape";
import { cloneAsGroupChild, groupedShape, keepStoredChildValues } from "@/lib/editorGroup";
import {
  type Cuboid,
  type MeshData,
  type Vec3,
  appendMeshData,
  boundsForCuboids,
  boundsForShapes,
  meshAabb,
  meshForShape,
  shapeAabb,
  importedMeshPoseKey,
} from "@/lib/editorShapeMesh";
import { MIN_SHAPE_DIMENSION, cleanModelDimension } from "@/lib/modelDimension";
import { canSeparateThreadScrew, separateThreadScrewParts, solidThreadShape } from "@/lib/threadShape";
import type { AlignAxis, AlignHandleStatus, AlignTarget, SketchPlane, SketchProfile, WorkplaneShape } from "@/types/sketchforge";
import type { GroupBuildResult, IntersectionAttempt, IntersectionBuildResult, ManifoldSolid, ShapeUpdatePatch } from "@/components/SketchForgeEditor";

/** Face-hole cutters overshoot along the cut normal only (not XY grow). */
const POINT_TOLERANCE = 0.0001;
/** Residual-inside test inset — never baked into cutter geometry. */
const CUTTER_RESIDUAL_INSET = 0.01;
const IMPORTED_EXACT_BOOLEAN_TRIANGLE_LIMIT = hardwareProfile().booleanTriangleLimit;
const COPLANAR_BOOLEAN_RESCUE_DEGREES = 0.02;
const SEPARATE_PARTS_VERTEX_TOLERANCE = 0.0005;
/** Analytic Manifold on the renderer thread stays cheap only for tiny selections. */
const ANALYTIC_UI_THREAD_OPERAND_CAP = 4;

/** Node tests may run Manifold/BVH on the calling thread. The browser window must not. */
export function allowSyncBooleanKernelOnUiThread() {
  return typeof window === "undefined";
}

function tessellateForBoolean<T>(shapes: WorkplaneShape[], fn: () => T): T {
  return withDisplayQuality(booleanWorkingQuality(shapes), fn);
}

function shouldSkipHeavySyncBvh(selection: WorkplaneShape[]) {
  return !allowSyncBooleanKernelOnUiThread() && isHeavyBooleanSelection(selection);
}

export const ALIGN_EPSILON = 0.0005;
export const ALIGN_AXES: AlignAxis[] = ["x", "y", "z"];
export const ALIGN_TARGETS: AlignTarget[] = ["min", "center", "max"];

/** Bounds used by Align. Primitives use their width × depth × height box, same as a rectangle. */
export function alignmentBounds(shape: WorkplaneShape): Cuboid {
  if (shapeUsesImportedMesh(shape)) {
    return meshAabb(shape);
  }
  const box = worldAabb(shape);
  return {
    minX: box.min[0],
    maxX: box.max[0],
    minY: box.min[1],
    maxY: box.max[1],
    minZ: box.min[2],
    maxZ: box.max[2],
  };
}

export function alignCoordinate(bounds: Cuboid, axis: AlignAxis, target: AlignTarget) {
  const min = axis === "x" ? bounds.minX : axis === "y" ? bounds.minY : bounds.minZ;
  const max = axis === "x" ? bounds.maxX : axis === "y" ? bounds.maxY : bounds.maxZ;
  if (target === "min") {
    return min;
  }
  if (target === "max") {
    return max;
  }
  return (min + max) / 2;
}

export function alignCoordinateForShape(_shape: WorkplaneShape, bounds: Cuboid, axis: AlignAxis, target: AlignTarget) {
  return alignCoordinate(bounds, axis, target);
}

export function referenceAlignCoordinate(
  _shapes: WorkplaneShape[],
  boundsById: Map<string, Cuboid>,
  anchorId: string | null,
  axis: AlignAxis,
  target: AlignTarget,
) {
  const anchorBounds = anchorId ? boundsById.get(anchorId) ?? null : null;
  const referenceBounds = anchorBounds ?? boundsForCuboids(Array.from(boundsById.values()));
  return alignCoordinate(referenceBounds, axis, target);
}

export function alignmentLabel(axis: AlignAxis, target: AlignTarget) {
  if (axis === "x") {
    return target === "min" ? "left" : target === "max" ? "right" : "center";
  }
  if (axis === "z") {
    // +z faces the view cube's Front view, so the +z side is the front.
    return target === "max" ? "front" : target === "min" ? "back" : "middle";
  }
  return target === "min" ? "bottom" : target === "max" ? "top" : "middle";
}

export function alignmentStatuses(selection: WorkplaneShape[], anchorId: string | null): AlignHandleStatus[] {
  if (selection.length < 2) {
    return [];
  }

  const boundsById = new Map(selection.map((shape) => [shape.id, alignmentBounds(shape)]));

  return ALIGN_AXES.flatMap((axis) =>
    ALIGN_TARGETS.map((target) => {
      const targetValue = referenceAlignCoordinate(selection, boundsById, anchorId, axis, target);
      const aligned = selection.every((shape) => {
        const bounds = boundsById.get(shape.id);
        return bounds ? Math.abs(alignCoordinateForShape(shape, bounds, axis, target) - targetValue) <= ALIGN_EPSILON : true;
      });
      const wouldMove = selection.some((shape) => {
        if (shape.locked || shape.id === anchorId) {
          return false;
        }
        const bounds = boundsById.get(shape.id);
        return bounds ? Math.abs(alignCoordinateForShape(shape, bounds, axis, target) - targetValue) > ALIGN_EPSILON : false;
      });
      const label = alignmentLabel(axis, target);
      return {
        axis,
        target,
        aligned,
        disabled: !wouldMove,
        title: aligned ? `Already aligned ${label}` : `Align ${label}`,
      };
    }),
  );
}

export function alignedShapesForSelection(
  shapes: WorkplaneShape[],
  selectedIds: string[],
  selectedShapes: WorkplaneShape[],
  anchorId: string | null,
  axis: AlignAxis,
  target: AlignTarget,
) {
  const selected = new Set(selectedIds);
  const boundsById = new Map(selectedShapes.map((shape) => [shape.id, alignmentBounds(shape)]));
  const targetValue = referenceAlignCoordinate(selectedShapes, boundsById, anchorId, axis, target);
  let moved = 0;

  const nextShapes = shapes.map((shape) => {
    if (!selected.has(shape.id) || shape.locked || shape.id === anchorId) {
      return shape;
    }
    const bounds = boundsById.get(shape.id);
    if (!bounds) {
      return shape;
    }
    const delta = targetValue - alignCoordinateForShape(shape, bounds, axis, target);
    if (Math.abs(delta) <= ALIGN_EPSILON) {
      return shape;
    }
    moved += 1;
    if (axis === "x") {
      return { ...shape, x: cleanNearZero(Number((shape.x + delta).toFixed(4)), ALIGN_EPSILON) };
    }
    if (axis === "z") {
      return { ...shape, z: cleanNearZero(Number((shape.z + delta).toFixed(4)), ALIGN_EPSILON) };
    }
    return { ...shape, elevation: cleanNearZero(Number(((shape.elevation ?? 0) + delta).toFixed(4)), ALIGN_EPSILON) };
  });

  return { nextShapes, moved };
}

export function effectiveAlignmentAnchorId(selection: WorkplaneShape[], requestedAnchorId: string | null) {
  return selection.find((shape) => shape.locked)?.id
    ?? (requestedAnchorId && selection.some((shape) => shape.id === requestedAnchorId) ? requestedAnchorId : null);
}

export function mirrorFlagPatch(shape: WorkplaneShape, axis: AlignAxis) {
  if (axis === "x") {
    return { mirrorX: !shape.mirrorX };
  }
  if (axis === "z") {
    return { mirrorZ: !shape.mirrorZ };
  }
  return { mirrorY: !shape.mirrorY };
}

export function reflectionMatrixForAxis(axis: AlignAxis) {
  return new THREE.Matrix4().makeScale(axis === "x" ? -1 : 1, axis === "y" ? -1 : 1, axis === "z" ? -1 : 1);
}

export function mirroredShapePatch(shape: WorkplaneShape, axis: AlignAxis, pivot: number): Partial<WorkplaneShape> {
  const centerY = (shape.elevation ?? 0) + shape.height / 2;
  const nextCenter = axis === "x" ? 2 * pivot - shape.x : axis === "z" ? 2 * pivot - shape.z : 2 * pivot - centerY;
  const worldReflection = reflectionMatrixForAxis(axis);
  const localReflection = reflectionMatrixForAxis(axis);
  const currentRotation = new THREE.Matrix4().makeRotationFromQuaternion(quaternionForShape(shape));
  const nextRotationMatrix = worldReflection.multiply(currentRotation).multiply(localReflection);
  const nextQuaternion = new THREE.Quaternion().setFromRotationMatrix(nextRotationMatrix);
  const rotationPatch = rotationFromQuaternion(nextQuaternion);
  const positionPatch =
    axis === "x"
      ? { x: cleanNearZero(Number(nextCenter.toFixed(4)), ALIGN_EPSILON) }
      : axis === "z"
        ? { z: cleanNearZero(Number(nextCenter.toFixed(4)), ALIGN_EPSILON) }
        : { elevation: cleanNearZero(Number((nextCenter - shape.height / 2).toFixed(4)), ALIGN_EPSILON) };

  return {
    ...shape,
    ...positionPatch,
    ...rotationPatch,
    ...mirrorFlagPatch(shape, axis),
  };
}

export function geometryFromMeshData(mesh: MeshData) {
  const positions: number[] = [];
  mesh.faces.forEach(([ai, bi, ci]) => {
    [mesh.vertices[ai], mesh.vertices[bi], mesh.vertices[ci]].forEach(([x, y, z]) => {
      positions.push(x, y, z);
    });
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function positionsFromGeometryDrawRange(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute("position");
  if (!position) {
    return [];
  }

  const positions: number[] = [];
  const drawStart = Math.max(0, Math.floor(geometry.drawRange.start || 0));
  if (geometry.index) {
    const index = geometry.index;
    const drawCount = Number.isFinite(geometry.drawRange.count) ? Math.max(0, Math.floor(geometry.drawRange.count)) : index.count - drawStart;
    const end = Math.min(index.count, drawStart + drawCount);
    for (let i = drawStart; i + 2 < end; i += 3) {
      for (let offset = 0; offset < 3; offset += 1) {
        const vertexIndex = index.getX(i + offset);
        positions.push(position.getX(vertexIndex), position.getY(vertexIndex), position.getZ(vertexIndex));
      }
    }
    return positions;
  }

  const drawCount = Number.isFinite(geometry.drawRange.count) ? Math.max(0, Math.floor(geometry.drawRange.count)) : position.count - drawStart;
  const end = Math.min(position.count, drawStart + drawCount);
  for (let i = drawStart; i + 2 < end; i += 3) {
    positions.push(
      position.getX(i),
      position.getY(i),
      position.getZ(i),
      position.getX(i + 1),
      position.getY(i + 1),
      position.getZ(i + 1),
      position.getX(i + 2),
      position.getY(i + 2),
      position.getZ(i + 2),
    );
  }
  return positions;
}

export function boundsForPositions(positions: number[]): Cuboid | null {
  if (positions.length < 9) {
    return null;
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
    maxZ = Math.max(maxZ, z);
  }

  return [minX, minY, minZ, maxX, maxY, maxZ].every(Number.isFinite) ? { minX, maxX, minY, maxY, minZ, maxZ } : null;
}

export function quantizedPointKey([x, y, z]: Vec3, tolerance: number) {
  return [x, y, z].map((value) => Math.round(value / tolerance)).join(",");
}

export function triangleSignature(points: Vec3[], tolerance: number) {
  return points.map((point) => quantizedPointKey(point, tolerance)).sort().join("|");
}

export function addSignature(signatures: Map<string, number>, signature: string) {
  signatures.set(signature, (signatures.get(signature) ?? 0) + 1);
}

export function meshSignatureMap(mesh: MeshData, tolerance: number) {
  const signatures = new Map<string, number>();
  mesh.faces.forEach(([ai, bi, ci]) => {
    addSignature(signatures, triangleSignature([mesh.vertices[ai], mesh.vertices[bi], mesh.vertices[ci]], tolerance));
  });
  return signatures;
}

export function positionsSignatureMap(positions: number[], tolerance: number) {
  const signatures = new Map<string, number>();
  for (let i = 0; i + 8 < positions.length; i += 9) {
    addSignature(
      signatures,
      triangleSignature(
        [
          [positions[i], positions[i + 1], positions[i + 2]],
          [positions[i + 3], positions[i + 4], positions[i + 5]],
          [positions[i + 6], positions[i + 7], positions[i + 8]],
        ],
        tolerance,
      ),
    );
  }
  return signatures;
}

export function signatureMapsDiffer(a: Map<string, number>, b: Map<string, number>) {
  if (a.size !== b.size) {
    return true;
  }
  for (const [signature, count] of a) {
    if (b.get(signature) !== count) {
      return true;
    }
  }
  return false;
}

export function positionsDifferFromMeshData(positions: number[], mesh: MeshData, tolerance = 0.0005) {
  if (Math.floor(positions.length / 9) !== mesh.faces.length) {
    return true;
  }
  return signatureMapsDiffer(positionsSignatureMap(positions, tolerance), meshSignatureMap(mesh, tolerance));
}

export function geometryDiffersFromMeshData(geometry: THREE.BufferGeometry, mesh: MeshData, tolerance = 0.0005) {
  return positionsDifferFromMeshData(positionsFromGeometryDrawRange(geometry), mesh, tolerance);
}

export function sortedEdgeKey(a: Vec3, b: Vec3, tolerance: number) {
  const ak = quantizedPointKey(a, tolerance);
  const bk = quantizedPointKey(b, tolerance);
  return ak < bk ? `${ak}|${bk}` : `${bk}|${ak}`;
}

export function edgeMidpoint(a: Vec3, b: Vec3): Vec3 {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
}

export function addBoundaryEdge(edges: Map<string, { count: number; midpoint: Vec3 }>, a: Vec3, b: Vec3, tolerance: number) {
  const key = sortedEdgeKey(a, b, tolerance);
  const existing = edges.get(key);
  if (existing) {
    existing.count += 1;
  } else {
    edges.set(key, { count: 1, midpoint: edgeMidpoint(a, b) });
  }
}

export function positionsBoundaryEdges(positions: number[], tolerance = 0.0005) {
  const edges = new Map<string, { count: number; midpoint: Vec3 }>();
  for (let i = 0; i + 8 < positions.length; i += 9) {
    const a: Vec3 = [positions[i], positions[i + 1], positions[i + 2]];
    const b: Vec3 = [positions[i + 3], positions[i + 4], positions[i + 5]];
    const c: Vec3 = [positions[i + 6], positions[i + 7], positions[i + 8]];
    addBoundaryEdge(edges, a, b, tolerance);
    addBoundaryEdge(edges, b, c, tolerance);
    addBoundaryEdge(edges, c, a, tolerance);
  }
  return Array.from(edges.values()).filter((edge) => edge.count === 1);
}

export function meshDataPositions(mesh: MeshData) {
  const positions: number[] = [];
  mesh.faces.forEach(([ai, bi, ci]) => {
    [mesh.vertices[ai], mesh.vertices[bi], mesh.vertices[ci]].forEach(([x, y, z]) => {
      positions.push(x, y, z);
    });
  });
  return positions;
}

export function meshFaceComponents(mesh: MeshData, tolerance = SEPARATE_PARTS_VERTEX_TOLERANCE) {
  if (mesh.faces.length === 0) return [];
  const keysByFace = mesh.faces.map((face) => face.map((vertexIndex) => quantizedPointKey(mesh.vertices[vertexIndex], tolerance)));
  const facesByVertex = new Map<string, number[]>();
  keysByFace.forEach((keys, faceIndex) => {
    keys.forEach((key) => {
      const current = facesByVertex.get(key);
      if (current) {
        current.push(faceIndex);
      } else {
        facesByVertex.set(key, [faceIndex]);
      }
    });
  });

  const visited = new Uint8Array(mesh.faces.length);
  const components: number[][] = [];
  for (let faceIndex = 0; faceIndex < mesh.faces.length; faceIndex += 1) {
    if (visited[faceIndex]) continue;
    const component: number[] = [];
    const queue = [faceIndex];
    visited[faceIndex] = 1;
    while (queue.length > 0) {
      const current = queue.pop() as number;
      component.push(current);
      keysByFace[current].forEach((key) => {
        const neighbors = facesByVertex.get(key);
        if (!neighbors) return;
        facesByVertex.delete(key);
        neighbors.forEach((neighbor) => {
          if (visited[neighbor]) return;
          visited[neighbor] = 1;
          queue.push(neighbor);
        });
      });
    }
    components.push(component);
  }
  return components;
}

export function meshComponentShape(source: WorkplaneShape, mesh: MeshData, faceIndices: number[], partIndex: number, totalParts: number): WorkplaneShape | null {
  const worldPositions: number[] = [];
  faceIndices.forEach((faceIndex) => {
    const face = mesh.faces[faceIndex];
    if (!face) return;
    face.forEach((vertexIndex) => {
      const vertex = mesh.vertices[vertexIndex];
      if (vertex) worldPositions.push(vertex[0], vertex[1], vertex[2]);
    });
  });

  const bounds = boundsForPositions(worldPositions);
  if (!bounds) return null;
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerZ = (bounds.minZ + bounds.maxZ) / 2;
  const rawWidth = Math.max(MIN_SHAPE_DIMENSION, bounds.maxX - bounds.minX);
  const rawHeight = Math.max(MIN_SHAPE_DIMENSION, bounds.maxY - bounds.minY);
  const rawDepth = Math.max(MIN_SHAPE_DIMENSION, bounds.maxZ - bounds.minZ);
  const width = cleanModelDimension(rawWidth);
  const height = cleanModelDimension(rawHeight);
  const depth = cleanModelDimension(rawDepth);
  const positions = worldPositions.map((value, index) => {
    if (index % 3 === 0) return value - centerX;
    if (index % 3 === 1) return value - bounds.minY;
    return value - centerZ;
  });

  return canonicalizeShape({
    id: createLocalId(`${source.id}-part`),
    name: totalParts > 1 ? `${source.name} Part ${partIndex + 1}` : source.name,
    kind: "mesh",
    color: source.color,
    hole: source.hole || undefined,
    x: cleanNearZero(centerX, 0.0005),
    z: cleanNearZero(centerZ, 0.0005),
    elevation: cleanNearZero(bounds.minY, 0.0005),
    size: Math.max(width, depth),
    width,
    depth,
    height,
    rotation: 0,
    rotationX: 0,
    rotationZ: 0,
    importedMesh: {
      positions,
      baseWidth: rawWidth,
      baseDepth: rawDepth,
      baseHeight: rawHeight,
      triangleCount: Math.floor(positions.length / 9),
      sourceFormat: "json",
    },
    locked: false,
    hidden: source.hidden,
  });
}

export function separateMeshParts(shape: WorkplaneShape) {
  const mesh = meshForShape(shape);
  const components = meshFaceComponents(mesh).filter((component) => component.length > 0);
  if (components.length <= 1) return [];
  return components
    .map((component, index) => meshComponentShape(shape, mesh, component, index, components.length))
    .filter((part): part is WorkplaneShape => Boolean(part));
}

/**
 * How many separate pieces a mesh has: the same count as `meshFaceComponents(mesh).length`,
 * without a text key per corner. Selecting or nudging a million-triangle scan counted its pieces
 * (for the Separate button) with three million text keys, freezing Mintr for almost two seconds.
 */
export function meshFaceComponentCount(mesh: MeshData, tolerance = SEPARATE_PARTS_VERTEX_TOLERANCE) {
  const faceCount = mesh.faces.length;
  if (faceCount === 0) return 0;
  const vertexCount = mesh.vertices.length;
  // `+ 0` makes -0 and 0 one spot, as the text key did; NaN matches NaN below for the same reason.
  const qx = new Float64Array(vertexCount);
  const qy = new Float64Array(vertexCount);
  const qz = new Float64Array(vertexCount);
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const [x, y, z] = mesh.vertices[vertex];
    qx[vertex] = Math.round(x / tolerance) + 0;
    qy[vertex] = Math.round(y / tolerance) + 0;
    qz[vertex] = Math.round(z / tolerance) + 0;
  }
  const same = (a: number, b: number) => a === b || (a !== a && b !== b);
  let size = 1;
  while (size < vertexCount * 2) size <<= 1;
  const mask = size - 1;
  const slotVertex = new Int32Array(size).fill(-1);
  const spot = new Int32Array(vertexCount);
  let spots = 0;
  const slotSpot = new Int32Array(size);
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const x = qx[vertex];
    const y = qy[vertex];
    const z = qz[vertex];
    let hash = Math.imul((x | 0) ^ ((x / 4294967296) | 0), 73856093);
    hash ^= Math.imul((y | 0) ^ ((y / 4294967296) | 0), 19349663);
    hash ^= Math.imul((z | 0) ^ ((z / 4294967296) | 0), 83492791);
    let slot = (hash ^ (hash >>> 15)) & mask;
    for (;;) {
      const held = slotVertex[slot];
      if (held < 0) {
        slotVertex[slot] = vertex;
        slotSpot[slot] = spots;
        spot[vertex] = spots;
        spots += 1;
        break;
      }
      if (same(qx[held], x) && same(qy[held], y) && same(qz[held], z)) {
        spot[vertex] = slotSpot[slot];
        break;
      }
      slot = (slot + 1) & mask;
    }
  }
  // Faces touching one spot are one piece: join each face's corners, then count what is left.
  const parent = new Int32Array(spots);
  for (let index = 0; index < spots; index += 1) parent[index] = index;
  const root = (start: number) => {
    let node = start;
    while (parent[node] !== node) {
      parent[node] = parent[parent[node]];
      node = parent[node];
    }
    return node;
  };
  const used = new Uint8Array(spots);
  for (let face = 0; face < faceCount; face += 1) {
    const [a, b, c] = mesh.faces[face];
    const ra = root(spot[a]);
    const rb = root(spot[b]);
    const rc = root(spot[c]);
    parent[rb] = ra;
    parent[root(rc)] = ra;
    used[spot[a]] = 1;
  }
  let pieces = 0;
  const counted = new Uint8Array(spots);
  for (let index = 0; index < spots; index += 1) {
    if (!used[index]) continue;
    const top = root(index);
    if (!counted[top]) {
      counted[top] = 1;
      pieces += 1;
    }
  }
  return pieces;
}

/**
 * Piece counts of imported meshes, per mesh and pose: moving a part does not change its pieces.
 * Keyed by the corner list itself, since undo hands back a new mesh object around the same corners.
 */
const importedPartCountCache = new WeakMap<object, { indices: unknown; poses: Map<string, number> }>();

export function separablePartCount(shape: WorkplaneShape) {
  if (shape.locked || shape.hole) return 0;
  if (shape.kind === "thread") return canSeparateThreadScrew(shape) ? 2 : 0;
  if (shape.groupedShapes?.length && !shape.importedMesh) return shape.groupedShapes.length;
  const imported = shapeUsesImportedMesh(shape) ? shape.importedMesh : null;
  const poseKey = imported ? importedMeshPoseKey(shape) : "";
  let entry = imported ? importedPartCountCache.get(imported.positions) : undefined;
  if (imported && entry?.indices !== imported.indices) entry = undefined;
  const cached = entry?.poses.get(poseKey);
  if (cached !== undefined) return cached;
  const count = meshFaceComponentCount(meshForShape(shape));
  if (imported) {
    if (!entry) {
      entry = { indices: imported.indices, poses: new Map() };
      importedPartCountCache.set(imported.positions, entry);
    }
    if (entry.poses.size >= 16) entry.poses.clear();
    entry.poses.set(poseKey, count);
  }
  return count;
}

export function separateShapeParts(shape: WorkplaneShape) {
  if (shape.locked || shape.hole) return [];
  if (canSeparateThreadScrew(shape)) {
    return separateThreadScrewParts(shape);
  }
  if (shape.groupedShapes?.length && !shape.importedMesh) {
    const restored = restoreGroupedChildren(shape);
    return restored.length > 1 ? restored : [];
  }
  return separateMeshParts(shape);
}

export function cutBoundaryEdgeCount(positions: number[], cutters: WorkplaneShape[]) {
  if (cutters.length === 0) {
    return 0;
  }
  return positionsBoundaryEdges(positions).filter((edge) => cutters.some((cutter) => pointInsideHoleShape(edge.midpoint, cutter))).length;
}

export function introducesOpenCutBoundary(resultPositions: number[], sourceMesh: MeshData, cutters: WorkplaneShape[]) {
  const resultCutBoundaries = cutBoundaryEdgeCount(resultPositions, cutters);
  if (resultCutBoundaries === 0) {
    return false;
  }

  const sourceCutBoundaries = cutBoundaryEdgeCount(meshDataPositions(sourceMesh), cutters);
  return resultCutBoundaries > sourceCutBoundaries + Math.max(4, Math.floor(sourceCutBoundaries * 0.25));
}

export function cuboidFromBox3(box: THREE.Box3): Cuboid {
  return {
    minX: box.min.x,
    maxX: box.max.x,
    minY: box.min.y,
    maxY: box.max.y,
    minZ: box.min.z,
    maxZ: box.max.z,
  };
}

export function paddedCutterShape(shape: WorkplaneShape): WorkplaneShape {
  // Exact user dimensions (matches STEP export). Face-hosted sketch holes overshoot
  // along the cut normal at bake time via faceHoleOvershootMm — never grow XY.
  return shape;
}

/** Faces closer than this are the same skin. A mesh boolean then leaves a sliver. */
const FLUSH_CUT_FACE_MM = 0.05;
/**
 * How far a hole's sides grow when they sit on a part's outer side, as when a cylinder hole the
 * same size as a round part trims its top. Coincident side walls leave the kernel thin shards to
 * argue over; a few hundredths of a millimetre, far below a printer's reach, settles them.
 */
const FLUSH_CUT_SIDE_GROW_MM = 0.02;

const AXIAL_CUTTER_KINDS = new Set<WorkplaneShape["kind"]>([
  "box",
  "cylinder",
  "cone",
  "pyramid",
  "wedge",
  "polygon",
  "tube",
  "ring",
  "mesh",
  "sketch",
  "thread",
  "gear",
]);

function extentAlong(shape: WorkplaneShape, axis: THREE.Vector3) {
  const quaternion = shapeRotationQuaternion(shape);
  const hx = shapeWidth(shape) / 2;
  const hy = shape.height / 2;
  const hz = shapeDepth(shape) / 2;
  const center = new THREE.Vector3(shape.x, (shape.elevation ?? 0) + hy, shape.z);
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  const corner = new THREE.Vector3();
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        corner.set(sx * hx, sy * hy, sz * hz).applyQuaternion(quaternion).add(center);
        const dot = corner.dot(axis);
        if (dot < min) min = dot;
        if (dot > max) max = dot;
      }
    }
  }
  return { min, max };
}

function rangesOverlap(a: { min: number; max: number }, b: { min: number; max: number }) {
  return Math.min(a.max, b.max) - Math.max(a.min, b.min) > 0.01;
}

/** Holes whose slope would change if they were made longer. Their exact ends cut correctly as they are. */
function holeTapers(hole: WorkplaneShape) {
  if (hole.reshape || hole.kind === "pyramid" || hole.kind === "wedge") return true;
  return hole.kind === "cone" && Math.abs(coneUnitTopScale(hole) - coneUnitBaseScale(hole)) > 1e-6;
}

type Extent = { min: number; max: number };

/**
 * How far one end of a hole has to grow to clear a skin it sits on, or 0. It never grows into another
 * part: past a gap it stops halfway across, and where another part carries on there it stays exact.
 * `others` are the extents along the same direction of the parts the hole lines up with.
 */
function flushGrowth(hole: Extent, others: Extent[], atMax: boolean, wanted: (solid: Extent, past: number) => number) {
  const end = atMax ? hole.max : -hole.min;
  let grow = 0;
  let room = Number.POSITIVE_INFINITY;
  for (const solid of others) {
    const far = atMax ? solid.max : -solid.min;
    const near = atMax ? solid.min : -solid.max;
    const past = end - far;
    // Only a hole that comes from inside the part ends on this skin; one that starts here does not.
    if (past >= -FLUSH_CUT_FACE_MM && past <= 0.001 && (atMax ? hole.min < solid.max : hole.max > solid.min)) {
      if (end - near > FLUSH_CUT_FACE_MM) grow = Math.max(grow, wanted(solid, past));
      continue;
    }
    if (past < 0) room = Math.min(room, Math.max(0, near - end) / 2);
  }
  return Math.min(grow, room);
}

/**
 * A hole whose end face lands on the solid's skin does not always punch through a mesh boolean.
 * Grow that end along the cut axis only — the hole's width and depth stay exact.
 * Stored dimensions are unchanged; this copy is for the boolean only. Preparing a prepared hole
 * again changes nothing.
 */
export function punchThroughCutter(hole: WorkplaneShape, solids: WorkplaneShape[]): WorkplaneShape {
  if (!hole.hole || solids.length === 0 || !AXIAL_CUTTER_KINDS.has(hole.kind)) {
    return hole;
  }
  const quaternion = shapeRotationQuaternion(hole);
  const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(quaternion);
  if (axis.lengthSq() < 1e-8) {
    return hole;
  }
  // The hole's own sides, so each one that is flush can be moved by itself.
  const across = new THREE.Vector3(1, 0, 0).applyQuaternion(quaternion);
  const along = new THREE.Vector3(0, 0, 1).applyQuaternion(quaternion);
  const holeAxis = extentAlong(hole, axis);
  const holeU = extentAlong(hole, across);
  const holeV = extentAlong(hole, along);
  const parts = solids
    .filter((solid) => !solid.hole && !solid.hidden)
    .map((solid) => ({ y: extentAlong(solid, axis), u: extentAlong(solid, across), v: extentAlong(solid, along) }));
  const over = parts.filter((part) => rangesOverlap(holeU, part.u) && rangesOverlap(holeV, part.v)).map((part) => part.y);
  const overshoot = (solid: Extent) => faceHoleOvershootMm(Math.max(hole.height, solid.max - solid.min));
  const tapers = holeTapers(hole);
  const growMin = tapers ? 0 : flushGrowth(holeAxis, over, false, overshoot);
  const growMax = tapers ? 0 : flushGrowth(holeAxis, over, true, overshoot);

  const besideU = parts.filter((part) => rangesOverlap(holeAxis, part.y) && rangesOverlap(holeV, part.v)).map((part) => part.u);
  const besideV = parts.filter((part) => rangesOverlap(holeAxis, part.y) && rangesOverlap(holeU, part.u)).map((part) => part.v);
  const sideGrow = (_solid: Extent, past: number) => FLUSH_CUT_SIDE_GROW_MM - past;
  // A thread keeps its exact pitch diameter.
  const fixedSides = hole.kind === "thread";
  let sides = fixedSides ? [0, 0, 0, 0] : [
    flushGrowth(holeU, besideU, false, sideGrow), flushGrowth(holeU, besideU, true, sideGrow),
    flushGrowth(holeV, besideV, false, sideGrow), flushGrowth(holeV, besideV, true, sideGrow),
  ];
  // A round hole stays round.
  if (["cylinder", "cone", "tube", "ring", "gear"].includes(hole.kind)) sides = sides.map(() => Math.max(...sides));
  const [minU, maxU, minV, maxV] = sides;
  if (growMin + growMax + minU + maxU + minV + maxV < 1e-9) return hole;

  const width = shapeWidth(hole) + minU + maxU;
  const depth = shapeDepth(hole) + minV + maxV;
  const height = hole.height + growMin + growMax;
  const center = new THREE.Vector3(hole.x, (hole.elevation ?? 0) + hole.height / 2, hole.z)
    .addScaledVector(axis, (growMax - growMin) / 2)
    .addScaledVector(across, (maxU - minU) / 2)
    .addScaledVector(along, (maxV - minV) / 2);
  const grown: WorkplaneShape = {
    ...hole,
    ...(minU + maxU + minV + maxV > 0 ? { width, depth, size: Math.max(width, depth) } : {}),
    x: center.x,
    z: center.z,
    elevation: center.y - height / 2,
    height,
  };
  if (growMin + growMax > 0 && hole.kind === "thread" && hole.threadSpec) {
    // A longer thread is built, not a stretched one, so the pitch stays true.
    const length = (hole.threadSpec.length ?? hole.height) + growMin + growMax;
    return solidThreadShape({ ...grown, threadSpec: { ...hole.threadSpec, length } });
  }
  return grown;
}

export function booleanCutters(holes: WorkplaneShape[], solids: WorkplaneShape[]) {
  return holes.map((hole) => punchThroughCutter(hole, solids));
}

/** Group subtract must overshoot flush skins. Native OCCT otherwise leaves a pocket. */
export function prepareBooleanOperands(
  selection: WorkplaneShape[],
  op: "subtract" | "union" | "intersect",
): WorkplaneShape[] {
  const expanded = expandBooleanHoleCutters(selection);
  if (op !== "subtract") return expanded;
  const solids = expanded.filter((shape) => !shape.hole && !shape.hidden);
  if (solids.length === 0) return expanded;
  return expanded.map((shape) => (shape.hole ? punchThroughCutter(shape, solids) : shape));
}

export function brushFromShape(shape: WorkplaneShape, cutter = false) {
  const brush = new Brush(geometryFromMeshData(meshForShape(cutter ? paddedCutterShape(shape) : shape)));
  brush.updateMatrixWorld(true);
  return brush;
}

export function disposeBrush(brush: Brush | null | undefined) {
  try {
    brush?.geometry?.dispose();
  } catch {
    // Geometry may already be disposed by the evaluator.
  }
}

/** Evaluate CSG and dispose both input brushes (three-bvh-csg returns a new brush). */
export function evaluateBrushDisposing(evaluator: Evaluator, a: Brush, b: Brush, operation: CSGOperation) {
  try {
    return evaluator.evaluate(a, b, operation);
  } finally {
    disposeBrush(a);
    disposeBrush(b);
  }
}

export function positiveCuboid(cuboid: Cuboid) {
  return cuboid.maxX - cuboid.minX > 0.01 && cuboid.maxY - cuboid.minY > 0.01 && cuboid.maxZ - cuboid.minZ > 0.01;
}

export function subtractCuboid(source: Cuboid, cutter: Cuboid): Cuboid[] {
  const overlap = {
    minX: Math.max(source.minX, cutter.minX),
    maxX: Math.min(source.maxX, cutter.maxX),
    minY: Math.max(source.minY, cutter.minY),
    maxY: Math.min(source.maxY, cutter.maxY),
    minZ: Math.max(source.minZ, cutter.minZ),
    maxZ: Math.min(source.maxZ, cutter.maxZ),
  };

  if (!positiveCuboid(overlap)) {
    return [source];
  }

  return [
    { ...source, maxX: overlap.minX },
    { ...source, minX: overlap.maxX },
    { minX: overlap.minX, maxX: overlap.maxX, minY: source.minY, maxY: source.maxY, minZ: source.minZ, maxZ: overlap.minZ },
    { minX: overlap.minX, maxX: overlap.maxX, minY: source.minY, maxY: source.maxY, minZ: overlap.maxZ, maxZ: source.maxZ },
    { minX: overlap.minX, maxX: overlap.maxX, minY: source.minY, maxY: overlap.minY, minZ: overlap.minZ, maxZ: overlap.maxZ },
    { minX: overlap.minX, maxX: overlap.maxX, minY: overlap.maxY, maxY: source.maxY, minZ: overlap.minZ, maxZ: overlap.maxZ },
  ].filter(positiveCuboid);
}

export function cuboidsOverlap(a: Cuboid, b: Cuboid) {
  return (
    Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) > 0.01 &&
    Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) > 0.01 &&
    Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ) > 0.01
  );
}

export function hasSolidHoleOverlap(solids: WorkplaneShape[], holes: WorkplaneShape[]) {
  const solidBounds = solids.map(meshAabb);
  const holeBounds = holes.map((hole) => meshAabb(paddedCutterShape(hole)));
  return solidBounds.some((solid) => holeBounds.some((hole) => cuboidsOverlap(solid, hole)));
}

/** Host extent along a unit-ish face normal (AABB slab) — used for through-cut defaults. */
export function shapeThicknessAlongNormal(
  shape: WorkplaneShape,
  normal: { x: number; y: number; z: number },
) {
  const bounds = meshAabb(shape);
  const length = Math.hypot(normal.x, normal.y, normal.z) || 1;
  const nx = normal.x / length;
  const ny = normal.y / length;
  const nz = normal.z / length;
  // True slab thickness: project all AABB corners onto the normal.
  let minDot = Number.POSITIVE_INFINITY;
  let maxDot = Number.NEGATIVE_INFINITY;
  const xs = [bounds.minX, bounds.maxX];
  const ys = [bounds.minY, bounds.maxY];
  const zs = [bounds.minZ, bounds.maxZ];
  for (const x of xs) {
    for (const y of ys) {
      for (const z of zs) {
        const d = x * nx + y * ny + z * nz;
        minDot = Math.min(minDot, d);
        maxDot = Math.max(maxDot, d);
      }
    }
  }
  return Math.max(0.5, Number((maxDot - minDot).toFixed(2)));
}

/**
 * Distance from a face origin into the solid along -normal (outward normal).
 * Prefer this over full AABB thickness when the sketch plane sits on one skin —
 * avoids half-depth cuts when origin is near mid-slab after a bad recenter.
 */
export function shapeThicknessInwardFromFace(
  shape: WorkplaneShape,
  origin: { x: number; y: number; z: number },
  outwardNormal: { x: number; y: number; z: number },
) {
  const bounds = meshAabb(shape);
  const length = Math.hypot(outwardNormal.x, outwardNormal.y, outwardNormal.z) || 1;
  const nx = outwardNormal.x / length;
  const ny = outwardNormal.y / length;
  const nz = outwardNormal.z / length;
  let minDot = Number.POSITIVE_INFINITY;
  let maxDot = Number.NEGATIVE_INFINITY;
  const xs = [bounds.minX, bounds.maxX];
  const ys = [bounds.minY, bounds.maxY];
  const zs = [bounds.minZ, bounds.maxZ];
  for (const x of xs) {
    for (const y of ys) {
      for (const z of zs) {
        const d = x * nx + y * ny + z * nz;
        minDot = Math.min(minDot, d);
        maxDot = Math.max(maxDot, d);
      }
    }
  }
  const originDot = origin.x * nx + origin.y * ny + origin.z * nz;
  const slab = maxDot - minDot;
  // Outward face ≈ maxDot; inward distance from the sketch origin to the back skin.
  const inward = originDot - minDot;
  const outward = maxDot - originDot;
  // If the origin sits on the outer skin, inward ≈ full slab. If it's slightly
  // inside, still use the remaining solid behind the face.
  const thickness = Math.max(inward, outward) > slab * 0.1
    ? Math.max(inward, 0)
    : slab;
  return Math.max(0.5, Number(Math.min(slab, thickness || slab).toFixed(2)));
}

export function overlapVolume(a: Cuboid, b: Cuboid) {
  const dx = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const dy = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  const dz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  if (dx <= 0 || dy <= 0 || dz <= 0) return 0;
  return dx * dy * dz;
}

/** Pick the best overlapping non-hole solid for a sketch cutter when hostShapeId is missing/stale. */
export function findOverlappingHostForHole(
  hole: WorkplaneShape,
  shapes: WorkplaneShape[],
  preferredId?: string | null,
): WorkplaneShape | null {
  const candidates = shapes.filter(
    (shape) => shape.id !== hole.id && !shape.hole && !shape.locked && !shape.hidden,
  );
  // Face-host links target body ids — prefer them even when AABB overlap is thin.
  if (preferredId) {
    const preferred = candidates.find((shape) => shape.id === preferredId);
    if (preferred) return preferred;
  }
  const holeBounds = meshAabb(paddedCutterShape(hole));
  let best: WorkplaneShape | null = null;
  let bestVolume = 0;
  for (const solid of candidates) {
    const volume = overlapVolume(meshAabb(solid), holeBounds);
    if (volume > bestVolume) {
      best = solid;
      bestVolume = volume;
    }
  }
  return bestVolume > 0.01 ? best : null;
}

/** Keep sketch→host links valid after Group mints new child ids / a new group id. */
export function rewriteSketchHostIds(shape: WorkplaneShape, fromHostId: string, toHostId: string): WorkplaneShape {
  const rewritePlane = (plane?: SketchPlane | null) => {
    if (!plane?.hostShapeId || plane.hostShapeId !== fromHostId) return plane ?? undefined;
    return { ...plane, hostShapeId: toHostId };
  };
  const next: WorkplaneShape = {
    ...shape,
    sketchPlane: rewritePlane(shape.sketchPlane),
    sketchProfile: shape.sketchProfile
      ? {
          ...shape.sketchProfile,
          sketchPlane: rewritePlane(shape.sketchProfile.sketchPlane),
        }
      : shape.sketchProfile,
    sketchDoc: shape.sketchDoc
      ? {
          ...shape.sketchDoc,
          plane: rewritePlane(shape.sketchDoc.plane) ?? shape.sketchDoc.plane,
        }
      : shape.sketchDoc,
    groupedShapes: shape.groupedShapes?.map((child) => rewriteSketchHostIds(child, fromHostId, toHostId)),
  };
  return next;
}

export function pointInsideCuboid(point: Vec3, cuboid: Cuboid, inset = -POINT_TOLERANCE) {
  const minX = cuboid.minX + inset;
  const maxX = cuboid.maxX - inset;
  const minY = cuboid.minY + inset;
  const maxY = cuboid.maxY - inset;
  const minZ = cuboid.minZ + inset;
  const maxZ = cuboid.maxZ - inset;
  return (
    minX <= maxX &&
    minY <= maxY &&
    minZ <= maxZ &&
    point[0] >= minX &&
    point[0] <= maxX &&
    point[1] >= minY &&
    point[1] <= maxY &&
    point[2] >= minZ &&
    point[2] <= maxZ
  );
}

export function pointInsideHoleShape(point: Vec3, shape: WorkplaneShape, strictInterior = false) {
  if (shape.importedMesh || shape.groupedShapes?.length) {
    return pointInsideCuboid(point, meshAabb(shape), strictInterior ? CUTTER_RESIDUAL_INSET : -POINT_TOLERANCE);
  }

  const centerY = shape.height / 2;
  const inverse = new THREE.Matrix4()
    .makeRotationFromEuler(
      new THREE.Euler(
        THREE.MathUtils.degToRad(shape.rotationX ?? 0),
        THREE.MathUtils.degToRad(shape.rotation),
        THREE.MathUtils.degToRad(shape.rotationZ ?? 0),
        "XYZ",
      ),
    )
    .invert();
  const local = new THREE.Vector3(point[0] - shape.x, point[1] - (shape.elevation ?? 0) - centerY, point[2] - shape.z).applyMatrix4(inverse);
  const localY = local.y + centerY;
  const halfWidth = shapeWidth(shape) / 2;
  const halfDepth = shapeDepth(shape) / 2;
  if (strictInterior) {
    const yInset = Math.min(CUTTER_RESIDUAL_INSET, shape.height * 0.25);
    const xInset = Math.min(CUTTER_RESIDUAL_INSET, halfWidth * 0.25);
    const zInset = Math.min(CUTTER_RESIDUAL_INSET, halfDepth * 0.25);
    const innerHalfWidth = halfWidth - xInset;
    const innerHalfDepth = halfDepth - zInset;
    if (innerHalfWidth <= 0 || innerHalfDepth <= 0 || localY <= yInset || localY >= shape.height - yInset) {
      return false;
    }

    if (shape.kind === "cylinder" || shape.kind === "sphere" || shape.kind === "halfSphere" || shape.kind === "cone" || shape.kind === "torus" || shape.kind === "tube" || shape.kind === "ring") {
      const nx = local.x / Math.max(POINT_TOLERANCE, innerHalfWidth);
      const nz = local.z / Math.max(POINT_TOLERANCE, innerHalfDepth);
      return nx * nx + nz * nz < 1;
    }

    return Math.abs(local.x) < innerHalfWidth && Math.abs(local.z) < innerHalfDepth;
  }

  const insideHeight = localY >= -POINT_TOLERANCE && localY <= shape.height + POINT_TOLERANCE;
  if (!insideHeight) {
    return false;
  }

  if (shape.kind === "cylinder" || shape.kind === "sphere" || shape.kind === "halfSphere" || shape.kind === "cone" || shape.kind === "torus" || shape.kind === "tube" || shape.kind === "ring") {
    const nx = local.x / Math.max(POINT_TOLERANCE, halfWidth);
    const nz = local.z / Math.max(POINT_TOLERANCE, halfDepth);
    return nx * nx + nz * nz <= 1.0001;
  }

  return Math.abs(local.x) <= halfWidth + POINT_TOLERANCE && Math.abs(local.z) <= halfDepth + POINT_TOLERANCE;
}

export function triangleCentroid([a, b, c]: Vec3[]): Vec3 {
  return [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
}

export function midpoint(a: Vec3, b: Vec3): Vec3 {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
}

export function triangleAabb([a, b, c]: Vec3[]): Cuboid {
  return {
    minX: Math.min(a[0], b[0], c[0]),
    maxX: Math.max(a[0], b[0], c[0]),
    minY: Math.min(a[1], b[1], c[1]),
    maxY: Math.max(a[1], b[1], c[1]),
    minZ: Math.min(a[2], b[2], c[2]),
    maxZ: Math.max(a[2], b[2], c[2]),
  };
}

export function polygonAabb(points: Vec3[]): Cuboid {
  return points.reduce<Cuboid>(
    (bounds, [x, y, z]) => ({
      minX: Math.min(bounds.minX, x),
      maxX: Math.max(bounds.maxX, x),
      minY: Math.min(bounds.minY, y),
      maxY: Math.max(bounds.maxY, y),
      minZ: Math.min(bounds.minZ, z),
      maxZ: Math.max(bounds.maxZ, z),
    }),
    {
      minX: Number.POSITIVE_INFINITY,
      maxX: Number.NEGATIVE_INFINITY,
      minY: Number.POSITIVE_INFINITY,
      maxY: Number.NEGATIVE_INFINITY,
      minZ: Number.POSITIVE_INFINITY,
      maxZ: Number.NEGATIVE_INFINITY,
    },
  );
}

export function cuboidsTouch(a: Cuboid, b: Cuboid, tolerance = 0.0001) {
  return (
    Math.min(a.maxX, b.maxX) + tolerance >= Math.max(a.minX, b.minX) &&
    Math.min(a.maxY, b.maxY) + tolerance >= Math.max(a.minY, b.minY) &&
    Math.min(a.maxZ, b.maxZ) + tolerance >= Math.max(a.minZ, b.minZ)
  );
}

export function triangleTouchesHoleShape(triangle: Vec3[], hole: WorkplaneShape, holeBounds: Cuboid) {
  const bounds = triangleAabb(triangle);
  if (!cuboidsTouch(bounds, holeBounds)) {
    return false;
  }

  const [a, b, c] = triangle;
  const samples = [a, b, c, triangleCentroid(triangle), midpoint(a, b), midpoint(b, c), midpoint(c, a)];
  if (samples.some((point) => pointInsideHoleShape(point, hole))) {
    return true;
  }

  // Imported STLs are often open triangle soups. A cutter can cross a small triangle
  // without catching any sampled point, so tiny overlapping triangles are clipped too.
  const triangleSpan = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, bounds.maxZ - bounds.minZ);
  const cutterSpan = Math.max(holeBounds.maxX - holeBounds.minX, holeBounds.maxY - holeBounds.minY, holeBounds.maxZ - holeBounds.minZ);
  return triangleSpan <= cutterSpan * 0.35;
}

export function cutterTouchedTriangleCount(mesh: MeshData, cutters: WorkplaneShape[]) {
  const cutterInfo = cutters.map((cutter) => ({ shape: cutter, bounds: meshAabb(cutter) }));
  return mesh.faces.reduce((total, [ai, bi, ci]) => {
    const triangle = [mesh.vertices[ai], mesh.vertices[bi], mesh.vertices[ci]];
    return total + (cutterInfo.some((cutter) => triangleTouchesHoleShape(triangle, cutter.shape, cutter.bounds)) ? 1 : 0);
  }, 0);
}

/** A basic shape with nothing done to it, so its size and kind alone say what it is. */
function isUntouchedPrimitive(shape: WorkplaneShape) {
  return !(shape.radius && shape.radius > 0)
    && !shape.reshape
    && !shape.cadBrep
    && !shape.groupedShapes?.length
    && !shape.edgeTreatments?.length
    && !shape.features?.length
    && !shape.surfaceTexture
    // A sketched rectangle is a box that still carries the mesh it was drawn as.
    && !(shape.importedMesh && !(shape.kind === "box" && shape.sketchProfile));
}

function isPlainBox(shape: WorkplaneShape) {
  return shape.kind === "box" && isUntouchedPrimitive(shape);
}

/** An untouched, straight box. Anything else has to be cut as the shape it really is. */
export function isAxisAlignedBoxCutter(shape: WorkplaneShape) {
  const rotation = Math.abs(normalizeDegrees(shape.rotation));
  const rotationX = Math.abs(normalizeDegrees(shape.rotationX ?? 0));
  const rotationZ = Math.abs(normalizeDegrees(shape.rotationZ ?? 0));
  const straightY = rotation < 0.001 || Math.abs(rotation - 180) < 0.001 || Math.abs(rotation - 360) < 0.001;
  const straightX = rotationX < 0.001 || Math.abs(rotationX - 180) < 0.001 || Math.abs(rotationX - 360) < 0.001;
  const straightZ = rotationZ < 0.001 || Math.abs(rotationZ - 180) < 0.001 || Math.abs(rotationZ - 360) < 0.001;
  return isPlainBox(shape) && straightX && straightY && straightZ;
}

export type ClipPlane = { axis: 0 | 1 | 2; value: number; keepGreater: boolean };

export function clipDistance(point: Vec3, plane: ClipPlane) {
  return plane.keepGreater ? point[plane.axis] - plane.value : plane.value - point[plane.axis];
}

export function interpolateVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function clipPolygonByPlane(polygon: Vec3[], plane: ClipPlane, keepInside: boolean) {
  if (polygon.length < 3) {
    return [];
  }

  const clipped: Vec3[] = [];
  const isKept = (distance: number) => (keepInside ? distance >= -0.0001 : distance <= 0.0001);

  for (let i = 0; i < polygon.length; i += 1) {
    const current = polygon[i];
    const next = polygon[(i + 1) % polygon.length];
    const currentDistance = clipDistance(current, plane);
    const nextDistance = clipDistance(next, plane);
    const currentKept = isKept(currentDistance);
    const nextKept = isKept(nextDistance);

    if (currentKept) {
      clipped.push(current);
    }

    if (currentKept !== nextKept) {
      const denom = currentDistance - nextDistance;
      const t = Math.abs(denom) > 0.000001 ? currentDistance / denom : 0;
      clipped.push(interpolateVec3(current, next, t));
    }
  }

  return clipped;
}

export function subtractCuboidFromPolygon(polygon: Vec3[], cuboid: Cuboid) {
  const planes: ClipPlane[] = [
    { axis: 0, value: cuboid.minX, keepGreater: true },
    { axis: 0, value: cuboid.maxX, keepGreater: false },
    { axis: 1, value: cuboid.minY, keepGreater: true },
    { axis: 1, value: cuboid.maxY, keepGreater: false },
    { axis: 2, value: cuboid.minZ, keepGreater: true },
    { axis: 2, value: cuboid.maxZ, keepGreater: false },
  ];
  let pending = [polygon];
  const outsidePieces: Vec3[][] = [];

  for (const plane of planes) {
    const nextPending: Vec3[][] = [];
    pending.forEach((piece) => {
      const outside = clipPolygonByPlane(piece, plane, false);
      if (outside.length >= 3) {
        outsidePieces.push(outside);
      }

      const inside = clipPolygonByPlane(piece, plane, true);
      if (inside.length >= 3) {
        nextPending.push(inside);
      }
    });
    pending = nextPending;
    if (pending.length === 0) {
      break;
    }
  }

  return outsidePieces;
}

export function triangulatePolygonToPositions(polygon: Vec3[], positions: number[]) {
  if (polygon.length < 3) {
    return;
  }

  const first = polygon[0];
  for (let i = 1; i < polygon.length - 1; i += 1) {
    const b = polygon[i];
    const c = polygon[i + 1];
    positions.push(first[0], first[1], first[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  }
}

export function addQuadToPositions(positions: number[], a: Vec3, b: Vec3, c: Vec3, d: Vec3) {
  positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  positions.push(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]);
}

export type HoleWallSide = "minX" | "maxX" | "minZ" | "maxZ";
export type HoleWallSegment = { a: Vec3; b: Vec3; minCross: number; maxCross: number; avgY: number; key: string };

export function localCutWallBaseY(segments: HoleWallSegment[], minY: number, maxY: number) {
  const ys = segments
    .flatMap((segment) => [segment.a[1], segment.b[1], segment.avgY])
    .filter((value) => value >= minY - 0.001 && value <= maxY + 0.001)
    .sort((a, b) => a - b);
  if (ys.length < 2) {
    return minY;
  }

  let largestGap = 0;
  let gapIndex = -1;
  const minimumGap = Math.max(0.25, (maxY - minY) * 0.08);
  for (let i = 1; i < ys.length; i += 1) {
    const gap = ys[i] - ys[i - 1];
    if (gap > largestGap) {
      largestGap = gap;
      gapIndex = i;
    }
  }

  if (gapIndex > 0 && largestGap > minimumGap) {
    return ys[gapIndex - 1];
  }

  return ys[Math.max(0, Math.floor(ys.length * 0.12))];
}

export function clipSegmentToRect(a: Vec3, b: Vec3, crossAxis: 0 | 1 | 2, crossMin: number, crossMax: number, minY: number, maxY: number): [Vec3, Vec3] | null {
  let t0 = 0;
  let t1 = 1;
  const clipRange = (start: number, end: number, min: number, max: number) => {
    const delta = end - start;
    if (Math.abs(delta) < 0.000001) {
      return start >= min - 0.0001 && start <= max + 0.0001;
    }
    const ta = (min - start) / delta;
    const tb = (max - start) / delta;
    t0 = Math.max(t0, Math.min(ta, tb));
    t1 = Math.min(t1, Math.max(ta, tb));
    return t0 <= t1 + 0.0001;
  };

  if (!clipRange(a[crossAxis], b[crossAxis], crossMin, crossMax) || !clipRange(a[1], b[1], minY, maxY)) {
    return null;
  }

  const start = interpolateVec3(a, b, Math.max(0, Math.min(1, t0)));
  const end = interpolateVec3(a, b, Math.max(0, Math.min(1, t1)));
  return Math.hypot(start[0] - end[0], start[1] - end[1], start[2] - end[2]) > 0.01 ? [start, end] : null;
}

export function trianglePlaneSegment(triangle: Vec3[], axis: 0 | 1 | 2, plane: number): [Vec3, Vec3] | null {
  const points: Vec3[] = [];
  const addPoint = (point: Vec3) => {
    if (!points.some((existing) => Math.hypot(existing[0] - point[0], existing[1] - point[1], existing[2] - point[2]) < 0.0001)) {
      points.push(point);
    }
  };

  for (let i = 0; i < 3; i += 1) {
    const a = triangle[i];
    const b = triangle[(i + 1) % 3];
    const da = a[axis] - plane;
    const db = b[axis] - plane;

    if (Math.abs(da) <= 0.0001) {
      addPoint(a);
    }
    if (Math.abs(db) <= 0.0001) {
      addPoint(b);
    }
    if (da * db < -0.00000001) {
      addPoint(interpolateVec3(a, b, da / (da - db)));
    }
  }

  if (points.length < 2) {
    return null;
  }

  let best: [Vec3, Vec3] = [points[0], points[1]];
  let bestDistance = 0;
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      const distance = Math.hypot(points[i][0] - points[j][0], points[i][1] - points[j][1], points[i][2] - points[j][2]);
      if (distance > bestDistance) {
        bestDistance = distance;
        best = [points[i], points[j]];
      }
    }
  }

  return bestDistance > 0.01 ? best : null;
}

export function addLocalHoleWallSegments(positions: number[], sourceMesh: MeshData, hole: Cuboid, solidBounds: Cuboid, side: HoleWallSide) {
  const axis = side === "minX" || side === "maxX" ? 0 : 2;
  const crossAxis = axis === 0 ? 2 : 0;
  const plane =
    side === "minX"
      ? Math.max(hole.minX, solidBounds.minX)
      : side === "maxX"
        ? Math.min(hole.maxX, solidBounds.maxX)
        : side === "minZ"
          ? Math.max(hole.minZ, solidBounds.minZ)
          : Math.min(hole.maxZ, solidBounds.maxZ);
  const crossMin = axis === 0 ? Math.max(hole.minZ, solidBounds.minZ) : Math.max(hole.minX, solidBounds.minX);
  const crossMax = axis === 0 ? Math.min(hole.maxZ, solidBounds.maxZ) : Math.min(hole.maxX, solidBounds.maxX);
  const minY = Math.max(hole.minY, solidBounds.minY);
  const maxY = Math.min(hole.maxY, solidBounds.maxY);
  const crossLength = crossMax - crossMin;
  if (crossLength <= 0.01 || maxY - minY <= 0.01) {
    return;
  }

  const sideTolerance = Math.max(0.0001, Math.min(hole.maxX - hole.minX, hole.maxZ - hole.minZ) * 0.0001);
  const seen = new Set<string>();
  const segmentKey = (a: Vec3, b: Vec3) => {
    const toKey = (point: Vec3) => `${Math.round(point[0] * 1000)},${Math.round(point[1] * 1000)},${Math.round(point[2] * 1000)}`;
    const ak = toKey(a);
    const bk = toKey(b);
    return ak < bk ? `${ak}|${bk}` : `${bk}|${ak}`;
  };
  const segments: HoleWallSegment[] = [];

  sourceMesh.faces.forEach(([ai, bi, ci]) => {
    const triangle = [sourceMesh.vertices[ai], sourceMesh.vertices[bi], sourceMesh.vertices[ci]];
    const bounds = polygonAabb(triangle);
    const minSide = axis === 0 ? bounds.minX : bounds.minZ;
    const maxSide = axis === 0 ? bounds.maxX : bounds.maxZ;
    const minCross = crossAxis === 0 ? bounds.minX : bounds.minZ;
    const maxCross = crossAxis === 0 ? bounds.maxX : bounds.maxZ;
    if (maxSide < plane - sideTolerance || minSide > plane + sideTolerance || maxCross < crossMin || minCross > crossMax || bounds.maxY < hole.minY || bounds.minY > hole.maxY) {
      return;
    }

    const rawSegment = trianglePlaneSegment(triangle, axis, plane);
    if (!rawSegment) {
      return;
    }
    const clipped = clipSegmentToRect(rawSegment[0], rawSegment[1], crossAxis, crossMin, crossMax, minY, maxY);
    if (!clipped) {
      return;
    }
    const [a, b] = clipped;
    if (Math.max(a[1], b[1]) <= minY + 0.01) {
      return;
    }
    const key = segmentKey(a, b);
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    segments.push({
      a,
      b,
      minCross: Math.min(a[crossAxis], b[crossAxis]),
      maxCross: Math.max(a[crossAxis], b[crossAxis]),
      avgY: (a[1] + b[1]) / 2,
      key,
    });
  });

  const yTolerance = Math.max(0.03, (maxY - minY) * 0.01);
  const baseY = Math.max(minY, Math.min(maxY, localCutWallBaseY(segments, minY, maxY)));
  const minimumCrossSpan = Math.max(0.04, crossLength * 0.002);

  segments.forEach((segment) => {
    if (segment.maxCross - segment.minCross < minimumCrossSpan || Math.max(segment.a[1], segment.b[1]) - baseY <= yTolerance) {
      return;
    }
    const baseA: Vec3 = [segment.a[0], baseY, segment.a[2]];
    const baseB: Vec3 = [segment.b[0], baseY, segment.b[2]];
    addQuadToPositions(positions, segment.a, segment.b, baseB, baseA);
  });
}

export function addBoxHoleInteriorFaces(positions: number[], hole: Cuboid, sourceMesh: MeshData, solidBounds: Cuboid) {
  const x0 = Math.max(hole.minX, solidBounds.minX);
  const x1 = Math.min(hole.maxX, solidBounds.maxX);
  const z0 = Math.max(hole.minZ, solidBounds.minZ);
  const z1 = Math.min(hole.maxZ, solidBounds.maxZ);
  if (x1 - x0 <= 0.01 || z1 - z0 <= 0.01) {
    return;
  }

  addLocalHoleWallSegments(positions, sourceMesh, hole, solidBounds, "minX");
  addLocalHoleWallSegments(positions, sourceMesh, hole, solidBounds, "maxX");
  addLocalHoleWallSegments(positions, sourceMesh, hole, solidBounds, "minZ");
  addLocalHoleWallSegments(positions, sourceMesh, hole, solidBounds, "maxZ");
}

export function cuboidsToMesh(name: string, cuboids: Cuboid[], centerX: number, centerZ: number, baseY = 0): MeshData {
  const vertices: Vec3[] = [];
  const faces: [number, number, number][] = [];

  const uniqueSorted = (values: number[]) =>
    values
      .slice()
      .sort((a, b) => a - b)
      .filter((value, index, sorted) => index === 0 || Math.abs(value - sorted[index - 1]) > 0.0001);

  const xs = uniqueSorted(cuboids.flatMap((cuboid) => [cuboid.minX, cuboid.maxX]));
  const ys = uniqueSorted(cuboids.flatMap((cuboid) => [cuboid.minY, cuboid.maxY]));
  const zs = uniqueSorted(cuboids.flatMap((cuboid) => [cuboid.minZ, cuboid.maxZ]));
  const filled = new Set<string>();
  const cellKey = (x: number, y: number, z: number) => `${x}:${y}:${z}`;

  for (let xi = 0; xi < xs.length - 1; xi += 1) {
    for (let yi = 0; yi < ys.length - 1; yi += 1) {
      for (let zi = 0; zi < zs.length - 1; zi += 1) {
        const cx = (xs[xi] + xs[xi + 1]) / 2;
        const cy = (ys[yi] + ys[yi + 1]) / 2;
        const cz = (zs[zi] + zs[zi + 1]) / 2;
        const inside = cuboids.some(
          (cuboid) =>
            cx > cuboid.minX + 0.0001 &&
            cx < cuboid.maxX - 0.0001 &&
            cy > cuboid.minY + 0.0001 &&
            cy < cuboid.maxY - 0.0001 &&
            cz > cuboid.minZ + 0.0001 &&
            cz < cuboid.maxZ - 0.0001,
        );
        if (inside) {
          filled.add(cellKey(xi, yi, zi));
        }
      }
    }
  }

  const isFilled = (x: number, y: number, z: number) => filled.has(cellKey(x, y, z));
  const addQuad = (points: Vec3[]) => {
    const offset = vertices.length;
    vertices.push(...points);
    faces.push([offset, offset + 1, offset + 2], [offset, offset + 2, offset + 3]);
  };

  for (let xi = 0; xi < xs.length - 1; xi += 1) {
    for (let yi = 0; yi < ys.length - 1; yi += 1) {
      for (let zi = 0; zi < zs.length - 1; zi += 1) {
        if (!isFilled(xi, yi, zi)) {
          continue;
        }

        const x0 = xs[xi] - centerX;
        const x1 = xs[xi + 1] - centerX;
        const y0 = ys[yi] - baseY;
        const y1 = ys[yi + 1] - baseY;
        const z0 = zs[zi] - centerZ;
        const z1 = zs[zi + 1] - centerZ;

        if (!isFilled(xi - 1, yi, zi)) addQuad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]);
        if (!isFilled(xi + 1, yi, zi)) addQuad([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]);
        if (!isFilled(xi, yi - 1, zi)) addQuad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]);
        if (!isFilled(xi, yi + 1, zi)) addQuad([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]]);
        if (!isFilled(xi, yi, zi - 1)) addQuad([[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]]);
        if (!isFilled(xi, yi, zi + 1)) addQuad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]);
      }
    }
  }

  return { name, vertices, faces };
}

export function shapeIsSketchOperand(shape: WorkplaneShape) {
  return Boolean(shape.sketchFinish || shape.sketchProfile);
}

export function shapeIsSketchHoleMesh(shape: WorkplaneShape) {
  return Boolean(
    shape.hole
    && (
      shapeIsSketchOperand(shape)
      || (shape.kind === "mesh" && shape.importedMesh && (shape.sketchFinish || shape.sketchDoc || shape.sketchPlane))
    ),
  );
}

/** A headed screw's display mesh is not a closed solid. Clipping it here stalls the UI. */
function selectionHasHeadedScrew(selection: WorkplaneShape[]) {
  return selection.some((shape) => shape.kind === "thread" && shape.threadSpec?.role === "screw");
}

export function booleanMeshShape(selection: WorkplaneShape[]): WorkplaneShape | null {
  const solids = selection.filter((shape) => !shape.hole && !shape.locked);
  const holes = selection.filter((shape) => shape.hole);
  if (solids.length === 0 || holes.length === 0) {
    return null;
  }
  if (selectionHasHeadedScrew(selection)) {
    return null;
  }
  if (shouldSkipHeavySyncBvh(selection)) {
    return null;
  }

  return tessellateForBoolean(selection, () => {
    const sourceTriangleCount = solids.reduce((total, solid) => total + meshForShape(solid).faces.length, 0);
    const sourceMesh = mergedSolidMeshData(solids);
    // Solid SUBTRACTION only — never HOLLOW_SUBTRACTION (face-punch → fractured "crazy" meshes).
    const operations: CSGOperation[] = [SUBTRACTION];

    for (const operation of operations) {
      let result: Brush | null = null;
      try {
        const evaluator = new Evaluator();
        evaluator.useGroups = false;
        evaluator.attributes = ["position", "normal"];
        (evaluator as Evaluator & { useCDTClipping?: boolean }).useCDTClipping = true;
        result = brushFromShape(solids[0]);
        result.updateMatrixWorld(true);

        solids.slice(1).forEach((solid) => {
          result = evaluateBrushDisposing(evaluator, result!, brushFromShape(solid), ADDITION);
          result.updateMatrixWorld(true);
        });

        const cutters = booleanCutters(holes, solids);
        cutters.forEach((hole) => {
          result = evaluateBrushDisposing(evaluator, result!, brushFromShape(hole, true), operation);
          result.updateMatrixWorld(true);
        });

        const group = resultGeometryToMeshShape(selection, solids, result.geometry, "grouped-boolean");
        if (!group?.importedMesh) {
          continue;
        }
        // Prefer volume/bounds signals over triangle-count ±1 (tiny valid cuts are real).
        if (looksLikeUnchangedBooleanResult(group, sourceTriangleCount, true)) {
          continue;
        }
        const resultPositions = positionsFromGeometryDrawRange(result.geometry);
        if (introducesOpenCutBoundary(resultPositions, sourceMesh, cutters)) {
          continue;
        }
        if (!isUsableBooleanGroup(group, sourceTriangleCount, false)) {
          continue;
        }
        return group;
      } catch {
        // Try the next CSG operation.
      } finally {
        disposeBrush(result);
      }
    }

    return null;
  });
}

export function resultGeometryToMeshShape(
  selection: WorkplaneShape[],
  solids: WorkplaneShape[],
  geometry: THREE.BufferGeometry,
  idPrefix: string,
): WorkplaneShape | null {
  const resultPositions = cleanupBooleanPositions(positionsFromGeometryDrawRange(geometry));
  const groupBounds = boundsForPositions(resultPositions);
  if (!groupBounds) {
    return null;
  }

  const centerX = (groupBounds.minX + groupBounds.maxX) / 2;
  const centerZ = (groupBounds.minZ + groupBounds.maxZ) / 2;
  const minY = groupBounds.minY;
  const rawWidth = Math.max(MIN_SHAPE_DIMENSION, groupBounds.maxX - groupBounds.minX);
  const rawHeight = Math.max(MIN_SHAPE_DIMENSION, groupBounds.maxY - groupBounds.minY);
  const rawDepth = Math.max(MIN_SHAPE_DIMENSION, groupBounds.maxZ - groupBounds.minZ);
  const width = cleanModelDimension(rawWidth);
  const height = cleanModelDimension(rawHeight);
  const depth = cleanModelDimension(rawDepth);
  const positions: number[] = [];

  for (let i = 0; i < resultPositions.length; i += 3) {
    positions.push(resultPositions[i] - centerX, resultPositions[i + 1] - minY, resultPositions[i + 2] - centerZ);
  }

  const firstSolid = solids[0];
  const hasHole = selection.some((shape) => shape.hole);
  // Intersection operands include holes, so check it first or the body would rebuild and export as a cut.
  const csgOp: CsgOp = idPrefix.includes("intersect")
    ? "intersect"
    : hasHole
      ? "subtract"
      : "union";

  return withCsgMeta({
    id: createLocalId(idPrefix),
    name: "Group",
    kind: "mesh",
    color: firstSolid.color,
    x: centerX,
    z: centerZ,
    elevation: minY,
    size: Math.max(width, depth),
    width,
    depth,
    height,
    rotation: 0,
    importedMesh: {
      positions,
      baseWidth: rawWidth,
      baseDepth: rawDepth,
      baseHeight: rawHeight,
      triangleCount: Math.floor(positions.length / 9),
      sourceFormat: "json",
    },
    groupedBaseWidth: width,
    groupedBaseDepth: depth,
    groupedBaseHeight: height,
    groupedShapes: selection.map((shape) => cloneAsGroupChild(shape, centerX, centerZ, minY)),
    locked: false,
    hidden: false,
  }, csgOp, 1, false);
}

export function isUsableBooleanGroup(group: WorkplaneShape | null, sourceTriangleCount = 0, enforceMinimumTriangles = true) {
  if (!group?.importedMesh) {
    return false;
  }

  const positions = group.importedMesh.positions;
  const triangleCount = group.importedMesh.triangleCount;
  const dimensions = [group.width, group.height, group.depth, group.size, group.x, group.z, group.elevation ?? 0];
  if (positions.length < 9 || triangleCount < 1 || positions.some((value) => !Number.isFinite(value)) || dimensions.some((value) => !Number.isFinite(value))) {
    return false;
  }

  const minTriangles = enforceMinimumTriangles && sourceTriangleCount > 0 ? Math.max(2, Math.min(48, Math.floor(sourceTriangleCount * 0.004))) : 2;
  return triangleCount >= minTriangles && group.width > 0.01 && group.height > 0.01 && group.depth > 0.01;
}

export function looksLikeUnchangedBooleanResult(group: WorkplaneShape | null, sourceTriangleCount: number, requireChanged = true) {
  if (!group?.importedMesh) {
    return true;
  }

  if (!requireChanged) {
    return false;
  }

  // Only treat exact same triangle count as a no-op. A ±1 change is often a real micro-cut.
  return group.importedMesh.triangleCount === sourceTriangleCount;
}

export function shapeContainsImportedMesh(shape: WorkplaneShape): boolean {
  return Boolean(shape.importedMesh) || Boolean(shape.groupedShapes?.some(shapeContainsImportedMesh));
}

export function shapeIsImportedHole(shape: WorkplaneShape): boolean {
  return Boolean(shape.hole) && shapeContainsImportedMesh(shape);
}

export function coplanarRescueCutterShape(shape: WorkplaneShape): WorkplaneShape {
  if (!shapeIsImportedHole(shape) || hasNonZeroRotation(shape)) {
    return shape;
  }
  return {
    ...shape,
    rotation: shape.rotation + COPLANAR_BOOLEAN_RESCUE_DEGREES,
    rotationZ: (shape.rotationZ ?? 0) + COPLANAR_BOOLEAN_RESCUE_DEGREES,
  };
}


export function mergedSolidMeshData(solids: WorkplaneShape[]) {
  const mergedSolidMesh: MeshData = { name: "ImportedBooleanSource", vertices: [], faces: [] };

  solids.forEach((solid) => {
    appendMeshData(mergedSolidMesh.vertices, mergedSolidMesh.faces, meshForShape(solid));
  });

  return mergedSolidMesh;
}

export function boxBoundsToManifold(runtime: ManifoldToplevel, bounds: Cuboid, created: ManifoldSolid[]) {
  const width = bounds.maxX - bounds.minX;
  const height = bounds.maxY - bounds.minY;
  const depth = bounds.maxZ - bounds.minZ;
  if (width <= 0.0001 || height <= 0.0001 || depth <= 0.0001) {
    return null;
  }

  const box = runtime.Manifold.cube([width, height, depth]);
  created.push(box);
  const moved = box.translate([bounds.minX, bounds.minY, bounds.minZ]);
  if (moved !== box && moved) {
    created.push(moved);
  }
  return moved;
}

export function trackManifold<T extends ManifoldSolid | null>(created: ManifoldSolid[], value: T): T {
  if (value) {
    created.push(value);
  }
  return value;
}

export function manifoldTransformFromMatrix(matrix: THREE.Matrix4) {
  return matrix.elements as unknown as Parameters<ManifoldSolid["transform"]>[0];
}

export function shapeRotationQuaternion(shape: WorkplaneShape) {
  return new THREE.Quaternion().setFromEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(shape.rotationX ?? 0),
      THREE.MathUtils.degToRad(shapeYawDegrees(shape)),
      THREE.MathUtils.degToRad(shape.rotationZ ?? 0),
      "XYZ",
    ),
  );
}

export function primitiveTransformMatrix(shape: WorkplaneShape, scale: THREE.Vector3, alignRotation?: THREE.Euler) {
  const center = new THREE.Vector3(shape.x, (shape.elevation ?? 0) + shape.height / 2, shape.z);
  const matrix = new THREE.Matrix4().compose(center, shapeRotationQuaternion(shape), new THREE.Vector3(1, 1, 1));
  if (alignRotation) {
    matrix.multiply(new THREE.Matrix4().makeRotationFromEuler(alignRotation));
  }
  matrix.multiply(new THREE.Matrix4().makeScale(scale.x, scale.y, scale.z));
  return matrix;
}

export function transformedPrimitiveManifold(runtime: ManifoldToplevel, primitive: ManifoldSolid, matrix: THREE.Matrix4, created: ManifoldSolid[]) {
  trackManifold(created, primitive);
  return trackManifold(created, primitive.transform(manifoldTransformFromMatrix(matrix)));
}

export function primitiveManifoldForShape(runtime: ManifoldToplevel, shape: WorkplaneShape, created: ManifoldSolid[]) {
  const width = shapeWidth(shape);
  const depth = shapeDepth(shape);
  const height = shape.height;
  // A rounded, sloped or edited part is cut from its real mesh.
  if (width <= 0.0001 || depth <= 0.0001 || height <= 0.0001 || !isUntouchedPrimitive(shape)) {
    return null;
  }

  if (shape.kind === "box") {
    return transformedPrimitiveManifold(runtime, runtime.Manifold.cube(1, true), primitiveTransformMatrix(shape, new THREE.Vector3(width, height, depth)), created);
  }

  if (shape.kind === "sphere") {
    const { widthSegments } = sphereTessellation(resolveShapeSteps(shape.kind, shape.steps));
    return transformedPrimitiveManifold(
      runtime,
      runtime.Manifold.sphere(1, widthSegments),
      primitiveTransformMatrix(shape, new THREE.Vector3(width / 2, height / 2, depth / 2)),
      created,
    );
  }

  if (shape.kind === "cylinder" || shape.kind === "cone") {
    const sides = resolveShapeSides(shape.kind, shape.sides) ?? 192;
    const radiusLow = shape.kind === "cone" ? coneUnitBaseScale(shape) : 1;
    const radiusHigh = shape.kind === "cone" ? coneUnitTopScale(shape) : 1;
    return transformedPrimitiveManifold(
      runtime,
      runtime.Manifold.cylinder(1, radiusLow, radiusHigh, sides, true),
      primitiveTransformMatrix(shape, new THREE.Vector3(width / 2, depth / 2, height), new THREE.Euler(-Math.PI / 2, 0, 0, "XYZ")),
      created,
    );
  }

  return null;
}

export function shapeToManifoldSolid(runtime: ManifoldToplevel, shape: WorkplaneShape, created: ManifoldSolid[], useBoxPrimitive = false) {
  if (useBoxPrimitive && isAxisAlignedBoxCutter(shape)) {
    return primitiveManifoldForShape(runtime, shape, created) ?? boxBoundsToManifold(runtime, meshAabb(shape), created);
  }

  const primitive = primitiveManifoldForShape(runtime, shape, created);
  if (primitive) {
    return primitive;
  }

  const mesh = meshDataToManifoldMesh(runtime, meshForShape(shape));
  try {
    const solid = runtime.Manifold.ofMesh(mesh);
    if (!solid || solid.status() !== "NoError" || solid.numTri() < 1) {
      disposeManifold(solid);
      return null;
    }
    created.push(solid);
    return solid;
  } catch {
    return null;
  } finally {
    disposeManifold(mesh);
  }
}

export function shapesToManifoldUnion(runtime: ManifoldToplevel, shapes: WorkplaneShape[], created: ManifoldSolid[], useBoxPrimitive = false) {
  const parts: ManifoldSolid[] = [];
  for (const shape of shapes) {
    const part = shapeToManifoldSolid(runtime, shape, created, useBoxPrimitive);
    if (!part || part.status() !== "NoError" || part.numTri() < 1) {
      disposeManifold(part);
      return null;
    }
    parts.push(part);
    created.push(part);
  }

  if (parts.length === 0) {
    return null;
  }

  if (parts.length === 1) {
    return parts[0];
  }

  // Pairwise / tree union reduces coplanar scars on dense hubs (radial patterns).
  let level = parts;
  while (level.length > 1) {
    const next: ManifoldSolid[] = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 >= level.length) {
        next.push(level[i]);
        continue;
      }
      const merged = runtime.Manifold.union([level[i], level[i + 1]]);
      created.push(merged);
      if (merged.status() !== "NoError" || merged.numTri() < 1) {
        return null;
      }
      next.push(merged);
    }
    level = next;
  }
  return level[0];
}

export function manifoldMeshToPositions(mesh: InstanceType<ManifoldToplevel["Mesh"]>) {
  const positions: number[] = [];
  const numProp = mesh.numProp;
  for (let i = 0; i < mesh.triVerts.length; i += 1) {
    const vertexIndex = mesh.triVerts[i];
    const offset = vertexIndex * numProp;
    positions.push(mesh.vertProperties[offset], mesh.vertProperties[offset + 1], mesh.vertProperties[offset + 2]);
  }
  return positions;
}

export function positionsInteriorTriangleCount(positions: number[], cutters: WorkplaneShape[], strictInterior = false) {
  let count = 0;
  for (let i = 0; i + 8 < positions.length; i += 9) {
    const centroid: Vec3 = [
      (positions[i] + positions[i + 3] + positions[i + 6]) / 3,
      (positions[i + 1] + positions[i + 4] + positions[i + 7]) / 3,
      (positions[i + 2] + positions[i + 5] + positions[i + 8]) / 3,
    ];
    if (cutters.some((cutter) => pointInsideHoleShape(centroid, cutter, strictInterior))) {
      count += 1;
    }
  }
  return count;
}

/**
 * True when a solid's exact bounds hold its mesh: the mesh lies on or inside the surface, and
 * no further inside than meshing ever leaves it. Anything else means the two do not belong
 * together, and the mesh's own bounds are kept.
 */
export function exactBoundsHoldMesh(exact: readonly number[], mesh: readonly number[]): boolean {
  if (exact.length !== 6 || !exact.every(Number.isFinite)) return false;
  for (let axis = 0; axis < 3; axis += 1) {
    const size = exact[axis + 3] - exact[axis];
    if (!(size > 0)) return false;
    const slack = Math.max(0.5, size * 0.02);
    const below = mesh[axis] - exact[axis];
    const above = exact[axis + 3] - mesh[axis + 3];
    if (below < -1e-3 || above < -1e-3 || below > slack || above > slack) return false;
  }
  return true;
}

export function meshPositionsToGroupShape(
  selection: WorkplaneShape[],
  solids: WorkplaneShape[],
  positions: number[],
  idPrefix: string,
  cleanup?: BooleanCleanupOptions,
  normals?: number[],
  exactBounds?: number[],
): WorkplaneShape | null {
  const cleaned = cleanupBooleanPositions(positions, undefined, cleanup);
  if (cleaned.length < 9) {
    return null;
  }
  const keepNormals = Boolean(normals && normals.length === cleaned.length && cleaned.length === positions.length);

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < cleaned.length; i += 3) {
    const x = cleaned[i];
    const y = cleaned[i + 1];
    const z = cleaned[i + 2];
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
    maxZ = Math.max(maxZ, z);
  }

  if (![minX, minY, minZ, maxX, maxY, maxZ].every(Number.isFinite)) {
    return null;
  }

  // An exact result is placed by the solid's own bounds, which its stored STEP is centred on.
  // The mesh sits a hair inside them on curves (a 16 mm sphere pair measured 15.999), and
  // placing by the mesh moved the solid by that much on every Group onto it, until a fuse of
  // touching round faces failed. It also shows the true size.
  if (exactBounds && exactBoundsHoldMesh(exactBounds, [minX, minY, minZ, maxX, maxY, maxZ])) {
    [minX, minY, minZ, maxX, maxY, maxZ] = exactBounds;
  }

  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const rawWidth = Math.max(MIN_SHAPE_DIMENSION, maxX - minX);
  const rawHeight = Math.max(MIN_SHAPE_DIMENSION, maxY - minY);
  const rawDepth = Math.max(MIN_SHAPE_DIMENSION, maxZ - minZ);
  const width = cleanModelDimension(rawWidth);
  const height = cleanModelDimension(rawHeight);
  const depth = cleanModelDimension(rawDepth);
  const normalizedPositions: number[] = [];
  const normalizedNormals: number[] = [];
  for (let i = 0; i < cleaned.length; i += 3) {
    normalizedPositions.push(cleaned[i] - centerX, cleaned[i + 1] - minY, cleaned[i + 2] - centerZ);
    if (keepNormals && normals) normalizedNormals.push(normals[i], normals[i + 1], normals[i + 2]);
  }

  const firstSolid = solids[0];
  const hasHole = selection.some((shape) => shape.hole);
  // Intersection operands include holes, so check it first or the body would rebuild and export as a cut.
  const csgOp: CsgOp = idPrefix.includes("intersect") ? "intersect" : hasHole ? "subtract" : "union";
  return withCsgMeta({
    id: createLocalId(idPrefix),
    name: "Group",
    kind: "mesh",
    color: firstSolid.color,
    x: centerX,
    z: centerZ,
    elevation: minY,
    size: Math.max(width, depth),
    width,
    depth,
    height,
    rotation: 0,
    importedMesh: {
      positions: normalizedPositions,
      ...(keepNormals && normalizedNormals.length === normalizedPositions.length ? { normals: normalizedNormals } : {}),
      baseWidth: rawWidth,
      baseDepth: rawDepth,
      baseHeight: rawHeight,
      triangleCount: Math.floor(normalizedPositions.length / 9),
      sourceFormat: "json",
    },
    groupedBaseWidth: width,
    groupedBaseDepth: depth,
    groupedBaseHeight: height,
    groupedShapes: selection.map((shape) => cloneAsGroupChild(shape, centerX, centerZ, minY)),
    locked: false,
    hidden: false,
  }, csgOp, 1, false);
}

export function refineBooleanManifoldSolid(
  runtime: ManifoldToplevel,
  solid: ManifoldSolid,
  created: ManifoldSolid[],
): ManifoldSolid {
  // Collapse near-coplanar surfaces left by dense unions (radial hub creases).
  const candidate = solid as ManifoldSolid & {
    simplify?: (tolerance?: number) => ManifoldSolid;
    setTolerance?: (tolerance: number) => ManifoldSolid;
  };
  let current = solid;
  try {
    if (typeof candidate.setTolerance === "function") {
      const loosened = candidate.setTolerance(0.01);
      if (loosened && loosened !== current) {
        created.push(loosened);
        if (loosened.status() === "NoError" && loosened.numTri() > 0) {
          current = loosened;
        }
      }
    }
  } catch {
    // Ignore.
  }
  try {
    const simplify = (current as ManifoldSolid & { simplify?: (tolerance?: number) => ManifoldSolid }).simplify;
    if (typeof simplify === "function") {
      const simplified = simplify.call(current, 0.01);
      if (simplified && simplified !== current) {
        created.push(simplified);
        if (simplified.status() === "NoError" && simplified.numTri() > 0) {
          return simplified;
        }
      }
    }
  } catch {
    // Older Manifold builds may not expose simplify.
  }
  void runtime;
  return current;
}

export function disposeManifold(value: unknown) {
  (value as { delete?: () => void } | null)?.delete?.();
}

export async function manifoldBooleanMeshShape(selection: WorkplaneShape[], options: { requireImported?: boolean; idPrefix?: string } = {}): Promise<WorkplaneShape | null> {
  // GROUPING SAFETY NOTE FOR FUTURE AGENTS:
  // Imported STL + hole grouping stays on exact boolean first. Rotated cutters
  // are validated against their real oriented volume, not their broad AABB.
  const solids = selection.filter((shape) => !shape.hole && !shape.locked);
  const holes = selection.filter((shape) => shape.hole);
  if (solids.length === 0 || holes.length === 0 || (options.requireImported !== false && !selection.some((shape) => Boolean(shape.importedMesh)))) {
    return null;
  }

  const prepared = tessellateForBoolean(selection, () => {
    const sourceMesh = mergedSolidMeshData(solids);
    const cutterTriangleCount = holes.reduce((total, hole) => total + meshForShape(hole).faces.length, 0);
    const cutterShapes = booleanCutters(holes, solids);
    return {
      sourceMesh,
      cutterTriangleCount,
      cutterShapes,
      solidTransfers: solids.map((shape) => {
        const mesh = meshForShape(shape);
        return meshDataToTransfer(mesh.vertices, mesh.faces);
      }),
      cutterTransfers: cutterShapes.map((shape) => {
        const mesh = meshForShape(shape);
        return meshDataToTransfer(mesh.vertices, mesh.faces);
      }),
    };
  });
  const { sourceMesh, cutterShapes } = prepared;
  if (sourceMesh.faces.length + prepared.cutterTriangleCount > IMPORTED_EXACT_BOOLEAN_TRIANGLE_LIMIT) {
    return null;
  }
  const residualValidationShapes = holes;
  const sourceInteriorTriangles = cutterInteriorTriangleCount(sourceMesh, cutterShapes);
  const sourceTouchedTriangles = cutterTouchedTriangleCount(sourceMesh, cutterShapes);
  const sourceCutTriangles = Math.max(sourceInteriorTriangles, sourceTouchedTriangles);

  const finishFromPositions = (positions: number[]) => {
    const resultChanged = positionsDifferFromMeshData(positions, sourceMesh);
    if (!resultChanged) {
      return null;
    }
    const hasImportedOperand = selection.some((shape) => Boolean(shape.importedMesh));
    const canUseResidualInteriorValidation =
      !hasImportedOperand && holes.every((hole) => hole.kind === "box" && !hole.importedMesh && !hole.groupedShapes?.length);
    if (canUseResidualInteriorValidation) {
      const remainingInteriorTriangles = positionsInteriorTriangleCount(positions, residualValidationShapes, true);
      if (sourceCutTriangles > 0 && remainingInteriorTriangles > Math.max(12, Math.floor(sourceCutTriangles * 0.35))) {
        return null;
      }
    }

    // Manifold's result is already sealed. Its zero-area slivers (where many cutters cross) hold the
    // surface together, so the weld's degenerate-triangle pass would open cracks and leave a body
    // no later cut can use.
    const group = meshPositionsToGroupShape(selection, solids, positions, options.idPrefix ?? "grouped-manifold-cut", { skipWeld: true });
    const usable = isUsableBooleanGroup(group, sourceMesh.faces.length);
    const changedEnough = sourceCutTriangles > 0 || !looksLikeUnchangedBooleanResult(group, sourceMesh.faces.length, true);
    if (!usable || !changedEnough) {
      return null;
    }
    return group;
  };

  try {
    const outcome = await runManifoldBooleanInWorker({
      op: "subtract",
      solids: prepared.solidTransfers,
      cutters: prepared.cutterTransfers,
    });
    if (outcome.status === "ok") {
      return finishFromPositions(Array.from(outcome.positions));
    }
    if (outcome.status === "superseded") {
      // A newer boolean owns the result; recomputing here would overwrite it with stale geometry.
      return null;
    }
  } catch {
    // Fall through to main-thread Manifold in Node tests only.
  }

  if (!allowSyncBooleanKernelOnUiThread()) {
    return null;
  }

  const created: ManifoldSolid[] = [];
  let result: ManifoldSolid | null = null;

  try {
    const runtime = await getManifoldRuntime();
    const solid = shapesToManifoldUnion(runtime, solids, created, true);
    const cutterSolid = shapesToManifoldUnion(runtime, cutterShapes, created, true);
    if (!solid || !cutterSolid) {
      return null;
    }

    result = solid.subtract(cutterSolid);
    created.push(result);
    if (result.status() !== "NoError" || result.numTri() < 1) {
      return null;
    }
    result = refineBooleanManifoldSolid(runtime, result, created);

    const outputMesh = result.getMesh();
    const positions = manifoldMeshToPositions(outputMesh);
    return finishFromPositions(positions);
  } catch {
    return null;
  } finally {
    Array.from(new Set(created)).forEach(disposeManifold);
  }
}

export async function manifoldUnionMeshShape(selection: WorkplaneShape[]): Promise<WorkplaneShape | null> {
  const solids = selection.filter((shape) => !shape.hole && !shape.locked);
  // Live CSG: union any 2+ solids (primitives included) — not only selections that already have importedMesh.
  if (solids.length < 2) {
    return null;
  }

  // Tiny elevation break helps Manifold resolve dense radial overlaps; planarizeThinSolidPositions
  // collapses it again so the baked top stays a single flat face (no mid-hub ridge).
  // Skip stagger for small N, and for already-baked Groups — stacking those and
  // staggering would shift whole knurls, then the thin-solid planarize can squash them.
  const needsCoplanarBreak = solids.length >= 4 && solids.every((shape) => !shape.importedMesh);
  const solidsForUnion = needsCoplanarBreak
    ? solids.map((shape, index) => ({
      ...shape,
      elevation: (shape.elevation ?? 0) + (index % 2) * 0.01,
    }))
    : solids;
  // The 0.05 mm coplanar weld is for primitive unions (knurls, hubs). A STEP body is
  // tessellated near 0.001 mm, so that weld snaps unrelated vertices and stretches
  // triangles across screws, teeth, and curved faces.
  const importedOperands = solids.some((shape) => Boolean(shape.importedMesh));
  const staggeredUnion = solidsForUnion !== solids;
  const unionCleanup: BooleanCleanupOptions = {
    staggeredUnion,
    unifyCoplanar: !importedOperands,
    // Meshes in, sealed mesh out: nothing to weld, and the weld would open cracks (see the cut).
    skipWeld: importedOperands && !staggeredUnion,
  };

  const prepared = tessellateForBoolean(solidsForUnion, () => {
    const mergedSourceMesh = mergedSolidMeshData(solidsForUnion);
    return {
      mergedSourceMesh,
      solidTransfers: solidsForUnion.map((shape) => {
        const mesh = meshForShape(shape);
        return meshDataToTransfer(mesh.vertices, mesh.faces);
      }),
    };
  });
  if (prepared.mergedSourceMesh.faces.length > IMPORTED_EXACT_BOOLEAN_TRIANGLE_LIMIT) {
    return null;
  }

  // Primitives fuse from exact solids. A triangle-soup union keeps each rim, so the
  // group still reads as separate objects. Keep this on the UI thread only for tiny
  // selections — a 12-cylinder Group used to freeze here.
  const allowAnalyticUiThread = allowSyncBooleanKernelOnUiThread()
    || solidsForUnion.length <= ANALYTIC_UI_THREAD_OPERAND_CAP;
  if (solidsForUnion.every(shapeHasAnalyticSolid) && allowAnalyticUiThread) {
    const analytic = await manifoldUnionFromRuntime(selection, solids, solidsForUnion, unionCleanup, prepared.mergedSourceMesh.faces.length);
    if (analytic) return analytic;
  }

  try {
    const outcome = await runManifoldBooleanInWorker({
      op: "union",
      solids: prepared.solidTransfers,
    });
    if (outcome.status === "ok") {
      const group = meshPositionsToGroupShape(selection, solids, Array.from(outcome.positions), "grouped-manifold-union", unionCleanup);
      return isUsableBooleanGroup(group, prepared.mergedSourceMesh.faces.length, false) ? group : null;
    }
    if (outcome.status === "superseded") {
      // A newer boolean owns the result; recomputing here would overwrite it with stale geometry.
      return null;
    }
  } catch {
    // Fall through to main-thread Manifold in Node tests only.
  }

  if (!allowSyncBooleanKernelOnUiThread()) {
    return null;
  }

  return manifoldUnionFromRuntime(selection, solids, solidsForUnion, unionCleanup, prepared.mergedSourceMesh.faces.length);
}

const ANALYTIC_SOLID_KINDS = new Set(["box", "sphere", "cylinder", "cone"]);

function shapeHasAnalyticSolid(shape: WorkplaneShape) {
  return ANALYTIC_SOLID_KINDS.has(shape.kind) && !shape.importedMesh && isUntouchedPrimitive(shape);
}

async function manifoldUnionFromRuntime(
  selection: WorkplaneShape[],
  solids: WorkplaneShape[],
  solidsForUnion: WorkplaneShape[],
  unionCleanup: BooleanCleanupOptions,
  sourceTriangleCount: number,
) {
  const created: ManifoldSolid[] = [];
  let result: ManifoldSolid | null = null;
  try {
    const runtime = await getManifoldRuntime();
    result = shapesToManifoldUnion(runtime, solidsForUnion, created, true);
    if (!result || result.status() !== "NoError" || result.numTri() < 1) {
      return null;
    }
    result = refineBooleanManifoldSolid(runtime, result, created);
    const positions = manifoldMeshToPositions(result.getMesh());
    const group = meshPositionsToGroupShape(selection, solids, positions, "grouped-manifold-union", unionCleanup);
    return isUsableBooleanGroup(group, sourceTriangleCount, false) ? group : null;
  } catch {
    return null;
  } finally {
    Array.from(new Set(created)).forEach(disposeManifold);
  }
}

export function asIntersectionGroup(group: WorkplaneShape): WorkplaneShape {
  return {
    ...group,
    name: "Intersection",
    hole: false,
  };
}

export async function manifoldIntersectionMeshShape(selection: WorkplaneShape[]): Promise<IntersectionAttempt> {
  const solids = selection.filter((shape) => !shape.hole && !shape.locked);
  const holes = selection.filter((shape) => shape.hole && !shape.locked);
  if (solids.length === 0 || holes.length === 0) {
    return { status: "unsupported" };
  }

  const prepared = tessellateForBoolean(selection, () => ({
    sourceTriangleCount: selection.reduce((total, shape) => total + meshForShape(shape).faces.length, 0),
    solidTransfers: solids.map((shape) => {
      const mesh = meshForShape(shape);
      return meshDataToTransfer(mesh.vertices, mesh.faces);
    }),
    cutterTransfers: holes.map((shape) => {
      const mesh = meshForShape(shape);
      return meshDataToTransfer(mesh.vertices, mesh.faces);
    }),
  }));
  if (prepared.sourceTriangleCount > IMPORTED_EXACT_BOOLEAN_TRIANGLE_LIMIT) {
    return { status: "unsupported" };
  }

  const finishIntersection = (positions: number[]): IntersectionAttempt => {
    if (positions.length < 9) {
      return { status: "empty" };
    }
    const group = meshPositionsToGroupShape(selection, solids, positions, "grouped-manifold-intersection");
    return group && isUsableBooleanGroup(group, prepared.sourceTriangleCount, false)
      ? { status: "success", group: asIntersectionGroup(group) }
      : { status: "unsupported" };
  };

  try {
    const outcome = await runManifoldBooleanInWorker({
      op: "intersect",
      solids: prepared.solidTransfers,
      cutters: prepared.cutterTransfers,
    });
    if (outcome.status === "ok") {
      return finishIntersection(Array.from(outcome.positions));
    }
    if (outcome.status === "superseded") {
      // A newer boolean owns the result; recomputing here would overwrite it with stale geometry.
      return { status: "unsupported" };
    }
  } catch {
    // Fall through to main-thread Manifold in Node tests only.
  }

  if (!allowSyncBooleanKernelOnUiThread()) {
    return { status: "unsupported" };
  }

  const created: ManifoldSolid[] = [];
  try {
    const runtime = await getManifoldRuntime();
    const solid = shapesToManifoldUnion(runtime, solids, created, true);
    const hole = shapesToManifoldUnion(runtime, holes, created, true);
    if (!solid || !hole) {
      return { status: "unsupported" };
    }

    const result = solid.intersect(hole);
    created.push(result);
    if (result.status() !== "NoError") {
      return { status: "unsupported" };
    }
    if (result.numTri() < 1) {
      return { status: "empty" };
    }

    const outputMesh = result.getMesh();
    const positions = manifoldMeshToPositions(outputMesh);
    return finishIntersection(positions);
  } catch {
    return { status: "unsupported" };
  } finally {
    Array.from(new Set(created)).forEach(disposeManifold);
  }
}

export function bvhIntersectionMeshShape(selection: WorkplaneShape[], operation: CSGOperation, idPrefix: string): IntersectionAttempt {
  const solids = selection.filter((shape) => !shape.hole && !shape.locked);
  const holes = selection.filter((shape) => shape.hole && !shape.locked);
  if (solids.length === 0 || holes.length === 0) {
    return { status: "unsupported" };
  }
  if (shouldSkipHeavySyncBvh(selection)) {
    return { status: "unsupported" };
  }

  let solidResult: Brush | null = null;
  let holeResult: Brush | null = null;
  let result: Brush | null = null;
  try {
    const evaluator = new Evaluator();
    evaluator.useGroups = false;
    evaluator.attributes = ["position", "normal"];
    (evaluator as Evaluator & { useCDTClipping: boolean }).useCDTClipping = true;

    solidResult = brushFromShape(solids[0]);
    solids.slice(1).forEach((solid) => {
      solidResult = evaluateBrushDisposing(evaluator, solidResult!, brushFromShape(solid), ADDITION);
      solidResult.updateMatrixWorld(true);
    });

    holeResult = brushFromShape(holes[0]);
    holes.slice(1).forEach((hole) => {
      holeResult = evaluateBrushDisposing(evaluator, holeResult!, brushFromShape(hole), ADDITION);
      holeResult.updateMatrixWorld(true);
    });

    result = evaluateBrushDisposing(evaluator, solidResult, holeResult, operation);
    solidResult = null;
    holeResult = null;
    result.updateMatrixWorld(true);
    if (positionsFromGeometryDrawRange(result.geometry).length < 9) {
      return { status: "empty" };
    }

    const sourceTriangleCount = solids.reduce((total, solid) => total + meshForShape(solid).faces.length, 0);
    const group = resultGeometryToMeshShape(selection, solids, result.geometry, idPrefix);
    return group && isUsableBooleanGroup(group, sourceTriangleCount, false)
      ? { status: "success", group: asIntersectionGroup(group) }
      : { status: "unsupported" };
  } catch {
    return { status: "unsupported" };
  } finally {
    disposeBrush(solidResult);
    disposeBrush(holeResult);
    disposeBrush(result);
  }
}

/** Intersect needs a solid and something to overlap it: a hole, or a second solid. */
export function canIntersectShapes(shapes: WorkplaneShape[]) {
  const open = shapes.filter((shape) => !shape.locked);
  const solidCount = open.filter((shape) => !shape.hole).length;
  return solidCount > 0 && (solidCount >= 2 || open.some((shape) => shape.hole));
}

/** A finished body as one operand, so a chained step cannot reopen a group into its parts. */
function asBakedOperand(shape: WorkplaneShape, hole: boolean): WorkplaneShape {
  const baked = shape.importedMesh && shape.groupedShapes?.length
    ? { ...shape, groupedShapes: undefined, csg: undefined }
    : shape;
  return { ...baked, hole };
}

/**
 * Plain solids only: keep the space every one of them shares, two at a time.
 * Each step treats the next solid as the keep-volume; the result remembers the solids as they were.
 */
async function buildSolidOnlyIntersection(solids: WorkplaneShape[]): Promise<IntersectionBuildResult> {
  let current = asBakedOperand(solids[0], false);
  let result: IntersectionBuildResult | null = null;
  for (const next of solids.slice(1)) {
    result = await buildIntersectionShapeFromSelection([current, asBakedOperand(next, true)]);
    if (!result.group) return result;
    current = asBakedOperand(result.group, false);
  }
  const group = result?.group;
  if (!group) return { group: null, empty: false, failureNotice: "Select two or more overlapping shapes for Intersection" };
  return {
    ...result!,
    group: {
      ...group,
      groupedShapes: solids.map((shape) => cloneAsGroupChild(shape, group.x, group.z, group.elevation ?? 0)),
    },
  };
}

export async function buildIntersectionShapeFromSelection(groupable: WorkplaneShape[]): Promise<IntersectionBuildResult> {
  if (!groupable.some((shape) => shape.hole)) {
    const plainSolids = groupable.filter((shape) => !shape.locked);
    if (plainSolids.length >= 2) return buildSolidOnlyIntersection(plainSolids);
  }

  const booleanSelection = expandGroupsForBoolean(groupable.map(solidThreadShape));
  const solids = booleanSelection.filter((shape) => !shape.hole && !shape.locked);
  const holes = booleanSelection.filter((shape) => shape.hole && !shape.locked);
  if (solids.length === 0 || holes.length === 0) {
    return {
      group: null,
      empty: false,
      failureNotice: "Select two or more overlapping shapes for Intersection",
    };
  }

  if (!hasSolidHoleOverlap(solids, holes)) {
    return { group: null, empty: true, failureNotice: "" };
  }

  const manifoldAttempt = await manifoldIntersectionMeshShape(booleanSelection);
  if (manifoldAttempt.status === "success") {
    return { group: manifoldAttempt.group, empty: false, failureNotice: "" };
  }
  if (manifoldAttempt.status === "empty") {
    return { group: null, empty: true, failureNotice: "" };
  }

  const exactAttempt = bvhIntersectionMeshShape(booleanSelection, INTERSECTION, "grouped-intersection");
  if (exactAttempt.status === "success") {
    return { group: exactAttempt.group, empty: false, failureNotice: "" };
  }
  const hasImportedMesh = booleanSelection.some((shape) => Boolean(shape.importedMesh));
  if (exactAttempt.status === "empty" && !hasImportedMesh) {
    return { group: null, empty: true, failureNotice: "" };
  }

  const hollowAttempt = bvhIntersectionMeshShape(booleanSelection, HOLLOW_INTERSECTION, "grouped-hollow-intersection");
  if (hollowAttempt.status === "success") {
    return { group: hollowAttempt.group, empty: false, failureNotice: "" };
  }
  if (hollowAttempt.status === "empty" || exactAttempt.status === "empty") {
    return { group: null, empty: true, failureNotice: "" };
  }

  return {
    group: null,
    empty: false,
    failureNotice: "Could not keep the overlap of these parts. Check that they actually intersect.",
  };
}

export function cutterInteriorTriangleCount(mesh: MeshData, cutters: WorkplaneShape[]) {
  return mesh.faces.reduce((total, [ai, bi, ci]) => {
    const centroid = triangleCentroid([mesh.vertices[ai], mesh.vertices[bi], mesh.vertices[ci]]);
    return total + (cutters.some((cutter) => pointInsideHoleShape(centroid, cutter)) ? 1 : 0);
  }, 0);
}

export function geometryInteriorTriangleCount(geometry: THREE.BufferGeometry, cutters: WorkplaneShape[], strictInterior = false) {
  const positions = positionsFromGeometryDrawRange(geometry);
  let count = 0;
  for (let i = 0; i + 8 < positions.length; i += 9) {
    const centroid: Vec3 = [
      (positions[i] + positions[i + 3] + positions[i + 6]) / 3,
      (positions[i + 1] + positions[i + 4] + positions[i + 7]) / 3,
      (positions[i + 2] + positions[i + 5] + positions[i + 8]) / 3,
    ];
    if (cutters.some((cutter) => pointInsideHoleShape(centroid, cutter, strictInterior))) {
      count += 1;
    }
  }
  return count;
}

export function clearsImportedCutVolume(geometry: THREE.BufferGeometry, sourceInteriorTriangles: number, cutters: WorkplaneShape[]) {
  if (sourceInteriorTriangles <= 0 || cutters.length === 0) {
    return true;
  }

  const remainingInteriorTriangles = geometryInteriorTriangleCount(geometry, cutters, true);
  return remainingInteriorTriangles <= Math.max(4, Math.floor(sourceInteriorTriangles * 0.05));
}

export function importedBooleanMeshShape(selection: WorkplaneShape[]): WorkplaneShape | null {
  const solids = selection.filter((shape) => !shape.hole && !shape.locked);
  const holes = selection.filter((shape) => shape.hole);
  if (solids.length === 0 || holes.length === 0 || !selection.some((shape) => Boolean(shape.importedMesh))) {
    return null;
  }
  if (selectionHasHeadedScrew(selection)) {
    return null;
  }
  if (shouldSkipHeavySyncBvh(selection)) {
    return null;
  }

  const mergedSolidMesh = mergedSolidMeshData(solids);
  const sourceTriangleCount = mergedSolidMesh.faces.length;
  const cutterTriangleCount = holes.reduce((total, hole) => total + meshForShape(hole).faces.length, 0);
  if (sourceTriangleCount + cutterTriangleCount > IMPORTED_EXACT_BOOLEAN_TRIANGLE_LIMIT) {
    return null;
  }

  const cutterShapes = booleanCutters(holes, solids);
  const hasSketchOperand = selection.some(shapeIsSketchOperand) || holes.some(shapeIsSketchHoleMesh);
  // Sketch extrusions bake orientation into mesh positions with zero Euler — don't treat them
  // as axis-aligned STL cutters (coplanar-rescue rotations break those meshes).
  const hasStraightImportedHole = holes.some(
    (hole) => shapeIsImportedHole(hole) && !hasNonZeroRotation(hole) && !shapeIsSketchOperand(hole) && !shapeIsSketchHoleMesh(hole),
  );
  const sourceInteriorTriangles = cutterInteriorTriangleCount(mergedSolidMesh, cutterShapes);
  const sourceTouchedTriangles = cutterTouchedTriangleCount(mergedSolidMesh, cutterShapes);
  const sourceCutTriangles = Math.max(sourceInteriorTriangles, sourceTouchedTriangles);
  // Solid SUBTRACTION only — never HOLLOW_SUBTRACTION (fail closed instead of face-punch meshes).
  const baseAttempts: Array<{ operation: CSGOperation; idPrefix: string; rescueCoplanar?: boolean }> = [
    { operation: SUBTRACTION, idPrefix: "grouped-import-cut" },
  ];
  const attempts = hasStraightImportedHole
    ? [
        ...baseAttempts,
        { operation: SUBTRACTION, idPrefix: "grouped-import-rescue-cut", rescueCoplanar: true },
      ]
    : baseAttempts;

  for (const attempt of attempts) {
    let result: Brush | null = null;
    try {
      const evaluator = new Evaluator();
      evaluator.useGroups = false;
      evaluator.attributes = ["position", "normal"];
      (evaluator as Evaluator & { useCDTClipping: boolean }).useCDTClipping = true;
      result = new Brush(geometryFromMeshData(mergedSolidMesh));
      result.updateMatrixWorld(true);

      const operationHoles = attempt.rescueCoplanar ? cutterShapes.map(coplanarRescueCutterShape) : cutterShapes;
      operationHoles.forEach((hole) => {
        result = evaluateBrushDisposing(evaluator, result!, brushFromShape(hole, true), attempt.operation);
        result.updateMatrixWorld(true);
      });

      const group = resultGeometryToMeshShape(selection, solids, result.geometry, attempt.idPrefix);
      const resultPositions = positionsFromGeometryDrawRange(result.geometry);
      const resultChanged = geometryDiffersFromMeshData(result.geometry, mergedSolidMesh);
      // Face-punch / open-shell cuts look like a hole outline with diagonal fans — reject them.
      const hasOpenCutBoundary = introducesOpenCutBoundary(
        resultPositions,
        mergedSolidMesh,
        operationHoles,
      );
      const volumeCleared = hasSketchOperand || clearsImportedCutVolume(result.geometry, sourceCutTriangles, operationHoles);
      if (
        isUsableBooleanGroup(group, sourceTriangleCount, !hasSketchOperand) &&
        (sourceCutTriangles > 0 ? resultChanged : !looksLikeUnchangedBooleanResult(group, sourceTriangleCount, true)) &&
        !hasOpenCutBoundary &&
        volumeCleared
      ) {
        return group;
      }
    } catch {
      // Try the next boolean operation before giving up.
    } finally {
      disposeBrush(result);
    }
  }

  return null;
}

export function boxedBooleanMeshShape(selection: WorkplaneShape[]): WorkplaneShape | null {
  const solids = selection.filter((shape) => !shape.hole && !shape.locked);
  const holes = selection.filter((shape) => shape.hole);
  // Working from sizes alone would lose a slope or a rounded corner.
  if (solids.length === 0 || holes.length === 0 || ![...solids, ...holes].every(isAxisAlignedBoxCutter)) {
    return null;
  }

  const cutters = booleanCutters(holes, solids).map((hole) => shapeAabb(hole));
  const cuboids = solids.flatMap((solid) => cutters.reduce<Cuboid[]>((parts, cutter) => parts.flatMap((part) => subtractCuboid(part, cutter)), [shapeAabb(solid)]));
  if (cuboids.length === 0) {
    return null;
  }

  const groupBounds = boundsForCuboids(cuboids);
  const centerX = (groupBounds.minX + groupBounds.maxX) / 2;
  const centerZ = (groupBounds.minZ + groupBounds.maxZ) / 2;
  const width = Math.max(MIN_SHAPE_DIMENSION, groupBounds.maxX - groupBounds.minX);
  const minY = groupBounds.minY;
  const height = Math.max(MIN_SHAPE_DIMENSION, groupBounds.maxY - groupBounds.minY);
  const depth = Math.max(MIN_SHAPE_DIMENSION, groupBounds.maxZ - groupBounds.minZ);
  const mesh = cuboidsToMesh("Group", cuboids, centerX, centerZ, minY);
  const positions = cleanupBooleanPositions(
    mesh.faces.flatMap(([ai, bi, ci]) => [mesh.vertices[ai], mesh.vertices[bi], mesh.vertices[ci]]).flat(),
  );
  const firstSolid = solids[0];

  return withCsgMeta({
    id: createLocalId("grouped-boolean"),
    name: "Group",
    kind: "mesh",
    color: firstSolid.color,
    x: centerX,
    z: centerZ,
    elevation: minY,
    size: Math.max(width, depth),
    width,
    depth,
    height,
    rotation: 0,
    importedMesh: {
      positions,
      baseWidth: width,
      baseDepth: depth,
      baseHeight: height,
      triangleCount: Math.floor(positions.length / 9),
      sourceFormat: "json",
    },
    groupedBaseWidth: width,
    groupedBaseDepth: depth,
    groupedBaseHeight: height,
    groupedShapes: selection.map((shape) => cloneAsGroupChild(shape, centerX, centerZ, minY)),
    locked: false,
    hidden: false,
  }, "subtract", 1, false);
}

export function aabbBooleanMeshShape(selection: WorkplaneShape[]): WorkplaneShape | null {
  const solids = selection.filter((shape) => !shape.hole && !shape.locked);
  const holes = selection.filter((shape) => shape.hole);
  if (solids.length === 0 || holes.length === 0) {
    return null;
  }

  const solidBounds = solids.map(meshAabb);
  const cutterBounds = booleanCutters(holes, solids).map((hole) => meshAabb(hole));
  const cuboids = solidBounds.flatMap((solid) => cutterBounds.reduce<Cuboid[]>((parts, cutter) => parts.flatMap((part) => subtractCuboid(part, cutter)), [solid]));
  if (cuboids.length === 0) {
    return null;
  }

  const groupBounds = boundsForCuboids(cuboids);
  const centerX = (groupBounds.minX + groupBounds.maxX) / 2;
  const centerZ = (groupBounds.minZ + groupBounds.maxZ) / 2;
  const width = Math.max(MIN_SHAPE_DIMENSION, groupBounds.maxX - groupBounds.minX);
  const minY = groupBounds.minY;
  const height = Math.max(MIN_SHAPE_DIMENSION, groupBounds.maxY - groupBounds.minY);
  const depth = Math.max(MIN_SHAPE_DIMENSION, groupBounds.maxZ - groupBounds.minZ);
  const mesh = cuboidsToMesh("Group", cuboids, centerX, centerZ, minY);
  const positions = mesh.faces.flatMap(([ai, bi, ci]) => [mesh.vertices[ai], mesh.vertices[bi], mesh.vertices[ci]]).flat();
  const firstSolid = solids[0];

  return {
    id: createLocalId("grouped-boolean"),
    name: "Group",
    kind: "mesh",
    color: firstSolid.color,
    x: centerX,
    z: centerZ,
    elevation: minY,
    size: Math.max(width, depth),
    width,
    depth,
    height,
    rotation: 0,
    importedMesh: {
      positions,
      baseWidth: width,
      baseDepth: depth,
      baseHeight: height,
      triangleCount: Math.floor(positions.length / 9),
      sourceFormat: "json",
    },
    groupedBaseWidth: width,
    groupedBaseDepth: depth,
    groupedBaseHeight: height,
    groupedShapes: selection.map((shape) => cloneAsGroupChild(shape, centerX, centerZ, minY)),
    locked: false,
    hidden: false,
  };
}

export function hollowClipMeshShape(selection: WorkplaneShape[]): WorkplaneShape | null {
  const solids = selection.filter((shape) => !shape.hole && !shape.locked);
  const holes = selection
    .filter((shape) => shape.hole)
    .map((shape) => punchThroughCutter(shape, solids))
    .map((shape) => ({ shape, bounds: meshAabb(shape) }));
  if (solids.length === 0 || holes.length === 0) {
    return null;
  }

  const sourceMesh = mergedSolidMeshData(solids);
  const sourceBounds = boundsForCuboids(solids.map(meshAabb));
  const canPlaneClip = holes.every((hole) => isAxisAlignedBoxCutter(hole.shape));
  const positions: number[] = [];
  let removedTriangles = 0;

  if (canPlaneClip) {
    sourceMesh.faces.forEach(([ai, bi, ci]) => {
      let fragments: Vec3[][] = [[sourceMesh.vertices[ai], sourceMesh.vertices[bi], sourceMesh.vertices[ci]]];
      holes.forEach((hole) => {
        const nextFragments: Vec3[][] = [];
        fragments.forEach((fragment) => {
          if (!cuboidsTouch(polygonAabb(fragment), hole.bounds)) {
            nextFragments.push(fragment);
            return;
          }

          const clipped = subtractCuboidFromPolygon(fragment, hole.bounds);
          if (
            clipped.length !== 1 ||
            clipped[0].length !== fragment.length ||
            clipped[0].some((point, index) => point.some((value, axis) => Math.abs(value - fragment[index][axis]) > 0.0001))
          ) {
            removedTriangles += 1;
          }
          clipped.forEach((piece) => nextFragments.push(piece));
        });
        fragments = nextFragments;
      });

      fragments.forEach((fragment) => triangulatePolygonToPositions(fragment, positions));
    });

    holes.forEach((hole) => addBoxHoleInteriorFaces(positions, hole.bounds, sourceMesh, sourceBounds));
  } else {
    sourceMesh.faces.forEach(([ai, bi, ci]) => {
      const triangle = [sourceMesh.vertices[ai], sourceMesh.vertices[bi], sourceMesh.vertices[ci]];

      if (holes.some((hole) => triangleTouchesHoleShape(triangle, hole.shape, hole.bounds))) {
        removedTriangles += 1;
        return;
      }

      triangle.forEach(([x, y, z]) => {
        positions.push(x, y, z);
      });
    });
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
    maxZ = Math.max(maxZ, z);
  }

  if (removedTriangles === 0 || positions.length < 9 || ![minX, minY, minZ, maxX, maxY, maxZ].every(Number.isFinite)) {
    return null;
  }

  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const rawWidth = Math.max(MIN_SHAPE_DIMENSION, maxX - minX);
  const rawHeight = Math.max(MIN_SHAPE_DIMENSION, maxY - minY);
  const rawDepth = Math.max(MIN_SHAPE_DIMENSION, maxZ - minZ);
  const width = cleanModelDimension(rawWidth);
  const height = cleanModelDimension(rawHeight);
  const depth = cleanModelDimension(rawDepth);
  const normalizedPositions: number[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    normalizedPositions.push(positions[i] - centerX, positions[i + 1] - minY, positions[i + 2] - centerZ);
  }

  const firstSolid = solids[0];
  return {
    id: createLocalId("grouped-import-clip"),
    name: "Group",
    kind: "mesh",
    color: firstSolid.color,
    x: centerX,
    z: centerZ,
    elevation: minY,
    size: Math.max(width, depth),
    width,
    depth,
    height,
    rotation: 0,
    importedMesh: {
      positions: normalizedPositions,
      baseWidth: rawWidth,
      baseDepth: rawDepth,
      baseHeight: rawHeight,
      triangleCount: Math.floor(normalizedPositions.length / 9),
      sourceFormat: "json",
    },
    groupedBaseWidth: width,
    groupedBaseDepth: depth,
    groupedBaseHeight: height,
    groupedShapes: selection.map((shape) => cloneAsGroupChild(shape, centerX, centerZ, minY)),
    locked: false,
    hidden: false,
  };
}

/** Whether a point is inside a hole that bulges everywhere, or null for a hole that may have a hollow or a slope. */
function convexHoleTest(hole: WorkplaneShape): ((point: Vec3) => boolean) | null {
  const round = hole.kind === "cylinder" || hole.kind === "sphere";
  if (hole.kind !== "box" && !round) return null;
  if (!isUntouchedPrimitive(hole)) return null;
  const inverse = shapeRotationQuaternion(hole).invert();
  const center = new THREE.Vector3(hole.x, (hole.elevation ?? 0) + hole.height / 2, hole.z);
  const half = [shapeWidth(hole) / 2, hole.height / 2, shapeDepth(hole) / 2];
  // Flat sides sit inside the circle they are drawn in.
  const flat = hole.kind === "cylinder" ? Math.cos(Math.PI / (resolveShapeSides(hole.kind, hole.sides) ?? 192)) : 0.998;
  const local = new THREE.Vector3();
  return ([x, y, z]) => {
    local.set(x, y, z).sub(center).applyQuaternion(inverse);
    const nx = local.x / half[0];
    const ny = local.y / half[1];
    const nz = local.z / half[2];
    if (hole.kind === "sphere") return Math.hypot(nx, ny, nz) <= flat;
    const slack = (index: number) => 1 + POINT_TOLERANCE / half[index];
    if (Math.abs(ny) > slack(1)) return false;
    return hole.kind === "cylinder" ? Math.hypot(nx, nz) <= flat : Math.abs(nx) <= slack(0) && Math.abs(nz) <= slack(2);
  };
}

/**
 * True only when it is certain nothing is left: each part has every corner inside one hole with no
 * hollow in it. Anything less sure is a cut that failed, and the parts must stay.
 */
export function cutFullyConsumesSolids(selection: WorkplaneShape[]) {
  const solids = selection.filter((shape) => !shape.hole && !shape.locked);
  const tests = selection.flatMap((shape) => (shape.hole ? convexHoleTest(shape) ?? [] : []));
  if (solids.length === 0 || tests.length === 0) return false;
  return solids.every((solid) => {
    const { vertices } = meshForShape(solid);
    return vertices.length > 0 && tests.some((inside) => vertices.every(inside));
  });
}

export function importedSolidsOverlap(selection: WorkplaneShape[]) {
  const boxes = selection.map(worldAabb);
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      if (aabbsOverlap(boxes[i], boxes[j])) return true;
    }
  }
  return false;
}

export function concatenatedImportedMeshShape(selection: WorkplaneShape[]) {
  const solids = selection.filter((shape) => !shape.hole && !shape.locked);
  if (solids.length < 2 || !solids.every((shape) => Boolean(shape.importedMesh))) return null;
  if (importedSolidsOverlap(solids)) return null;
  return mergedMeshShape(solids);
}

export function mergedMeshShape(selection: WorkplaneShape[]): WorkplaneShape | null {
  const groupable = selection.filter((shape) => !shape.locked);
  if (groupable.length < 2) {
    return null;
  }

  // Keep imported STL/SVG groups as a baked mesh. The viewport child-group path rescales children to a wrapper box.
  const vertices: Vec3[] = [];
  const faces: [number, number, number][] = [];
  tessellateForBoolean(groupable, () => {
    groupable.map(meshForShape).forEach((mesh) => {
      appendMeshData(vertices, faces, mesh);
    });
  });

  if (vertices.length < 3 || faces.length < 1) {
    return null;
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  vertices.forEach(([x, y, z]) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
    maxZ = Math.max(maxZ, z);
  });

  if (![minX, minY, minZ, maxX, maxY, maxZ].every(Number.isFinite)) {
    return null;
  }

  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const rawWidth = Math.max(MIN_SHAPE_DIMENSION, maxX - minX);
  const rawHeight = Math.max(MIN_SHAPE_DIMENSION, maxY - minY);
  const rawDepth = Math.max(MIN_SHAPE_DIMENSION, maxZ - minZ);
  const width = cleanModelDimension(rawWidth);
  const height = cleanModelDimension(rawHeight);
  const depth = cleanModelDimension(rawDepth);
  const positions: number[] = [];

  faces.forEach(([ai, bi, ci]) => {
    [vertices[ai], vertices[bi], vertices[ci]].forEach(([x, y, z]) => {
      positions.push(x - centerX, y - minY, z - centerZ);
    });
  });

  const firstSolid = groupable.find((shape) => !shape.hole) ?? groupable[0];
  const holeOnly = groupable.every((shape) => shape.hole);

  return {
    id: createLocalId("grouped-mesh"),
    name: "Group",
    kind: "mesh",
    color: holeOnly ? "#b8c2cc" : firstSolid.color,
    hole: holeOnly,
    x: centerX,
    z: centerZ,
    elevation: minY,
    size: Math.max(width, depth),
    width,
    depth,
    height,
    rotation: 0,
    importedMesh: {
      positions,
      baseWidth: rawWidth,
      baseDepth: rawDepth,
      baseHeight: rawHeight,
      triangleCount: faces.length,
      sourceFormat: "json",
    },
    groupedBaseWidth: width,
    groupedBaseDepth: depth,
    groupedBaseHeight: height,
    groupedShapes: groupable.map((shape) => cloneAsGroupChild(shape, centerX, centerZ, minY)),
    locked: false,
    hidden: false,
  };
}


export function localGroupBounds(children: WorkplaneShape[]): Cuboid {
  return boundsForShapes(children);
}

export function quaternionForShape(shape: WorkplaneShape) {
  return new THREE.Quaternion().setFromEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(shape.rotationX ?? 0),
      THREE.MathUtils.degToRad(shape.rotation),
      THREE.MathUtils.degToRad(shape.rotationZ ?? 0),
      "XYZ",
    ),
  );
}

export function rotationFromQuaternion(quaternion: THREE.Quaternion) {
  const euler = new THREE.Euler().setFromQuaternion(quaternion, "XYZ");
  return {
    rotationX: cleanRotationDegrees(THREE.MathUtils.radToDeg(euler.x)),
    rotation: cleanRotationDegrees(THREE.MathUtils.radToDeg(euler.y)),
    rotationZ: cleanRotationDegrees(THREE.MathUtils.radToDeg(euler.z)),
  };
}

export function cleanShapePatch(patch: ShapeUpdatePatch): Partial<WorkplaneShape> {
  const { bakeTransform: _bakeTransform, repeatDeltaBefore: _repeatDeltaBefore, ...rest } = patch;
  const next = { ...rest };
  if (typeof next.rotation === "number") {
    next.rotation = cleanRotationDegrees(next.rotation, 1);
  }
  if (typeof next.rotationX === "number") {
    next.rotationX = cleanRotationDegrees(next.rotationX, 1);
  }
  if (typeof next.rotationZ === "number") {
    next.rotationZ = cleanRotationDegrees(next.rotationZ, 1);
  }
  return next;
}

export function restoreGroupedChildren(group: WorkplaneShape, options?: { preserveIds?: boolean }): WorkplaneShape[] {
  const children = group.groupedShapes ?? [];
  if (children.length === 0) {
    return [];
  }

  const bounds = localGroupBounds(children);
  const baseWidth = group.groupedBaseWidth ?? Math.max(0.001, bounds.maxX - bounds.minX);
  const baseHeight = group.groupedBaseHeight ?? Math.max(0.001, bounds.maxY - bounds.minY);
  const baseDepth = group.groupedBaseDepth ?? Math.max(0.001, bounds.maxZ - bounds.minZ);
  const sx = shapeWidth(group) / Math.max(0.001, baseWidth);
  const sy = group.height / Math.max(0.001, baseHeight);
  const sz = shapeDepth(group) / Math.max(0.001, baseDepth);
  const groupQuaternion = quaternionForShape(group);
  const groupReflection = new THREE.Matrix4().makeScale(mirrorSign(group.mirrorX), mirrorSign(group.mirrorY), mirrorSign(group.mirrorZ));
  const groupCenter = new THREE.Vector3(group.x, (group.elevation ?? 0) + group.height / 2, group.z);

  return children.map((child) => {
    // The group stretches along its own axes; a turned child takes that stretch along its own.
    const frame = groupScaleInChildFrame(child, { x: sx, y: sy, z: sz });
    if (!frame) {
      const baked = shearedGroupChildAsMesh(group, child, options);
      if (baked) return baked;
    }
    const scale = frame?.scale ?? { x: sx, y: sy, z: sz };
    const width = shapeWidth(child) * scale.x;
    const depth = shapeDepth(child) * scale.z;
    const height = child.height * scale.y;
    const localCenter = new THREE.Vector3(
      child.x * sx * mirrorSign(group.mirrorX),
      (((child.elevation ?? 0) + child.height / 2) * sy - group.height / 2) * mirrorSign(group.mirrorY),
      child.z * sz * mirrorSign(group.mirrorZ),
    ).applyQuaternion(groupQuaternion);
    const worldCenter = groupCenter.clone().add(localCenter);
    const childRotationMatrix = new THREE.Matrix4()
      .makeRotationFromQuaternion(groupQuaternion)
      .multiply(groupReflection)
      .multiply(new THREE.Matrix4().makeRotationFromQuaternion(quaternionForShape(frame ? { ...child, rotation: frame.rotation } : child)))
      .multiply(groupReflection);
    const childRotation = rotationFromQuaternion(new THREE.Quaternion().setFromRotationMatrix(childRotationMatrix));
    const restored: WorkplaneShape = {
      ...child,
      id: options?.preserveIds ? child.id : createLocalId(`${child.id}-ungroup`),
      x: worldCenter.x,
      z: worldCenter.z,
      elevation: worldCenter.y - height / 2,
      width,
      depth,
      height,
      size: (width + depth) / 2,
      rotation: childRotation.rotation,
      rotationX: childRotation.rotationX,
      rotationZ: childRotation.rotationZ,
      mirrorX: Boolean(child.mirrorX) !== Boolean(group.mirrorX) || undefined,
      mirrorY: Boolean(child.mirrorY) !== Boolean(group.mirrorY) || undefined,
      mirrorZ: Boolean(child.mirrorZ) !== Boolean(group.mirrorZ) || undefined,
      hidden: group.hidden ? true : child.hidden,
      values: valuesKeptOnUngroup(group, child),
    };
    if (!restored.values) delete restored.values;
    // Preserve each child's own solid/hole role. Applying the parent group's hole
    // flag would turn every restored solid into a hole after Hole → Group → Ungroup.
    return canonicalizeShape(restored);
  });
}

/** Every sum a part and the parts inside it use, for Ungroup to keep the values they need. */
function drivenExpressions(shape: WorkplaneShape): string[] {
  return [
    ...Object.values(shape.drivenBy ?? {}),
    ...(shape.values ?? []).map((value) => value.expression),
    ...(shape.groupedShapes ?? []).flatMap(drivenExpressions),
  ];
}

/**
 * A part leaving a group keeps the group's values its sums use (its own come first), so Ungroup
 * never leaves "There is no value named …" behind.
 */
function valuesKeptOnUngroup(group: WorkplaneShape, child: WorkplaneShape): WorkplaneShape["values"] {
  const own = child.values ?? [];
  const groupValues = group.values ?? [];
  if (groupValues.length === 0) return child.values;
  const sums = drivenExpressions(child).join(" ");
  const named = new Set(own.map((value) => value.name));
  // A group value used by another group value the child needs comes along too.
  const needed = new Set<string>();
  let grew = true;
  while (grew) {
    grew = false;
    const text = sums + " " + groupValues.filter((value) => needed.has(value.name)).map((value) => value.expression).join(" ");
    for (const value of groupValues) {
      if (needed.has(value.name) || named.has(value.name)) continue;
      if (new RegExp(`(^|[^A-Za-z0-9_.])${value.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_])`).test(text)) {
        needed.add(value.name);
        grew = true;
      }
    }
  }
  const kept = groupValues.filter((value) => needed.has(value.name));
  return kept.length > 0 ? [...own, ...kept.map((value) => ({ ...value }))] : child.values;
}

/** A child the group's stretch would shear (turned 30° in a group stretched along X): bake the mesh the viewport draws. */
function shearedGroupChildAsMesh(group: WorkplaneShape, child: WorkplaneShape, options?: { preserveIds?: boolean }): WorkplaneShape | null {
  const alone: WorkplaneShape = {
    ...group,
    hole: Boolean(child.hole),
    importedMesh: undefined,
    cadBrep: undefined,
    groupedShapes: [{ ...child, hidden: false, suppressed: undefined, csg: child.csg && { ...child.csg, suppressed: undefined } }],
  };
  const mesh = meshForShape(alone);
  const positions: number[] = [];
  for (const [a, b, c] of mesh.faces) positions.push(...mesh.vertices[a], ...mesh.vertices[b], ...mesh.vertices[c]);
  const baked = meshPositionsToGroupShape([child], [child], positions, "ungroup-stretched");
  if (!baked) return null;
  return canonicalizeShape({
    ...baked,
    id: options?.preserveIds ? child.id : createLocalId(`${child.id}-ungroup`),
    name: child.name,
    color: child.color,
    hole: child.hole,
    hidden: group.hidden ? true : child.hidden,
    suppressed: child.suppressed,
    csg: undefined,
    groupedShapes: undefined,
    groupedBaseWidth: undefined,
    groupedBaseDepth: undefined,
    groupedBaseHeight: undefined,
  });
}

export function expandGroupsForBoolean(selection: WorkplaneShape[]): WorkplaneShape[] {
  return expandBooleanOperands(selection, (shape) => (
    restoreGroupedChildren(shape).filter((child) => !child.suppressed && !child.csg?.suppressed)
  ));
}

/** Bake one world-space solid into a group-style mesh cache (suppress → single remaining feature). */
export function bakeSolidAsGroupMesh(solid: WorkplaneShape): WorkplaneShape | null {
  const mesh = meshForShape(solid);
  if (!mesh.faces.length) return null;
  const positions: number[] = [];
  for (const face of mesh.faces) {
    const a = mesh.vertices[face[0]];
    const b = mesh.vertices[face[1]];
    const c = mesh.vertices[face[2]];
    if (!a || !b || !c) continue;
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  }
  return meshPositionsToGroupShape([solid], [solid], positions, "grouped-single-feature");
}

/**
 * Evaluate a single CSG op on world-space operands without flattening nested bodies.
 * Nested evaluated children must already carry a fresh mesh cache.
 */
export async function evaluateCsgOpOnOperands(
  operands: WorkplaneShape[],
  op: CsgOp,
  options?: SmoothBuildOptions & { skipOcct?: boolean },
): Promise<WorkplaneShape | null> {
  const selection = await ensureExactSketchOperands(expandBooleanHoleCutters(
    operands.filter((shape) => !shape.suppressed && !shape.csg?.suppressed && !shape.locked),
  ));
  if (selection.length === 0) return null;
  const skipOcct = Boolean(options?.skipOcct);

  if (op === "subtract") {
    const hasSolid = selection.some((shape) => !shape.hole);
    const hasHole = selection.some((shape) => shape.hole);
    if (!hasSolid || !hasHole) {
      // Suppressing all holes (or all solids) should leave the remaining active solids.
      const solids = selection.filter((shape) => !shape.hole);
      if (solids.length === 1) return bakeSolidAsGroupMesh(solids[0]);
      if (solids.length >= 2) {
        return (
          (skipOcct ? null : await occtBooleanMeshShape(solids, "union"))
          ?? await manifoldUnionMeshShape(solids)
          ?? concatenatedImportedMeshShape(solids)
          ?? mergedMeshShape(solids)
          ?? bakeSolidAsGroupMesh(solids[0])
        );
      }
      return null;
    }
    return (
      (skipOcct ? null : await occtBooleanMeshShape(selection, "subtract"))
      ?? await manifoldBooleanMeshShape(selection, { requireImported: false })
      ?? (canUseBoxBoolean(selection) ? boxedBooleanMeshShape(selection) : null)
      ?? booleanMeshShape(selection)
    );
  }

  if (op === "union") {
    const solids = selection.filter((shape) => !shape.hole);
    if (solids.length < 2) {
      return solids[0] ? bakeSolidAsGroupMesh(solids[0]) : null;
    }
    return (
      (skipOcct ? null : await occtBooleanMeshShape(solids, "union"))
      ?? await manifoldUnionMeshShape(solids)
      ?? concatenatedImportedMeshShape(solids)
      ?? mergedMeshShape(solids)
      ?? bakeSolidAsGroupMesh(solids[0])
    );
  }

  if (op === "hull") return shrinkWrapMeshShape(selection);
  if (op === "smooth") return smoothMeshShape(selection, options?.smooth ?? { level: 2 }, options);

  if (op === "intersect") {
    if (!skipOcct) {
      const occt = await occtBooleanMeshShape(selection, "intersect");
      if (occt) return occt;
    }
    if (!selection.some((shape) => shape.hole)) {
      return (await buildSolidOnlyIntersection(selection)).group;
    }
    const attempt = await manifoldIntersectionMeshShape(selection);
    if (attempt.status === "success") return attempt.group;
    return null;
  }

  return null;
}

/** Triangles of the tightest convex skin around every corner of the solids, faces out. */
export function convexHullPositions(solids: WorkplaneShape[]): number[] | null {
  const points: THREE.Vector3[] = [];
  for (const shape of solids) {
    for (const [x, y, z] of meshForShape(shape).vertices) points.push(new THREE.Vector3(x, y, z));
  }
  if (points.length < 4) return null;
  const hull = new ConvexHull().setFromPoints(points);
  const positions: number[] = [];
  for (const face of hull.faces) {
    let edge = face.edge;
    do {
      const point = edge.head().point;
      positions.push(point.x, point.y, point.z);
      edge = edge.next;
    } while (edge !== face.edge);
  }
  return positions.length >= 36 ? positions : null;
}

/**
 * Shrink Wrap: one convex skin around the solids, then the holes cut through it.
 * The parts stay inside as the body's children, so it stays editable.
 */
export async function shrinkWrapMeshShape(selection: WorkplaneShape[]): Promise<WorkplaneShape | null> {
  const active = selection.filter((shape) => !shape.suppressed && !shape.csg?.suppressed && !shape.locked);
  const solids = active.filter((shape) => !shape.hole).map(solidThreadShape);
  const holes = active.filter((shape) => shape.hole);
  if (solids.length === 0) return null;
  const positions = convexHullPositions(solids);
  if (!positions) return null;
  const wrapped = meshPositionsToGroupShape(solids, solids, positions, "grouped-hull");
  if (!wrapped) return null;
  let body = wrapped;
  if (holes.length > 0) {
    const skin: WorkplaneShape = { ...wrapped, id: createLocalId("hull-skin"), groupedShapes: undefined, csg: undefined };
    const cut = await evaluateCsgOpOnOperands([skin, ...holes], "subtract", { skipOcct: true });
    if (cut?.importedMesh) body = cut;
  }
  return withCsgMeta({
    ...body,
    id: wrapped.id,
    name: "Shrink wrap",
    hole: false,
    color: solids[0].color,
    groupedBaseWidth: body.width,
    groupedBaseDepth: body.depth,
    groupedBaseHeight: body.height,
    groupedShapes: selection.map((shape) => cloneAsGroupChild(shape, body.x, body.z, body.elevation ?? 0)),
  }, "hull", 1, false);
}

export type SmoothBuildOptions = {
  /** Smooth settings with the pulled points in world space. */
  smooth?: SmoothSpec;
  /** A quick build while something is being dragged: a lower triangle cap, and pulls that no longer fit are kept for the real build. */
  draft?: boolean;
  onNotice?: (message: string) => void;
};

/** A first pull brings its neighbours along: a quarter of the part's size, in half millimetres. */
export function defaultSmoothSoftRadius(extent: number) {
  return Math.max(0.5, Math.round(extent * 0.25 * 2) / 2);
}

/** Triangles a Smooth body may have; a level that would make more is lowered for that build. */
export function smoothTriangleCap(draft = false) {
  return draft ? 60_000 : Math.min(hardwareProfile().booleanTriangleLimit, 300_000);
}

/** A point in a group's frame (like its children: centred in x and z, up from the bottom) to world space. */
export function groupPointToWorld(group: WorkplaneShape, [px, py, pz]: Vec3): Vec3 {
  const scale = groupedChildrenDisplayScale(group);
  const local = new THREE.Vector3(
    px * scale.x * mirrorSign(group.mirrorX),
    (py * scale.y - group.height / 2) * mirrorSign(group.mirrorY),
    pz * scale.z * mirrorSign(group.mirrorZ),
  ).applyQuaternion(quaternionForShape(group));
  return [group.x + local.x, (group.elevation ?? 0) + group.height / 2 + local.y, group.z + local.z];
}

/** The body's Smooth settings with its pulled points moved to world space. */
export function smoothSpecToWorld(body: WorkplaneShape): SmoothSpec {
  const spec = body.smooth ?? { level: 2 };
  return mapSmoothSpecPoints(spec, (p) => groupPointToWorld(body, p));
}

function mapSmoothSpecPoints(spec: SmoothSpec, map: (p: Vec3) => Vec3): SmoothSpec {
  const tugs = (list: SmoothTug[]) => list.map((tug) => ({ ...tug, at: map(tug.at), to: map(tug.to), ...(tug.from ? { from: map(tug.from) } : {}) }));
  const creases = (list: SmoothCrease[]) => list.map((crease) => ({ ...crease, a: map(crease.a), b: map(crease.b) }));
  return {
    ...spec,
    tugs: spec.tugs && tugs(spec.tugs),
    creases: spec.creases && creases(spec.creases),
    keepFaces: spec.keepFaces?.map(map),
    parked: spec.parked && { ...spec.parked, tugs: tugs(spec.parked.tugs), creases: creases(spec.parked.creases) },
  };
}

/** World-space Smooth settings into a freshly built body's frame: it is unturned and unscaled, so the frame is a plain offset. */
function worldSmoothSpecToBody(body: WorkplaneShape, spec: SmoothSpec): SmoothSpec {
  return mapSmoothSpecPoints(spec, (p) => [p[0] - body.x, p[1] - (body.elevation ?? 0), p[2] - body.z]);
}

/** Joined solids as flat faces, then the Smooth net with the pulls applied, all in world space. */
export async function smoothNetForShapes(selection: WorkplaneShape[], spec: SmoothSpec): Promise<{ smooth: SmoothNet; base: PolyMesh; solids: WorkplaneShape[]; holes: WorkplaneShape[] } | null> {
  const active = selection.filter((shape) => !shape.suppressed && !shape.csg?.suppressed && !shape.locked);
  const solids = active.filter((shape) => !shape.hole).map(solidThreadShape);
  const holes = active.filter((shape) => shape.hole);
  if (solids.length === 0) return null;
  const joined = solids.length === 1
    ? bakeSolidAsGroupMesh(solids[0])
    : await evaluateCsgOpOnOperands(solids, "union", { skipOcct: true });
  if (!joined) return null;
  const mesh = meshForShape(joined);
  const soup: number[] = [];
  for (const [a, b, c] of mesh.faces) {
    soup.push(...mesh.vertices[a], ...mesh.vertices[b], ...mesh.vertices[c]);
  }
  const base = polygonize(soup);
  if (!base) return null;
  const smooth = buildSmoothNet(base, {
    keepBottomFlat: spec.keepBottomFlat !== false,
    keepEdges: spec.keepEdges === true,
    detail: spec.detail ?? 0,
    tugs: spec.tugs ?? [],
    creases: spec.creases ?? [],
    keepFaces: spec.keepFaces ?? [],
  });
  return { smooth, base, solids, holes };
}

/**
 * Smooth: the solids joined and rounded off into one soft body, then the holes cut
 * through it so they stay exact. The parts stay inside as the body's children.
 */
export async function smoothMeshShape(selection: WorkplaneShape[], spec: SmoothSpec, options?: SmoothBuildOptions): Promise<WorkplaneShape | null> {
  const built = await smoothNetForShapes(selection, spec);
  if (!built) return null;
  const { smooth, solids, holes } = built;
  const wanted = Math.max(1, Math.min(3, Math.round(spec.level)));
  const level = clampSmoothLevel(smooth.net, wanted, smoothTriangleCap(options?.draft));
  if (level < wanted && !options?.draft) options?.onNotice?.(`Smoothness lowered to ${level} to keep the model responsive.`);
  if (smooth.heldBack > 0 && !options?.draft) {
    options?.onNotice?.(`${smooth.heldBack} pulled ${smooth.heldBack === 1 ? "point was" : "points were"} on a face kept flat and ${smooth.heldBack === 1 ? "was" : "were"} removed.`);
  }
  if (smooth.dropped > 0 && !options?.draft) {
    options?.onNotice?.(`${smooth.dropped} pulled ${smooth.dropped === 1 ? "point no longer fits" : "points no longer fit"} the changed parts and ${smooth.dropped === 1 ? "was" : "were"} removed.`);
  }
  const { positions, normals } = finishSmooth(smooth.net, smooth.tags, level);
  const skin = meshPositionsToGroupShape(solids, solids, positions, "grouped-smooth", undefined, normals);
  if (!skin) return null;
  let body = skin;
  if (holes.length > 0) {
    const cutter: WorkplaneShape = { ...skin, id: createLocalId("smooth-skin"), groupedShapes: undefined, csg: undefined };
    const cut = await evaluateCsgOpOnOperands([cutter, ...holes], "subtract", { skipOcct: true });
    if (cut?.importedMesh) body = cut;
  }
  // A drag keeps the pulls that do not fit right now, so the final build still has them.
  const kept = options?.draft ? spec.tugs ?? [] : [...smooth.applied, ...smooth.resting];
  const detail = spec.detail ?? 0;
  const creases = options?.draft ? spec.creases ?? [] : [...smooth.creasesApplied, ...(spec.creases ?? []).filter((crease) => crease.detail > detail)];
  return withCsgMeta({
    ...body,
    id: skin.id,
    name: "Smooth",
    hole: false,
    color: solids[0].color,
    groupedBaseWidth: body.width,
    groupedBaseDepth: body.depth,
    groupedBaseHeight: body.height,
    groupedShapes: selection.map((shape) => cloneAsGroupChild(shape, body.x, body.z, body.elevation ?? 0)),
    smooth: worldSmoothSpecToBody(body, { ...spec, softRadius: spec.softRadius ?? defaultSmoothSoftRadius(meshExtent(smooth.net)), tugs: kept, creases }),
  }, "smooth", 1, false);
}

/** Rebuild a Smooth body from its own parts with new settings (pulls in world space), keeping its identity. */
export async function rebuildSmoothBody(body: WorkplaneShape, worldSpec: SmoothSpec, options?: SmoothBuildOptions): Promise<WorkplaneShape | null> {
  const children = restoreGroupedChildren(body, { preserveIds: true });
  const built = await smoothMeshShape(children, worldSpec, options);
  if (!built) return null;
  return {
    ...built,
    id: body.id,
    name: body.name,
    color: body.color,
    locked: body.locked,
    hidden: body.hidden,
    groupedShapes: keepStoredChildValues(children, body.groupedShapes).map((child) => cloneAsGroupChild(child, built.x, built.z, built.elevation ?? 0, true)),
    csg: { ...(built.csg ?? { op: "smooth" }), op: "smooth", version: (body.csg?.version ?? 0) + 1 },
  };
}

/** A body for the live view while points are dragged: the smooth mesh in, the parts re-anchored to it. */
export function smoothPreviewBody(body: WorkplaneShape, worldChildren: WorkplaneShape[], positions: number[], normals: number[], worldSpec: SmoothSpec): WorkplaneShape | null {
  const solids = worldChildren.filter((child) => !child.hole);
  const preview = meshPositionsToGroupShape(solids.length ? solids : worldChildren, solids.length ? solids : worldChildren, positions, "smooth-preview", undefined, normals);
  if (!preview) return null;
  return {
    ...body,
    x: preview.x,
    z: preview.z,
    elevation: preview.elevation,
    width: preview.width,
    depth: preview.depth,
    height: preview.height,
    size: preview.size,
    rotation: 0,
    rotationX: 0,
    rotationZ: 0,
    mirrorX: undefined,
    mirrorY: undefined,
    mirrorZ: undefined,
    importedMesh: preview.importedMesh,
    groupedBaseWidth: preview.width,
    groupedBaseDepth: preview.depth,
    groupedBaseHeight: preview.height,
    groupedShapes: keepStoredChildValues(worldChildren, body.groupedShapes).map((child) => cloneAsGroupChild(child, preview.x, preview.z, preview.elevation ?? 0, true)),
    smooth: worldSmoothSpecToBody(preview, worldSpec),
  };
}

/** Exact OCCT boolean when every operand has B-Rep; Manifold remains the progressive fallback. */
export async function occtBooleanMeshShape(
  selection: WorkplaneShape[],
  op: "subtract" | "union" | "intersect",
): Promise<WorkplaneShape | null> {
  // The on-screen mesh is a picture. Group fuses the exact solids, then tessellates
  // once. A huge selection in the browser stays on the mesh path so the first fuse
  // does not stall. MintrKernel still takes the exact job.
  if (!selectionSupportsOcctCsg(selection)) return null;
  if (!hasNativeOcctKernel() && shouldSkipLiveOcctBoolean(selection)) return null;
  try {
    const { booleanResultLooksExploded, evaluateOcctBooleanOnWorldShapes } = await import("@/lib/stepExport");
    const result = await evaluateOcctBooleanOnWorldShapes(selection, op);
    if (!result) return null;
    const solids = selection.filter((shape) => !shape.hole);
    if (solids.length === 0) return null;
    const group = meshPositionsToGroupShape(
      selection,
      solids,
      result.positions,
      `occt-${op}`,
      result.quality === "exact"
        ? { skipWeld: true }
        : op === "union" && !selection.some((shape) => Boolean(shape.importedMesh))
          ? { unifyCoplanar: true }
          : undefined,
      result.quality === "exact" ? result.normals : undefined,
      result.quality === "exact" ? result.bounds : undefined,
    );
    if (!group?.importedMesh) return null;
    const expected = boundsForShapes(selection);
    if (booleanResultLooksExploded(
      {
        width: expected.maxX - expected.minX,
        height: expected.maxY - expected.minY,
        depth: expected.maxZ - expected.minZ,
      },
      { width: group.width, height: group.height, depth: group.depth },
    )) {
      return null;
    }
    const origin = { x: group.x, y: group.elevation ?? 0, z: group.z };
    const cadDisplayEdges = viewportCadDisplayEdges(
      (result.displayEdges ?? [])
        .map((edge) => ({
          points: edge.points.map((value, index) => {
            if (index % 3 === 0) return value - origin.x;
            if (index % 3 === 1) return value - origin.y;
            return value - origin.z;
          }),
        }))
        .filter((edge) => edge.points.length >= 6),
      group.importedMesh.positions,
    );
    return {
      ...group,
      cadDisplayEdges: cadDisplayEdges.length > 0 ? cadDisplayEdges : undefined,
      cadDisplayEdgesVersion: cadDisplayEdges.length > 0 ? 2 : undefined,
      importedMesh: {
        ...group.importedMesh,
        brepStep: result.brepStep,
        sourceFormat: "step",
      },
    };
  } catch {
    return null;
  }
}

export function expandGroupsForBoxBoolean(selection: WorkplaneShape[]): WorkplaneShape[] {
  return expandBooleanOperands(selection, (shape) => (
    restoreGroupedChildren(shape).filter((child) => !child.suppressed && !child.csg?.suppressed)
  ));
}

function sketchPathIsSimpleCutter(path: OrderedSketchPath): boolean {
  return Boolean(axisAlignedRectFromClosedPath(path) || circleFromClosedPath(path));
}

function sketchPathIsInsideAnother(path: OrderedSketchPath, others: OrderedSketchPath[]): boolean {
  const sample = path.points[0];
  if (!sample) return false;
  const point = new THREE.Vector2(sample.x, sample.z);
  return others.some((other) => {
    if (other === path || other.points.length < 3) return false;
    return pointInSketchPolygon(point, other.points.map((entry) => new THREE.Vector2(entry.x, entry.z)));
  });
}

function sketchProfileFromClosedPath(source: NonNullable<WorkplaneShape["sketchProfile"]>, path: OrderedSketchPath) {
  const pointIds = new Set(path.points.map((point) => point.id));
  return {
    ...source,
    points: source.points.filter((point) => pointIds.has(point.id)),
    segments: path.steps.map((step) => step.segment),
  };
}

export const SKETCH_HOLE_BATCH_NOTICE =
  "One hole per sketch stays exact. Draw the next hole and Group, or use Hole primitives.";

/** Several freeform holes in one sketch stay a mesh soup — tell the user the one-at-a-time path. */
export function sketchHoleBatchNotice(shapes: WorkplaneShape[]): string | undefined {
  for (const shape of shapes) {
    if (!shape.hole || !shape.sketchProfile) continue;
    const closed = orderedSketchPaths(shape.sketchProfile).filter((path) => path.closed);
    if (closed.length < 2) continue;
    const independent = closed.filter((path) => !sketchPathIsInsideAnother(path, closed));
    if (independent.length < 2) continue;
    if (independent.every(sketchPathIsSimpleCutter)) continue;
    return SKETCH_HOLE_BATCH_NOTICE;
  }
  return undefined;
}

/** Re-bake simple rect/circle sketch holes so Group uses CylinderGeometry/BoxGeometry cutters
 *  even when the live shape still has an older ExtrudeGeometry soup. */
export function rebuildSketchHoleCutterIfPossible(shape: WorkplaneShape): WorkplaneShape {
  if (!shape.hole || !shape.sketchProfile) {
    return shape;
  }
  const closedPaths = orderedSketchPaths(shape.sketchProfile).filter((path) => path.closed);
  if (closedPaths.length !== 1) {
    return shape;
  }
  if (!sketchPathIsSimpleCutter(closedPaths[0])) {
    return shape;
  }
  const plane = resolveSketchPlane(shape.sketchPlane ?? shape.sketchProfile.sketchPlane);
  const originalBounds = meshAabb(shape);
  const normal = plane.normal;
  const extentAlongNormal =
    Math.abs(normal.x) * (originalBounds.maxX - originalBounds.minX)
    + Math.abs(normal.y) * (originalBounds.maxY - originalBounds.minY)
    + Math.abs(normal.z) * (originalBounds.maxZ - originalBounds.minZ);
  const faceHosted = isFaceHostedSketch(plane, shape.sketchProfile.faceReferenceLoops);
  const hasMeshExtent = Boolean(shape.importedMesh && shape.importedMesh.positions.length >= 9);
  // Face-hole `height` / mesh extent is already the full through-all cutter length
  // (host thickness + overshoot past BOTH skins). Do not subtract overshoot again —
  // that shortened remesh/redo cutters to a coplanar far face (blind-looking holes).
  const extrudeHeight = Math.max(
    0.5,
    shape.height,
    hasMeshExtent ? extentAlongNormal : 0,
  );
  const rebuilt = shapeFromSketchProfile(
    {
      ...shape.sketchProfile,
      sketchPlane: plane,
      faceReferenceLoops: shape.sketchProfile.faceReferenceLoops,
    },
    extrudeHeight,
    {
      ...shape,
      hole: true,
      sketchPlane: plane,
    },
    { cutIntoFace: faceHosted },
  );
  if (!rebuilt) {
    return shape;
  }
  // Never teleport a face-hole cutter onto the workplane — that makes Group "succeed"
  // with an uncut solid (no AABB overlap → boolean no-op).
  if (!cuboidsOverlap(originalBounds, meshAabb(rebuilt))) {
    return shape;
  }
  // Face-hosted cutters keep kind mesh: their pose lives in the extrusion, not
  // a Y-up primitive. Group bakes exact B-Rep next. Workplane circles/rects
  // become cylinders/boxes so OCCT can cut them without a bake.
  if (faceHosted) return rebuilt;
  const circle = circleFromClosedPath(closedPaths[0]);
  if (circle) {
    const diameter = Math.max(rebuilt.width, rebuilt.depth, circle.radius * 2);
    return {
      ...rebuilt,
      kind: "cylinder",
      width: diameter,
      depth: diameter,
      size: diameter,
      radius: diameter / 2,
    };
  }
  const rect = axisAlignedRectFromClosedPath(closedPaths[0]);
  if (rect) {
    return {
      ...rebuilt,
      kind: "box",
      width: rebuilt.width || rect.width,
      depth: rebuilt.depth || rect.depth,
      size: Math.max(rebuilt.width || rect.width, rebuilt.depth || rect.depth),
    };
  }
  return rebuilt;
}

/** Split a multi-circle/rect sketch hole into one exact cutter per independent loop. */
export function expandSketchHoleCuttersIfPossible(shape: WorkplaneShape): WorkplaneShape[] {
  if (!shape.hole || !shape.sketchProfile) return [shape];
  // An exact solid is the cutter. Re-baking it as a through-all face hole
  // would pull a blind pocket back to its overshoot (a Face pocket cut 0.5 mm
  // deep instead of its depth) and scale the stored B-Rep into the new pose.
  if (shape.cadBrep || shape.importedMesh?.brepStep) return [shape];
  const closedPaths = orderedSketchPaths(shape.sketchProfile).filter((path) => path.closed);
  if (closedPaths.length <= 1) return [rebuildSketchHoleCutterIfPossible(shape)];
  const independent = closedPaths.filter((path) => !sketchPathIsInsideAnother(path, closedPaths));
  if (independent.length < 2 || !independent.every(sketchPathIsSimpleCutter)) return [shape];
  return independent.map((path, index) => rebuildSketchHoleCutterIfPossible({
    ...shape,
    id: `${shape.id}__hole${index}`,
    sketchProfile: sketchProfileFromClosedPath(shape.sketchProfile!, path),
  }));
}

function expandBooleanHoleCutters(shapes: WorkplaneShape[]): WorkplaneShape[] {
  return shapes.flatMap((shape) => {
    if (!shape.hole) return [shape];
    const parts = holeGroupPartCutters(shape);
    return parts ? parts.flatMap(expandSketchHoleCuttersIfPossible) : expandSketchHoleCuttersIfPossible(shape);
  });
}

/**
 * True when a union in this tree joins four or more plain shapes. Manifold staggers and then
 * flattens those (see manifoldUnionMeshShape), and the result is not always sealed enough to cut
 * with. Other unions come out sealed and stay one cutter, keeping the cut at full detail.
 */
function hasStaggeredUnion(group: WorkplaneShape): boolean {
  const children = (group.groupedShapes ?? []).filter((child) => !child.suppressed && !child.csg?.suppressed);
  const op = group.csg?.op ?? inferCsgOp(group);
  const solids = children.filter((child) => !child.hole);
  if (op === "union" && solids.length >= 4 && solids.every((child) => !child.importedMesh)) return true;
  return children.some((child) => Boolean(child.groupedShapes?.length) && hasStaggeredUnion(child));
}

/**
 * A hole group of solids, as one cutter per part. Cutting by each part is the same as cutting by
 * their union, and the parts are clean solids. Only used when the group's own mesh came from a
 * mesh fallback: a union of many crossing parts (a ring of window bars) can come out as a mesh
 * no kernel will cut with. An exact group mesh is kept as one cutter.
 */
function holeGroupPartCutters(group: WorkplaneShape): WorkplaneShape[] | null {
  if (!group.groupedShapes?.length || shapeHasExactBrepSource(group) || !hasStaggeredUnion(group)) return null;
  if ((group.csg?.op ?? inferCsgOp(group)) !== "union") return null;
  const parts = restoreGroupedChildren(group, { preserveIds: true })
    .filter((child) => !child.suppressed && !child.csg?.suppressed);
  if (parts.length === 0 || parts.some((child) => child.hole)) return null;
  return parts.flatMap((part) => {
    const nested = part.groupedShapes?.length ? holeGroupPartCutters({ ...part, hole: true }) : null;
    return nested ?? [{ ...solidThreadShape(part), hole: true }];
  });
}

async function ensureExactSketchOperands(shapes: WorkplaneShape[]): Promise<WorkplaneShape[]> {
  return Promise.all(shapes.map(async (shape) => {
    if (shapeHasExactBrepSource(shape) || !shape.sketchProfile) return shape;
    const plane = resolveSketchPlane(shape.sketchPlane ?? shape.sketchProfile.sketchPlane);
    const faceHosted = isFaceHostedSketch(plane, shape.sketchProfile.faceReferenceLoops);
    try {
      const exact = await withExactSketchExtrusionSolid(shape, shape.height, {
        cutIntoFace: Boolean(shape.hole && faceHosted),
      });
      return exact.cadBrep || exact.importedMesh?.brepStep ? exact : shape;
    } catch {
      return shape;
    }
  }));
}

export function canUseBoxBoolean(selection: WorkplaneShape[]) {
  return selection.every(isAxisAlignedBoxCutter);
}

export function hasNonZeroRotation(shape: WorkplaneShape) {
  const rotation = Math.abs(normalizeDegrees(shape.rotation));
  const rotationX = Math.abs(normalizeDegrees(shape.rotationX ?? 0));
  const rotationZ = Math.abs(normalizeDegrees(shape.rotationZ ?? 0));
  return [rotation, rotationX, rotationZ].some((value) => value > 0.001 && Math.abs(value - 360) > 0.001);
}

function importedTriangleTotal(shapes: WorkplaneShape[]): number {
  return shapes.reduce((total, shape) => total + (shape.groupedShapes?.length && !shape.importedMesh
    ? importedTriangleTotal(shape.groupedShapes)
    : shape.importedMesh?.triangleCount ?? 0), 0);
}

/**
 * What Group says when it cannot finish. Every message starts "Could not", so it shows even with
 * only failures turned on: "That hole did not cut through" was filtered out, and Group on a big
 * scan looked like it did nothing. A part past this computer's cutting limit says so, because
 * "check that it overlaps" sent people hunting for a problem that was not there.
 */
export function groupFailureNotice({ hasSolid, hasHole, triangles, limit }: {
  hasSolid: boolean;
  hasHole: boolean;
  triangles: number;
  limit: number;
}) {
  if (triangles > limit) {
    return `Could not ${hasSolid && hasHole ? "cut that hole" : "join these parts"}: they have ${triangles.toLocaleString("en-US")} triangles, and this computer can cut up to ${limit.toLocaleString("en-US")}. Use Reduce File Size on the big part, then try Group again.`;
  }
  return hasSolid && hasHole
    ? "Could not cut that hole. Check that it overlaps the solid, then try Group again."
    : "Could not join these parts. Make sure they overlap, then try Group again.";
}

export async function buildGroupedShapeFromSelection(groupable: WorkplaneShape[]): Promise<GroupBuildResult> {
  const solidified = groupable.map(solidThreadShape);
  const booleanSelection = await ensureExactSketchOperands(
    expandBooleanHoleCutters(expandGroupsForBoolean(solidified)),
  );
  const hasSolid = booleanSelection.some((shape) => !shape.hole);
  const hasHole = booleanSelection.some((shape) => shape.hole);
  const hasImportedMesh = booleanSelection.some((shape) => Boolean(shape.importedMesh));
  if (!hasSolid && hasHole) {
    // Holes on their own: there is nothing to cut yet, so keep them together as one hole that
    // cuts later, as Tie does. Group used to refuse a row of separate holes ("make sure they overlap").
    const holeGroup = groupedShape(solidified);
    if (holeGroup) {
      return {
        group: { ...holeGroup, name: "Group" },
        booleanSelection,
        hasSolid,
        hasHole,
        hasImportedMesh,
        consumed: false,
        failureNotice: "",
        leftOutShapes: [],
      } as GroupBuildResult;
    }
  }
  const boxBooleanSelection = hasSolid && hasHole
    ? await ensureExactSketchOperands(expandBooleanHoleCutters(expandGroupsForBoxBoolean(solidified)))
    : [];
  // Exact fuse when every part is CAD and the selection is small enough.
  // If that fuse does not come back, still combine the parts into one object.
  const skipLiveOcct = !hasNativeOcctKernel() && shouldSkipLiveOcctBoolean(booleanSelection);
  const occtEligible = hasSolid && selectionSupportsOcctCsg(booleanSelection);
  const occtHasHole = booleanSelection.some((shape) => shape.hole);
  const occtGroup = occtEligible && !skipLiveOcct
    ? await occtBooleanMeshShape(booleanSelection, occtHasHole ? "subtract" : "union")
    : null;
  const leftOutShapes: WorkplaneShape[] = [];
  const manifoldCutGroup = !occtGroup && hasSolid && hasHole
    ? await manifoldBooleanMeshShape(booleanSelection, { requireImported: false })
    : null;
  const cleanBoxGroup = !occtGroup && !manifoldCutGroup && canUseBoxBoolean(boxBooleanSelection)
    ? boxedBooleanMeshShape(boxBooleanSelection)
    : null;
  const solidOperands = booleanSelection.filter((shape) => !shape.hole && !shape.locked);
  const manifoldUnionGroup = !occtGroup && hasSolid && !hasHole && solidOperands.length >= 2
    ? await manifoldUnionMeshShape(booleanSelection)
    : null;
  const exactImportedGroup = !occtGroup && hasImportedMesh && hasSolid && hasHole
    ? manifoldCutGroup ?? importedBooleanMeshShape(booleanSelection)
    : null;
  const bvhCutGroup = hasSolid && hasHole && !occtGroup && !manifoldCutGroup && !cleanBoxGroup
    ? booleanMeshShape(booleanSelection)
    : null;
  const cutGroup = exactImportedGroup ?? bvhCutGroup;
  const singleColorMeshGroup = !manifoldUnionGroup && solidOperands.length >= 2
    ? mergedMeshShape(solidOperands)
    : null;
  const group = occtGroup ?? (hasSolid && hasHole
    ? manifoldCutGroup ??
      cleanBoxGroup ??
      cutGroup
    : manifoldUnionGroup ??
      singleColorMeshGroup);
  // Keep the user's selected operands as the CSG tree, not flattened boolean
  // leaves, so Ungroup peels one Group at a time. Mesh bodies left on the
  // workplane are not children of this Group.
  const leftOutIds = new Set(leftOutShapes.map((shape) => shape.id));
  const nestedOperands = solidified.filter((shape) => !shape.locked && !leftOutIds.has(shape.id));
  const nestedGroup = group && nestedOperands.length >= 2
    ? {
        ...group,
        groupedShapes: nestedOperands.map((shape) => cloneAsGroupChild(shape, group.x, group.z, group.elevation ?? 0)),
      }
    : group;
  const withMeta = nestedGroup
    ? markCsgClean(withCsgMeta(
      nestedGroup,
      nestedGroup.csg?.op ?? inferCsgOp(nestedGroup) ?? (hasHole ? "subtract" : hasSolid ? "union" : "assemble"),
      nestedGroup.csg?.version ?? 1,
      false,
    ))
    : null;
  const consumed = !withMeta && hasSolid && hasHole && cutFullyConsumesSolids(booleanSelection);
  return {
    group: withMeta,
    booleanSelection,
    hasSolid,
    hasHole,
    hasImportedMesh,
    consumed,
    failureNotice: groupFailureNotice({
      hasSolid,
      hasHole,
      triangles: importedTriangleTotal(booleanSelection),
      limit: IMPORTED_EXACT_BOOLEAN_TRIANGLE_LIMIT,
    }),
    leftOutShapes,
    qualityNotice: mixedGroupLeftOutNotice(leftOutShapes) ?? occtMeshFallbackNotice({
      skipOcct: skipLiveOcct,
      occtEligible,
      resultHasExactBrep: Boolean(withMeta?.importedMesh?.brepStep || withMeta?.cadBrep),
      operands: booleanSelection,
    }) ?? (
      withMeta?.importedMesh?.brepStep || withMeta?.cadBrep
        ? undefined
        : sketchHoleBatchNotice(solidified)
    ),
  };
}

/** Re-evaluate a CSG body from world-space children; preserves body + child ids. */
export type RemeshCsgOptions = {
  skipOcct?: boolean;
  draft?: boolean;
  onNotice?: (message: string) => void;
  /**
   * Join the parts some other way than the editor's own engines. Tests use it to ask the desktop
   * engine and its WebAssembly build directly; the editor never sets it.
   */
  evaluate?: (operands: WorkplaneShape[], op: CsgOp) => Promise<WorkplaneShape | null>;
};

export async function remeshCsgGroupFromWorldChildren(
  body: WorkplaneShape,
  worldChildren: WorkplaneShape[],
  options?: RemeshCsgOptions,
): Promise<WorkplaneShape | null> {
  if (worldChildren.length === 0) return null;
  const op = body.csg?.op ?? inferCsgOp(body);
  if (!op) return body;

  // Feature tree keeps suppressed children; only active ones feed the boolean/display mesh.
  const activeChildren = worldChildren.filter(
    (child) => !child.suppressed && !child.csg?.suppressed && !child.locked,
  );

  if (op === "assemble") {
    // No boolean cache — viewport renders live children and already skips suppressed ones.
    return markCsgClean({
      ...body,
      importedMesh: undefined,
      groupedShapes: body.groupedShapes,
      csg: {
        op: "assemble",
        version: (body.csg?.version ?? 0) + 1,
        suppressed: body.csg?.suppressed,
      },
    });
  }

  if (activeChildren.length === 0) {
    return markCsgClean({
      ...body,
      importedMesh: undefined,
      groupedShapes: body.groupedShapes,
      csg: {
        op,
        version: (body.csg?.version ?? 0) + 1,
        suppressed: body.csg?.suppressed,
      },
    });
  }

  // A body with only hole features left has nothing to display.
  if (activeChildren.every((child) => child.hole)) {
    return markCsgClean({
      ...body,
      importedMesh: undefined,
      groupedShapes: body.groupedShapes,
      csg: {
        op,
        version: (body.csg?.version ?? 0) + 1,
        suppressed: body.csg?.suppressed,
      },
    });
  }

  // Draft / skipOcct: mesh kernels only. Pointer-up and other remeshes may ask
  // for OCCT (worker). Never fall through to buildGroupedShapeFromSelection —
  // that fused on the UI thread.
  const bakedChildren = activeChildren.map(solidThreadShape);
  const skipOcct = Boolean(options?.draft) || options?.skipOcct === true;
  const evaluate = async () => {
    let next = options?.evaluate ? await options.evaluate(bakedChildren, op) : await evaluateCsgOpOnOperands(bakedChildren, op, {
      skipOcct,
      draft: options?.draft,
      onNotice: options?.onNotice,
      smooth: op === "smooth" ? smoothSpecToWorld(body) : undefined,
    });
    if (!next?.importedMesh) {
      const solids = bakedChildren.filter((shape) => !shape.hole);
      next = concatenatedImportedMeshShape(solids)
        ?? mergedMeshShape(solids)
        ?? bakeSolidAsGroupMesh(solids[0] ?? bakedChildren[0]);
    }
    return next;
  };
  let result = options?.draft
    ? await withDisplayQualityAsync("draft", evaluate)
    : await evaluate();
  if (!result?.importedMesh) return null;

  const g = result;
  return markCsgClean({
    ...g,
    id: body.id,
    name: body.name,
    color: body.color,
    locked: body.locked,
    hidden: body.hidden,
    // A group made into a hole stays a hole: its parts combine, then the whole cuts its parent.
    hole: body.hole,
    solidColor: body.solidColor,
    // Mintr Pro: the group's values and sums are its own, not the join's. Without these a group
    // lost its Values list the first time one of its parts was changed.
    ...(body.values ? { values: body.values } : {}),
    ...(body.drivenBy ? { drivenBy: body.drivenBy } : {}),
    // Keep recipes so the editor can re-apply fillet/chamfer after remesh.
    // Geometry (cadBrep / display edges) is invalid until re-applied.
    edgeTreatments: body.edgeTreatments,
    features: body.features,
    edgeTreatmentHistory: body.edgeTreatmentHistory,
    edgeResizeMode: body.edgeResizeMode,
    cadBrep: undefined,
    cadBrepFrame: undefined,
    cadDisplayEdges: undefined,
    cadDisplayEdgesVersion: undefined,
    // Keep suppressed features in the tree even though they were not remeshed in.
    groupedShapes: keepStoredChildValues(worldChildren, body.groupedShapes).map((child) =>
      cloneAsGroupChild(solidThreadShape(child), g.x, g.z, g.elevation ?? 0, true),
    ),
    // A Smooth or Shrink Wrap body stays one, even if this build had to fall back to a plain mesh.
    smooth: op === "smooth" ? g.smooth ?? body.smooth : undefined,
    csg: {
      op: op === "smooth" || op === "hull" ? op : g.csg?.op ?? op,
      version: (body.csg?.version ?? 0) + 1,
      suppressed: body.csg?.suppressed,
    },
  });
}

/**
 * Bottom-up remesh: nested evaluated children first, then this node.
 * Preserves nested op structure (no flatten).
 */
export async function remeshCsgGroup(group: WorkplaneShape, options?: RemeshCsgOptions): Promise<WorkplaneShape | null> {
  if (!group.groupedShapes?.length) return null;
  if (group.csg?.suppressed) return group;
  const op = group.csg?.op ?? inferCsgOp(group);
  if (!op) return group;

  const nextChildren: WorkplaneShape[] = [];
  for (const child of group.groupedShapes) {
    if (child.suppressed || child.csg?.suppressed) {
      nextChildren.push(child);
      continue;
    }
    const childOp = child.csg?.op ?? inferCsgOp(child);
    if (child.groupedShapes?.length && childOp && childOp !== "assemble") {
      const remeshedChild = await remeshCsgGroup(child, options);
      nextChildren.push(remeshedChild ?? child);
    } else {
      nextChildren.push(child);
    }
  }

  const withChildren = { ...group, groupedShapes: nextChildren };
  const worldChildren = restoreGroupedChildren(withChildren, { preserveIds: true });
  return remeshCsgGroupFromWorldChildren(withChildren, worldChildren, options);
}

/** Replace a leaf (world pose) under a CSG body and remesh; fail closed keeps last good mesh. */
export async function updateCsgLeafAndRemesh(
  body: WorkplaneShape,
  leafId: string,
  nextLeafWorld: WorkplaneShape,
): Promise<{ body: WorkplaneShape; remeshed: boolean }> {
  const worldChildren = restoreGroupedChildren(body, { preserveIds: true });
  let found = false;
  const nextChildren: WorkplaneShape[] = [];
  for (const child of worldChildren) {
    if (child.id === leafId) {
      found = true;
      nextChildren.push({ ...nextLeafWorld, id: leafId });
      continue;
    }
    if (child.groupedShapes?.length && csgTreeContainsId(child, leafId)) {
      const nested = await updateCsgLeafAndRemesh(child, leafId, nextLeafWorld);
      nextChildren.push(nested.body);
      found = true;
      continue;
    }
    nextChildren.push(child);
  }
  if (!found) {
    const dirty = replaceLeafInCsgTree(
      body,
      leafId,
      cloneAsGroupChild({ ...nextLeafWorld, id: leafId }, body.x, body.z, body.elevation ?? 0, true),
    );
    const remeshed = await remeshCsgGroup(dirty);
    if (!remeshed) {
      return {
        body: {
          ...dirty,
          importedMesh: body.importedMesh,
          csg: { ...(dirty.csg ?? { op: inferCsgOp(dirty) ?? "union", version: 1 }), dirty: true },
        },
        remeshed: false,
      };
    }
    return { body: remeshed, remeshed: true };
  }
  const remeshed = await remeshCsgGroupFromWorldChildren(body, nextChildren);
  if (!remeshed) {
    const dirtyChildren = keepStoredChildValues(nextChildren, body.groupedShapes).map((child) =>
      cloneAsGroupChild(child, body.x, body.z, body.elevation ?? 0, true),
    );
    return {
      body: {
        ...body,
        groupedShapes: dirtyChildren,
        csg: {
          ...(body.csg ?? { op: inferCsgOp(body) ?? "union", version: 1 }),
          dirty: true,
          version: (body.csg?.version ?? 0) + 1,
        },
      },
      remeshed: false,
    };
  }
  return { body: remeshed, remeshed: true };
}
