import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Manifold, ManifoldToplevel } from "manifold-3d";

/**
 * Stands in for the browser's Manifold worker, which Node has no way to start. Without it a cut
 * falls to the last-resort engine, which people almost never get. Same steps as
 * src/workers/manifoldBoolean.worker.ts. Use it with vi.mock("@/lib/manifoldBooleanClient", …).
 */
type MeshTransfer = { vertices: Float32Array; faces: Uint32Array };
type Request = { op: "subtract" | "union" | "intersect"; solids: MeshTransfer[]; cutters?: MeshTransfer[] };

let loading: Promise<ManifoldToplevel> | null = null;

export function loadTestManifold() {
  loading ??= (async () => {
    const wasmBinary = readFileSync(createRequire(import.meta.url).resolve("manifold-3d/manifold.wasm"));
    const start = (await import("manifold-3d")).default as unknown as (config: { wasmBinary: Uint8Array }) => Promise<ManifoldToplevel>;
    const runtime = await start({ wasmBinary });
    runtime.setup();
    return runtime;
  })();
  return loading;
}

export async function runManifoldBooleanHere({ op, solids, cutters }: Request) {
  try {
    const { Manifold: Solid, Mesh } = await loadTestManifold();
    const build = ({ vertices, faces }: MeshTransfer) => {
      const mesh = new Mesh({ numProp: 3, vertProperties: vertices, triVerts: faces, tolerance: 0.001 });
      mesh.merge();
      return Solid.ofMesh(mesh);
    };
    const join = (meshes: MeshTransfer[]) => Solid.union(meshes.map(build));
    let result: Manifold;
    if (op === "union") result = join(solids);
    else if (op === "subtract") result = join(solids).subtract(join(cutters ?? []));
    else result = [...solids, ...(cutters ?? [])].map(build).reduce((all, next) => all.intersect(next));
    if (result.status() !== "NoError" || result.numTri() < 1) return { status: "failed" as const };
    const mesh = result.getMesh();
    const positions = new Float32Array(mesh.triVerts.length * 3);
    mesh.triVerts.forEach((vertex, index) => {
      for (let axis = 0; axis < 3; axis += 1) positions[index * 3 + axis] = mesh.vertProperties[vertex * mesh.numProp + axis];
    });
    return { status: "ok" as const, positions };
  } catch {
    return { status: "failed" as const };
  }
}
