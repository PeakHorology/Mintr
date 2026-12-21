import { describe, expect, it } from "vitest";
import {
  fileRevision,
  nextRevision,
  queueProjectSave,
  setFileRevision,
  writeFileVersion,
  type FileRevisions,
  type ProjectSaveQueues,
} from "@/lib/projectFileWrites";

const FILE = "C:\\Designs\\Part.mintr";
const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("a design's file writes", () => {
  it("never lets a slow older Save land on a newer autosave", async () => {
    const files: FileRevisions = {};
    const queues: ProjectSaveQueues = {};
    const disk: number[] = [];
    const save = async (revision: number, packing: number) => {
      await later(packing);
      return queueProjectSave(queues, "a", () => writeFileVersion(files, FILE, revision, async () => {
        await later(5);
        disk.push(revision);
      }));
    };
    const [older, newer] = await Promise.all([save(100, 40), save(101, 0)]);
    expect(newer).toBe(true);
    expect(older).toBe(false);
    expect(disk).toEqual([101]);
    expect(fileRevision(files, FILE)).toBe(101);
    await later(0);
    expect(queues).toEqual({});
  });

  it("remembers a revision only once its write worked, and carries on after a failure", async () => {
    const files: FileRevisions = {};
    const queues: ProjectSaveQueues = {};
    const failed = queueProjectSave(queues, "a", () => writeFileVersion(files, FILE, 5, async () => {
      throw new Error("The drive is full");
    }));
    const next = queueProjectSave(queues, "a", () => writeFileVersion(files, FILE, 5, async () => undefined));
    await expect(failed).rejects.toThrow("full");
    expect(await next).toBe(true);
    expect(fileRevision(files, FILE)).toBe(5);
  });

  it("keeps each file's revision apart, however its path is spelled", () => {
    const files: FileRevisions = {};
    setFileRevision(files, FILE, 7);
    expect(fileRevision(files, "c:/designs/part.mintr")).toBe(7);
    expect(fileRevision(files, "C:\\Designs\\Copy.mintr")).toBe(0);
    setFileRevision(files, FILE);
    expect(fileRevision(files, FILE)).toBe(0);
  });
});

describe("nextRevision", () => {
  it("is the time now, or later than a version from a computer whose clock runs ahead", () => {
    expect(nextRevision(1000, 0, undefined, 900)).toBe(1000);
    expect(nextRevision(1000, 0, 301_000, 900)).toBe(301_001);
  });
});
