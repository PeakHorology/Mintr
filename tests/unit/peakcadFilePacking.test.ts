import { describe, expect, it } from "vitest";
import {
  buildPeakcadDocument,
  isPackedPeakcadText,
  packMintrGuideText,
  packPeakcadText,
  parsePeakcadDocument,
  serializeMintrGuide,
  serializePeakcadDocument,
  unpackMintrGuideText,
  unpackPeakcadText,
} from "@/lib/peakcadDocument";
import { decryptPeakcadText, encryptPeakcadText, isEncryptedPeakcadText } from "@/lib/peakcadFileLock";
import type { EditorHistoryEntry } from "@/lib/editorHistory";
import type { WorkplaneShape } from "@/types/sketchforge";

const project = { id: "pack-test", name: "Pack test", createdAt: 1, updatedAt: 2, accent: "cyan" as const, shapes: 1 };

function bigMesh(seed: number, triangles = 4_000) {
  const positions: number[] = [];
  for (let index = 0; index < triangles * 9; index += 1) positions.push(Math.sin(index * 0.37 + seed) * 25.123456789);
  return positions;
}

const box = { id: "box-1", name: "Box", kind: "box", color: "#ff8800", x: 0, z: 0, size: 20, width: 20, depth: 20, height: 10 } as WorkplaneShape;

/** Each step holds its own copy of the same mesh, the way a design reopened from storage does. */
function historyWithCopiedMesh(steps: number): EditorHistoryEntry[] {
  const mesh = bigMesh(1);
  return Array.from({ length: steps }, (_, index) => ({
    shapes: [{ ...box, x: index }],
    selectedIds: [],
    fingerprint: `step-${index}`,
    estimatedBytes: 1,
    label: `Step ${index}`,
    meshVault: { "uploaded-mesh-1": { positions: [...mesh] } },
  }));
}

describe("design files written packed", () => {
  it("packs a design and opens it unchanged", async () => {
    const plain = serializePeakcadDocument(buildPeakcadDocument({ project, shapes: [box] }));
    const packed = await packPeakcadText(plain);
    expect(isPackedPeakcadText(packed)).toBe(true);
    expect(await unpackPeakcadText(packed)).toBe(plain);
    expect(parsePeakcadDocument(await unpackPeakcadText(packed)).shapes[0]?.id).toBe("box-1");
  });

  it("leaves packed, locked and unrelated text as it is", async () => {
    const plain = serializePeakcadDocument(buildPeakcadDocument({ project, shapes: [box] }));
    const packed = await packPeakcadText(plain);
    expect(await packPeakcadText(packed)).toBe(packed);
    const locked = await encryptPeakcadText(plain, "secret", { iterations: 1_000 });
    expect(await packPeakcadText(locked)).toBe(locked);
    expect(await packPeakcadText("hello")).toBe("hello");
    expect(await unpackPeakcadText(plain)).toBe(plain);
  });

  it("packs before locking, and the design opens again after unlocking", async () => {
    const plain = serializePeakcadDocument(buildPeakcadDocument({ project, shapes: [box] }));
    const locked = await encryptPeakcadText(await packPeakcadText(plain), "secret", { iterations: 1_000 });
    expect(isEncryptedPeakcadText(locked)).toBe(true);
    const opened = await unpackPeakcadText(await decryptPeakcadText(locked, "secret"));
    expect(opened).toBe(plain);
  });

  // Real designs pack 8-12x; these made-up numbers are close to random, so only "smaller" is asked.
  it("makes a mesh-heavy design smaller", async () => {
    const plain = serializePeakcadDocument(buildPeakcadDocument({
      project,
      shapes: [box],
      history: historyWithCopiedMesh(2),
      historyIndex: 1,
    }));
    const packed = await packPeakcadText(plain);
    expect(packed.length).toBeLessThan(plain.length);
  });
});

describe("repeated meshes in undo history", () => {
  it("writes a mesh once even when each step holds its own copy", () => {
    const history = historyWithCopiedMesh(6);
    const text = serializePeakcadDocument(buildPeakcadDocument({ project, shapes: [box], history, historyIndex: 5 }));
    const once = JSON.stringify(history[0].meshVault?.["uploaded-mesh-1"]?.positions).length;
    expect(text.length).toBeLessThan(once * 1.5);

    const opened = parsePeakcadDocument(text);
    expect(opened.history).toHaveLength(6);
    for (const entry of opened.history ?? []) {
      expect(entry.meshVault?.["uploaded-mesh-1"]?.positions).toEqual(history[0].meshVault?.["uploaded-mesh-1"]?.positions);
    }
  });

  it("keeps meshes that differ, even by one number", () => {
    const history = historyWithCopiedMesh(3);
    const changed = [...(history[2].meshVault?.["uploaded-mesh-1"]?.positions ?? [])];
    changed[changed.length - 1] += 0.001;
    history[2] = { ...history[2], meshVault: { "uploaded-mesh-1": { positions: changed } } };
    const opened = parsePeakcadDocument(serializePeakcadDocument(buildPeakcadDocument({ project, shapes: [box], history, historyIndex: 2 })));
    expect(opened.history?.[1]?.meshVault?.["uploaded-mesh-1"]?.positions).toEqual(history[0].meshVault?.["uploaded-mesh-1"]?.positions);
    expect(opened.history?.[2]?.meshVault?.["uploaded-mesh-1"]?.positions).toEqual(changed);
  });

  it("a tutorial keeps every step and mesh through packing", async () => {
    const history = historyWithCopiedMesh(4);
    const steps = history.map((_, index) => ({ historyIndex: index, label: `Step ${index}`, included: true, cue: "box" }));
    const document = buildPeakcadDocument({
      project,
      shapes: history[0].shapes,
      history,
      historyIndex: 0,
      guide: { title: "Pack guide", author: "Mintr", summary: "Steps.", steps },
    });
    const file = await packMintrGuideText(serializeMintrGuide(document));
    const opened = parsePeakcadDocument(await unpackMintrGuideText(file));
    expect(opened.guide?.steps.map((step) => step.historyIndex)).toEqual([0, 1, 2, 3]);
    expect(opened.history?.map((entry) => entry.label)).toEqual(history.map((entry) => entry.label));
    expect(opened.history?.map((entry) => entry.shapes[0]?.x)).toEqual([0, 1, 2, 3]);
    for (const entry of opened.history ?? []) {
      expect(entry.meshVault?.["uploaded-mesh-1"]?.positions).toEqual(history[0].meshVault?.["uploaded-mesh-1"]?.positions);
    }
  });
});
