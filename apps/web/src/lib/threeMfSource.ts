import type { WorkplaneShape } from "@/types/sketchforge";

/** A 3MF package with its triangle meshes lifted out so an edit can be written back. */
export type ThreeMfMeshObject = {
  id: string;
  /** Non-indexed vertex count (3 per triangle) in the combined PeakCAD mesh. */
  vertexCount: number;
  triangleCount: number;
  /** Column-major 4×4. Maps object-local Z-up file units into scene space. */
  matrix: number[];
  /** Extra attributes from each `<triangle>` tag, in order. Empty when the file had none. */
  triangleAttrs?: string[];
};

export type ThreeMfSourcePackage = {
  key: string;
  modelPath: string;
  /** Model XML with each mesh replaced by `<!--PEAKCAD-MESH:id-->`. */
  modelXml: string;
  /** Other package files, base64. The model part itself is not included. */
  files: { path: string; data: string }[];
  /** Millimetres per file unit. */
  unitScale: number;
  /** Translation added so the imported mesh sits on the workplane. */
  seat: [number, number, number];
  objects: ThreeMfMeshObject[];
};

const packages = new Map<string, ThreeMfSourcePackage>();

export function remember3mfPackage(source: ThreeMfSourcePackage) {
  packages.set(source.key, source);
  return source;
}

export function lookup3mfPackage(key: string | undefined): ThreeMfSourcePackage | undefined {
  if (!key) return undefined;
  return packages.get(key);
}

/** The original files these shapes came from, by key, including parts inside groups and earlier steps of a part. */
export function source3mfKeysIn(shapes: readonly WorkplaneShape[], keys = new Set<string>()) {
  const walk = (shape: WorkplaneShape) => {
    const key = shape.source3mf?.key ?? shape.source3mfKey;
    if (key) keys.add(key);
    shape.groupedShapes?.forEach(walk);
    shape.edgeTreatmentHistory?.forEach((step) => walk(step.before));
    shape.threadHistory?.forEach((step) => walk(step.before));
    if (shape.featureBase) walk(shape.featureBase);
    if (shape.splitFrom?.source) walk(shape.splitFrom.source);
  };
  shapes.forEach(walk);
  return keys;
}

export function is3mfPackage(value: unknown): value is ThreeMfSourcePackage {
  const source = value as Partial<ThreeMfSourcePackage> | null;
  return Boolean(source && typeof source === "object" && typeof source.key === "string" && typeof source.modelXml === "string"
    && typeof source.modelPath === "string" && typeof source.unitScale === "number" && Array.isArray(source.seat)
    && Array.isArray(source.files) && Array.isArray(source.objects));
}

export function meshPlaceholder(objectId: string) {
  return `<!--PEAKCAD-MESH:${objectId}-->`;
}
