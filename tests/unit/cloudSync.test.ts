import { describe, expect, it } from "vitest";
import {
  cloudFileBase,
  cloudSyncMessage,
  emptyCloudSyncState,
  loadCloudSyncState,
  otherDeviceCopyName,
  runCloudSync,
  saveCloudSyncState,
  cloudCopyId,
  projectListHolds,
  uniqueCloudFileName,
  type ApplyMode,
  type CloudEntry,
  type CloudHost,
  type CloudPlugin,
  type CloudSyncState,
  type ReadDesign,
} from "@/lib/cloudSync";

type Design = { id: string; name: string; revision: number; body: string };

/** A leftover version the app itself can't get at yet. */
const UNREADABLE = "unreadable";

/** Pretend iCloud Drive folder, shared by every pretend device. */
class FakeCloud {
  files = new Map<string, { text: string; modified: number; leftovers: string[] }>();
  private clock = 1_000;
  writes = 0;

  plugin(): CloudPlugin {
    return {
      status: async () => ({ available: true }),
      list: async () => ({
        files: [...this.files.entries()].map(([name, file]): CloudEntry => ({
          name,
          modified: file.modified,
          size: file.text.length,
          downloaded: true,
          conflict: file.leftovers.length > 0,
        })),
      }),
      read: async ({ name }) => {
        const file = this.find(name);
        if (!file) throw new Error("missing");
        // Like the app: a leftover that can't be read is left out, and each is named by its contents.
        return { text: file.text, modified: file.modified, conflicts: file.leftovers.filter((text) => text !== UNREADABLE).map((text) => ({ id: `v:${text}`, text })) };
      },
      write: async ({ name, text, ifModified }) => {
        const file = this.find(name);
        if (ifModified === null && file) throw new Error("changed");
        if (typeof ifModified === "number" && (!file || file.modified !== ifModified)) throw new Error("changed");
        this.writes += 1;
        const modified = (this.clock += 7);
        this.files.set(this.key(name) ?? name, { text, modified, leftovers: file?.leftovers ?? [] });
        return { modified, size: text.length };
      },
      resolveConflicts: async ({ name, ids }) => {
        const file = this.find(name);
        if (file) file.leftovers = file.leftovers.filter((text) => !ids.includes(`v:${text}`));
      },
    };
  }

  /** What another device writing straight into iCloud looks like. */
  put(name: string, design: Design) {
    this.files.set(name, { text: JSON.stringify(design), modified: (this.clock += 7), leftovers: [] });
  }

  design(name: string): Design | null {
    const file = this.find(name);
    return file ? (JSON.parse(file.text) as Design) : null;
  }

  private key(name: string) {
    return [...this.files.keys()].find((key) => key.toLowerCase() === name.toLowerCase());
  }

  private find(name: string) {
    const key = this.key(name);
    return key ? this.files.get(key) : undefined;
  }
}

/** Pretend device: its designs, its sync record, and the page's side of the rules. */
class FakeDevice {
  designs = new Map<string, Design>();
  state: CloudSyncState = emptyCloudSyncState();
  open: string | null = null;
  applied: { mode: ApplyMode; id: string }[] = [];
  private copies = 0;

  constructor(private readonly cloud: FakeCloud, private readonly label: string) {}

  add(id: string, name: string, body = "box") {
    this.designs.set(id, { id, name, revision: 1, body });
  }

  edit(id: string, body: string) {
    const design = this.designs.get(id)!;
    this.designs.set(id, { ...design, body, revision: design.revision + 10 + body.length });
  }

  host(): CloudHost<Design> {
    return {
      designs: () => [...this.designs.values()].map(({ id, name, revision }) => ({ id, name, revision })),
      isBusy: (id) => this.open === id,
      textFor: async (id) => {
        const design = this.designs.get(id);
        return design ? JSON.stringify(design) : null;
      },
      read: async (text) => {
        const design = JSON.parse(text) as Design;
        return { id: design.id, name: design.name, revision: design.revision, payload: design } satisfies ReadDesign<Design>;
      },
      apply: (incoming, mode) => {
        if (mode === "copy") {
          this.copies += 1;
          const id = `${incoming.id}-copy-${this.label}-${this.copies}`;
          this.designs.set(id, { ...incoming.payload, id, name: otherDeviceCopyName(incoming.name), revision: Date.now() + this.copies });
          this.applied.push({ mode, id });
          return id;
        }
        this.designs.set(incoming.id, { ...incoming.payload });
        this.applied.push({ mode, id: incoming.id });
        return incoming.id;
      },
    };
  }

  async sync() {
    const { state, report } = await runCloudSync(this.cloud.plugin(), this.host(), this.state);
    this.state = state;
    return report;
  }
}

function pair() {
  const cloud = new FakeCloud();
  return { cloud, ipad: new FakeDevice(cloud, "ipad"), mac: new FakeDevice(cloud, "mac") };
}

describe("iCloud sync between the iPad and the Mac", () => {
  it("a design made on the iPad shows up on the Mac", async () => {
    const { cloud, ipad, mac } = pair();
    ipad.add("p1", "Bracket");
    expect((await ipad.sync()).uploaded).toEqual(["Bracket"]);
    expect(cloud.design("Bracket.mintr")?.id).toBe("p1");

    expect((await mac.sync()).added).toEqual(["Bracket"]);
    expect(mac.designs.get("p1")?.body).toBe("box");
  });

  it("a change on the Mac comes back to the iPad", async () => {
    const { ipad, mac } = pair();
    ipad.add("p1", "Bracket");
    await ipad.sync();
    await mac.sync();
    mac.edit("p1", "box with fillet");
    expect((await mac.sync()).uploaded).toEqual(["Bracket"]);

    const report = await ipad.sync();
    expect(report.loaded).toEqual(["Bracket"]);
    expect(ipad.designs.get("p1")?.body).toBe("box with fillet");
    expect(ipad.applied.at(-1)?.mode).toBe("update");
  });

  it("a quiet second run does nothing at all", async () => {
    const { cloud, ipad, mac } = pair();
    ipad.add("p1", "Bracket");
    await ipad.sync();
    await mac.sync();
    const writes = cloud.writes;
    const again = [await ipad.sync(), await mac.sync()];
    expect(cloud.writes).toBe(writes);
    for (const report of again) {
      expect([...report.uploaded, ...report.loaded, ...report.added, ...report.keptBoth]).toEqual([]);
    }
  });

  it("keeps both when both devices changed the same design", async () => {
    const { cloud, ipad, mac } = pair();
    ipad.add("p1", "Bracket");
    await ipad.sync();
    await mac.sync();
    ipad.edit("p1", "ipad change");
    mac.edit("p1", "mac change");
    await ipad.sync();

    const report = await mac.sync();
    expect(report.keptBoth).toEqual(["Bracket"]);
    expect(cloudSyncMessage(report)).toMatch(/Both versions are kept/);
    // The Mac's own version stays the design and goes up to iCloud.
    expect(mac.designs.get("p1")?.body).toBe("mac change");
    expect(cloud.design("Bracket.mintr")?.body).toBe("mac change");
    // The iPad's version sits beside it as a copy, and goes up as its own file.
    const copy = [...mac.designs.values()].find((design) => design.name === "Bracket (other device)");
    expect(copy?.body).toBe("ipad change");
    await mac.sync();
    expect(cloud.design("Bracket (other device).mintr")?.body).toBe("ipad change");

    // The iPad then gets both.
    await ipad.sync();
    expect(ipad.designs.get("p1")?.body).toBe("mac change");
    expect([...ipad.designs.values()].some((design) => design.body === "ipad change")).toBe(true);
  });

  it("never replaces a design while it is open, and loads it once closed", async () => {
    const { ipad, mac } = pair();
    ipad.add("p1", "Bracket");
    await ipad.sync();
    await mac.sync();
    mac.edit("p1", "mac change");
    await mac.sync();

    ipad.open = "p1";
    expect((await ipad.sync()).loaded).toEqual([]);
    expect(ipad.designs.get("p1")?.body).toBe("box");

    ipad.open = null;
    expect((await ipad.sync()).loaded).toEqual(["Bracket"]);
    expect(ipad.designs.get("p1")?.body).toBe("mac change");
  });

  it("gives two different designs with the same name their own files", async () => {
    const { cloud, ipad, mac } = pair();
    ipad.add("p1", "Bracket", "ipad bracket");
    mac.add("p2", "bracket", "mac bracket");
    await ipad.sync();
    await mac.sync();
    expect(cloud.design("Bracket.mintr")?.body).toBe("ipad bracket");
    expect(cloud.design("bracket 2.mintr")?.body).toBe("mac bracket");
    await ipad.sync();
    expect(ipad.designs.get("p2")?.body).toBe("mac bracket");
  });

  it("first run with the same design already on both devices loses nothing", async () => {
    const { cloud, ipad, mac } = pair();
    ipad.add("p1", "Bracket", "shared");
    mac.add("p1", "Bracket", "shared");
    await ipad.sync();
    const report = await mac.sync();
    // Same design at the same point: nothing to keep twice.
    expect(report.keptBoth).toEqual([]);
    expect(cloud.files.size).toBe(1);

    ipad.edit("p1", "ipad only");
    const fresh = new FakeDevice(cloud, "mac2");
    fresh.add("p1", "Bracket", "older mac copy");
    fresh.edit("p1", "mac only");
    await ipad.sync();
    expect((await fresh.sync()).keptBoth).toEqual(["Bracket"]);
  });

  it("a write that loses the race keeps the other device's version as a copy", async () => {
    const { cloud, ipad, mac } = pair();
    ipad.add("p1", "Bracket");
    await ipad.sync();
    await mac.sync();
    mac.edit("p1", "mac change");
    // The iPad pushes between the Mac's look at the folder and its write.
    const plugin = cloud.plugin();
    const racing: CloudPlugin = {
      ...plugin,
      list: async () => {
        const listing = await plugin.list();
        ipad.edit("p1", "ipad change");
        await ipad.sync();
        return listing;
      },
    };
    const { report } = await runCloudSync(racing, mac.host(), mac.state);
    expect(report.keptBoth).toEqual(["Bracket"]);
    expect(cloud.design("Bracket.mintr")?.body).toBe("mac change");
    expect([...mac.designs.values()].some((design) => design.body === "ipad change")).toBe(true);
  });

  it("never sends a just-loaded design back up while the page still shows the old one", async () => {
    const { cloud, ipad, mac } = pair();
    ipad.add("p1", "Bracket");
    await ipad.sync();
    await mac.sync();
    mac.edit("p1", "mac change");
    await mac.sync();
    // The page updates its list a moment after taking a design in.
    const stale = [...ipad.designs.values()].map(({ id, name, revision }) => ({ id, name, revision }));
    const host = ipad.host();
    const { report } = await runCloudSync(cloud.plugin(), { ...host, designs: () => stale }, ipad.state);
    expect(report.loaded).toEqual(["Bracket"]);
    expect(report.uploaded).toEqual([]);
    expect(cloud.design("Bracket.mintr")?.body).toBe("mac change");
  });

  it("takes in iCloud's own leftover versions as copies and clears them", async () => {
    const { cloud, ipad, mac } = pair();
    ipad.add("p1", "Bracket");
    await ipad.sync();
    await mac.sync();
    const file = cloud.files.get("Bracket.mintr")!;
    file.leftovers.push(JSON.stringify({ id: "p1", name: "Bracket", revision: 99, body: "lost edit" }));
    const report = await mac.sync();
    expect(report.keptBoth).toEqual(["Bracket"]);
    expect([...mac.designs.values()].some((design) => design.body === "lost edit")).toBe(true);
    expect(cloud.files.get("Bracket.mintr")!.leftovers).toEqual([]);
  });

  it("skips files it can't read, and designs it can't write yet", async () => {
    const { cloud, mac } = pair();
    cloud.files.set("Locked.mintr", { text: "not a design", modified: 5, leftovers: [] });
    const host = mac.host();
    const report = (await runCloudSync(cloud.plugin(), {
      ...host,
      read: async (text) => (text === "not a design" ? null : host.read(text)),
    }, mac.state)).report;
    expect(report.skipped).toEqual(["Locked.mintr"]);

    mac.add("p9", "Secret");
    const quiet = await runCloudSync(cloud.plugin(), { ...mac.host(), textFor: async () => null }, mac.state);
    expect(quiet.report.uploaded).toEqual([]);
    expect(cloud.design("Secret.mintr")).toBeNull();
  });

  it("a design deleted here stays deleted until it changes on the other device", async () => {
    const { ipad, mac } = pair();
    ipad.add("p1", "Bracket");
    await ipad.sync();
    await mac.sync();
    mac.designs.delete("p1");
    expect((await mac.sync()).added).toEqual([]);
    ipad.edit("p1", "changed on ipad");
    await ipad.sync();
    expect((await mac.sync()).added).toEqual(["Bracket"]);
  });
});

describe("iCloud sync never loses a version it couldn't keep", () => {
  const seeded = async () => {
    const all = pair();
    all.ipad.add("p1", "Bracket");
    await all.ipad.sync();
    await all.mac.sync();
    return all;
  };
  const version = (body: string) => JSON.stringify({ id: "p1", name: "Bracket", revision: 99, body });
  const copyOf = (device: FakeDevice, body: string) => [...device.designs.values()].filter((design) => design.body === body);

  it("leaves a changed file it can't read alone, then keeps both once it can", async () => {
    const { cloud, mac } = await seeded();
    const file = cloud.files.get("Bracket.mintr")!;
    // Locked on the other device: its password isn't known here yet.
    cloud.files.set("Bracket.mintr", { ...file, text: `locked:${version("ipad change")}`, modified: file.modified + 1 });
    mac.edit("p1", "mac change");
    const before = { ...cloud.files.get("Bracket.mintr")! };
    for (let run = 0; run < 2; run += 1) {
      const report = await mac.sync();
      expect(report.skipped).toEqual(["Bracket.mintr"]);
      expect(report.uploaded).toEqual([]);
      expect(cloud.files.get("Bracket.mintr")).toEqual(before);
    }
    const host = mac.host();
    const { report } = await runCloudSync(cloud.plugin(), { ...host, read: (text) => host.read(text.replace(/^locked:/, "")) }, mac.state);
    expect(report.keptBoth).toEqual(["Bracket"]);
    expect(copyOf(mac, "ipad change")).toHaveLength(1);
    expect(cloud.design("Bracket.mintr")?.body).toBe("mac change");
  });

  it("leaves an unreadable file alone when it arrives just before the write", async () => {
    const { cloud, mac } = await seeded();
    mac.edit("p1", "mac change");
    const plugin = cloud.plugin();
    const { report } = await runCloudSync({
      ...plugin,
      list: async () => {
        const listing = await plugin.list();
        const file = cloud.files.get("Bracket.mintr")!;
        cloud.files.set("Bracket.mintr", { ...file, text: "locked", modified: file.modified + 1 });
        return listing;
      },
    }, mac.host(), mac.state);
    expect(report.uploaded).toEqual([]);
    expect(cloud.files.get("Bracket.mintr")?.text).toBe("locked");
  });

  it("doesn't write over the other version when its copy couldn't be saved", async () => {
    for (const fail of [async () => null, async () => { throw new Error("storage is full"); }]) {
      const { cloud, ipad, mac } = await seeded();
      ipad.edit("p1", "ipad change");
      await ipad.sync();
      mac.edit("p1", "mac change");
      const { state, report } = await runCloudSync(cloud.plugin(), { ...mac.host(), apply: fail }, mac.state);
      expect(report.keptBoth).toEqual([]);
      expect(report.uploaded).toEqual([]);
      expect(cloud.design("Bracket.mintr")?.body).toBe("ipad change");
      mac.state = state;
      expect((await mac.sync()).keptBoth).toEqual(["Bracket"]);
      expect(copyOf(mac, "ipad change")).toHaveLength(1);
      expect(cloud.design("Bracket.mintr")?.body).toBe("mac change");
    }
  });

  it("clears only the leftover versions it saved", async () => {
    const { cloud, mac } = await seeded();
    const file = cloud.files.get("Bracket.mintr")!;
    file.leftovers.push(version("lost edit"), "locked", UNREADABLE);
    expect((await mac.sync()).keptBoth).toEqual(["Bracket"]);
    expect(file.leftovers).toEqual(["locked", UNREADABLE]);
    // Still there next time, and the saved one isn't copied again.
    expect((await mac.sync()).keptBoth).toEqual([]);
    expect(file.leftovers).toEqual(["locked", UNREADABLE]);
    expect(copyOf(mac, "lost edit")).toHaveLength(1);
  });

  it("keeps a leftover version whose copy couldn't be saved, and one that arrives meanwhile", async () => {
    const { cloud, mac } = await seeded();
    const file = cloud.files.get("Bracket.mintr")!;
    file.leftovers.push(version("lost edit"));
    await runCloudSync(cloud.plugin(), { ...mac.host(), apply: async () => null }, mac.state);
    expect(file.leftovers).toHaveLength(1);

    const host = mac.host();
    await runCloudSync(cloud.plugin(), {
      ...host,
      apply: async (design, mode) => {
        file.leftovers.push(version("arrived late"));
        return host.apply(design, mode);
      },
    }, mac.state);
    expect(file.leftovers).toEqual([version("arrived late")]);
  });

  it("gives the same version the same copy id, and knows when a design is in the saved list", () => {
    expect(cloudCopyId("p1", 99)).toBe(cloudCopyId("p1", 99));
    expect(cloudCopyId("p1", 99)).not.toBe(cloudCopyId("p1", 100));
    expect(projectListHolds(JSON.stringify([{ id: "p1" }]), "p1")).toBe(true);
    expect(projectListHolds(JSON.stringify([{ id: "p1-other-99" }]), "p1")).toBe(false);
    expect(projectListHolds(null, "p1")).toBe(false);
    expect(projectListHolds("{broken", "p1")).toBe(false);
  });
});

describe("iCloud file names and the saved record", () => {
  it("makes file names iCloud accepts", () => {
    expect(cloudFileBase("Gear: 12/24 teeth?")).toBe("Gear- 12-24 teeth-");
    expect(cloudFileBase("  ..  ")).toBe("Design");
    expect(uniqueCloudFileName("Gear", ["gear.mintr", "Gear 2.mintr"])).toBe("Gear 3.mintr");
  });

  it("keeps the record between runs and ignores a damaged one", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) };
    saveCloudSyncState(storage, { version: 1, files: { p1: { name: "A.mintr", modified: 3, revision: 4 } } });
    expect(loadCloudSyncState(storage).files.p1).toEqual({ name: "A.mintr", modified: 3, revision: 4 });
    store.set("mintr:cloudSync", "{broken");
    expect(loadCloudSyncState(storage)).toEqual(emptyCloudSyncState());
  });
});
