import { describe, expect, it } from "vitest";
import {
  emptyCloudSyncState,
  cloudFileFits,
  cloudSyncMessage,
  loadCloudSyncState,
  runCloudSync,
  saveCloudSyncState,
  type CloudHost,
  type CloudPlugin,
  type CloudSyncState,
} from "@/lib/cloudSync";
import { mergeLibraryEntries, parseLibrary, stableOrder, type LibraryView, type Tombstone } from "@/lib/cloudLibrary";

type Design = { id: string; name: string; revision: number; body: string };
type Folder = { id: string; name: string; createdAt: number; passwordLock: unknown | null };

/** Pretend iCloud: design files plus the library file. */
class FakeCloud {
  files = new Map<string, { text: string; modified: number }>();
  library: { text: string; modified: number } | null = null;
  private clock = 1_000;

  plugin(): CloudPlugin {
    return {
      status: async () => ({ available: true }),
      list: async () => ({
        files: [...this.files.entries()].map(([name, file]) => ({ name, modified: file.modified, size: file.text.length, downloaded: true })),
      }),
      read: async ({ name }) => {
        const file = this.files.get(name);
        if (!file) throw new Error("missing");
        return { text: file.text, modified: file.modified, conflicts: [] };
      },
      write: async ({ name, text, ifModified }) => {
        const file = this.files.get(name);
        if (ifModified === null && file) throw new Error("changed");
        if (typeof ifModified === "number" && (!file || file.modified !== ifModified)) throw new Error("changed");
        const modified = (this.clock += 7);
        this.files.set(name, { text, modified });
        return { modified, size: text.length };
      },
      resolveConflicts: async () => undefined,
      readLibrary: async () => ({ text: this.library?.text ?? null, modified: this.library?.modified ?? null, downloaded: true }),
      writeLibrary: async ({ text, ifModified }) => {
        if ((ifModified ?? null) !== (this.library?.modified ?? null)) throw new Error("changed");
        this.library = { text, modified: (this.clock += 7) };
        return { modified: this.library.modified };
      },
      remove: async ({ name, ifModified }) => {
        const file = this.files.get(name);
        if (!file) return;
        if (typeof ifModified === "number" && file.modified !== ifModified) throw new Error("changed");
        this.files.delete(name);
      },
      rename: async ({ from, to }) => {
        const file = this.files.get(from);
        if (!file || this.files.has(to)) throw new Error("can't");
        this.files.delete(from);
        this.files.set(to, file);
        return { modified: file.modified };
      },
    };
  }
}

/** Pretend device with folders, order, tutorials and deletes, like the page. */
class FakeDevice {
  designs = new Map<string, Design>();
  folders: Folder[] = [];
  placement: Record<string, string | null> = {};
  order = { folders: [] as string[], projects: [] as string[], byFolder: {} as Record<string, string[]> };
  done: string[] = [];
  trashId: string | null = null;
  deleted: Record<string, Tombstone> = {};
  open: string | null = null;
  state: CloudSyncState = emptyCloudSyncState();
  private clock = 0;

  constructor(private readonly cloud: FakeCloud, private readonly label: string) {}

  add(id: string, name: string, body = "box") {
    this.designs.set(id, { id, name, revision: 1, body });
    this.order.projects.push(id);
  }

  edit(id: string, body: string) {
    const design = this.designs.get(id)!;
    this.designs.set(id, { ...design, body, revision: design.revision + 10 + body.length });
  }

  rename(id: string, name: string) {
    this.designs.set(id, { ...this.designs.get(id)!, name });
  }

  addFolder(id: string, name: string) {
    this.folders.push({ id, name, createdAt: (this.clock += 1), passwordLock: null });
    this.order.folders.push(id);
  }

  move(id: string, folderId: string | null) {
    this.placement[id] = folderId;
  }

  delete(id: string) {
    const design = this.designs.get(id)!;
    this.designs.delete(id);
    delete this.placement[id];
    this.order.projects = this.order.projects.filter((item) => item !== id);
    this.deleted[id] = { name: design.name, at: 5_000 };
  }

  host(): CloudHost<Design> {
    return {
      designs: () => [...this.designs.values()].map(({ id, name, revision }) => ({ id, name, revision })),
      isBusy: (id) => this.open === id,
      textFor: async (id) => (this.designs.has(id) ? JSON.stringify(this.designs.get(id)) : null),
      read: async (text) => {
        const design = JSON.parse(text) as Design;
        return { id: design.id, name: design.name, revision: design.revision, payload: design };
      },
      apply: (incoming, mode) => {
        if (mode === "copy") {
          const id = `${incoming.id}-copy-${this.label}`;
          this.designs.set(id, { ...incoming.payload, id, name: `${incoming.name} (other device)` });
          return id;
        }
        if (!this.designs.has(incoming.id)) this.order.projects.push(incoming.id);
        this.designs.set(incoming.id, { ...incoming.payload });
        return incoming.id;
      },
      library: (): LibraryView => ({
        folders: this.folders.map((folder) => ({ ...folder })),
        placement: Object.fromEntries([...this.designs.keys()].map((id) => [id, this.placement[id] ?? null])),
        order: { folders: [...this.order.folders], projects: [...this.order.projects], byFolder: { ...this.order.byFolder } },
        done: [...this.done],
      }),
      applyLibrary: (view) => {
        const trash = this.folders.find((folder) => folder.id === this.trashId);
        this.folders = [...view.folders.map((folder) => ({ ...folder })), ...(trash ? [trash] : [])];
        for (const id of this.designs.keys()) {
          if (this.trashId && this.placement[id] === this.trashId) continue;
          this.placement[id] = view.placement[id] ?? null;
        }
        const known = new Set(this.designs.keys());
        const ordered = view.order.projects.filter((id) => known.has(id));
        this.order = {
          folders: view.order.folders,
          projects: [...ordered, ...[...known].filter((id) => !ordered.includes(id))],
          byFolder: view.order.byFolder,
        };
        this.done = [...new Set([...this.done, ...view.done])];
      },
      recentlyDeletedFolder: () => this.trashId,
      moveToRecentlyDeleted: (id) => {
        if (!this.trashId) {
          this.trashId = `trash-${this.label}`;
          this.folders.push({ id: this.trashId, name: "Recently deleted", createdAt: 0, passwordLock: null });
        }
        this.placement[id] = this.trashId;
      },
      deletedHere: () => ({ ...this.deleted }),
      forgetDeletedHere: (ids) => {
        for (const id of ids) delete this.deleted[id];
      },
    };
  }

  async sync() {
    const { state, report } = await runCloudSync(this.cloud.plugin(), this.host(), this.state, 10_000);
    this.state = state;
    return report;
  }
}

function pair() {
  const cloud = new FakeCloud();
  return { cloud, ipad: new FakeDevice(cloud, "ipad"), mac: new FakeDevice(cloud, "mac") };
}

describe("iCloud library: folders, order, deletes, renames, tutorials", () => {
  it("folders and which folder a design is in travel to the other device", async () => {
    const { ipad, mac } = pair();
    ipad.add("a", "Bracket");
    ipad.addFolder("f1", "Clocks");
    ipad.move("a", "f1");
    await ipad.sync();
    await mac.sync();
    expect(mac.folders.map((folder) => folder.name)).toEqual(["Clocks"]);
    expect(mac.placement.a).toBe("f1");

    // Renaming the folder on the Mac and taking the design out comes back to the iPad.
    mac.folders[0].name = "Wall clocks";
    mac.move("a", null);
    await mac.sync();
    await ipad.sync();
    expect(ipad.folders[0].name).toBe("Wall clocks");
    expect(ipad.placement.a).toBeNull();
  });

  it("a folder deleted on one device goes on the other, and its designs move out of it", async () => {
    const { ipad, mac } = pair();
    ipad.add("a", "Bracket");
    ipad.addFolder("f1", "Clocks");
    ipad.move("a", "f1");
    await ipad.sync();
    await mac.sync();
    ipad.folders = [];
    ipad.order.folders = [];
    ipad.move("a", null);
    await ipad.sync();
    await mac.sync();
    expect(mac.folders).toEqual([]);
    expect(mac.placement.a).toBeNull();
  });

  it("the order things are arranged in travels, and a half-arrived design doesn't count as a reorder", async () => {
    const { ipad, mac } = pair();
    ipad.add("a", "A");
    ipad.add("b", "B");
    ipad.add("c", "C");
    await ipad.sync();
    await mac.sync();
    expect(mac.order.projects).toEqual(["a", "b", "c"]);

    mac.order.projects = ["c", "a", "b"];
    await mac.sync();
    await ipad.sync();
    expect(ipad.order.projects).toEqual(["c", "a", "b"]);

    // An order that only lacks designs this device doesn't have yet is the same order.
    expect(stableOrder(["c", "b"], ["c", "a", "b"], new Set())).toEqual(["c", "a", "b"]);
    expect(stableOrder(["b", "c"], ["c", "a", "b"], new Set())).toEqual(["b", "c"]);
  });

  it("a design deleted on the iPad goes to Recently deleted on the Mac, and its file is removed", async () => {
    const { cloud, ipad, mac } = pair();
    ipad.add("a", "Bracket");
    ipad.add("b", "Hook");
    await ipad.sync();
    await mac.sync();
    ipad.delete("a");
    const report = await ipad.sync();
    expect(cloud.files.has("Bracket.mintr")).toBe(false);
    expect(Object.keys(ipad.deleted)).toEqual([]);
    expect(report.uploaded).toEqual([]);

    const macReport = await mac.sync();
    expect(mac.designs.has("a")).toBe(true);
    expect(mac.placement.a).toBe(mac.trashId);
    expect(macReport.parked).toEqual(["Bracket"]);
    expect(cloudSyncMessage(macReport)).toContain("Recently deleted");

    // Quiet afterwards: nothing comes back, nothing is sent up.
    const again = await mac.sync();
    expect(again.uploaded).toEqual([]);
    expect(again.parked).toEqual([]);
    expect(cloud.files.has("Bracket.mintr")).toBe(false);
    await ipad.sync();
    expect(ipad.designs.has("a")).toBe(false);
  });

  it("moving it out of Recently deleted brings it back on both devices", async () => {
    const { cloud, ipad, mac } = pair();
    ipad.add("a", "Bracket");
    await ipad.sync();
    await mac.sync();
    ipad.delete("a");
    await ipad.sync();
    await mac.sync();
    mac.move("a", null);
    await mac.sync();
    expect(cloud.files.has("Bracket.mintr")).toBe(true);
    await ipad.sync();
    expect(ipad.designs.has("a")).toBe(true);
    expect(mac.state.parked).toEqual([]);
  });

  it("a design changed on the Mac while the iPad deleted it is kept on both", async () => {
    const { ipad, mac } = pair();
    ipad.add("a", "Bracket");
    await ipad.sync();
    await mac.sync();
    ipad.delete("a");
    await ipad.sync();
    mac.edit("a", "taller");
    const report = await mac.sync();
    expect(report.keptDeleted).toEqual(["Bracket"]);
    expect(mac.placement.a ?? null).toBeNull();
    await ipad.sync();
    expect(ipad.designs.get("a")?.body).toBe("taller");
  });

  it("a design open on screen is moved to Recently deleted only once it's closed", async () => {
    const { ipad, mac } = pair();
    ipad.add("a", "Bracket");
    await ipad.sync();
    await mac.sync();
    ipad.delete("a");
    await ipad.sync();
    mac.open = "a";
    await mac.sync();
    expect(mac.placement.a ?? null).toBeNull();
    mac.open = null;
    await mac.sync();
    expect(mac.placement.a).toBe(mac.trashId);
  });

  it("renaming a design renames its file, and the new name reaches the other device", async () => {
    const { cloud, ipad, mac } = pair();
    ipad.add("a", "Bracket");
    await ipad.sync();
    await mac.sync();
    ipad.rename("a", "Shelf bracket");
    await ipad.sync();
    expect([...cloud.files.keys()]).toEqual(["Shelf bracket.mintr"]);
    const report = await mac.sync();
    expect(mac.designs.get("a")?.name).toBe("Shelf bracket");
    expect(report.keptBoth).toEqual([]);
    expect(mac.designs.size).toBe(1);
  });

  it("a rename reaches the other device for designs synced before names were kept", async () => {
    const { cloud, ipad, mac } = pair();
    ipad.add("a", "Bracket");
    await ipad.sync();
    await mac.sync();
    // What the first version of sync left behind: records without the design's name.
    for (const device of [ipad, mac]) for (const record of Object.values(device.state.files)) delete record.title;
    ipad.rename("a", "Shelf bracket");
    const sent = await ipad.sync();
    expect(sent.uploaded).toEqual(["Shelf bracket"]);
    expect([...cloud.files.keys()]).toEqual(["Shelf bracket.mintr"]);
    const report = await mac.sync();
    expect(mac.designs.get("a")?.name).toBe("Shelf bracket");
    expect(report.keptBoth).toEqual([]);
    // And quiet afterwards on both.
    expect((await ipad.sync()).uploaded).toEqual([]);
    expect((await mac.sync()).uploaded).toEqual([]);
  });

  it("designs synced before names were kept aren't sent up again for nothing", async () => {
    const { ipad } = pair();
    ipad.add("a", "Bracket");
    await ipad.sync();
    for (const record of Object.values(ipad.state.files)) delete record.title;
    expect((await ipad.sync()).uploaded).toEqual([]);
  });

  it("finished tutorials add up across devices", async () => {
    const { ipad, mac } = pair();
    ipad.done = ["peakcad:lessonDone"];
    mac.done = ["peakcad:tutorialDone:plate"];
    await ipad.sync();
    await mac.sync();
    await ipad.sync();
    expect(new Set(ipad.done)).toEqual(new Set(["peakcad:lessonDone", "peakcad:tutorialDone:plate"]));
    expect(new Set(mac.done)).toEqual(new Set(["peakcad:lessonDone", "peakcad:tutorialDone:plate"]));
  });

  it("a library written by the other device meanwhile is merged, not overwritten", async () => {
    const { cloud, ipad, mac } = pair();
    ipad.addFolder("f1", "Clocks");
    await ipad.sync();
    await mac.sync();
    mac.addFolder("f2", "Hooks");
    ipad.addFolder("f3", "Jigs");
    // The Mac writes its library while the iPad is part-way through.
    const plugin = cloud.plugin();
    let raced = false;
    const racing: CloudPlugin = {
      ...plugin,
      writeLibrary: async (options) => {
        if (!raced) {
          raced = true;
          await mac.sync();
        }
        return plugin.writeLibrary!(options);
      },
    };
    const { state } = await runCloudSync(racing, ipad.host(), ipad.state, 10_000);
    ipad.state = state;
    await mac.sync();
    expect(ipad.folders.map((folder) => folder.name).sort()).toEqual(["Clocks", "Hooks", "Jigs"]);
    expect(mac.folders.map((folder) => folder.name).sort()).toEqual(["Clocks", "Hooks", "Jigs"]);
  });

  it("works as before with an app that has no library yet", async () => {
    const { cloud, ipad } = pair();
    const plugin = cloud.plugin();
    const old: CloudPlugin = { status: plugin.status, list: plugin.list, read: plugin.read, write: plugin.write, resolveConflicts: plugin.resolveConflicts };
    ipad.add("a", "Bracket");
    const { report } = await runCloudSync(old, ipad.host(), ipad.state, 10_000);
    expect(report.uploaded).toEqual(["Bracket"]);
    expect(cloud.library).toBeNull();
  });

  it("merging: what changed on one side wins; iCloud wins a tie", () => {
    const base = { x: 1, y: 1, z: 1 };
    expect(mergeLibraryEntries(base, { x: 2, y: 1, z: 1 }, { x: 1, y: 3, z: 4 })).toEqual({ x: 2, y: 3, z: 4 });
    expect(mergeLibraryEntries(base, { x: 2, y: 1 }, { x: 5, y: 1, z: 1 })).toEqual({ x: 5, y: 1 });
    expect(parseLibrary('{"version":2,"entries":{}}')).toBeNull();
    expect(parseLibrary(null)).toEqual({});
  });

  it("file names fit a design's name with or without a number", () => {
    expect(cloudFileFits("Bracket.mintr", "Bracket")).toBe(true);
    expect(cloudFileFits("bracket 3.mintr", "Bracket")).toBe(true);
    expect(cloudFileFits("Bracket 2.mintr", "Bracket 2")).toBe(true);
    expect(cloudFileFits("Bracket.mintr", "Shelf (v2)")).toBe(false);
  });

  it("the record keeps names, the library and Recently deleted between runs", () => {
    const storage = new Map<string, string>();
    const store = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => void storage.set(key, value) };
    saveCloudSyncState(store, { version: 1, files: { a: { name: "A.mintr", modified: 1, revision: 2, title: "A" } }, library: { "done:x": true }, parked: ["b"] });
    expect(loadCloudSyncState(store)).toEqual({ version: 1, files: { a: { name: "A.mintr", modified: 1, revision: 2, title: "A" } }, library: { "done:x": true }, parked: ["b"] });
  });
});
