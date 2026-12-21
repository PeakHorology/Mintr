import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { createShapeObject } from "@/components/viewport/shapeObjects";
import { markShadowsDirtyIfChanged } from "@/components/viewport/shadows";
import { disposeObject, onSilhouetteReady, refreshSilhouetteOutlines, syncSelectionOutline } from "@/components/viewport/shapeOutlines";
import { rebuildSelectionHelpers } from "@/components/viewport/transformOverlaySync";
import type { ThreeState } from "@/components/viewport/viewportTypes";
import {
  MAX_EDITOR_HISTORY_BYTES,
  MAX_EDITOR_HISTORY_ENTRIES,
  appendEditorHistorySnapshot,
  editorHistoryEntry,
  estimateHistoryBytes,
  expandHistoryShapes,
  hydrateEditorHistoryState,
} from "@/lib/editorHistory";
import { EMPTY_GUIDE_LOG, syncGuideLog } from "@/lib/guideLog";
import { rebuildLinearPatternFeature } from "@/lib/patternFeature";
import { buildPeakcadDocument, parsePeakcadDocument, serializePeakcadDocument } from "@/lib/peakcadDocument";
import { MeshBlobHydrator, createCollectingSink, dehydrateHistoryEntry, designHasLostParts } from "@/lib/projectMeshBlobs";
import { snapSketchPoint } from "@/lib/sketch/snaps";
import {
  circleSketchGeometry,
  composeSketchProfile,
  ellipseSketchGeometry,
  offsetStraightRing,
  offsetTargetHit,
  rectangleSketchGeometry,
  regularPolygonSketchGeometry,
  roundedRectangleSketchGeometry,
} from "@/lib/sketchDrawShapes";
import { serializeSketchLoop } from "@/lib/sketchExtrusionSolid";
import { orderedSketchPaths, shapeFromSketchProfile } from "@/lib/sketchProfileShape";
import { importedShapeFromTriangleSoup } from "@/lib/stlImport";
import { printMeshForShape } from "@/lib/texture/texturedShape";
import { to3mfForShapes } from "@/lib/threeMfExport";
import { importedShapeFrom3mf } from "@/lib/threeMfImport";
import type { SketchProfile, WorkplaneShape } from "@/types/sketchforge";

// The overlay is a React file the tests do not compile, and only its shapes are named here.
vi.mock("@/components/workplane/TransformOverlay", () => ({ rotationWheelRadiiFromPlaneRadius: () => ({}) }));

const MODEL = "3D/3dmodel.model";
const cube: WorkplaneShape = { id: "a", name: "Box", kind: "box", color: "#ef6789", rotation: 0, x: 0, z: 0, elevation: 0, size: 20, width: 20, height: 20, depth: 20 };
const xmlOf = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)[MODEL]);

/** Volume and size of what the plate of a 3MF holds, counting every copy (moves along X only). */
function plate(xml: string) {
  const objects = new Map([...xml.matchAll(/<object id="(\d+)"[^>]*>([\s\S]*?)<\/object>/g)].map((match) => [match[1], match[2]]));
  let volume = 0;
  const box = new THREE.Box3();
  const visit = (body: string, shift: number) => {
    const points = [...body.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)].map((match) => new THREE.Vector3(Number(match[1]) + shift, Number(match[2]), Number(match[3])));
    for (const match of body.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)) {
      const [a, b, c] = match.slice(1, 4).map((index) => points[Number(index)]);
      [a, b, c].forEach((point) => box.expandByPoint(point));
      volume += a.dot(b.clone().cross(c)) / 6;
    }
    for (const match of body.matchAll(/<(?:item|component) objectid="(\d+)"([^>]*)\/>/g)) {
      visit(objects.get(match[1])!, shift + Number(/transform="([^"]+)"/.exec(match[2])?.[1].split(" ")[9] ?? 0));
    }
  };
  visit(xml.split("<build>")[1], 0);
  return { volume, size: box.getSize(new THREE.Vector3()).toArray() };
}

function meshVolume(shape: WorkplaneShape) {
  const mesh = printMeshForShape(shape);
  const at = (index: number) => new THREE.Vector3(...mesh.vertices[index]);
  return mesh.faces.reduce((sum, [a, b, c]) => sum + at(a).dot(at(b).cross(at(c))) / 6, 0);
}

describe("3MF export and import", () => {
  it("prints a resized Tie exactly as the STL does", () => {
    for (const extra of [{ kind: "tube", bevel: 3 }, { radius: 4 }, { kind: "cone", baseRadius: 10, topRadius: 3 }] as Partial<WorkplaneShape>[]) {
      for (const [scale, pose] of [[0.5, {}], [2, { rotation: 30, rotationX: 20, mirrorX: true }]] as [number, Partial<WorkplaneShape>][]) {
        const tie = {
          ...cube, kind: "group", id: "tie", width: 60 * scale, size: 60 * scale, depth: 20 * scale, height: 20 * scale,
          groupedBaseWidth: 60, groupedBaseDepth: 20, groupedBaseHeight: 20, csg: { op: "assemble", version: 1 },
          groupedShapes: [{ ...cube, ...extra, x: -20 }, { ...cube, id: "b", x: 20 }], ...pose,
        } as WorkplaneShape;
        const xml = xmlOf(to3mfForShapes([tie]).bytes);
        expect(plate(xml).volume).toBeCloseTo(meshVolume(tie), 1);
        expect(xml.match(/<mesh>/g)).toHaveLength(2);
      }
    }
  });

  const unit = to3mfForShapes([{ ...cube, size: 1, width: 1, height: 1, depth: 1 }]).bytes;
  const template = unzipSync(unit);
  const original = xmlOf(unit);
  const item = /<item\b[^>]+\/>/.exec(original)![0];
  const object = /<object\b[\s\S]*?<\/object>/.exec(original)![0];
  const moved = item.replace("/>", ' transform="1 0 0 0 1 0 0 0 1 10 0 0"/>');
  const open = (xml: string) => importedShapeFrom3mf("part.3mf", zipSync({ ...template, [MODEL]: strToU8(xml) }).slice().buffer)!;

  it("shows a part as many times as the file prints it, and writes each copy back", () => {
    const assembled = original
      .replace("</resources>", `<object id="9" type="model"><components>${[item, moved].map((text) => text.replace("<item", "<component")).join("")}</components></object></resources>`)
      .replace(item, '<item objectid="9"/>');
    for (const xml of [original.replace(item, item + moved), assembled]) {
      const shape = open(xml);
      expect(shape.width).toBeCloseTo(11, 4);
      expect(meshVolume(shape)).toBeCloseTo(2, 4);
      const same = to3mfForShapes([shape]);
      expect(same.preserved).toBe(true);
      expect(plate(xmlOf(same.bytes)).volume).toBeCloseTo(2, 4);
      const wide = plate(xmlOf(to3mfForShapes([{ ...shape, width: 22, size: 22 }]).bytes));
      expect(wide.volume).toBeCloseTo(4, 4);
      expect(wide.size[0]).toBeCloseTo(22, 4);
    }
  });

  it("leaves out a part the file has but does not print", () => {
    const shape = open(original.replace("</resources>", `${object.replace('id="1"', 'id="8"').replace(/x="([^"]+)"/g, (_, x) => `x="${Number(x) + 10}"`)}</resources>`));
    expect(shape.width).toBeCloseTo(1, 4);
    expect(xmlOf(to3mfForShapes([shape]).bytes)).toContain('id="8"');
  });

  it("reads units written in single quotes", () => {
    expect(open(original.replace('unit="millimeter"', "unit='inch'")).width).toBeCloseTo(25.4, 4);
  });
});

const origin = { x: 0, z: 0 };
const profileOf = (geometry: Parameters<typeof composeSketchProfile>[0][number] | null) => composeSketchProfile([geometry!]) as SketchProfile;

describe("sketch shapes keep what was drawn", () => {
  it("extrudes polygons with flat sides", () => {
    for (let sides = 5; sides <= 16; sides += 1) {
      const profile = profileOf(regularPolygonSketchGeometry(origin, { x: 10, z: 0 }, sides));
      const shape = shapeFromSketchProfile(profile, 10)!;
      expect(meshVolume(shape)).toBeCloseTo(500 * sides * Math.sin((2 * Math.PI) / sides), 1);
      expect(serializeSketchLoop(orderedSketchPaths(profile)[0], shape.sketchDoc)?.kind).toBe("wire");
    }
  });

  it("keeps an almost round ellipse and an edited circle, and a real circle", () => {
    const ellipse = shapeFromSketchProfile(profileOf(ellipseSketchGeometry(origin, { x: 20, z: 19.8 })), 10)!;
    expect([ellipse.width, ellipse.depth]).toEqual([expect.closeTo(20, 3), expect.closeTo(19.8, 3)]);
    const diamond = profileOf(circleSketchGeometry(origin, 10));
    for (const point of diamond.points) point.handleIn = point.handleOut = { x: point.x, z: point.z };
    expect(meshVolume(shapeFromSketchProfile(diamond, 10)!)).toBeCloseTo(2000, 1);
    const circle = profileOf(circleSketchGeometry(origin, 10));
    expect(serializeSketchLoop(orderedSketchPaths(circle)[0], undefined)?.kind).toBe("circle");
  });

  it("refuses an inset that leaves nothing", () => {
    const inset = (profile: SketchProfile, distance: number) => offsetTargetHit(profile, { segmentIds: profile.segments.map((segment) => segment.id) } as never, distance);
    const square = profileOf(rectangleSketchGeometry(origin, { x: 10, z: 10 }));
    expect(inset(square, -2)).not.toBeNull();
    for (const distance of [-5, -6, -11, -40]) expect(inset(square, distance)).toBeNull();
    const plate = profileOf(rectangleSketchGeometry(origin, { x: 20, z: 10 }));
    for (const distance of [-5, -6, -11]) expect(inset(plate, distance)).toBeNull();
    const rounded = profileOf(roundedRectangleSketchGeometry(origin, { x: 40, z: 10 }, 4.9));
    expect(inset(rounded, -2)).not.toBeNull();
    expect(inset(rounded, -5)).toBeNull();
  });

  it("drops a side that shrinks away and keeps the rest of the outline", () => {
    // A 20 mm square with a 1 mm bevel on one corner; 3 mm in, the bevel is gone.
    const beveled = [{ x: 0, z: 0 }, { x: 20, z: 0 }, { x: 20, z: 19 }, { x: 19, z: 20 }, { x: 0, z: 20 }];
    for (const ring of [beveled, [...beveled].reverse()]) {
      const moved = offsetStraightRing(ring, -3)!.preview;
      const width = Math.max(...moved.map((point) => point.x)) - Math.min(...moved.map((point) => point.x));
      expect(width).toBeCloseTo(14, 6);
    }
    // A U: 3 mm in, its 4 mm arms are gone, so there is no single outline left to draw.
    const u = [{ x: 0, z: 0 }, { x: 20, z: 0 }, { x: 20, z: 20 }, { x: 16, z: 20 }, { x: 16, z: 4 }, { x: 4, z: 4 }, { x: 4, z: 20 }, { x: 0, z: 20 }];
    expect(offsetStraightRing(u, -1)).not.toBeNull();
    expect(offsetStraightRing(u, -3)).toBeNull();
    expect(offsetStraightRing(u, 1)).not.toBeNull();
  });

  it("snaps to the curve itself, not to the straight line between its ends", () => {
    const circle = profileOf(circleSketchGeometry(origin, 10));
    const snap = (profile: SketchProfile, x: number, z: number) => snapSketchPoint(profile, { cursor: { x, z }, screenUnit: 0.01 });
    expect(snap(circle, 5, 5).kind).toBe("grid");
    const mid = snap(circle, Math.SQRT1_2 * 10, Math.SQRT1_2 * 10);
    expect(mid.kind).toBe("midpoint");
    expect(Math.hypot(mid.x, mid.z)).toBeCloseTo(10, 2);
    const crossed = {
      ...circle,
      points: [...circle.points, { id: "lo", x: 3, z: 0 }, { id: "hi", x: 3, z: 20 }],
      segments: [...circle.segments, { id: "cut", kind: "line" as const, startId: "lo", endId: "hi" }],
    } as SketchProfile;
    const hit = snap(crossed, 3, Math.sqrt(91));
    expect(hit.kind).toBe("intersection");
    expect(hit.z).toBeCloseTo(Math.sqrt(91), 2);
    expect(snap(crossed, 3, 7).kind).not.toBe("intersection");
  });
});

const step = (x: number, extra: Partial<WorkplaneShape> = {}) => editorHistoryEntry([{ ...cube, x, ...extra }], []);
const xs = (entries: { shapes: WorkplaneShape[] }[]) => entries.map((entry) => entry.shapes[0].x);

describe("undo steps", () => {
  const mesh = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], triangleCount: 1, sourceFormat: "step" as const, baseWidth: 1, baseDepth: 1, baseHeight: 1 };
  const part = { ...cube, kind: "mesh", importedMesh: { ...mesh, brepStep: "STEP" } } as WorkplaneShape;

  it("still know a part is missing after the design is stored, reopened and saved to a file", () => {
    const { sink, blobs } = createCollectingSink();
    const stored = dehydrateHistoryEntry(editorHistoryEntry([part], []), sink, new Set());
    for (const gone of ["g:", "s:"]) {
      const left = new Map([...blobs].filter(([key]) => (gone === "s:" ? !key.startsWith("s:") : key.startsWith("s:"))));
      const opened = new MeshBlobHydrator(left).historyEntry(stored);
      const shapes = expandHistoryShapes(opened.shapes, opened.meshVault);
      expect(designHasLostParts(shapes)).toBe(true);
      // Recorded again as a step of its own.
      const again = editorHistoryEntry(shapes, []);
      expect(designHasLostParts(expandHistoryShapes(again.shapes, again.meshVault))).toBe(true);
      // Stored once more, and written to a file.
      const second = createCollectingSink();
      const reopened = new MeshBlobHydrator(second.blobs).historyEntry(dehydrateHistoryEntry(opened, second.sink, new Set()));
      expect(designHasLostParts(expandHistoryShapes(reopened.shapes, reopened.meshVault))).toBe(true);
      const file = parsePeakcadDocument(serializePeakcadDocument(buildPeakcadDocument({
        project: { id: "p", name: "p", createdAt: 1, updatedAt: 1, accent: "cyan", shapes: 0 }, shapes: [], history: [opened], historyIndex: 0,
      })));
      expect(designHasLostParts(expandHistoryShapes(file.history![0].shapes, file.history![0].meshVault))).toBe(true);
    }
    const whole = new MeshBlobHydrator(blobs).historyEntry(stored);
    expect(designHasLostParts(expandHistoryShapes(whole.shapes, whole.meshVault))).toBe(false);
  });

  it("keep the original 3MF of a deleted part, in the file and in the store", async () => {
    const bytes = zipSync({ ...unzipSync(to3mfForShapes([cube]).bytes), "Metadata/test.config": strToU8("keep me") });
    const imported = importedShapeFrom3mf("part.3mf", bytes.slice().buffer)!;
    const history = [editorHistoryEntry([imported], []), editorHistoryEntry([], [])];
    const text = serializePeakcadDocument(buildPeakcadDocument({
      project: { id: "p", name: "p", createdAt: 1, updatedAt: 1, accent: "cyan", shapes: 0 }, shapes: [], history, historyIndex: 1,
    }));
    const { sink, blobs } = createCollectingSink();
    const keys = new Set<string>();
    const stored = history.map((entry) => dehydrateHistoryEntry(entry, sink, keys));
    expect([...blobs.keys()].every((key) => keys.has(key))).toBe(true);

    for (const from of ["file", "store"]) {
      vi.resetModules();
      const document = await import("@/lib/peakcadDocument");
      const store = await import("@/lib/projectMeshBlobs");
      const editor = await import("@/lib/editorHistory");
      const exporter = await import("@/lib/threeMfExport");
      const first = from === "file"
        ? document.parsePeakcadDocument(text).history![0]
        : new store.MeshBlobHydrator(blobs).historyEntry(stored[0]);
      const out = exporter.to3mfForShapes(editor.expandHistoryShapes(first.shapes, first.meshVault));
      expect(out.preserved).toBe(true);
      expect(strFromU8(unzipSync(out.bytes)["Metadata/test.config"])).toBe("keep me");
    }
  });

  it("count each large solid once", () => {
    const solid = "x".repeat(1_000_000);
    const shared = Array.from({ length: 10 }, (_, index) => step(index, { reshapeBrep: solid }));
    expect(estimateHistoryBytes(shared)).toBeLessThan(1_200_000);
    const different = Array.from({ length: 10 }, (_, index) => step(index, { reshapeBrep: String(index).padEnd(1_000_000, "x") }));
    expect(estimateHistoryBytes(different)).toBeGreaterThan(10_000_000);
  });

  it("keep redo when a long design is opened part-way back", () => {
    const entries = Array.from({ length: MAX_EDITOR_HISTORY_ENTRIES + 20 }, (_, index) => step(index));
    for (const at of [0, 1, 500, entries.length - 1]) {
      const state = hydrateEditorHistoryState(entries[at].shapes, entries, at);
      expect(state.entries).toHaveLength(MAX_EDITOR_HISTORY_ENTRIES);
      expect(state.entries[state.index].shapes[0].x).toBe(at);
      if (at < 500) expect(state.entries.length - state.index - 1).toBeGreaterThan(900);
    }
    const heavy = entries.slice(0, 5).map((entry) => ({ ...entry, estimatedBytes: Math.floor(MAX_EDITOR_HISTORY_BYTES * 0.3) }));
    const state = hydrateEditorHistoryState(heavy[0].shapes, heavy, 0);
    expect([state.entries.length, state.index]).toEqual([3, 0]);
  });
});

describe("guide log", () => {
  it("keeps every step when a design returns to an earlier look", () => {
    const share = [0.12, 0.12, 0.15, 0.15];
    const history = [0, 1, 0, 3].map((x, index) => ({ ...step(x), estimatedBytes: Math.floor(MAX_EDITOR_HISTORY_BYTES * share[index]) }));
    const log = syncGuideLog(EMPTY_GUIDE_LOG, history, 3);
    const next = appendEditorHistorySnapshot(history, 3, { ...step(4), estimatedBytes: Math.floor(MAX_EDITOR_HISTORY_BYTES * 0.65) });
    expect(xs(next.entries)).toEqual([0, 3, 4]);
    expect(xs(syncGuideLog(log, next.entries, next.index).entries)).toEqual([0, 1, 0, 3, 4]);
    // Reopened: the same steps, but not the same objects.
    expect(xs(syncGuideLog(structuredClone(log), next.entries, next.index).entries)).toEqual([0, 1, 0, 3, 4]);
  });

  it("follows an undo and a new branch", () => {
    const history = [0, 1, 0, 3].map((x) => step(x));
    const log = syncGuideLog(EMPTY_GUIDE_LOG, history, 3);
    expect(xs(syncGuideLog(log, history, 0).entries)).toEqual([0]);
    const branch = appendEditorHistorySnapshot(history, 0, step(3));
    expect(xs(syncGuideLog(log, branch.entries, branch.index).entries)).toEqual([0, 3]);
  });

  it("keeps the reshape recipe and leaves its solid out", () => {
    const entry = step(0, { reshape: { turn: 20 }, reshapeBrep: "x".repeat(100_000), reshapeBuilt: "k" } as Partial<WorkplaneShape>);
    const [slim] = syncGuideLog(EMPTY_GUIDE_LOG, [entry], 0).entries;
    expect(slim.shapes[0].reshape).toEqual({ turn: 20 });
    expect(slim.shapes[0].reshapeBrep).toBeUndefined();
    expect(slim.estimatedBytes).toBeLessThan(5000);
  });
});

describe("the view", () => {
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 6000);
  camera.position.set(60, 70, 95);
  camera.updateMatrixWorld();
  const outlines = (root: THREE.Object3D) => {
    const found: THREE.Object3D[] = [];
    root.traverse((child) => {
      if (child.userData.outlineLine) found.push(child);
    });
    return found;
  };

  it("shows a patterned part's new wall, top, slope and rounding", () => {
    const copyOf = (shape: WorkplaneShape) => rebuildLinearPatternFeature(shape, { countX: 2, countZ: 1, countY: 1, spacingX: 25, spacingZ: 25, spacingY: 25 }, "pattern")![1];
    const cornersOf = (shape: WorkplaneShape) => {
      const body = createShapeObject(shape).children[0] as THREE.Mesh;
      return [...body.geometry.getAttribute("position").array].map((value) => value.toFixed(4)).join();
    };
    const edits: [Partial<WorkplaneShape>, Partial<WorkplaneShape>][] = [
      [{ kind: "tube", bevel: 2 }, { bevel: 5 }],
      [{ kind: "cone", baseRadius: 10, topRadius: 0 }, { topRadius: 6 }],
      [{ kind: "cone", baseRadius: 10, topRadius: 2 }, { baseRadius: 7 }],
      [{ kind: "roof" }, { leftAngle: 60, rightAngle: 30 }],
      [{ radius: 1 }, { radius: 4 }],
    ];
    for (const [before, change] of edits) {
      const first = { ...cube, ...before } as WorkplaneShape;
      const old = cornersOf(copyOf(first));
      const next = copyOf({ ...first, ...change });
      expect(cornersOf(next)).not.toBe(old);
      expect(cornersOf(next)).toBe(cornersOf({ ...next, patternFeature: undefined }));
    }
  });

  it("keeps the same outline and ground shadow while nothing about them changes", () => {
    const root = createShapeObject(cube);
    syncSelectionOutline(root, true, camera);
    const drawn = outlines(root);
    expect(drawn.length).toBeGreaterThan(0);
    root.position.x = 30;
    syncSelectionOutline(root, true, camera);
    expect(outlines(root)).toEqual(drawn);
    syncSelectionOutline(root, false, camera);
    expect(outlines(root)).toHaveLength(0);

    const state = { helperLayer: new THREE.Group() } as unknown as ThreeState;
    const other = { ...cube, id: "b", x: 40 };
    rebuildSelectionHelpers(state, [cube, other], ["a", "b"]);
    const [first, second] = [...state.helperLayer.children];
    first.position.x = 12;
    rebuildSelectionHelpers(state, [cube, { ...other, x: 50 }], ["a", "b"]);
    expect(state.helperLayer.children).toHaveLength(2);
    expect(state.helperLayer.children).toContain(first);
    expect(first.position.x).toBe(0);
    expect(state.helperLayer.children).not.toContain(second);
    rebuildSelectionHelpers(state, [cube, other], []);
    expect(state.helperLayer.children).toHaveLength(0);
  });

  it("redraws shadows only when something that casts one changes", () => {
    const state = { shapeLayer: new THREE.Group(), renderer: { shadowMap: {} }, keyLight: { shadow: {} } } as unknown as ThreeState;
    const root = createShapeObject(cube);
    state.shapeLayer.add(root);
    const redraws = () => {
      state.renderer.shadowMap.needsUpdate = false;
      markShadowsDirtyIfChanged(state);
      return state.renderer.shadowMap.needsUpdate;
    };
    expect([redraws(), redraws()]).toEqual([true, false]);
    root.position.x = 5;
    expect([redraws(), redraws()]).toEqual([true, false]);
    state.shapeLayer.remove(root);
    expect(redraws()).toBe(true);
  });

  it("outlines a big scan at once with a box, then with its real edge", async () => {
    const bumpy = (cells: number) => {
      const plane = new THREE.SphereGeometry(10, cells, cells).toNonIndexed();
      return importedShapeFromTriangleSoup("scan.stl", plane.getAttribute("position").array as Float32Array, undefined, "stl", "keep-orientation")!;
    };
    const layer = new THREE.Group();
    const root = createShapeObject(bumpy(130));
    layer.add(root);
    const ready = new Promise<void>((resolve) => {
      const stop = onSilhouetteReady(() => {
        stop();
        resolve();
      });
    });
    syncSelectionOutline(root, true, camera);
    expect(outlines(root).map((line) => Boolean(line.userData.outlineBox))).toEqual([true]);
    await ready;
    refreshSilhouetteOutlines({ shapeLayer: layer, camera } as unknown as ThreeState);
    expect(outlines(root).map((line) => Boolean(line.userData.silhouetteOutline))).toEqual([true]);
    const settled = outlines(root);
    syncSelectionOutline(root, true, camera);
    expect(outlines(root)).toEqual(settled);

    // Deselected before it was ready: the result is not drawn.
    const other = createShapeObject(bumpy(140));
    layer.add(other);
    syncSelectionOutline(other, true, camera);
    syncSelectionOutline(other, false, camera);
    await new Promise((resolve) => setTimeout(resolve, 60));
    refreshSilhouetteOutlines({ shapeLayer: layer, camera } as unknown as ThreeState);
    expect(outlines(other)).toHaveLength(0);
    disposeObject(other);
    disposeObject(root);
  });
});
