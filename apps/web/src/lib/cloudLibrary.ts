// The part of iCloud sync that isn't a design file: folders, where each design sits, the order
// things are arranged in, designs deleted on one device, and finished tutorials.
//
// It all lives in one small library file in Mintr's iCloud container, outside the folder people
// see. Each device keeps the library as it last agreed with iCloud (the "base"). On each sync it
// compares three versions: the base, this device's, and the one in iCloud. Whatever changed on
// only one side wins. When both changed the same thing, iCloud's wins. No clocks are compared.
//
// Deletes: a design deleted on one device is marked as gone in the library. The other device
// moves its copy into a "Recently deleted" folder there, so it can still be brought back. If that
// device had changed the design meanwhile, it keeps it instead. Moving a design out of
// Recently deleted brings it back on both devices.
//
// Tested on Windows with a pretend iCloud in tests/unit/cloudSync.test.ts.

/** The library as flat keys, so the three-way comparison is the same for everything:
 *  `folder:<id>`, `in:<designId>` (its folder), `order:folders`, `order:projects`,
 *  `order:in:<folderId>`, `gone:<designId>` and `done:<tutorial key>`. */
export type LibraryEntries = Record<string, unknown>;

export type LibraryFolder = { id: string; name: string; createdAt: number; passwordLock: unknown | null };

/** This device's library, as the page has it. */
export type LibraryView = {
  folders: LibraryFolder[];
  /** The folder each design on this device is in, or null for none. */
  placement: Record<string, string | null>;
  order: { folders: string[]; projects: string[]; byFolder: Record<string, string[]> };
  /** Finished tutorials, by the key the page stores them under. */
  done: string[];
};

/** A design deleted on some device: its name (for messages) and when. */
export type Tombstone = { name: string; at: number };

export const LIBRARY_VERSION = 1;

/** Marks of deleted designs are kept this long, then dropped. */
export const GONE_KEEP_MS = 180 * 24 * 60 * 60 * 1000;

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const keys = Object.keys(value as Record<string, unknown>).filter((key) => (value as Record<string, unknown>)[key] !== undefined).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stable((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export function sameJson(a: unknown, b: unknown) {
  return stable(a) === stable(b);
}

/** Three-way merge, key by key. A key missing from a side means "not there". */
export function mergeLibraryEntries(base: LibraryEntries, local: LibraryEntries, remote: LibraryEntries): LibraryEntries {
  const merged: LibraryEntries = {};
  const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)]);
  for (const key of keys) {
    const b = base[key];
    const l = local[key];
    const r = remote[key];
    let pick: unknown;
    if (sameJson(l, r)) pick = l;
    else if (sameJson(l, b)) pick = r; // Changed only in iCloud.
    else if (sameJson(r, b)) pick = l; // Changed only here.
    else pick = r; // Changed on both: iCloud's wins, so both devices settle on the same thing.
    if (pick !== undefined) merged[key] = pick;
  }
  return merged;
}

export function serializeLibrary(entries: LibraryEntries) {
  return JSON.stringify({ version: LIBRARY_VERSION, entries });
}

/** The entries in a library file, `{}` for no file, or null for one this version can't read
 *  (damaged, or from a newer Mintr), which is then left alone. */
export function parseLibrary(text: string | null | undefined): LibraryEntries | null {
  if (text == null || text.trim() === "") return {};
  try {
    const parsed = JSON.parse(text) as { version?: unknown; entries?: unknown };
    if (parsed?.version !== LIBRARY_VERSION || !parsed.entries || typeof parsed.entries !== "object" || Array.isArray(parsed.entries)) return null;
    return parsed.entries as LibraryEntries;
  } catch {
    return null;
  }
}

export function goneIn(entries: LibraryEntries): Map<string, Tombstone> {
  const gone = new Map<string, Tombstone>();
  for (const [key, value] of Object.entries(entries)) {
    if (!key.startsWith("gone:")) continue;
    const mark = value as Partial<Tombstone> | null;
    gone.set(key.slice(5), { name: typeof mark?.name === "string" ? mark.name : "", at: typeof mark?.at === "number" ? mark.at : 0 });
  }
  return gone;
}

function sameList(a: string[], b: string[]) {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

/**
 * This device's order, unless it only differs from the base by things this device doesn't have
 * (designs still on their way, or gone). Then the base is kept as it was, so a half-arrived
 * library never reads as a reorder.
 */
export function stableOrder(local: string[], base: unknown, skip: ReadonlySet<string>) {
  const mine = local.filter((id) => !skip.has(id));
  if (!Array.isArray(base)) return mine;
  const kept = (base as unknown[]).filter((id): id is string => typeof id === "string" && !skip.has(id));
  const here = new Set(mine);
  return sameList(kept.filter((id) => here.has(id)), mine) ? kept : mine;
}

/** This device's library as entries. Things it can't see yet are carried over from the base. */
export function localLibraryEntries(options: {
  view: LibraryView;
  base: LibraryEntries;
  /** The Recently deleted folder here. It and what's in it stay on this device. */
  trashId: string | null;
  /** Ids of the designs on this device. */
  designIds: ReadonlySet<string>;
  /** Designs deleted on this device and not yet marked in the library. */
  deletedHere: Record<string, Tombstone>;
  now: number;
}): LibraryEntries {
  const { view, base, trashId, designIds, deletedHere, now } = options;
  const entries: LibraryEntries = {};
  const gone = new Set<string>();

  // Deleted designs: the marks already agreed on (until they get old), and this device's new ones.
  for (const [id, mark] of goneIn(base)) {
    if (now - mark.at > GONE_KEEP_MS) continue;
    entries[`gone:${id}`] = base[`gone:${id}`];
    gone.add(id);
  }
  for (const [id, mark] of Object.entries(deletedHere)) {
    if (!entries[`gone:${id}`]) entries[`gone:${id}`] = { name: mark.name, at: mark.at };
    gone.add(id);
  }

  for (const folder of view.folders) {
    if (folder.id === trashId) continue;
    entries[`folder:${folder.id}`] = { name: folder.name, createdAt: folder.createdAt, lock: folder.passwordLock ?? null };
  }

  const inTrash = (id: string) => trashId != null && view.placement[id] === trashId;
  for (const [id, folderId] of Object.entries(view.placement)) {
    if (inTrash(id) || gone.has(id)) continue;
    if (folderId) entries[`in:${id}`] = folderId;
  }
  for (const [key, value] of Object.entries(base)) {
    if (!key.startsWith("in:")) continue;
    const id = key.slice(3);
    // Designs not here yet, and designs resting in Recently deleted, keep the folder they had.
    if ((!designIds.has(id) && !deletedHere[id]) || inTrash(id)) entries[key] = value;
  }

  const skip = new Set(gone);
  for (const id of designIds) if (inTrash(id)) skip.add(id);
  if (trashId) skip.add(trashId);
  entries["order:folders"] = stableOrder(view.order.folders, base["order:folders"], skip);
  entries["order:projects"] = stableOrder(view.order.projects, base["order:projects"], skip);
  for (const folder of view.folders) {
    if (folder.id === trashId) continue;
    entries[`order:in:${folder.id}`] = stableOrder(view.order.byFolder[folder.id] ?? [], base[`order:in:${folder.id}`], skip);
  }

  // Finished tutorials only ever add up.
  for (const key of Object.keys(base)) if (key.startsWith("done:")) entries[key] = true;
  for (const key of view.done) entries[`done:${key}`] = true;
  return entries;
}

/** The library entries back as what the page shows. */
export function libraryViewFrom(entries: LibraryEntries): LibraryView {
  const view: LibraryView = { folders: [], placement: {}, order: { folders: [], projects: [], byFolder: {} }, done: [] };
  const ids = (value: unknown) => (Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : []);
  for (const [key, value] of Object.entries(entries)) {
    if (key.startsWith("folder:")) {
      const folder = value as { name?: unknown; createdAt?: unknown; lock?: unknown } | null;
      if (typeof folder?.name !== "string") continue;
      view.folders.push({
        id: key.slice(7),
        name: folder.name,
        createdAt: typeof folder.createdAt === "number" ? folder.createdAt : 0,
        passwordLock: folder.lock ?? null,
      });
    } else if (key.startsWith("in:") && typeof value === "string") {
      view.placement[key.slice(3)] = value;
    } else if (key === "order:folders") {
      view.order.folders = ids(value);
    } else if (key === "order:projects") {
      view.order.projects = ids(value);
    } else if (key.startsWith("order:in:")) {
      view.order.byFolder[key.slice(9)] = ids(value);
    } else if (key.startsWith("done:") && value === true) {
      view.done.push(key.slice(5));
    }
  }
  view.folders.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  return view;
}

// ---- What the page keeps on this device for the library ----

/** Designs deleted on this device that the library doesn't know about yet. */
export const CLOUD_DELETED_KEY = "mintr:cloudDeleted";
/** The id of this device's Recently deleted folder. */
export const CLOUD_TRASH_FOLDER_KEY = "mintr:cloudTrashFolder";
export const RECENTLY_DELETED_NAME = "Recently deleted";

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "getItem" | "setItem">;

export function readDeletedHere(storage: ReadStorage | undefined): Record<string, Tombstone> {
  try {
    const parsed = JSON.parse(storage?.getItem(CLOUD_DELETED_KEY) ?? "{}") as Record<string, Partial<Tombstone>>;
    const marks: Record<string, Tombstone> = {};
    for (const [id, mark] of Object.entries(parsed ?? {})) {
      if (mark && typeof mark.at === "number") marks[id] = { name: typeof mark.name === "string" ? mark.name : "", at: mark.at };
    }
    return marks;
  } catch {
    return {};
  }
}

export function noteDeletedHere(storage: WriteStorage | undefined, id: string, name: string, at: number) {
  try {
    storage?.setItem(CLOUD_DELETED_KEY, JSON.stringify({ ...readDeletedHere(storage), [id]: { name, at } }));
  } catch {
    // Without the note the design stays on the other device.
  }
}

export function forgetDeletedHere(storage: WriteStorage | undefined, ids: string[]) {
  try {
    const marks = readDeletedHere(storage);
    for (const id of ids) delete marks[id];
    storage?.setItem(CLOUD_DELETED_KEY, JSON.stringify(marks));
  } catch {
    // Sent again next time; harmless.
  }
}

/** Finished tutorials, by their storage key (see introProject.ts). */
export function finishedTutorialKeys(storage: Pick<Storage, "length" | "key" | "getItem"> | undefined): string[] {
  const keys: string[] = [];
  if (!storage) return keys;
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key && (key === "peakcad:lessonDone" || key.startsWith("peakcad:tutorialDone:")) && storage.getItem(key) === "1") keys.push(key);
    }
  } catch {
    // None this time.
  }
  return keys.sort();
}

/** Only tutorial keys are ever written from the library. */
export function isTutorialDoneKey(key: string) {
  return key === "peakcad:lessonDone" || /^peakcad:tutorialDone:[\w:-]{1,120}$/.test(key);
}
