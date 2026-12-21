import { createLocalId } from "@/lib/localIds";
import { sceneShape } from "@/lib/shapeCatalog";
import { canonicalizeShape } from "@/lib/workplaneShapes";
import { hydrateClipboardShape, jsonSafeShape } from "@/lib/shapeJson";
import type { SketchPlane, WorkplaneShape } from "@/types/sketchforge";

export const SHARED_CLIPBOARD_STORAGE_KEY = "sketchForge.clipboard";
export const SYSTEM_CLIPBOARD_PREFIX = "SKETCHFORGE3D/1\n";
/** When the newest copy was made and where it is, so an older one left in another store is never pasted. */
const CLIPBOARD_STAMP_KEY = "sketchForge.clipboard.newest";
const CLIPBOARD_DB_NAME = "sketchForge.clipboard";
const CLIPBOARD_DB_VERSION = 1;
const CLIPBOARD_STORE_NAME = "payload";
const CLIPBOARD_RECORD_KEY = "current";

type ClipboardRecord = {
  id: typeof CLIPBOARD_RECORD_KEY;
  copiedAt: number;
  shapes: WorkplaneShape[];
};

export { hydrateClipboardShape, jsonSafeShape };

function isClipboardShape(value: unknown): value is Partial<WorkplaneShape> & Pick<WorkplaneShape, "name" | "kind" | "color"> {
  if (!value || typeof value !== "object") return false;
  const shape = value as Partial<WorkplaneShape>;
  return typeof shape.name === "string" && typeof shape.kind === "string" && typeof shape.color === "string";
}

export function parseClipboardShapes(serialized: string): WorkplaneShape[] {
  try {
    const parsed = JSON.parse(serialized) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry) => {
      if (!isClipboardShape(entry)) return [];
      return [hydrateClipboardShape(sceneShape(entry))];
    });
  } catch {
    return [];
  }
}

export function serializeClipboardShapes(shapes: WorkplaneShape[]): string {
  return JSON.stringify(shapes.map(jsonSafeShape));
}

function rewriteSketchPlane(plane: SketchPlane | undefined, idMap: Map<string, string>): SketchPlane | undefined {
  if (!plane?.hostShapeId) return plane;
  const mapped = idMap.get(plane.hostShapeId);
  return mapped ? { ...plane, hostShapeId: mapped } : plane;
}

function collectShapeIds(shape: WorkplaneShape, ids: Set<string>) {
  ids.add(shape.id);
  shape.groupedShapes?.forEach((child) => collectShapeIds(child, ids));
  shape.edgeTreatmentHistory?.forEach((entry) => collectShapeIds(entry.before, ids));
  shape.threadHistory?.forEach((entry) => collectShapeIds(entry.before, ids));
  if (shape.featureBase) collectShapeIds(shape.featureBase, ids);
  if (shape.splitFrom?.source) collectShapeIds(shape.splitFrom.source, ids);
}

function remapShapeTree(shape: WorkplaneShape, idMap: Map<string, string>, sketchMap: Map<string, string>): WorkplaneShape {
  const nextId = idMap.get(shape.id) ?? shape.id;
  const nextSketchId = shape.sketchId
    ? sketchMap.get(shape.sketchId) ?? shape.sketchId
    : undefined;
  const nextDocId = shape.sketchDoc?.id
    ? sketchMap.get(shape.sketchDoc.id) ?? nextSketchId ?? shape.sketchDoc.id
    : undefined;
  return {
    ...shape,
    id: nextId,
    sketchId: nextSketchId ?? shape.sketchId,
    sketchPlane: rewriteSketchPlane(shape.sketchPlane, idMap),
    sketchProfile: shape.sketchProfile
      ? {
          ...shape.sketchProfile,
          sketchPlane: rewriteSketchPlane(shape.sketchProfile.sketchPlane, idMap),
        }
      : shape.sketchProfile,
    sketchDoc: shape.sketchDoc
      ? {
          ...shape.sketchDoc,
          id: nextDocId ?? shape.sketchDoc.id,
          plane: rewriteSketchPlane(shape.sketchDoc.plane, idMap) ?? shape.sketchDoc.plane,
        }
      : shape.sketchDoc,
    groupedShapes: shape.groupedShapes?.map((child) => remapShapeTree(child, idMap, sketchMap)),
    edgeTreatmentHistory: shape.edgeTreatmentHistory?.map((entry) => ({
      ...entry,
      id: createLocalId("edge-history"),
      before: remapShapeTree(entry.before, idMap, sketchMap),
    })),
    threadHistory: shape.threadHistory?.map((entry) => ({
      ...entry,
      id: createLocalId("thread-history"),
      before: remapShapeTree(entry.before, idMap, sketchMap),
    })),
    featureBase: shape.featureBase ? remapShapeTree(shape.featureBase, idMap, sketchMap) : undefined,
    splitFrom: shape.splitFrom ? { ...shape.splitFrom, source: shape.splitFrom.source ? remapShapeTree(shape.splitFrom.source, idMap, sketchMap) : undefined } : undefined,
  };
}

function deepCloneShapes(shapes: WorkplaneShape[]): WorkplaneShape[] {
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(shapes);
    } catch {
      // Fall through to JSON for values structuredClone rejects.
    }
  }
  return parseClipboardShapes(serializeClipboardShapes(shapes));
}

/**
 * Fresh ids for a paste, including nested group children, fillet/chamfer
 * snapshots, and sketch-host links — so Ungroup in the destination project
 * works the same as in the source.
 */
/**
 * How many 12 mm diagonal steps to move a paste so it does not land on an earlier paste of the
 * same shapes. The first free step wins; the lead shape decides.
 */
export function pasteOffsetSteps(pasted: WorkplaneShape[], existing: WorkplaneShape[], step = 12): number {
  const lead = pasted[0];
  if (!lead) return 1;
  for (let count = 1; count < 200; count += 1) {
    const x = lead.x + step * count;
    const z = lead.z + step * count;
    const taken = existing.some((shape) => shape.kind === lead.kind && Math.abs(shape.x - x) < 0.01 && Math.abs(shape.z - z) < 0.01);
    if (!taken) return count;
  }
  return 1;
}

export function cloneShapesForPaste(shapes: WorkplaneShape[]): WorkplaneShape[] {
  const cloned = deepCloneShapes(shapes).map(hydrateClipboardShape);
  const idMap = new Map<string, string>();
  const sketchMap = new Map<string, string>();
  const ids = new Set<string>();
  cloned.forEach((shape) => collectShapeIds(shape, ids));
  ids.forEach((id) => idMap.set(id, createLocalId(`${id}-paste`)));
  cloned.forEach((shape) => collectSketchIds(shape, sketchMap));

  return relinkCopiedPatterns(
    cloned.map((shape) => {
      // A pasted laser part is its own part; Update from model would otherwise delete it.
      // A copy of a split piece is a part of its own, not another piece to join back.
      const { laserLink: _unlinked, splitFrom: _unsplit, ...plain } = remapShapeTree(shape, idMap, sketchMap);
      return canonicalizeShape(plain);
    }),
    idMap,
  );
}

function collectSketchIds(shape: WorkplaneShape, sketchMap: Map<string, string>) {
  if (shape.sketchId && !sketchMap.has(shape.sketchId)) {
    sketchMap.set(shape.sketchId, createLocalId("sketch"));
  }
  if (shape.sketchDoc?.id && !sketchMap.has(shape.sketchDoc.id)) {
    sketchMap.set(shape.sketchDoc.id, shape.sketchId ? sketchMap.get(shape.sketchId)! : createLocalId("sketch"));
  }
  shape.groupedShapes?.forEach((child) => collectSketchIds(child, sketchMap));
  shape.edgeTreatmentHistory?.forEach((entry) => collectSketchIds(entry.before, sketchMap));
  shape.threadHistory?.forEach((entry) => collectSketchIds(entry.before, sketchMap));
  if (shape.featureBase) collectSketchIds(shape.featureBase, sketchMap);
  if (shape.splitFrom?.source) collectSketchIds(shape.splitFrom.source, sketchMap);
}

/**
 * Copied pattern members must never share a pattern with the shapes they came from, or the next
 * rebuild treats the copy as the pattern and drops the original. A copy that brings its pattern's
 * source along becomes a new pattern of its own; any other copied member becomes a plain shape.
 */
function relinkCopiedPatterns(copies: WorkplaneShape[], idMap: ReadonlyMap<string, string>): WorkplaneShape[] {
  const copiedIds = new Set(copies.map((shape) => shape.id));
  const featureMap = new Map<string, string>();
  return copies.map((shape) => {
    const feature = shape.patternFeature;
    if (!feature) return shape;
    const sourceId = idMap.get(feature.sourceId);
    if (!sourceId || !copiedIds.has(sourceId)) {
      const { patternFeature: _dropped, ...plain } = shape;
      return plain;
    }
    let featureId = featureMap.get(feature.id);
    if (!featureId) {
      featureId = createLocalId("pattern");
      featureMap.set(feature.id, featureId);
    }
    return { ...shape, patternFeature: { ...feature, id: featureId, sourceId } };
  });
}

/**
 * A Duplicate of one part: fresh ids for the part, every part inside it and its sketches, so
 * editing the copy never reaches the original. Meshes stay shared, since they are never changed in
 * place. A duplicate is a plain part even when the original belongs to a pattern.
 */
export function duplicateShapeWithFreshIds(shape: WorkplaneShape, id: string): WorkplaneShape {
  const idMap = new Map<string, string>();
  const sketchMap = new Map<string, string>();
  const ids = new Set<string>();
  collectShapeIds(shape, ids);
  ids.forEach((entry) => idMap.set(entry, entry === shape.id ? id : createLocalId(`${entry}-copy`)));
  collectSketchIds(shape, sketchMap);
  // A copy is its own part: not a pattern member, and not a laser part Update from model remakes.
  const { patternFeature: _dropped, laserLink: _unlinked, splitFrom: _unsplit, ...copy } = remapShapeTree(shape, idMap, sketchMap);
  return { ...copy, importedMesh: shape.importedMesh ? { ...shape.importedMesh } : shape.importedMesh };
}

function copyTextWithSelectionFallback(value: string) {
  if (typeof document === "undefined" || typeof document.execCommand !== "function") return;
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.readOnly = true;
  textarea.setAttribute("aria-hidden", "true");
  textarea.style.position = "fixed";
  textarea.style.left = "-10000px";
  textarea.style.top = "0";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    document.execCommand("copy");
  } catch {
    // The modern Clipboard API below may still succeed.
  }
  textarea.remove();
  previousFocus?.focus({ preventScroll: true });
}

function openClipboardDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !window.indexedDB) {
      reject(new Error("Clipboard storage is unavailable"));
      return;
    }
    const request = window.indexedDB.open(CLIPBOARD_DB_NAME, CLIPBOARD_DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(CLIPBOARD_STORE_NAME)) {
        database.createObjectStore(CLIPBOARD_STORE_NAME, { keyPath: "id" });
      }
    };
    request.onerror = () => reject(request.error ?? new Error("Could not open clipboard storage"));
    request.onsuccess = () => resolve(request.result);
  });
}

async function writeClipboardIdb(shapes: WorkplaneShape[], copiedAt: number): Promise<void> {
  const database = await openClipboardDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(CLIPBOARD_STORE_NAME, "readwrite");
    transaction.objectStore(CLIPBOARD_STORE_NAME).put({
      id: CLIPBOARD_RECORD_KEY,
      copiedAt,
      shapes,
    } satisfies ClipboardRecord);
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error("Could not save clipboard"));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error ?? new Error("Could not save clipboard"));
    };
  });
}

async function readClipboardIdb(newerThan: number): Promise<WorkplaneShape[]> {
  if (typeof window === "undefined" || !window.indexedDB) return [];
  try {
    const database = await openClipboardDb();
    return await new Promise<WorkplaneShape[]>((resolve, reject) => {
      const transaction = database.transaction(CLIPBOARD_STORE_NAME, "readonly");
      const request = transaction.objectStore(CLIPBOARD_STORE_NAME).get(CLIPBOARD_RECORD_KEY);
      request.onerror = () => reject(request.error ?? new Error("Could not load clipboard"));
      request.onsuccess = () => {
        const record = request.result as ClipboardRecord | undefined;
        resolve(Array.isArray(record?.shapes) && (record.copiedAt ?? 0) >= newerThan ? record.shapes.map(hydrateClipboardShape) : []);
      };
      transaction.oncomplete = () => database.close();
      transaction.onerror = () => {
        database.close();
        reject(transaction.error ?? new Error("Could not load clipboard"));
      };
    });
  } catch {
    return [];
  }
}

export function readSharedClipboard(): WorkplaneShape[] {
  if (typeof window === "undefined") return [];
  return parseClipboardShapes(window.localStorage.getItem(SHARED_CLIPBOARD_STORAGE_KEY) ?? "[]");
}

export async function readSystemClipboard(): Promise<WorkplaneShape[]> {
  if (typeof navigator === "undefined" || !navigator.clipboard?.readText) return [];
  try {
    const value = await navigator.clipboard.readText();
    return value.startsWith(SYSTEM_CLIPBOARD_PREFIX)
      ? parseClipboardShapes(value.slice(SYSTEM_CLIPBOARD_PREFIX.length))
      : [];
  } catch {
    return [];
  }
}

const LOCAL_COPY_LIMIT = 5_000_000;

type ClipboardStamp = { at: number; idb: boolean; local: boolean };

/** This window's own last copy. It needs no storage, so a full disk can't lose it. */
let copiedHere: { at: number; shapes: WorkplaneShape[] } | null = null;

function readClipboardStamp(): ClipboardStamp | null {
  try {
    const stamp = JSON.parse(window.localStorage.getItem(CLIPBOARD_STAMP_KEY) ?? "null") as ClipboardStamp | null;
    return stamp && Number.isFinite(stamp.at) ? stamp : null;
  } catch {
    return null;
  }
}

function writeClipboardStamp(stamp: ClipboardStamp) {
  try {
    window.localStorage.setItem(CLIPBOARD_STAMP_KEY, JSON.stringify(stamp));
  } catch {
    // Storage is blocked: this window still has its own copy.
  }
}

export async function writeShapeClipboard(shapes: WorkplaneShape[]): Promise<void> {
  // Two copies in the same millisecond still have an order.
  const at = Math.max(Date.now(), (copiedHere?.at ?? 0) + 1);
  copiedHere = { at, shapes };
  let idb = true;
  // Storing makes its own copy, so the parts are not copied here first.
  const forStore = typeof structuredClone === "function" ? shapes : shapes.map(jsonSafeShape);
  try {
    await writeClipboardIdb(forStore, at);
  } catch {
    idb = false;
    // localStorage / system clipboard still carry small copies.
  }
  // A newer copy was made while this one was being stored.
  if (copiedHere.at !== at) return;
  const serialized = serializeClipboardShapes(shapes);
  if (typeof window !== "undefined") {
    // Stamped first, so another window that hears of the copy already knows where to look.
    writeClipboardStamp({ at, idb, local: false });
    try {
      // Browsers keep about 5 MB here, so a big copy is not worth handing over.
      if (serialized.length > LOCAL_COPY_LIMIT) throw new Error("Too big for local storage");
      window.localStorage.setItem(SHARED_CLIPBOARD_STORAGE_KEY, serialized);
      writeClipboardStamp({ at, idb, local: true });
    } catch {
      try {
        window.localStorage.setItem(SHARED_CLIPBOARD_STORAGE_KEY, JSON.stringify({ v: 2, via: "idb" }));
      } catch {
        // IndexedDB still holds the full group tree.
      }
    }
  }
  const systemPayload = `${SYSTEM_CLIPBOARD_PREFIX}${serialized}`;
  const modern = typeof navigator !== "undefined" && Boolean(navigator.clipboard?.writeText);
  // The old way lays the text out on the page, which stalls the window for a big scan.
  if (!modern || systemPayload.length <= LOCAL_COPY_LIMIT) copyTextWithSelectionFallback(systemPayload);
  if (modern) {
    void navigator.clipboard.writeText(systemPayload).catch(() => {
      // Same-origin tabs still have IndexedDB + local-storage fallbacks.
    });
  }
}

export async function readShapeClipboard(): Promise<WorkplaneShape[]> {
  const stamp = typeof window === "undefined" ? null : readClipboardStamp();
  // Nothing newer was copied in another window.
  if (copiedHere && copiedHere.at >= (stamp?.at ?? 0) && copiedHere.shapes.length > 0) return copiedHere.shapes;
  const stored = await readClipboardIdb(stamp?.at ?? 0);
  if (stored.length > 0) return stored;
  if (stamp?.local) {
    const shared = readSharedClipboard();
    if (shared.length > 0) return shared;
  }
  if (typeof navigator !== "undefined") {
    const system = await readSystemClipboard();
    if (system.length > 0) return system;
  }
  return readSharedClipboard();
}
