import { describe, expect, it } from "vitest";
import { TABLET_LAYOUT_KEY, tabletLayoutBootScript, tabletLayoutMemory, wantsTabletLayout } from "@/lib/tabletLayout";

describe("the iPad layout switch", () => {
  it("is always on inside the iPad app", () => {
    expect(wantsTabletLayout({ native: true, search: "", stored: null })).toBe(true);
    expect(wantsTabletLayout({ native: true, search: "?tablet=0", stored: null })).toBe(true);
  });

  it("is off when the app runs on a Mac, unless asked", () => {
    expect(wantsTabletLayout({ native: true, mac: true, search: "", stored: null })).toBe(false);
    expect(wantsTabletLayout({ native: true, mac: true, search: "?tablet=1", stored: null })).toBe(true);
  });

  it("stays off on Windows and the web unless asked", () => {
    expect(wantsTabletLayout({ native: false, search: "", stored: null })).toBe(false);
    expect(wantsTabletLayout({ native: false, search: "?editor=1", stored: null })).toBe(false);
  });

  it("can be tried in a browser with ?tablet=1, and remembered until ?tablet=0", () => {
    expect(wantsTabletLayout({ native: false, search: "?tablet=1", stored: null })).toBe(true);
    expect(wantsTabletLayout({ native: false, search: "", stored: "1" })).toBe(true);
    expect(wantsTabletLayout({ native: false, search: "?tablet=0", stored: "1" })).toBe(false);
    expect(tabletLayoutMemory("?tablet=1")).toBe("1");
    expect(tabletLayoutMemory("?tablet=0")).toBeNull();
    expect(tabletLayoutMemory("?editor=1")).toBeUndefined();
  });

  it("boot script follows the same rules", () => {
    let viewport = { content: "" };
    const run = (opts: { capacitor?: unknown; mac?: boolean; search?: string; stored?: string | null }) => {
      const store = new Map<string, string>();
      if (opts.stored) store.set(TABLET_LAYOUT_KEY, opts.stored);
      const dataset: Record<string, string> = {};
      viewport = { content: "width=device-width, initial-scale=1" };
      const fakeWindow = { Capacitor: opts.capacitor, webkit: undefined, mintrShell: opts.mac ? { mac: true } : undefined };
      const fn = new Function("window", "location", "localStorage", "document", "URLSearchParams", tabletLayoutBootScript);
      fn(
        fakeWindow,
        { search: opts.search ?? "" },
        { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
        { documentElement: { dataset }, querySelector: () => viewport },
        URLSearchParams,
      );
      return dataset.device;
    };
    expect(run({})).toBeUndefined();
    expect(run({ capacitor: { isNativePlatform: () => true } })).toBe("tablet");
    // Inside the app the page reaches under the status bar, so Mintr can colour it.
    expect(viewport.content).toContain("viewport-fit=cover");
    expect(run({ capacitor: { isNativePlatform: () => false } })).toBeUndefined();
    // The same app on a Mac keeps the desktop layout, unless the iPad one is asked for.
    expect(run({ capacitor: { isNativePlatform: () => true }, mac: true })).toBeUndefined();
    expect(run({ capacitor: { isNativePlatform: () => true }, mac: true, stored: "1" })).toBe("tablet");
    expect(run({ search: "?tablet=1" })).toBe("tablet");
    // A browser trying the layout keeps its normal viewport.
    expect(viewport.content).not.toContain("viewport-fit");
    expect(run({ stored: "1" })).toBe("tablet");
    expect(run({ search: "?tablet=0", stored: "1" })).toBeUndefined();
  });
});
