import type { EditorHistoryEntry } from "@/lib/editorHistory";
import type { WorkplaneShape } from "@/types/sketchforge";

type HeldDesign = { revision: number; shapes: WorkplaneShape[]; history?: EditorHistoryEntry[] };

/** Closed designs stay ready to reopen up to this much; past it the oldest are read from storage again. */
export const CLOSED_DESIGN_BYTES = 96 * 1024 * 1024;

/** Memory a design's meshes, exact solids and pictures hold, counting one shared by several steps once. */
export function designMeshBytes(design: HeldDesign) {
  const seen = new Set<object>();
  let bytes = 0;
  const add = (values: ArrayLike<number> | undefined, size: number) => {
    if (!values || seen.has(values)) return;
    seen.add(values);
    bytes += values.length * size;
  };
  const texts = new Set<string>();
  const addText = (text: string | undefined) => {
    if (!text || text.length <= 1024 || texts.has(text)) return;
    texts.add(text);
    bytes += text.length;
  };
  const visited = new Set<WorkplaneShape>();
  const visit = (shape: WorkplaneShape) => {
    if (visited.has(shape)) return;
    visited.add(shape);
    [shape.cadBrep, shape.reshapeBrep, shape.importedMesh?.brepStep, shape.imagePlate?.dataUrl].forEach(addText);
    add(shape.importedMesh?.positions, 8);
    add(shape.importedMesh?.normals, 8);
    add(shape.importedMesh?.indices, 4);
    shape.groupedShapes?.forEach(visit);
    shape.edgeTreatmentHistory?.forEach((step) => visit(step.before));
    shape.threadHistory?.forEach((step) => visit(step.before));
    if (shape.featureBase) visit(shape.featureBase);
    if (shape.splitFrom?.source) visit(shape.splitFrom.source);
  };
  design.shapes.forEach(visit);
  design.history?.forEach((entry) => {
    entry.shapes.forEach(visit);
    Object.values(entry.meshVault ?? {}).forEach((blob) => {
      add(blob.positions, 8);
      add(blob.normals, 8);
      add(blob.indices, 4);
      addText(blob.brepStep);
    });
  });
  return bytes;
}

/**
 * Which closed designs to drop from memory: the ones changed longest ago first, until the rest fit.
 * One that is open, or not known to be safely stored, is never dropped; `waiting` says such a
 * design is still over the limit, so it is worth looking again later.
 */
export function designsToLetGo(
  designs: Record<string, HeldDesign>,
  options: { isOpen: (id: string) => boolean; isStored: (id: string) => boolean; limit?: number },
) {
  const closed = Object.entries(designs)
    .filter(([id]) => !options.isOpen(id))
    .map(([id, design]) => ({ id, revision: design.revision, bytes: designMeshBytes(design) }))
    .sort((a, b) => a.revision - b.revision);
  let held = closed.reduce((sum, design) => sum + design.bytes, 0);
  const limit = options.limit ?? CLOSED_DESIGN_BYTES;
  const letGo: string[] = [];
  let waiting = false;
  for (const design of closed) {
    if (held <= limit) break;
    if (design.bytes === 0) continue;
    if (!options.isStored(design.id)) {
      waiting = true;
      continue;
    }
    letGo.push(design.id);
    held -= design.bytes;
  }
  return { letGo, waiting: waiting && held > limit };
}
