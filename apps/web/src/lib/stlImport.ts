import * as THREE from "three";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { createLocalId } from "@/lib/localIds";
import { lengthDisplayUnit } from "@/lib/measurementUnits";
import { seatRotationForTriangleSoup, seatRotationIsIdentity, type MeshSeatMode } from "@/lib/meshSeatOrientation";
import type { WorkplaneShape, WorkplaneWorkspaceSettings } from "@/types/sketchforge";

export type StlImportUnit = Pick<WorkplaneWorkspaceSettings, "units" | "scale">;

const stlLoader = new STLLoader();
const SUPPORTED_IMPORT_EXTENSIONS = new Set(["stl", "svg", "3mf"]);

/**
 * Floor for a declared shape dimension, matching the editor's MIN_SHAPE_DIMENSION.
 * A 1mm floor would round a 0.6mm shim up to 1.00mm in the inspector, and since resizes
 * scale by `height / baseHeight`, every later edit would then be off by that ratio.
 */
const MIN_IMPORT_DIMENSION = 0.01;

function fileExtension(fileName: string) {
  return fileName.split(".").pop()?.toLowerCase() ?? "";
}

export type TriangleSoupImportResult = {
  shape: WorkplaneShape;
  /** Rigid rotation applied about the origin before workplane centering. */
  seatRotation: THREE.Quaternion;
  /** Translation applied after seatRotation so the mesh is x/z-centred with y≥0. */
  seatTranslation: THREE.Vector3;
};

export function importedShapeFromTriangleSoup(
  fileName: string,
  rawPositions: ArrayLike<number>,
  rawNormals: ArrayLike<number> | undefined,
  sourceFormat: NonNullable<WorkplaneShape["importedMesh"]>["sourceFormat"] = "stl",
  seatMode: MeshSeatMode = "lay-flat",
): WorkplaneShape {
  return importTriangleSoup(fileName, rawPositions, rawNormals, sourceFormat, seatMode).shape;
}

/**
 * Stored corners are rounded to a hundred-thousandth of a millimetre. STL corners are single
 * precision, so as doubles they wrote ~18 digits each into the design file; a million-triangle scan
 * saved as 370 MB of text. The rounding is far below any printer's step.
 *
 * No normals are stored. A file's normals are one flat copy per triangle (or zero, or wrong), the
 * viewport works the same lighting out from the corners, and storing them doubled the memory,
 * undo and file size of every imported mesh.
 */
const POSITION_ROUNDING = 1e5;

function roundTo(value: number, scale: number) {
  return Math.round(value * scale) / scale;
}

export function importTriangleSoup(
  fileName: string,
  rawPositions: ArrayLike<number>,
  _rawNormals: ArrayLike<number> | undefined,
  sourceFormat: NonNullable<WorkplaneShape["importedMesh"]>["sourceFormat"] = "stl",
  seatMode: MeshSeatMode = "lay-flat",
): TriangleSoupImportResult {
  const keep = (seatMode === "keep-orientation" || sourceFormat === "stl" ? seatMode : "lay-flat") === "keep-orientation";
  const seatRotation = keep ? new THREE.Quaternion() : seatRotationForTriangleSoup(rawPositions);
  const rotate = !seatRotationIsIdentity(seatRotation);

  // One pass seats every corner, keeps it at single precision (as the display does) and measures
  // the bounds. Large scans used to be copied about six times on the way in.
  const cornerValues = rawPositions.length - (rawPositions.length % 3);
  const positions = new Array<number>(cornerValues);
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const point = new THREE.Vector3();
  for (let i = 0; i < cornerValues; i += 3) {
    point.set(rawPositions[i], rawPositions[i + 1], rawPositions[i + 2]);
    if (rotate) point.applyQuaternion(seatRotation);
    const x = Math.fround(point.x);
    const y = Math.fround(point.y);
    const z = Math.fround(point.z);
    positions[i] = x;
    positions[i + 1] = y;
    positions[i + 2] = z;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }

  const sizeX = maxX - minX;
  const sizeY = maxY - minY;
  const sizeZ = maxZ - minZ;
  const maxDimension = Math.max(sizeX, sizeY, sizeZ);
  if (cornerValues < 3) throw new Error("STL has no readable geometry");
  if (!Number.isFinite(maxDimension) || maxDimension <= 0) throw new Error("STL geometry is empty");

  const seatTranslation = new THREE.Vector3(-(minX + maxX) / 2, -minY, -(minZ + maxZ) / 2);
  for (let i = 0; i < cornerValues; i += 3) {
    positions[i] = roundTo(positions[i] + seatTranslation.x, POSITION_ROUNDING);
    positions[i + 1] = roundTo(positions[i + 1] + seatTranslation.y, POSITION_ROUNDING);
    positions[i + 2] = roundTo(positions[i + 2] + seatTranslation.z, POSITION_ROUNDING);
  }

  const width = Math.max(MIN_IMPORT_DIMENSION, sizeX);
  const height = Math.max(MIN_IMPORT_DIMENSION, sizeY);
  const depth = Math.max(MIN_IMPORT_DIMENSION, sizeZ);
  const triangleCount = Math.floor(cornerValues / 9);

  return {
    shape: {
      id: createLocalId("uploaded-mesh"),
      name: fileName.replace(/\.[^.]+$/, "") || `Imported ${sourceFormat.toUpperCase()}`,
      kind: "mesh",
      color: "#0098c7",
      x: 10,
      z: -10,
      size: Math.max(width, depth),
      width,
      depth,
      height,
      rotation: 0,
      rotationX: 0,
      rotationZ: 0,
      importedMesh: {
        positions,
        baseWidth: width,
        baseDepth: depth,
        baseHeight: height,
        triangleCount,
        sourceFormat,
      },
      locked: false,
      hidden: false,
    },
    seatRotation,
    seatTranslation,
  };
}

export function importExtensionSupported(fileName: string) {
  return SUPPORTED_IMPORT_EXTENSIONS.has(fileExtension(fileName));
}

/**
 * Millimetres per STL file unit. STL carries no unit, so one file unit is one workplane unit.
 * Every shape stores lengths in millimetres and the inspector and canvas divide by the
 * workplane unit, so a 10-unit STL on an inch workplane reads 10 in exactly like a 10 in box.
 */
export function stlMillimetersPerFileUnit(workplaneUnit?: StlImportUnit) {
  return workplaneUnit ? lengthDisplayUnit(workplaneUnit).millimetersPerUnit : 1;
}

export function importedShapeFromStl(
  fileName: string,
  buffer: ArrayBuffer,
  seatMode: MeshSeatMode = "lay-flat",
  workplaneUnit?: StlImportUnit,
): WorkplaneShape {
  const geometry = stlLoader.parse(buffer);
  const position = geometry.getAttribute("position");
  const source = position.array as ArrayLike<number>;
  const count = position.count * 3;
  // Typed, not number[]: a scan's corners filled a growing JS array one push at a time.
  const rawPositions = new Float64Array(count);
  const unitScale = stlMillimetersPerFileUnit(workplaneUnit);

  // STL files are Z up (slicers, CAD apps and Mintr's own export), and Mintr is Y up with -Z to
  // the back. Keeping the file's orientation means standing it up the way it was saved; laying it
  // flat finds its own way down, so the raw axes are kept there.
  const zUp = seatMode === "keep-orientation";
  for (let i = 0; i < count; i += 3) {
    const x = source[i] * unitScale;
    const y = source[i + 1] * unitScale;
    const z = source[i + 2] * unitScale;
    rawPositions[i] = x;
    rawPositions[i + 1] = zUp ? z : y;
    rawPositions[i + 2] = zUp ? -y : z;
  }
  geometry.dispose();

  return importedShapeFromTriangleSoup(fileName, rawPositions, undefined, "stl", seatMode);
}
