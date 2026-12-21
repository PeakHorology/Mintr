import type { WorkplaneShape } from "@/types/sketchforge";
import { hardwareProfile } from "@/lib/desktopHardware";
import { lookup3mfPackage, remember3mfPackage } from "@/lib/threeMfSource";
import { gearSpecKey } from "@/lib/gearProfile";
import { meshSurfaceKey } from "@/lib/meshContentHash";
import { canonicalizeShape } from "@/lib/workplaneShapes";

const profile = hardwareProfile();
export const MAX_EDITOR_HISTORY_ENTRIES = profile.historyEntries;
export const MAX_EDITOR_HISTORY_BYTES = profile.historyBytes;

/** Tessellation / STEP payloads relocated out of per-shape history clones. */
export type EditorHistoryMeshBlob = {
  positions: number[];
  indices?: number[];
  normals?: number[];
  brepStep?: string;
  /** What of this step's mesh could not be found when the design was opened (see lib/projectMeshBlobs.ts). */
  lost?: "mesh" | "exact";
  /**
   * File form only: this blob is byte-identical to the one at
   * `history[entryIndex].meshVault[path]`, written as `"entryIndex/path"`.
   * `positions` is empty in that case; parsing resolves it.
   */
  sameAs?: string;
};

export type EditorHistoryMeshVault = Record<string, EditorHistoryMeshBlob>;

export type EditorHistoryEntry = {
  shapes: WorkplaneShape[];
  selectedIds: string[];
  fingerprint: string;
  estimatedBytes: number;
  /** Large mesh payloads keyed by shape path (see compactHistoryShape). */
  meshVault?: EditorHistoryMeshVault;
  /** Short name of the change, when the editor recorded one. */
  label?: string;
  /**
   * Set on the step where the design was switched between 3D print and Laser cut: the kind it
   * became. The parts are the same as the step before, so the fingerprint carries the kind too.
   */
  designKind?: HistoryDesignKind;
};

export type HistoryDesignKind = "print" | "laser";

export function historyDesignKind(value: unknown): HistoryDesignKind | undefined {
  return value === "print" || value === "laser" ? value : undefined;
}

/** The step a switch between 3D print and Laser cut leaves in the history. */
export function designKindHistoryEntry(shapes: WorkplaneShape[], selectedIds: string[], kind: HistoryDesignKind): EditorHistoryEntry {
  const entry = editorHistoryEntry(shapes, selectedIds, kind === "laser" ? "Switched to Laser cut" : "Switched to 3D print");
  return { ...entry, fingerprint: `${entry.fingerprint}#kind:${kind}`, designKind: kind };
}

/**
 * The kind a design is at a step of its history, read from the switches recorded in it: the last
 * one at or before the step, or the opposite of the first one after it. Null when the history
 * holds no switch, so the design keeps the kind it has.
 */
export function designKindAtHistoryIndex(entries: readonly Pick<EditorHistoryEntry, "designKind">[], index: number): HistoryDesignKind | null {
  for (let at = Math.min(index, entries.length - 1); at >= 0; at -= 1) {
    const kind = entries[at]?.designKind;
    if (kind) return kind;
  }
  for (let at = Math.max(0, index + 1); at < entries.length; at += 1) {
    const kind = entries[at]?.designKind;
    if (kind) return kind === "laser" ? "print" : "laser";
  }
  return null;
}

export type EditorHistoryState = {
  entries: EditorHistoryEntry[];
  index: number;
};

function meshVaultKey(path: string) {
  return path;
}

/** Triangles in a mesh payload: indexed meshes count index triples, soups count 9-float corners. */
export function importedMeshTriangleCount(mesh: { positions: ArrayLike<number>; indices?: ArrayLike<number> }) {
  return mesh.indices && mesh.indices.length >= 3
    ? Math.floor(mesh.indices.length / 3)
    : Math.floor(mesh.positions.length / 9);
}

/** Lightweight shape payload for fingerprints (avoids JSON of full mesh arrays). */
function shapeFingerprintPayload(shape: WorkplaneShape): unknown {
  const mesh = shape.importedMesh;
  return {
    id: shape.id,
    name: shape.name,
    kind: shape.kind,
    color: shape.color,
    hole: shape.hole || undefined,
    solidColor: shape.solidColor,
    x: shape.x,
    z: shape.z,
    elevation: shape.elevation ?? 0,
    size: shape.size,
    width: shape.width,
    depth: shape.depth,
    height: shape.height,
    rotation: shape.rotation ?? 0,
    rotationX: shape.rotationX ?? 0,
    rotationZ: shape.rotationZ ?? 0,
    mirrorX: shape.mirrorX || undefined,
    mirrorY: shape.mirrorY || undefined,
    mirrorZ: shape.mirrorZ || undefined,
    radius: shape.radius,
    steps: shape.steps,
    sides: shape.sides,
    gearSpec: shape.kind === "gear" ? gearSpecKey(shape.gearSpec) : undefined,
    bevel: shape.bevel,
    segments: shape.segments,
    topRadius: shape.topRadius,
    baseRadius: shape.baseRadius,
    coneFreeRange: shape.coneFreeRange || undefined,
    leftAngle: shape.leftAngle,
    rightAngle: shape.rightAngle,
    text: shape.text,
    font: shape.font,
    textCircumference: shape.textCircumference,
    textSlant: shape.textSlant,
    textWrap: shape.textWrap,
    reshape: shape.reshape,
    locked: shape.locked || undefined,
    hidden: shape.hidden || undefined,
    construction: shape.construction || undefined,
    patternFeature: shape.patternFeature,
    holeSpec: shape.holeSpec,
    csg: shape.csg,
    groupedBaseWidth: shape.groupedBaseWidth,
    groupedBaseDepth: shape.groupedBaseDepth,
    groupedBaseHeight: shape.groupedBaseHeight,
    edgeTreatments: shape.edgeTreatments,
    features: shape.features,
    generated: shape.generated,
    toolboxLabel: shape.toolboxLabel,
    pictureKeychain: shape.pictureKeychain,
    laserLink: shape.laserLink,
    // An empty list is the same as none: clearing the last value must not look like a change.
    values: shape.values?.length ? shape.values : undefined,
    drivenBy: shape.drivenBy && Object.keys(shape.drivenBy).length ? shape.drivenBy : undefined,
    surfaceTexture: shape.surfaceTexture,
    surfaceTextureOff: shape.surfaceTextureOff,
    cadDisplayEdgesVersion: shape.cadDisplayEdgesVersion,
    edgeResizeMode: shape.edgeResizeMode,
    cadBrepLength: shape.cadBrep?.length ?? 0,
    cadBrepFrame: shape.cadBrepFrame,
    cadPrimitiveFrame: shape.cadPrimitiveFrame,
    sketchId: shape.sketchId,
    sketchFinish: shape.sketchFinish,
    sketchSweep: shape.sketchSweep,
    loftSpec: shape.loftSpec,
    smooth: shape.smooth,
    sketchProfileIds: shape.sketchProfileIds,
    sketchPlane: shape.sketchPlane,
    sketchProfile: shape.sketchProfile,
    sketchDoc: shape.sketchDoc,
    imagePlate: shape.imagePlate
      ? {
          mimeType: shape.imagePlate.mimeType,
          pixelWidth: shape.imagePlate.pixelWidth,
          pixelHeight: shape.imagePlate.pixelHeight,
          dataUrlLen: shape.imagePlate.dataUrl.length,
        }
      : undefined,
    importedMesh: mesh
      ? {
          baseWidth: mesh.baseWidth,
          baseDepth: mesh.baseDepth,
          baseHeight: mesh.baseHeight,
          triangleCount: mesh.triangleCount,
          sourceFormat: mesh.sourceFormat,
          positionsLen: mesh.positions.length,
          surface: meshSurfaceKey(mesh),
          indicesLen: mesh.indices?.length ?? 0,
          normalsLen: mesh.normals?.length ?? 0,
          brepStepLen: mesh.brepStep?.length ?? 0,
        }
      : undefined,
    groupedShapes: shape.groupedShapes?.map(shapeFingerprintPayload),
    edgeTreatmentHistory: shape.edgeTreatmentHistory?.map((entry) => ({
      id: entry.id,
      createdAt: entry.createdAt,
      feature: entry.feature,
      before: shapeFingerprintPayload(entry.before),
    })),
    // Settings-only edits (laser job, thread or bin settings, turning a step off) change none of
    // the fields above, so without these the edit was never saved and Undo skipped it.
    laserJob: shape.laserJob,
    suppressed: shape.suppressed || undefined,
    threadSpec: shape.threadSpec,
    threadFeatures: shape.threadFeatures,
    threadHistory: shape.threadHistory?.map((entry) => ({
      ...entry,
      before: shapeFingerprintPayload(entry.before),
    })),
    gridfinityBin: shape.gridfinityBin,
    gridfinityBaseplate: shape.gridfinityBaseplate,
    gridfinityBuilt: shape.gridfinityBuilt,
    loftBuilt: shape.loftBuilt,
    sketchRevolveAxis: shape.sketchRevolveAxis,
    featureBase: shape.featureBase ? shapeFingerprintPayload(shape.featureBase) : undefined,
    splitFrom: shape.splitFrom ? { ...shape.splitFrom, source: shape.splitFrom.source ? shapeFingerprintPayload(shape.splitFrom.source) : undefined } : undefined,
    cadDisplayEdgesLength: shape.cadDisplayEdges?.length ?? 0,
    source3mfKey: shape.source3mfKey,
  };
}

/**
 * Strip evaluated CSG mesh caches and relocate import tessellation / brepStep into
 * `vault` so undo snapshots stay small. Children + csg meta remain the source of truth
 * for boolean bodies; imports are restored via {@link expandHistoryShapes}.
 *
 * IMPORTANT: never use compacted history shapes as the live scene / project
 * `shapes` payload without expanding the vault first.
 */
export function compactHistoryShape(
  shape: WorkplaneShape,
  vault: EditorHistoryMeshVault = {},
  path = shape.id,
): WorkplaneShape {
  const groupedShapes = shape.groupedShapes?.map((child, index) =>
    compactHistoryShape(child, vault, `${path}/${child.id || index}`),
  );
  let next: WorkplaneShape = groupedShapes ? { ...shape, groupedShapes } : { ...shape };
  if (next.source3mf) {
    remember3mfPackage(next.source3mf);
    next = { ...next, source3mf: undefined, source3mfKey: next.source3mf.key };
  }

  if (next.edgeTreatmentHistory?.length) {
    next = {
      ...next,
      edgeTreatmentHistory: next.edgeTreatmentHistory.map((entry, index) => ({
        ...entry,
        before: compactHistoryShape(entry.before, vault, `${path}/edgeBefore/${index}/${entry.before.id}`),
      })),
    };
  }
  if (next.featureBase) {
    next = { ...next, featureBase: compactHistoryShape(next.featureBase, vault, `${path}/featureBase/${next.featureBase.id}`) };
  }
  if (next.splitFrom?.source) {
    next = { ...next, splitFrom: { ...next.splitFrom, source: compactHistoryShape(next.splitFrom.source, vault, `${path}/splitFrom/${next.splitFrom.source.id}`) } };
  }

  const op = next.csg?.op;
  if (next.csg && next.groupedShapes?.length && op && op !== "assemble" && next.importedMesh) {
    // Vault tessellation + baked STEP so undo can restore instantly. Remeshing every boolean
    // body on undo/redo was the main source of multi-second history stalls.
    const mesh = next.importedMesh;
    const hasTessellation = mesh.positions.length >= 9;
    if (hasTessellation || mesh.brepStep) {
      vault[meshVaultKey(path)] = {
        positions: mesh.positions,
        ...(mesh.indices ? { indices: mesh.indices } : {}),
        ...(mesh.normals ? { normals: mesh.normals } : {}),
        ...(mesh.brepStep ? { brepStep: mesh.brepStep } : {}),
      };
    }
    next = {
      ...next,
      importedMesh: {
        positions: [],
        baseWidth: mesh.baseWidth,
        baseDepth: mesh.baseDepth,
        baseHeight: mesh.baseHeight,
        triangleCount: hasTessellation ? mesh.triangleCount : 0,
        sourceFormat: mesh.sourceFormat,
        ...(mesh.lost ? { lost: mesh.lost } : {}),
      },
      // Keep a live dirty flag so an unevaluated boolean still remeshes on restore.
      csg: { ...next.csg, dirty: hasTessellation ? Boolean(next.csg.dirty) : true },
    };
    return next;
  }

  if (next.importedMesh && (next.importedMesh.positions.length >= 9 || next.importedMesh.brepStep)) {
    const mesh = next.importedMesh;
    vault[meshVaultKey(path)] = {
      positions: mesh.positions,
      ...(mesh.indices ? { indices: mesh.indices } : {}),
      ...(mesh.normals ? { normals: mesh.normals } : {}),
      ...(mesh.brepStep ? { brepStep: mesh.brepStep } : {}),
    };
    next = {
      ...next,
      importedMesh: {
        positions: [],
        baseWidth: mesh.baseWidth,
        baseDepth: mesh.baseDepth,
        baseHeight: mesh.baseHeight,
        triangleCount: mesh.triangleCount,
        sourceFormat: mesh.sourceFormat,
        ...(mesh.lost ? { lost: mesh.lost } : {}),
      },
    };
  }

  return next;
}

export function compactHistoryShapes(
  shapes: WorkplaneShape[],
  vault: EditorHistoryMeshVault = {},
): WorkplaneShape[] {
  return shapes.map((shape) => compactHistoryShape(shape, vault, shape.id));
}

/** Reattach vaulted mesh payloads onto compacted history shapes. */
export function expandHistoryShapes(
  shapes: WorkplaneShape[],
  vault: EditorHistoryMeshVault | undefined,
): WorkplaneShape[] {
  const expand = (shape: WorkplaneShape, path: string): WorkplaneShape => {
    const groupedShapes = shape.groupedShapes?.map((child, index) =>
      expand(child, `${path}/${child.id || index}`),
    );
    let next: WorkplaneShape = groupedShapes ? { ...shape, groupedShapes } : { ...shape };
    if (!next.source3mf && next.source3mfKey) {
      const source = lookup3mfPackage(next.source3mfKey);
      if (source) next = { ...next, source3mf: source };
    }

    if (next.edgeTreatmentHistory?.length) {
      next = {
        ...next,
        edgeTreatmentHistory: next.edgeTreatmentHistory.map((entry, index) => ({
          ...entry,
          before: expand(entry.before, `${path}/edgeBefore/${index}/${entry.before.id}`),
        })),
      };
    }
    if (next.featureBase) {
      next = { ...next, featureBase: expand(next.featureBase, `${path}/featureBase/${next.featureBase.id}`) };
    }
    if (next.splitFrom?.source) {
      next = { ...next, splitFrom: { ...next.splitFrom, source: expand(next.splitFrom.source, `${path}/splitFrom/${next.splitFrom.source.id}`) } };
    }

    const blob = vault?.[meshVaultKey(path)];
    if (blob && next.importedMesh) {
      next = {
        ...next,
        importedMesh: {
          ...next.importedMesh,
          positions: blob.positions,
          ...(blob.indices ? { indices: blob.indices } : {}),
          ...(blob.normals ? { normals: blob.normals } : {}),
          ...(blob.brepStep ? { brepStep: blob.brepStep } : {}),
          ...(blob.lost ? { lost: blob.lost } : {}),
          triangleCount:
            next.importedMesh.triangleCount > 0
              ? next.importedMesh.triangleCount
              : importedMeshTriangleCount(blob),
        },
      };
    }
    return next;
  };

  return shapes.map((shape) => expand(shape, shape.id));
}

export function historyShapeNeedsRemesh(shape: WorkplaneShape): boolean {
  const op = shape.csg?.op;
  if (!shape.csg || !shape.groupedShapes?.length || !op || op === "assemble") return false;
  const pictureMissing = !shape.importedMesh || shape.importedMesh.positions.length < 9;
  // A stored solid is this undo step. Rebuilding it from the children drops the
  // fillet, and the next edit then sews the picture.
  if (shape.cadBrep || shape.importedMesh?.brepStep) return pictureMissing;
  if (shape.csg.dirty) return true;
  return pictureMissing;
}

/** Project-load heal only — a dirty flag with a usable mesh must not remesh (that snaps moved groups back). */
export function historyShapeMissingTessellation(shape: WorkplaneShape): boolean {
  const op = shape.csg?.op;
  if (!shape.csg || !shape.groupedShapes?.length || !op || op === "assemble") return false;
  return !shape.importedMesh || shape.importedMesh.positions.length < 9;
}

export function serializedSceneSignature(shapes: WorkplaneShape[]) {
  const serialized = JSON.stringify(shapes.map(shapeFingerprintPayload));
  let hashA = 2166136261;
  let hashB = 5381;
  for (let index = 0; index < serialized.length; index += 1) {
    const code = serialized.charCodeAt(index);
    hashA = Math.imul(hashA ^ code, 16777619);
    hashB = Math.imul(hashB, 33) ^ code;
  }
  return {
    fingerprint: `${serialized.length}:${hashA >>> 0}:${hashB >>> 0}`,
    estimatedBytes: serialized.length * 2,
  };
}

export function projectShapesFingerprint(shapes: WorkplaneShape[]) {
  return serializedSceneSignature(shapes).fingerprint;
}

function meshBlobBytes(blob: EditorHistoryMeshVault[string]) {
  return blob.positions.length * 8
    + (blob.indices?.length ?? 0) * 4
    + (blob.normals?.length ?? 0) * 8
    + (blob.brepStep?.length ?? 0);
}

function estimateHistoryEntryBytes(shapes: WorkplaneShape[], vault: EditorHistoryMeshVault) {
  let bytes = serializedSceneSignature(shapes).estimatedBytes;
  for (const blob of Object.values(vault)) bytes += meshBlobBytes(blob);
  return bytes;
}

const largeTexts = new WeakMap<EditorHistoryEntry, string[]>();

/** Exact solids and pictures a step holds in its shapes. The estimate per step leaves them out. */
function largeTextsOf(entry: EditorHistoryEntry) {
  const known = largeTexts.get(entry);
  if (known) return known;
  const found: string[] = [];
  const walk = (shape: WorkplaneShape) => {
    for (const text of [shape.cadBrep, shape.reshapeBrep, shape.imagePlate?.dataUrl]) {
      if (text && text.length > 1024) found.push(text);
    }
    shape.groupedShapes?.forEach(walk);
    shape.edgeTreatmentHistory?.forEach((step) => walk(step.before));
    shape.threadHistory?.forEach((step) => walk(step.before));
    if (shape.featureBase) walk(shape.featureBase);
    if (shape.splitFrom?.source) walk(shape.splitFrom.source);
  };
  entry.shapes.forEach(walk);
  largeTexts.set(entry, found);
  return found;
}

/**
 * Bytes the history actually holds. Entries only shallow-copy shapes, so an
 * imported mesh that never changed is one array shared by every entry; counting
 * it per entry made a 1M-triangle STL look like 72 MB × N and trimmed undo to
 * two steps after the first edit.
 */
export function estimateHistoryBytes(entries: readonly EditorHistoryEntry[]) {
  const seen = new Set<ArrayLike<number>>();
  // A solid that did not change is one text shared by every step, so it counts once.
  const seenTexts = new Set<string>();
  let total = 0;
  for (const entry of entries) {
    for (const text of largeTextsOf(entry)) {
      if (seenTexts.has(text)) continue;
      seenTexts.add(text);
      total += text.length;
    }
    let vaultBytes = 0;
    for (const blob of Object.values(entry.meshVault ?? {})) {
      if (seen.has(blob.positions)) continue;
      seen.add(blob.positions);
      vaultBytes += meshBlobBytes(blob);
    }
    // estimatedBytes already includes this entry's vault; swap it for the deduped share.
    let ownVault = 0;
    for (const blob of Object.values(entry.meshVault ?? {})) ownVault += meshBlobBytes(blob);
    total += Math.max(0, entry.estimatedBytes - ownVault) + vaultBytes;
  }
  return total;
}

export function editorHistoryEntry(shapes: WorkplaneShape[], selectedIds: string[], label?: string): EditorHistoryEntry {
  const liveCanonical = shapes.map(canonicalizeShape);
  // Fingerprint the live scene before stripping meshes so undo dedupe stays accurate.
  const signature = serializedSceneSignature(liveCanonical);
  const vault: EditorHistoryMeshVault = {};
  const canonicalShapes = compactHistoryShapes(liveCanonical, vault);
  const validSelection = selectedIds.filter((id, index) => selectedIds.indexOf(id) === index && canonicalShapes.some((shape) => shape.id === id));
  return {
    shapes: canonicalShapes,
    selectedIds: validSelection,
    fingerprint: signature.fingerprint,
    estimatedBytes: estimateHistoryEntryBytes(canonicalShapes, vault),
    ...(Object.keys(vault).length ? { meshVault: vault } : {}),
    ...(label?.trim() ? { label: label.trim() } : {}),
  };
}

export function boundedEditorHistory(entries: EditorHistoryEntry[]) {
  const bounded = entries.slice(-MAX_EDITOR_HISTORY_ENTRIES);
  // Dropping the oldest entry may or may not free its meshes (a later entry can
  // still reference the same arrays), so re-measure after each removal.
  while (bounded.length > 2 && estimateHistoryBytes(bounded) > MAX_EDITOR_HISTORY_BYTES) {
    bounded.shift();
  }
  return bounded;
}

/** The steps nearest the one being shown that fit, so a design opened part-way back keeps its redo. */
function boundedHistoryAround(entries: EditorHistoryEntry[], index: number) {
  const kept = entries.slice();
  let at = index;
  const dropFarthest = () => {
    if (at >= kept.length - 1 - at) {
      kept.shift();
      at -= 1;
    } else {
      kept.pop();
    }
  };
  while (kept.length > MAX_EDITOR_HISTORY_ENTRIES) dropFarthest();
  while (kept.length > 2 && estimateHistoryBytes(kept) > MAX_EDITOR_HISTORY_BYTES) dropFarthest();
  return { entries: kept, index: at };
}

export function appendEditorHistorySnapshot(entries: EditorHistoryEntry[], requestedIndex: number, entry: EditorHistoryEntry) {
  const index = Math.min(Math.max(0, requestedIndex), Math.max(0, entries.length - 1));
  const current = entries[index];
  // A switch between 3D print and Laser cut leaves the parts alone, so the step after one is
  // the same scene unless a part really changed.
  const sameScene = current && (
    current.fingerprint === entry.fingerprint
    || (!entry.designKind && current.designKind && current.fingerprint === `${entry.fingerprint}#kind:${current.designKind}`)
  );
  if (current && sameScene) {
    const selectionChanged = current.selectedIds.join("\0") !== entry.selectedIds.join("\0");
    return {
      entries: selectionChanged ? entries.map((candidate, candidateIndex) => candidateIndex === index ? { ...candidate, selectedIds: entry.selectedIds } : candidate) : entries,
      index,
      changed: false,
    };
  }

  const nextEntries = boundedEditorHistory([...entries.slice(0, index + 1), entry]);
  return { entries: nextEntries, index: nextEntries.length - 1, changed: true };
}

export function historyStepLabel(entry: Pick<EditorHistoryEntry, "label">, index: number) {
  const label = entry.label?.trim();
  if (label) return label;
  return index === 0 ? "Start" : `Step ${index + 1}`;
}

/**
 * A design saved by an older Mintr has fingerprints worked out another way. Bring them up to date
 * once, or every later save and undo would take each step for a changed one.
 */
function withCurrentFingerprints(entries: EditorHistoryEntry[], index: number, current: string) {
  const suffix = (entry: EditorHistoryEntry) => entry.designKind ? `#kind:${entry.designKind}` : "";
  if (entries[index].fingerprint === current + suffix(entries[index])) return entries;
  return entries.map((entry) => ({
    ...entry,
    fingerprint: projectShapesFingerprint(expandHistoryShapes(entry.shapes, entry.meshVault).map(canonicalizeShape)) + suffix(entry),
  }));
}

export function hydrateEditorHistoryState(
  currentShapes: WorkplaneShape[],
  storedEntries: EditorHistoryEntry[] | undefined,
  requestedIndex: number | undefined,
): EditorHistoryState {
  const fallback = editorHistoryEntry(currentShapes, []);
  if (!Array.isArray(storedEntries) || storedEntries.length === 0) {
    return { entries: [fallback], index: 0 };
  }

  try {
    const normalized = storedEntries.map((entry) => {
      // Prefer already-compacted entries (with vault) — avoid re-walking every mesh.
      if (
        entry
        && typeof entry.fingerprint === "string"
        && Array.isArray(entry.shapes)
        && typeof entry.estimatedBytes === "number"
      ) {
        return {
          shapes: entry.shapes,
          selectedIds: Array.isArray(entry.selectedIds)
            ? entry.selectedIds.filter((id): id is string => typeof id === "string")
            : [],
          fingerprint: entry.fingerprint,
          estimatedBytes: entry.estimatedBytes,
          ...(entry.meshVault ? { meshVault: entry.meshVault } : {}),
          ...(typeof entry.label === "string" && entry.label.trim() ? { label: entry.label.trim() } : {}),
          ...(historyDesignKind(entry.designKind) ? { designKind: historyDesignKind(entry.designKind) } : {}),
        } satisfies EditorHistoryEntry;
      }
      return editorHistoryEntry(
        Array.isArray(entry?.shapes) ? entry.shapes : [],
        Array.isArray(entry?.selectedIds) ? entry.selectedIds.filter((id): id is string => typeof id === "string") : [],
      );
    });
    const index = Number.isInteger(requestedIndex)
      ? Math.min(Math.max(0, requestedIndex as number), normalized.length - 1)
      : normalized.length - 1;
    const cursor = normalized[index];
    if (!cursor) {
      return { entries: [fallback], index: 0 };
    }
    if (cursor.fingerprint !== fallback.fingerprint) {
      const live = expandHistoryShapes(cursor.shapes, cursor.meshVault);
      if (projectShapesFingerprint(live.map(canonicalizeShape)) !== fallback.fingerprint) {
        return { entries: [fallback], index: 0 };
      }
    }

    return boundedHistoryAround(withCurrentFingerprints(normalized, index, fallback.fingerprint), index);
  } catch {
    return { entries: [fallback], index: 0 };
  }
}

export type GroupingMotionKind = "combine" | "separate";

function sceneMotionIds(shapes: WorkplaneShape[]) {
  return shapes.filter((shape) => !shape.construction && !shape.hidden);
}

/** Undo/redo of Group, Tie, Intersect, or Ungroup — not a newly placed solid. */
export function groupingMotionForSceneChange(
  from: WorkplaneShape[],
  to: WorkplaneShape[],
): { ids: string[]; kind: GroupingMotionKind } | null {
  const fromIds = new Set(from.map((shape) => shape.id));
  const toIds = new Set(to.map((shape) => shape.id));
  const appeared = sceneMotionIds(to).filter((shape) => !fromIds.has(shape.id));
  const disappeared = sceneMotionIds(from).filter((shape) => !toIds.has(shape.id));
  if (!appeared.length) return null;

  const appearedGroups = appeared.filter((shape) => (shape.groupedShapes?.length ?? 0) >= 2);
  const disappearedGroups = disappeared.filter((shape) => (shape.groupedShapes?.length ?? 0) >= 2);
  if (appearedGroups.length && disappeared.length >= 2) {
    return { ids: appearedGroups.map((shape) => shape.id), kind: "combine" };
  }
  if (disappearedGroups.length && appeared.length >= 2) {
    const ids = appeared.filter((shape) => !shape.hole).map((shape) => shape.id);
    if (!ids.length) return null;
    return { ids, kind: "separate" };
  }
  return null;
}
