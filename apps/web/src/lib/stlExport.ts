import { meshForShape, type MeshData, type Vec3 } from "@/lib/editorShapeMesh";
import { shapeUsesImportedMesh } from "@/lib/gridfinity";
import { printMeshForShape } from "@/lib/texture/texturedShape";
import type { WorkplaneShape } from "@/types/sketchforge";

export const STL_HEADER = "PeakCAD binary STL";

function normalFor(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const length = Math.hypot(nx, ny, nz) || 1;
  return [nx / length, ny / length, nz / length];
}

/** Editor Y-up → slicer Z-up (rotate +90° about X), the same frame 3MF and STEP exports use. */
export function stlZUp(p: readonly number[]): Vec3 {
  return [p[0], -p[2], p[1]];
}

/**
 * Binary STL (little-endian). Much cheaper than ASCII string join for large meshes.
 *
 * Written in slicer Z-up like the 3MF and STEP exporters. Slicers assume Z-up,
 * so a Y-up STL lands on its side in Cura / PreForm / Bambu — the model's
 * height became its depth. A proper rotation keeps triangle winding intact.
 */
export function toStl(meshes: readonly MeshData[]): Uint8Array {
  let triangleCount = 0;
  for (const mesh of meshes) triangleCount += mesh.faces.length;
  return writeStl(triangleCount, meshes);
}

const PIECE_TRIANGLES = 10_000;

/** An imported triangle soup a piece at a time, each piece placed exactly as the whole would be. */
function* importedPieces(shape: WorkplaneShape, mesh: NonNullable<WorkplaneShape["importedMesh"]>): Generator<MeshData> {
  const step = PIECE_TRIANGLES * 9;
  const end = Math.floor(mesh.positions.length / 9) * 9;
  for (let start = 0; start < end; start += step) {
    const positions = mesh.positions.slice(start, Math.min(end, start + step));
    yield meshForShape({ ...shape, importedMesh: { ...mesh, positions, normals: undefined, triangleCount: positions.length / 9 } });
  }
}

/**
 * The STL for whole shapes. A big scan goes straight into the file a piece at a time: laying it all
 * out first took hundreds of MB for a million triangles, more than a tablet may have free.
 */
export function toStlForShapes(shapes: readonly WorkplaneShape[]): Uint8Array {
  let triangleCount = 0;
  const sources = shapes.map((shape) => {
    const mesh = shape.importedMesh;
    if (shapeUsesImportedMesh(shape) && mesh && !mesh.indices?.length && !shape.surfaceTexture && mesh.positions.length > PIECE_TRIANGLES * 9) {
      triangleCount += Math.floor(mesh.positions.length / 9);
      return () => importedPieces(shape, mesh);
    }
    const whole = [printMeshForShape(shape)];
    triangleCount += whole[0].faces.length;
    return () => whole;
  });
  return writeStl(triangleCount, (function* () {
    for (const source of sources) yield* source();
  })());
}

function writeStl(triangleCount: number, meshes: Iterable<MeshData>): Uint8Array {
  const bytes = new Uint8Array(84 + triangleCount * 50);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < 80; i += 1) {
    bytes[i] = i < STL_HEADER.length ? STL_HEADER.charCodeAt(i) : 0;
  }
  view.setUint32(80, triangleCount, true);
  let offset = 84;
  const write = (p: readonly number[]) => {
    const [x, y, z] = stlZUp(p);
    view.setFloat32(offset, x, true); offset += 4;
    view.setFloat32(offset, y, true); offset += 4;
    view.setFloat32(offset, z, true); offset += 4;
  };
  for (const mesh of meshes) {
    for (const [ai, bi, ci] of mesh.faces) {
      const a = mesh.vertices[ai];
      const b = mesh.vertices[bi];
      const c = mesh.vertices[ci];
      write(normalFor(a, b, c));
      write(a);
      write(b);
      write(c);
      view.setUint16(offset, 0, true); offset += 2;
    }
  }
  return bytes;
}
