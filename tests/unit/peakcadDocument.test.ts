import { describe, expect, it } from "vitest";
import {
  buildPeakcadDocument,
  parsePeakcadDocument,
  peakcadFilename,
  peakcadNamesMatch,
  peakcadSaveAttempts,
  serializePeakcadDocument,
} from "@/lib/peakcadDocument";
import { editorHistoryEntry, expandHistoryShapes, hydrateEditorHistoryState } from "@/lib/editorHistory";
import type { WorkplaneShape } from "@/types/sketchforge";

function box(overrides: Partial<WorkplaneShape> = {}): WorkplaneShape {
  return {
    id: "box-1",
    name: "Box",
    kind: "box",
    color: "#d41721",
    x: 0,
    z: 0,
    elevation: 0,
    size: 20,
    width: 20,
    depth: 20,
    height: 20,
    rotation: 0,
    locked: false,
    hidden: false,
    ...overrides,
  };
}

describe("peakcad document", () => {
  it("round-trips a project with imported mesh typed arrays", () => {
    const document = buildPeakcadDocument({
      project: {
        id: "project-1",
        name: "Watch plate",
        createdAt: 10,
        updatedAt: 20,
        accent: "gold",
        shapes: 1,
      },
      shapes: [
        box({
          importedMesh: {
            positions: new Float32Array([0, 1, 2, 3, 4, 5]) as unknown as number[],
            indices: new Uint32Array([0, 1, 2]) as unknown as number[],
            baseWidth: 20,
            baseDepth: 20,
            baseHeight: 20,
            triangleCount: 1,
            sourceFormat: "stl",
          },
        }),
      ],
    });

    const parsed = parsePeakcadDocument(serializePeakcadDocument(document));
    expect(parsed.project.name).toBe("Watch plate");
    expect(parsed.shapes[0]?.importedMesh?.positions).toEqual([0, 1, 2, 3, 4, 5]);
    expect(parsed.shapes[0]?.importedMesh?.indices).toEqual([0, 1, 2]);
  });

  it("rejects a non-PeakCAD JSON file", () => {
    expect(() => parsePeakcadDocument(JSON.stringify({ name: "nope" }))).toThrow(/not a Mintr project/i);
  });

  it("keeps the saved format so older projects still open", () => {
    const document = buildPeakcadDocument({
      project: {
        id: "project-1",
        name: "Watch plate",
        createdAt: 10,
        updatedAt: 20,
        accent: "gold",
        shapes: 0,
      },
      shapes: [],
    });
    expect(document.format).toBe("peakcad");
    expect(document.version).toBe(1);
    expect(parsePeakcadDocument(serializePeakcadDocument(document)).project.name).toBe("Watch plate");
  });

  it("builds a safe Windows filename", () => {
    expect(peakcadFilename('Case / "A"')).toBe("Case A.mintr");
    expect(peakcadFilename("   ")).toBe("Untitled design.mintr");
    expect(peakcadFilename("Design · Sep 9.peakcad")).toBe("Design · Sep 9.mintr");
  });

  it("treats a design title as matching its saved project name", () => {
    expect(peakcadNamesMatch("Design · Sep 9", "Design · Sep 9.peakcad")).toBe(true);
    expect(peakcadNamesMatch("Design · Sep 9.peakcad", "Design · Sep 9.peakcad")).toBe(true);
    expect(peakcadNamesMatch("Design · Sep 9", "Design · Sep 9.mintr")).toBe(true);
    expect(peakcadNamesMatch("Design · Sep 9.peakcad", "Design · Sep 9.mintr")).toBe(true);
    expect(peakcadNamesMatch("Design · Sep 9", "Case plate.peakcad")).toBe(false);
    expect(peakcadNamesMatch("  Watch plate  ", "Watch plate")).toBe(true);
  });

  it("round-trips native PeakCAD pieces and a group without an imported STL", () => {
    const cylinder: WorkplaneShape = {
      id: "cyl-1",
      name: "Cylinder",
      kind: "cylinder",
      color: "#e67e22",
      x: 30,
      z: 0,
      elevation: 0,
      size: 16,
      width: 16,
      depth: 16,
      height: 24,
      rotation: 0,
      locked: false,
      hidden: false,
    };
    const groupedChild: WorkplaneShape = {
      ...box({ id: "box-2", name: "Inner box", x: 4 }),
    };
    const document = buildPeakcadDocument({
      project: {
        id: "project-native",
        name: "Native pieces",
        createdAt: 10,
        updatedAt: 20,
        accent: "cyan",
        shapes: 3,
      },
      shapes: [
        box({ id: "box-1", name: "Bottom" }),
        cylinder,
        {
          ...box({ id: "group-1", name: "Group", kind: "box", x: 60 }),
          groupedShapes: [groupedChild],
          groupedBaseWidth: 20,
          groupedBaseDepth: 20,
          groupedBaseHeight: 20,
        },
      ],
    });

    const parsed = parsePeakcadDocument(serializePeakcadDocument(document));
    expect(parsed.shapes).toHaveLength(3);
    expect(parsed.shapes.map((shape) => shape.kind)).toEqual(["box", "cylinder", "box"]);
    expect(parsed.shapes[0]?.importedMesh).toBeUndefined();
    expect(parsed.shapes[1]).toMatchObject({ name: "Cylinder", width: 16, height: 24, x: 30 });
    expect(parsed.shapes[2]?.groupedShapes).toHaveLength(1);
    expect(parsed.shapes[2]?.groupedShapes?.[0]?.name).toBe("Inner box");
    expect(parsed.project.shapes).toBe(3);
  });

  it("round-trips model history including groups, holes, and step names", () => {
    const solid = box({ id: "solid", name: "Solid" });
    const hole = box({ id: "hole", name: "Hole", hole: true, x: 4 });
    const grouped = box({
      id: "group-1",
      name: "Group",
      groupedShapes: [solid, hole],
      groupedBaseWidth: 20,
      groupedBaseDepth: 20,
      groupedBaseHeight: 20,
    });
    const document = buildPeakcadDocument({
      project: {
        id: "shared-1",
        name: "Shared plate",
        createdAt: 10,
        updatedAt: 20,
        accent: "cyan",
        shapes: 1,
      },
      shapes: [grouped],
      history: [
        editorHistoryEntry([solid, hole], [], "Start"),
        editorHistoryEntry([grouped], ["group-1"], "Grouped 2 shapes"),
      ],
      historyIndex: 1,
    });

    const parsed = parsePeakcadDocument(serializePeakcadDocument(document));
    expect(parsed.history).toHaveLength(2);
    expect(parsed.historyIndex).toBe(1);
    expect(parsed.history?.[1]?.label).toBe("Grouped 2 shapes");
    expect(parsed.history?.[0]?.shapes.map((shape) => shape.id)).toEqual(["solid", "hole"]);
    expect(parsed.history?.[0]?.shapes[1]?.hole).toBe(true);
    expect(parsed.history?.[1]?.shapes[0]?.groupedShapes).toHaveLength(2);
    expect(parsed.shapes[0]?.groupedShapes?.map((shape) => shape.id)).toEqual(["solid", "hole"]);

    const hydrated = hydrateEditorHistoryState(parsed.shapes, parsed.history, parsed.historyIndex);
    expect(hydrated.entries).toHaveLength(2);
    expect(hydrated.index).toBe(1);
    expect(hydrated.entries[0]?.shapes).toHaveLength(2);
  });

  it("round-trips history mesh vaults so imported bodies can undo", () => {
    const shape = box({
      id: "import-1",
      kind: "mesh",
      importedMesh: {
        positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
        baseWidth: 1,
        baseDepth: 1,
        baseHeight: 1,
        triangleCount: 1,
        sourceFormat: "stl",
        brepStep: "ISO-10303-21;",
      },
    });
    const document = buildPeakcadDocument({
      project: {
        id: "import-1",
        name: "Imported body",
        createdAt: 10,
        updatedAt: 20,
        accent: "gold",
        shapes: 1,
      },
      shapes: [shape],
      history: [editorHistoryEntry([shape], [shape.id], "Imported")],
      historyIndex: 0,
    });

    const parsed = parsePeakcadDocument(serializePeakcadDocument(document));
    expect(parsed.history?.[0]?.label).toBe("Imported");
    expect(parsed.history?.[0]?.meshVault?.["import-1"]?.positions).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    expect(parsed.history?.[0]?.meshVault?.["import-1"]?.brepStep).toBe("ISO-10303-21;");
    const restored = expandHistoryShapes(parsed.history![0].shapes, parsed.history![0].meshVault);
    expect(restored[0]?.importedMesh?.positions).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    expect(hydrateEditorHistoryState(parsed.shapes, parsed.history, parsed.historyIndex).entries).toHaveLength(1);
  });

  it("writes an unchanged imported mesh once across history entries and restores every step", () => {
    const positions = Array.from({ length: 3000 }, (_, i) => i * 0.5);
    const shape = box({
      id: "import-1",
      kind: "mesh",
      importedMesh: { positions, baseWidth: 1, baseDepth: 1, baseHeight: 1, triangleCount: 1000, sourceFormat: "stl" },
    });
    const moved = { ...shape, x: 10 };
    const rotated = { ...moved, rotation: 45 };
    const history = [
      editorHistoryEntry([shape], [shape.id], "Imported"),
      editorHistoryEntry([moved], [shape.id], "Moved"),
      editorHistoryEntry([rotated], [shape.id], "Rotated"),
    ];
    const document = buildPeakcadDocument({
      project: { id: "import-1", name: "Imported body", createdAt: 10, updatedAt: 20, accent: "gold", shapes: 1 },
      shapes: [rotated],
      history,
      historyIndex: 2,
    });

    const text = serializePeakcadDocument(document);
    // Written once, with the part itself; every history entry points at it.
    expect(text.split("1499.5").length - 1).toBe(1);
    expect(text).toContain('"sameAs":"live/import-1"');

    const parsed = parsePeakcadDocument(text);
    for (const index of [0, 1, 2]) {
      const vault = parsed.history?.[index]?.meshVault?.["import-1"];
      expect(vault?.positions).toHaveLength(3000);
      expect(vault?.positions[2999]).toBe(1499.5);
      expect(vault?.sameAs).toBeUndefined();
    }
    expect(parsed.history?.[2]?.shapes[0]?.rotation).toBe(45);
    expect(hydrateEditorHistoryState(parsed.shapes, parsed.history, parsed.historyIndex).entries).toHaveLength(3);
  });

  it("keeps a full history copy when the part's mesh has changed since", () => {
    const before = Array.from({ length: 900 }, (_, i) => i * 0.25);
    const after = before.map((value) => value + 1000);
    const mesh = (positions: number[]) => ({ positions, baseWidth: 1, baseDepth: 1, baseHeight: 1, triangleCount: 100, sourceFormat: "stl" as const });
    const original = box({ id: "scan", kind: "mesh", importedMesh: mesh(before) });
    const edited = { ...original, importedMesh: mesh(after) };
    const text = serializePeakcadDocument(buildPeakcadDocument({
      project: { id: "scan", name: "Scan", createdAt: 1, updatedAt: 2, accent: "gold", shapes: 1 },
      shapes: [edited],
      history: [editorHistoryEntry([original], [], "Imported"), editorHistoryEntry([edited], [], "Edited")],
      historyIndex: 1,
    }));
    expect(text).toContain('"sameAs":"live/scan"');
    const parsed = parsePeakcadDocument(text);
    expect(parsed.history?.[0]?.meshVault?.scan?.positions[899]).toBe(before[899]);
    expect(parsed.history?.[1]?.meshVault?.scan?.positions[899]).toBe(after[899]);
    // The restored step shares the part's corners instead of holding a second copy.
    expect(parsed.history?.[1]?.meshVault?.scan?.positions).toBe(parsed.shapes[0]?.importedMesh?.positions);
  });

  it("finds a reopened design's history mesh by its numbers when it is a separate copy", () => {
    const positions = Array.from({ length: 900 }, (_, i) => i * 0.5);
    const shape = box({ id: "scan", kind: "mesh", importedMesh: { positions, baseWidth: 1, baseDepth: 1, baseHeight: 1, triangleCount: 100, sourceFormat: "stl" } });
    const copy = { ...shape, importedMesh: { ...shape.importedMesh!, positions: positions.slice() } };
    const text = serializePeakcadDocument(buildPeakcadDocument({
      project: { id: "scan", name: "Scan", createdAt: 1, updatedAt: 2, accent: "gold", shapes: 1 },
      shapes: [shape],
      history: [editorHistoryEntry([copy], [], "Imported")],
      historyIndex: 0,
    }));
    expect(text.split("449.5").length - 1).toBe(1);
    expect(parsePeakcadDocument(text).history?.[0]?.meshVault?.scan?.positions).toHaveLength(900);
  });

  it("keeps every undo step's mesh right when a big save drops the oldest steps", () => {
    const mesh = (offset: number) => ({
      positions: Array.from({ length: 900 }, (_, i) => i * 0.25 + offset),
      baseWidth: 1, baseDepth: 1, baseHeight: 1, triangleCount: 100, sourceFormat: "stl" as const,
    });
    const first = box({ id: "scan", kind: "mesh", importedMesh: mesh(0) });
    const second = { ...first, importedMesh: mesh(1000) };
    const now = { ...first, importedMesh: mesh(2000) };
    const steps = [first, first, first, second, second, now].map((shape, index) => editorHistoryEntry([shape], [], `Step ${index}`));
    // The app builds the document (writing each mesh once, with pointers by step number) and
    // then saves it, which drops the oldest steps when the file is too big.
    const built = buildPeakcadDocument({
      project: { id: "scan", name: "Scan", createdAt: 1, updatedAt: 2, accent: "gold", shapes: 1 },
      shapes: [now],
      history: steps,
      historyIndex: steps.length - 1,
    });
    const expected = [0, 0, 0, 1000, 1000, 2000];
    let trimmed = 0;
    for (const attempt of peakcadSaveAttempts(built)) {
      if (!attempt.history) continue;
      const parsed = parsePeakcadDocument(serializePeakcadDocument(attempt));
      const dropped = steps.length - (parsed.history?.length ?? 0);
      if (dropped > 0) trimmed += 1;
      parsed.history?.forEach((entry, index) => {
        const positions = entry.meshVault?.scan?.positions;
        expect(positions, `step ${index + dropped} after dropping ${dropped}`).toHaveLength(900);
        expect(positions?.[0]).toBe(expected[index + dropped]);
      });
    }
    expect(trimmed).toBeGreaterThan(1);
  });

  it("opens a file that Notepad re-saved with a UTF-8 BOM", () => {
    const document = buildPeakcadDocument({
      project: { id: "p", name: "Plate", createdAt: 1, updatedAt: 2, accent: "gold", shapes: 0 },
      shapes: [],
    });
    expect(parsePeakcadDocument(`\uFEFF${serializePeakcadDocument(document)}`).project.name).toBe("Plate");
  });

  it("refuses a file written by a newer Mintr instead of silently downgrading it", () => {
    const document = buildPeakcadDocument({
      project: { id: "p", name: "Plate", createdAt: 1, updatedAt: 2, accent: "gold", shapes: 0 },
      shapes: [],
    });
    const record = JSON.parse(serializePeakcadDocument(document));
    record.version = 999;
    expect(() => parsePeakcadDocument(JSON.stringify(record))).toThrow(/newer Mintr/i);
  });
});
