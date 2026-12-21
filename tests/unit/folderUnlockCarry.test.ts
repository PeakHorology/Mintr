import { afterEach, describe, expect, it } from "vitest";
import {
  carriedUnlocksFrom,
  carryFolderUnlock,
  dropFolderUnlock,
  restorableFolderUnlocks,
  takeCarriedFolderUnlocks,
} from "@/lib/folderUnlockCarry";

/** Stands in for the desktop app: holds unlocks, hands them back once after a crash reload. */
function fakeDesktop() {
  const held = new Map<string, string>();
  let crashed = false;
  const api = {
    keepFolderUnlock: (folderId: string, password: string) => held.set(folderId, password),
    dropFolderUnlock: (folderId: string) => held.delete(folderId),
    takeFolderUnlocks: () => {
      const carried = crashed ? Object.fromEntries(held) : {};
      crashed = false;
      if (Object.keys(carried).length === 0) held.clear();
      return carried;
    },
  };
  (globalThis as { window?: unknown }).window = { peakcadWindow: api };
  return { held, crash: () => { crashed = true; } };
}

afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

describe("keeping locked folders open through a crash reload", () => {
  it("hands back the folders that were open, once, after a crash", () => {
    const desktop = fakeDesktop();
    carryFolderUnlock("shop", "hunter2");
    carryFolderUnlock("clients", "s3cret");
    dropFolderUnlock("clients");
    desktop.crash();
    expect(takeCarriedFolderUnlocks()).toEqual({ shop: "hunter2" });
  });

  it("forgets them on a normal start, so a restart stays locked", () => {
    const desktop = fakeDesktop();
    carryFolderUnlock("shop", "hunter2");
    expect(takeCarriedFolderUnlocks()).toEqual({});
    expect(desktop.held.size).toBe(0);
    desktop.crash();
    expect(takeCarriedFolderUnlocks()).toEqual({});
  });

  it("does nothing in a web browser", () => {
    carryFolderUnlock("shop", "hunter2");
    dropFolderUnlock("shop");
    expect(takeCarriedFolderUnlocks()).toEqual({});
  });

  it("reopens only folders that still exist and are still locked", () => {
    const carried = carriedUnlocksFrom({ shop: "hunter2", gone: "x", plain: "y", bad: 4, "": "z" });
    expect(carried).toEqual({ shop: "hunter2", gone: "x", plain: "y" });
    const folders = [
      { id: "shop", passwordLock: { salt: "a" } },
      { id: "plain", passwordLock: null },
      { id: "other", passwordLock: { salt: "b" } },
    ];
    expect(restorableFolderUnlocks(carried, folders)).toEqual([{ folderId: "shop", password: "hunter2" }]);
    expect(carriedUnlocksFrom(null)).toEqual({});
    expect(carriedUnlocksFrom(["shop"])).toEqual({});
  });
});
