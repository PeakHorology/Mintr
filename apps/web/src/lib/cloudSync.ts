// Designs kept in step between the iPad and the Mac through Mintr's iCloud Drive folder.
//
// Each design is one .mintr file in iCloud Drive → Mintr. Apple carries the files between
// devices; this file decides what to do with them. The rules, in short:
//   - A design changed here is written up to iCloud a few seconds later.
//   - A file that changed in iCloud is loaded here, if this device has not changed that design too.
//   - If both changed it, both are kept: the other device's version arrives as a copy beside it.
//   - Renaming a design renames its file.
// Folders, order, deleted designs and finished tutorials travel in a small library file; its rules
// are in cloudLibrary.ts.
// Nothing compares clocks between devices. Each device remembers, per design, the file's stamp and
// the design's revision when the two were last the same, and works from that.
//
// The native side is MintrCloud in apps/ipad (AppDelegate.swift). Everything with a decision in it
// lives here, so it can be tested on Windows with a pretend iCloud (tests/unit/cloudSync.test.ts).

import {
  goneIn,
  libraryViewFrom,
  localLibraryEntries,
  mergeLibraryEntries,
  parseLibrary,
  sameJson,
  serializeLibrary,
  type LibraryEntries,
  type LibraryView,
  type Tombstone,
} from "./cloudLibrary";

export const CLOUD_FILE_EXTENSION = ".mintr";

/** One file in the Mintr iCloud folder. `modified` is in milliseconds; it is only ever compared for equality. */
export type CloudEntry = {
  name: string;
  modified: number;
  size: number;
  /** False while iCloud is still bringing the file down. Such files are skipped until it arrives. */
  downloaded: boolean;
  /** iCloud holds other versions of this file that it could not settle itself. */
  conflict?: boolean;
};

/** One of iCloud's own leftover versions. `id` is made from its contents, so it names exactly this version. */
export type CloudConflict = { id: string; text: string };

/** What the native plugin offers. `ifModified` makes a write fail with "changed" if the file moved on. */
export type CloudPlugin = {
  status(): Promise<{ available: boolean; isMac?: boolean }>;
  list(): Promise<{ files: CloudEntry[] }>;
  /** `conflicts` holds the leftover versions that could be read. Any that couldn't stay with iCloud. */
  read(options: { name: string }): Promise<{ text: string; modified: number; conflicts?: CloudConflict[] }>;
  /** `ifModified: null` means the file must not exist yet; a number means it must still have that stamp. */
  write(options: { name: string; text: string; ifModified?: number | null }): Promise<{ modified: number; size: number }>;
  /** Marks these leftover versions of a file as dealt with. Every other version is left alone. */
  resolveConflicts(options: { name: string; ids: string[] }): Promise<unknown>;
  // Added after the first version of the app. Without them, folders, deletes and renames stay put.
  /** The library file. `text` is null when there is none yet; `downloaded` is false while it's still coming down. */
  readLibrary?(): Promise<{ text: string | null; modified: number | null; downloaded: boolean }>;
  writeLibrary?(options: { text: string; ifModified: number | null }): Promise<{ modified: number }>;
  /** Removes a design file, only if it still has that stamp. */
  remove?(options: { name: string; ifModified?: number | null }): Promise<unknown>;
  rename?(options: { from: string; to: string }): Promise<{ modified: number }>;
};

/** A design on this device that can sync. */
export type LocalDesign = { id: string; name: string; revision: number };

/** A file read and understood: which design it is, and how far along. */
export type ReadDesign<T> = { id: string; name: string; revision: number; payload: T };

export type ApplyMode =
  /** A design this device did not have. */
  | "new"
  /** A newer version of a design this device has and did not change. */
  | "update"
  /** The other device's version of a design both changed. Kept beside this one, under a new id. */
  | "copy";

/** What the page provides: its designs, how to write and read them, and how to take one in. */
export type CloudHost<T> = {
  designs(): LocalDesign[];
  /** True while the design is open on screen. It is not replaced under the person. */
  isBusy(id: string): boolean;
  /** The file text to upload, or null to skip it for now (for example, a locked folder whose password is not known). */
  textFor(id: string): Promise<string | null>;
  /** Reads a file's text. Null when it can't be read here (damaged, or locked with an unknown password). */
  read(text: string): Promise<ReadDesign<T> | null>;
  /**
   * Takes a design in. For "copy" the host gives it a new id and name. Returns the id it ended up
   * under once it is saved on this device, or null when it couldn't be. After an id comes back,
   * the version in iCloud may be replaced or cleared.
   */
  apply(design: ReadDesign<T>, mode: ApplyMode): Promise<string | null> | string | null;
  // The library side. All or none.
  library?(): LibraryView;
  /** Shows the library as agreed: folders, which folder each design is in, order, tutorials. */
  applyLibrary?(view: LibraryView): void;
  /** The Recently deleted folder on this device, if there is one. */
  recentlyDeletedFolder?(): string | null;
  /** Moves a design deleted on the other device into Recently deleted (made if needed). */
  moveToRecentlyDeleted?(id: string): void;
  /** Designs deleted on this device that the library doesn't know about yet. */
  deletedHere?(): Record<string, Tombstone>;
  forgetDeletedHere?(ids: string[]): void;
};

/** Per design: the file it lives in, the file's stamp, and the design's revision and name when they last matched. */
export type CloudRecord = { name: string; modified: number; revision: number; title?: string };

export type CloudSyncState = {
  version: 1;
  files: Record<string, CloudRecord>;
  /** The library as it last agreed with iCloud. */
  library?: LibraryEntries;
  /** Designs this device moved into Recently deleted because the other device deleted them. */
  parked?: string[];
};

export type CloudSyncReport = {
  uploaded: string[];
  loaded: string[];
  added: string[];
  /** Designs both devices changed. Each has a copy of the other device's version beside it now. */
  keptBoth: string[];
  /** Files that could not be read here (locked, damaged, or still downloading). */
  skipped: string[];
  /** Designs deleted on the other device, now in Recently deleted here. */
  parked: string[];
  /** Designs deleted on the other device but changed here, so kept on both. */
  keptDeleted: string[];
};

export function emptyCloudSyncState(): CloudSyncState {
  return { version: 1, files: {} };
}

export const CLOUD_SYNC_STATE_KEY = "mintr:cloudSync";

export function loadCloudSyncState(storage: Pick<Storage, "getItem"> | undefined): CloudSyncState {
  try {
    const raw = storage?.getItem(CLOUD_SYNC_STATE_KEY);
    if (!raw) return emptyCloudSyncState();
    const parsed = JSON.parse(raw) as Partial<CloudSyncState>;
    if (parsed?.version !== 1 || !parsed.files || typeof parsed.files !== "object") return emptyCloudSyncState();
    const files: Record<string, CloudRecord> = {};
    for (const [id, record] of Object.entries(parsed.files)) {
      if (record && typeof record.name === "string" && typeof record.modified === "number" && typeof record.revision === "number") {
        files[id] = { name: record.name, modified: record.modified, revision: record.revision };
        if (typeof record.title === "string") files[id].title = record.title;
      }
    }
    const state: CloudSyncState = { version: 1, files };
    if (parsed.library && typeof parsed.library === "object" && !Array.isArray(parsed.library)) state.library = parsed.library;
    if (Array.isArray(parsed.parked)) state.parked = parsed.parked.filter((id): id is string => typeof id === "string");
    return state;
  } catch {
    return emptyCloudSyncState();
  }
}

export function saveCloudSyncState(storage: Pick<Storage, "setItem"> | undefined, state: CloudSyncState) {
  try {
    storage?.setItem(CLOUD_SYNC_STATE_KEY, JSON.stringify(state));
  } catch {
    // Without the record the next run treats every file as new; the "same revision" checks keep that harmless.
  }
}

/** A file name iCloud, Files and Finder all accept, from a design's name. */
export function cloudFileBase(name: string) {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/^[.\s]+|[.\s]+$/g, "").slice(0, 120).trim();
  return cleaned || "Design";
}

/** "Bracket.mintr", or "Bracket 2.mintr" when that's taken. Names compare without case, as on the Mac. */
export function uniqueCloudFileName(name: string, taken: Iterable<string>) {
  const used = new Set(Array.from(taken, (item) => item.toLowerCase()));
  const base = cloudFileBase(name);
  for (let index = 1; ; index += 1) {
    const candidate = `${base}${index === 1 ? "" : ` ${index}`}${CLOUD_FILE_EXTENSION}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/** True when the file name already fits the design's name ("Bracket.mintr" or "Bracket 2.mintr"). */
export function cloudFileFits(fileName: string, designName: string) {
  const base = cloudFileBase(designName).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${base}( \\d+)?\\.mintr$`, "i").test(fileName);
}

/**
 * The design's name when this device and its file last agreed. Records from before names were
 * kept don't have it; then the file's own name tells: a file named after the design here means
 * the name hasn't changed since, and one named otherwise means it was renamed here (null).
 */
export function agreedName(record: CloudRecord, nameHere: string): string | null {
  if (record.title !== undefined) return record.title;
  return cloudFileFits(record.name, nameHere) ? nameHere : null;
}

/** The name a copy of the other device's version gets. */
export function otherDeviceCopyName(name: string) {
  return `${name} (other device)`;
}

/** The id for a copy of the other device's version: the same version always gives the same one. */
export function cloudCopyId(id: string, revision: number) {
  return `${id}-other-${revision}`;
}

/** True when the design list saved on this device has this design in it. */
export function projectListHolds(saved: string | null, id: string) {
  try {
    const list = JSON.parse(saved ?? "[]") as unknown;
    return Array.isArray(list) && list.some((item) => (item as { id?: unknown } | null)?.id === id);
  } catch {
    return false;
  }
}

function isChangedError(error: unknown) {
  const text = error instanceof Error ? `${error.message} ${(error as { code?: unknown }).code ?? ""}` : String(error ?? "");
  return /\bchanged\b/i.test(text);
}

function isDesignFile(name: string) {
  return name.toLowerCase().endsWith(CLOUD_FILE_EXTENSION) && !name.startsWith(".");
}

type LibraryStep = {
  /** Designs marked as deleted. They are neither loaded nor sent up. */
  gone: Set<string>;
  /** The library as agreed, or null when it couldn't be reached this time. */
  view: LibraryView | null;
  /** True when the agreed library differs from what this device showed. */
  changed: boolean;
  /** Designs to move into Recently deleted here. */
  park: string[];
  /** Designs deleted here whose mark is now in the library: their files can go. */
  deleted: string[];
};

/** Agrees the library with iCloud, before any design moves, so nothing deleted comes back. */
async function agreeLibrary<T>(plugin: CloudPlugin, host: CloudHost<T>, state: CloudSyncState, report: CloudSyncReport, now: number): Promise<LibraryStep> {
  const base = state.library ?? {};
  const step: LibraryStep = { gone: new Set(goneIn(base).keys()), view: null, changed: false, park: [], deleted: [] };
  if (!plugin.readLibrary || !plugin.writeLibrary || !host.library || !host.applyLibrary) return step;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    let remote: Awaited<ReturnType<NonNullable<CloudPlugin["readLibrary"]>>>;
    try {
      remote = await plugin.readLibrary();
    } catch {
      return step;
    }
    if (!remote.downloaded) return step; // Still coming down. Next run.
    const remoteEntries = parseLibrary(remote.text);
    if (!remoteEntries) return step; // From a newer Mintr, or damaged: left alone.

    const designs = new Map(host.designs().map((design) => [design.id, design]));
    const trashId = host.recentlyDeletedFolder?.() ?? null;
    const deletedHere = host.deletedHere?.() ?? {};
    const view = host.library();
    const local = localLibraryEntries({ view, base, trashId, designIds: new Set(designs.keys()), deletedHere, now });
    const merged = mergeLibraryEntries(base, local, remoteEntries);

    // Designs marked as deleted that are still here.
    const parked = new Set(state.parked ?? []);
    const park: string[] = [];
    const kept: { id: string; name: string; restored: boolean }[] = [];
    for (const id of goneIn(merged).keys()) {
      const mine = designs.get(id);
      if (!mine || deletedHere[id]) continue;
      if (trashId != null && view.placement[id] === trashId) continue; // Resting in Recently deleted.
      const record = state.files[id];
      const changedHere = !record || record.revision !== mine.revision || agreedName(record, mine.name) !== mine.name;
      if (parked.has(id) || changedHere) {
        // Moved out of Recently deleted, or changed here since: it stays, on both devices.
        delete merged[`gone:${id}`];
        if (local[`in:${id}`] !== undefined) merged[`in:${id}`] = local[`in:${id}`];
        kept.push({ id, name: mine.name, restored: parked.has(id) });
        continue;
      }
      if (host.isBusy(id)) continue; // Open on screen: moved once it's closed.
      park.push(id);
    }

    if (!sameJson(merged, remoteEntries)) {
      try {
        await plugin.writeLibrary({ text: serializeLibrary(merged), ifModified: remote.text == null ? null : remote.modified });
      } catch (error) {
        if (isChangedError(error)) continue; // The other device wrote it meanwhile. Start over.
        return step;
      }
    }

    state.library = merged;
    for (const item of kept) {
      // Sent up again as a new file, since the other device removed its file.
      delete state.files[item.id];
      parked.delete(item.id);
      if (!item.restored) report.keptDeleted.push(item.name);
    }
    state.parked = [...parked];
    const gone = goneIn(merged);
    return {
      gone: new Set(gone.keys()),
      view: libraryViewFrom(merged),
      changed: !sameJson(merged, local),
      park,
      deleted: Object.keys(deletedHere).filter((id) => gone.has(id)),
    };
  }
  return step;
}

/** After the designs have moved: shows the agreed library, files away deleted designs. */
async function finishLibrary<T>(plugin: CloudPlugin, host: CloudHost<T>, state: CloudSyncState, step: LibraryStep, report: CloudSyncReport) {
  if (step.view && (step.changed || report.added.length > 0 || step.park.length > 0)) host.applyLibrary?.(step.view);
  const parked = new Set(state.parked ?? []);
  const names = new Map(host.designs().map((design) => [design.id, design.name]));
  if (host.moveToRecentlyDeleted) {
    for (const id of step.park) {
      host.moveToRecentlyDeleted(id);
      parked.add(id);
      report.parked.push(names.get(id) ?? "");
    }
  }
  for (const id of step.deleted) {
    const record = state.files[id];
    // Only if nobody changed it meanwhile; if the other device did, it keeps the design.
    if (record && plugin.remove) await plugin.remove({ name: record.name, ifModified: record.modified }).catch(() => undefined);
    delete state.files[id];
  }
  if (step.deleted.length) host.forgetDeletedHere?.(step.deleted);
  state.parked = [...parked].filter((id) => names.has(id));
}

/**
 * One full pass: agree folders and deletes, take in what changed in iCloud, then send up what
 * changed here. Returns the new state (the caller saves it) and what happened, for a short message.
 */
export async function runCloudSync<T>(
  plugin: CloudPlugin,
  host: CloudHost<T>,
  start: CloudSyncState,
  now = Date.now(),
): Promise<{ state: CloudSyncState; report: CloudSyncReport }> {
  const state: CloudSyncState = { version: 1, files: { ...start.files } };
  if (start.library) state.library = start.library;
  if (start.parked) state.parked = [...start.parked];
  const report: CloudSyncReport = { uploaded: [], loaded: [], added: [], keptBoth: [], skipped: [], parked: [], keptDeleted: [] };
  const local = () => new Map(host.designs().map((design) => [design.id, design]));
  // Designs taken in on this run. The page may not show their new revision yet, so they are never
  // sent straight back up: that could put the older version over the file just loaded.
  const takenIn = new Set<string>();
  // Designs whose file holds something this device hasn't been able to keep yet: it couldn't be
  // read, or its copy couldn't be saved. Nothing is written over such a file; the next run tries again.
  const held = new Set<string>();

  const library = await agreeLibrary(plugin, host, state, report, now);
  const gone = library.gone;

  const { files } = await plugin.list();
  const byName = new Map(files.filter((file) => isDesignFile(file.name)).map((file) => [file.name.toLowerCase(), file]));
  const ownerOf = (name: string) => Object.entries(state.files).find(([, record]) => record.name.toLowerCase() === name.toLowerCase())?.[0];

  const apply = async (design: ReadDesign<T>, mode: ApplyMode) => {
    try {
      return await host.apply(design, mode);
    } catch {
      return null;
    }
  };

  // Takes in iCloud's own leftover versions of a file as copies, then clears the ones that were
  // saved. One that can't be read or saved yet stays with iCloud and is tried again next run.
  const takeInLeftovers = async (name: string, leftovers: CloudConflict[] | undefined) => {
    const saved: string[] = [];
    for (const { id, text } of leftovers ?? []) {
      const design = await host.read(text).catch(() => null);
      if (!design) continue;
      const copyId = await apply(design, "copy");
      if (!copyId) continue;
      saved.push(id);
      report.keptBoth.push(design.name);
    }
    if (saved.length) await plugin.resolveConflicts({ name, ids: saved }).catch(() => undefined);
  };

  // 1. Pull: files that are new or changed since this device last saw them.
  for (const file of byName.values()) {
    if (!file.downloaded) continue;
    const ownerId = ownerOf(file.name);
    if (ownerId && gone.has(ownerId)) continue;
    const record = ownerId ? state.files[ownerId] : undefined;
    if (record && record.modified === file.modified && !file.conflict) continue;

    let read: Awaited<ReturnType<CloudPlugin["read"]>>;
    try {
      read = await plugin.read({ name: file.name });
    } catch {
      report.skipped.push(file.name);
      if (ownerId) held.add(ownerId);
      continue;
    }
    const design = await host.read(read.text).catch(() => null);
    if (!design) {
      report.skipped.push(file.name);
      if (ownerId) held.add(ownerId);
      continue;
    }
    // The file's own id wins over the name it was found under: a renamed file is still its design.
    const id = design.id;
    const mine = local().get(id);
    const known = state.files[id];
    if (ownerId && ownerId !== id) delete state.files[ownerId];

    if (gone.has(id)) {
      // Deleted on a device. Remembered, so it isn't read again until it changes.
      if (!mine) state.files[id] = { name: file.name, modified: read.modified, revision: design.revision, title: design.name };
      continue;
    }

    if (!mine) {
      // A design this device doesn't have. A file that hasn't changed since it was last seen is
      // one deleted here before deletes travelled, so it stays away.
      if (known && known.modified === read.modified) continue;
      const appliedId = await apply(design, "new");
      if (appliedId) {
        takenIn.add(appliedId);
        state.files[appliedId] = { name: file.name, modified: read.modified, revision: design.revision, title: design.name };
        report.added.push(design.name);
      }
      await takeInLeftovers(file.name, read.conflicts);
      continue;
    }

    if (design.revision === mine.revision) {
      // Same design, same point. Only the name may differ.
      const agreed = known ? agreedName(known, mine.name) : mine.name;
      const renamedHere = agreed !== mine.name;
      const renamedThere = agreed !== null && design.name !== agreed;
      if (design.name !== mine.name && renamedThere && !renamedHere) {
        if (host.isBusy(id)) continue;
        const appliedId = await apply(design, "update");
        // Not taken in: the record keeps the old name too, so the old one isn't sent back up.
        if (!appliedId) continue;
        takenIn.add(appliedId);
        report.loaded.push(design.name);
      }
      // If it was renamed here, the record keeps the file's name so the push below sends this one.
      state.files[id] = { name: file.name, modified: read.modified, revision: mine.revision, title: design.name };
      await takeInLeftovers(file.name, read.conflicts);
      continue;
    }

    const agreed = known ? agreedName(known, mine.name) : null;
    const changedHere = !known || mine.revision !== known.revision || agreed !== mine.name;
    const changedThere = !known || design.revision !== known.revision || (agreed !== null && design.name !== agreed);
    if (!changedThere) {
      // Only the stamp moved (iCloud touched the file). Nothing new in it.
      state.files[id] = { ...known!, name: file.name, modified: read.modified };
    } else if (!changedHere) {
      if (host.isBusy(id)) continue; // Loaded once it's closed, by a later run.
      const appliedId = await apply(design, "update");
      if (appliedId) {
        takenIn.add(appliedId);
        state.files[id] = { name: file.name, modified: read.modified, revision: design.revision, title: design.name };
        report.loaded.push(design.name);
      }
    } else {
      // Both changed. The other device's version becomes a copy; this one goes up over the file below.
      const copyId = await apply(design, "copy");
      if (!copyId) {
        held.add(id);
        continue;
      }
      report.keptBoth.push(mine.name);
      state.files[id] = { name: file.name, modified: read.modified, revision: known?.revision ?? -1, title: known?.title };
    }
    await takeInLeftovers(file.name, read.conflicts);
  }

  // 2. Push: designs changed or renamed here since they last matched their file (or never uploaded).
  const taken = new Set([...byName.keys(), ...Object.values(state.files).map((record) => record.name.toLowerCase())]);
  for (const design of local().values()) {
    const record = state.files[design.id];
    if (takenIn.has(design.id) || gone.has(design.id) || held.has(design.id)) continue;
    if (record && record.revision === design.revision && agreedName(record, design.name) === design.name) continue;
    const text = await host.textFor(design.id).catch(() => null);
    if (text == null) continue;
    let name = record?.name ?? uniqueCloudFileName(design.name, taken);
    taken.add(name.toLowerCase());
    let ifModified: number | null = record ? record.modified : null;

    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        const written = await plugin.write({ name, text, ifModified });
        let modified = written.modified;
        if (!cloudFileFits(name, design.name) && plugin.rename) {
          // Renamed here: the file follows, so it reads the same in Files and Finder.
          const to = uniqueCloudFileName(design.name, [...taken].filter((item) => item !== name.toLowerCase()));
          try {
            modified = (await plugin.rename({ from: name, to })).modified;
            taken.add(to.toLowerCase());
            name = to;
          } catch {
            // Keeps the old file name. Tried again when the design next changes.
          }
        }
        state.files[design.id] = { name, modified, revision: design.revision, title: design.name };
        report.uploaded.push(design.name);
        break;
      } catch (error) {
        if (!isChangedError(error)) break; // Tried again next run.
        // The file moved on since this device saw it. Find out what's there now.
        const now = await plugin.read({ name }).catch(() => null);
        if (!now) {
          ifModified = null;
          continue;
        }
        const theirs = await host.read(now.text).catch(() => null);
        if (!theirs) {
          // Something this device can't read is there. It stays as it is until it can be read.
          report.skipped.push(name);
          break;
        }
        if (theirs.id !== design.id) {
          // Another design already has this name. Use the next free one.
          name = uniqueCloudFileName(design.name, taken);
          taken.add(name.toLowerCase());
          ifModified = null;
          continue;
        }
        const seen = record?.revision;
        if (theirs.revision !== seen && theirs.revision !== design.revision) {
          // The other device changed it meanwhile. Keep theirs as a copy before writing ours.
          const copyId = await apply(theirs, "copy");
          if (!copyId) break;
          report.keptBoth.push(design.name);
        }
        ifModified = now.modified;
      }
    }
  }

  // 3. Folders and order, now that new designs are here; deleted designs filed away.
  await finishLibrary(plugin, host, state, library, report);

  return { state, report };
}

/** One short line for the person, or null when nothing worth saying happened. */
export function cloudSyncMessage(report: CloudSyncReport): string | null {
  if (report.keptBoth.length === 1) {
    return `${report.keptBoth[0]} was also changed on your other device. Both versions are kept.`;
  }
  if (report.keptBoth.length > 1) {
    return `${report.keptBoth.length} designs were also changed on your other device. Both versions of each are kept.`;
  }
  if (report.keptDeleted.length === 1) {
    return `${report.keptDeleted[0]} was deleted on your other device, but you'd changed it here, so it's kept.`;
  }
  if (report.keptDeleted.length > 1) {
    return `${report.keptDeleted.length} designs deleted on your other device had changes here, so they're kept.`;
  }
  if (report.parked.length === 1) {
    return `${report.parked[0] || "A design"} was deleted on your other device. It's in Recently deleted here.`;
  }
  if (report.parked.length > 1) {
    return `${report.parked.length} designs were deleted on your other device. They're in Recently deleted here.`;
  }
  return null;
}
