import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import { settleProjectSaves } from "@/lib/projectSaveSettle";

const require = createRequire(import.meta.url);
type Ask = (options: { message: string; buttons: string[] }, signal?: AbortSignal) => Promise<number>;
const { settleBeforeClose } = require("../../electron/closeGuard.cjs") as {
  settleBeforeClose(input: {
    flush: () => Promise<"saved" | "failed" | "gone">;
    ask: Ask;
    isGone?: () => boolean;
    firstWaitMs?: number;
    nextWaitMs?: number;
  }): Promise<boolean>;
};

const later = <T,>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

describe("closing the window", () => {
  it("closes without asking when the save lands or the page is gone", async () => {
    const ask = vi.fn<Ask>();
    expect(await settleBeforeClose({ flush: async () => "saved", ask })).toBe(true);
    expect(await settleBeforeClose({ flush: async () => "gone", ask })).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it("stays open past a slow save, and closes by itself once it lands", async () => {
    const flush = vi.fn(() => later(60, "saved" as const));
    let signal: AbortSignal | undefined;
    const ask = vi.fn<Ask>((_options, given) => {
      signal = given;
      return new Promise(() => undefined);
    });
    const start = Date.now();
    expect(await settleBeforeClose({ flush, ask, firstWaitMs: 10 })).toBe(true);
    expect(Date.now() - start).toBeGreaterThanOrEqual(50);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(signal?.aborted).toBe(true);
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it("closes over a slow save only when told to", async () => {
    const answers = [0, 1];
    const ask = vi.fn<Ask>(async () => answers.shift()!);
    expect(await settleBeforeClose({ flush: () => new Promise(() => undefined), ask, firstWaitMs: 5, nextWaitMs: 5 })).toBe(true);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("asks when a save fails: try again, stay open, or close", async () => {
    const results = ["failed", "failed", "saved"] as const;
    let at = 0;
    const flush = vi.fn(async () => results[at++]);
    expect(await settleBeforeClose({ flush, ask: async () => 0 })).toBe(true);
    expect(flush).toHaveBeenCalledTimes(3);
    expect(await settleBeforeClose({ flush: async () => "failed", ask: async () => 1 })).toBe(false);
    expect(await settleBeforeClose({ flush: async () => "failed", ask: async () => 2 })).toBe(true);
  });

  it("asks again as a failure when a slow save ends badly", async () => {
    const asked: string[] = [];
    const ask: Ask = (options) => {
      asked.push(options.buttons[0]);
      return options.buttons[0] === "Keep waiting" ? new Promise(() => undefined) : Promise.resolve(1);
    };
    expect(await settleBeforeClose({ flush: () => later(30, "failed" as const), ask, firstWaitMs: 5 })).toBe(false);
    expect(asked).toEqual(["Keep waiting", "Try again"]);
  });
});

describe("waiting for a design's saves", () => {
  function page() {
    const queues: Record<string, Promise<unknown>> = {};
    const waiting: Record<string, () => Promise<unknown>> = {};
    const failed = new Set<string>();
    return {
      queues,
      waiting,
      failed,
      saves: {
        running: (id: string) => queues[id],
        writeWaitingFile: (id: string) => {
          const write = waiting[id];
          if (!write) return;
          delete waiting[id];
          queues[id] = write();
        },
        hasFailed: (id: string) => failed.has(id),
      },
    };
  }

  it("reports the first save failing even when nothing follows it", async () => {
    const { queues, failed, saves } = page();
    const save = later(5, null).then(() => {
      failed.add("p1");
      delete queues.p1;
      throw new Error("disk full");
    });
    queues.p1 = save;
    expect(await settleProjectSaves("p1", saves)).toBe(false);
  });

  it("reports an edit that failed to save earlier", async () => {
    const { failed, saves } = page();
    failed.add("p1");
    expect(await settleProjectSaves("p1", saves)).toBe(false);
  });

  it("waits for the file write a finished save leaves behind", async () => {
    const { queues, waiting, saves } = page();
    let written = false;
    queues.p1 = later(5, null).then(() => {
      waiting.p1 = () => later(20, null).then(() => {
        written = true;
      });
    });
    expect(await settleProjectSaves("p1", saves)).toBe(true);
    expect(written).toBe(true);
  });

  it("goes by the newest save when an older one failed", async () => {
    const { queues, saves } = page();
    queues.p1 = later(5, null).then(() => {
      queues.p1 = later(5, null);
      throw new Error("first try failed");
    });
    expect(await settleProjectSaves("p1", saves)).toBe(true);
  });
});
