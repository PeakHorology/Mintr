import { cadModifierRequestTimeoutMs } from "@/lib/cadModifierRuntime";
import { booleanAngularDeflection } from "@/lib/displayTessellation";
import { displayTriangleTotal } from "@/lib/displayTriangleCount";
import { mintrKernel, plainNativeReply, toNativeKernelSolids, type NativeKernelJob, type NativeKernelReply } from "@/lib/nativeKernelProtocol";
import type { OcctBooleanMeshResult, StepExportResult } from "@/lib/stepExport";
import {
  applyNativeSketchSweepMesh,
  serializeSketchSweepJob,
  type SweepShapeResult,
} from "@/lib/sketchSweep";
import { applyNativeSketchExtrudeMesh, serializeSketchExtrudeJob } from "@/lib/sketchExtrusionSolid";
import { applyGridfinityKernelMesh, serializeGridfinityBuildJob } from "@/lib/gridfinityShape";
import { applyLoftKernelMesh, serializeLoftJob } from "@/lib/loftShape";
import { serializeReshapeJob } from "@/lib/reshapeSolid";
import { applyGeneratedRevolveMesh, serializeGeneratedRevolveJob } from "@/lib/generatedRevolve";
import type { SketchDoc } from "@/lib/sketch/types";
import type { SketchProfile, WorkplaneShape } from "@/types/sketchforge";

type PeakcadKernelApi = {
  ready?: () => Promise<boolean>;
  request?: (job: NativeKernelJob, timeoutMs: number) => Promise<NativeKernelReply | null>;
};

function desktopKernel(): PeakcadKernelApi | undefined {
  if (typeof window === "undefined") return undefined;
  return mintrKernel();
}

export type OcctKernelBooleanRequest = {
  type: "boolean";
  shapes: WorkplaneShape[];
  op: "subtract" | "union" | "intersect";
};

export type OcctKernelExportRequest = {
  type: "exportStep";
  shapes: WorkplaneShape[];
};

export type OcctKernelSketchExtrudeRequest = {
  type: "sketchExtrude";
  shape: WorkplaneShape;
  distance: number;
  cutIntoFace?: boolean;
};

export type OcctKernelSketchSweepRequest = {
  type: "sketchSweep";
  profile: SketchProfile;
  doc: SketchDoc | null | undefined;
  spec: NonNullable<WorkplaneShape["sketchSweep"]>;
  existing?: WorkplaneShape | null;
};

/** Build a Gridfinity bin / baseplate body (mesh + exact B-Rep) from its spec. */
export type OcctKernelGridfinityRequest = {
  type: "gridfinity";
  shape: WorkplaneShape;
};

/** Build a loft body (mesh + exact B-Rep) from its outlines. */
export type OcctKernelLoftRequest = {
  type: "loft";
  shape: WorkplaneShape;
};

/** Build a reshaped part's exact body from its outlines. Only the Mintr engine does. */
export type OcctKernelReshapeRequest = {
  type: "reshape";
  shape: WorkplaneShape;
};

/** The exact body of a reshaped part and the key it was built for. */
export type ReshapeBuildResult = { cadBrep: string; key: string };

/** Build a generated turned shape's exact solid: the desktop engine when it is there, else the worker. */
export type OcctKernelGeneratedRevolveRequest = {
  type: "generatedRevolve";
  shape: WorkplaneShape;
};

export type OcctKernelRequest =
  | OcctKernelReshapeRequest
  | OcctKernelGeneratedRevolveRequest
  | OcctKernelLoftRequest
  | OcctKernelBooleanRequest
  | OcctKernelExportRequest
  | OcctKernelSketchExtrudeRequest
  | OcctKernelSketchSweepRequest
  | OcctKernelGridfinityRequest;

type Pending = {
  resolve: (value: unknown) => void;
  timeout: ReturnType<typeof setTimeout>;
};

type WorkerResponse =
  | { requestId: number; type: "result"; value: unknown }
  | { requestId: number; type: "error"; message: string };

let worker: Worker | null = null;
let nextRequestId = 1;
const pending = new Map<number, Pending>();
let chain: Promise<unknown> = Promise.resolve();
let lastWorkerError: string | null = null;

/**
 * Message from the most recent failed worker request, or null. The worker
 * protocol resolves failures to `null`; callers that need to tell a user *why*
 * (STEP export) read this right after a null result.
 */
export function lastOcctKernelError(): string | null {
  return lastWorkerError;
}

function settle(requestId: number, value: unknown) {
  const entry = pending.get(requestId);
  if (!entry) return;
  pending.delete(requestId);
  clearTimeout(entry.timeout);
  entry.resolve(value);
}

function settleAll(value: unknown) {
  for (const requestId of [...pending.keys()]) settle(requestId, value);
}

function recycleWorker() {
  worker?.terminate();
  worker = null;
}

function ensureWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("../workers/occtKernel.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const message = event.data;
    if (message.type === "error") {
      lastWorkerError = message.message || "CAD kernel failed";
      settle(message.requestId, null);
      return;
    }
    lastWorkerError = null;
    settle(message.requestId, message.value);
  };
  worker.onerror = (event) => {
    lastWorkerError = (event as ErrorEvent).message || "CAD worker crashed";
    settleAll(null);
    recycleWorker();
  };
  return worker;
}

function nativeJobFor(request: OcctKernelRequest, requestId: number): NativeKernelJob | null {
  if (request.type === "boolean") {
    // A locked shape stays out of a boolean, as in the browser engine.
    const solids = toNativeKernelSolids(request.shapes.filter((shape) => !shape.locked));
    if (!solids) return null;
    return {
      id: requestId,
      type: "boolean",
      op: request.op,
      solids,
      angularDeflection: booleanAngularDeflection(request.shapes),
      // What the parts showed, so a torus or sphere result is not meshed many times finer
      // (and slower) than it looked. Cylinders keep their side count either way.
      shownTriangles: displayTriangleTotal(request.shapes),
    };
  }
  if (request.type === "exportStep") {
    const solids = toNativeKernelSolids(request.shapes);
    if (!solids) return null;
    return { id: requestId, type: "exportStep", solids };
  }
  if (request.type === "sketchExtrude") {
    const payload = serializeSketchExtrudeJob(request.shape, request.distance, request.cutIntoFace);
    if (!payload) return null;
    return { id: requestId, ...payload };
  }
  if (request.type === "sketchSweep") {
    const payload = serializeSketchSweepJob(request.profile, request.doc, request.spec);
    if (!payload) return null;
    return { id: requestId, ...payload };
  }
  if (request.type === "gridfinity") {
    const payload = serializeGridfinityBuildJob(request.shape);
    if (!payload) return null;
    return { id: requestId, ...payload };
  }
  if (request.type === "loft") {
    const payload = serializeLoftJob(request.shape);
    if (!payload) return null;
    return { id: requestId, ...payload };
  }
  if (request.type === "reshape") {
    const payload = serializeReshapeJob(request.shape);
    if (!payload) return null;
    return { id: requestId, ...payload };
  }
  if (request.type === "generatedRevolve") {
    const payload = serializeGeneratedRevolveJob(request.shape);
    if (!payload) return null;
    return { id: requestId, ...payload };
  }
  return null;
}

function nativeReplyToResult(request: OcctKernelRequest, reply: NativeKernelReply | null): unknown | null {
  if (!reply || reply.fallback || reply.ok === false) return null;
  if (request.type === "boolean") {
    if (!reply.positions || reply.positions.length < 9 || !reply.brepStep) return null;
    const normals = reply.normals && reply.normals.length === reply.positions.length ? reply.normals : undefined;
    return {
      positions: reply.positions,
      normals,
      brepStep: reply.brepStep,
      quality: reply.quality ?? "exact",
      displayEdges: reply.displayEdges,
      bounds: reply.bounds,
    } satisfies OcctBooleanMeshResult;
  }
  if (request.type === "exportStep") {
    if (!reply.step) return null;
    return {
      blob: new Blob([reply.step], { type: "application/step" }),
      exportedCount: reply.exportedCount ?? 0,
      exactCount: reply.exactCount ?? 0,
      facetedCount: reply.facetedCount ?? 0,
      skipped: (reply.skipped ?? []).map((item) => ({
        name: item.name,
        kind: item.kind as WorkplaneShape["kind"],
        reason: item.reason,
      })),
      degraded: (reply.degraded ?? []).map((item) => ({
        name: item.name,
        kind: item.kind as WorkplaneShape["kind"],
        reason: item.reason,
      })),
    } satisfies StepExportResult;
  }
  if (request.type === "sketchExtrude") {
    const cadBrep = reply.cadBrep ?? reply.brep ?? "";
    if (!reply.positions || !reply.indices || !cadBrep) return null;
    return applyNativeSketchExtrudeMesh(request.shape, reply.positions, reply.normals, reply.indices, cadBrep);
  }
  if (request.type === "sketchSweep") {
    const cadBrep = reply.cadBrep ?? reply.brep ?? "";
    if (!reply.positions || !reply.indices || !cadBrep) return null;
    const shape = applyNativeSketchSweepMesh(
      request.profile,
      request.doc,
      request.spec,
      request.existing,
      reply.positions,
      reply.normals,
      reply.indices,
      cadBrep,
    );
    return shape ? ({ ok: true, shape } satisfies SweepShapeResult) : null;
  }
  if (request.type === "gridfinity") {
    const cadBrep = reply.cadBrep ?? reply.brep ?? "";
    const key = serializeGridfinityBuildJob(request.shape)?.key;
    if (!reply.positions || !reply.indices || !cadBrep || !key) return null;
    return applyGridfinityKernelMesh(request.shape, reply.positions, reply.normals, reply.indices, cadBrep, key);
  }
  if (request.type === "loft") {
    const cadBrep = reply.cadBrep ?? reply.brep ?? "";
    const key = serializeLoftJob(request.shape)?.key;
    if (!reply.positions || !reply.indices || !cadBrep || !key) return null;
    return applyLoftKernelMesh(request.shape, reply.positions, reply.normals, reply.indices, cadBrep, key);
  }
  if (request.type === "reshape") {
    const cadBrep = reply.cadBrep ?? reply.brep ?? "";
    const key = serializeReshapeJob(request.shape)?.key;
    if (!cadBrep.trim() || !key) return null;
    return { cadBrep, key } satisfies ReshapeBuildResult;
  }
  if (request.type === "generatedRevolve") {
    const cadBrep = reply.cadBrep ?? reply.brep ?? "";
    if (!reply.positions || !reply.indices || !cadBrep) return null;
    return applyGeneratedRevolveMesh(request.shape, reply.positions, reply.normals, reply.indices, cadBrep);
  }
  return null;
}

/**
 * An Exact thread is a true spiral, which takes the engine far longer than ordinary parts: a
 * few seconds on the desktop, several times that as WebAssembly in the browser, more on an awkward
 * size it has to slice twice. A job carrying one gets more time before it is given up on.
 */
export function nativeJobTimeoutMs(job: NativeKernelJob, base = cadModifierRequestTimeoutMs()) {
  const solids = (job as { solids?: Array<{ kind?: string }> }).solids;
  return Array.isArray(solids) && solids.some((solid) => solid?.kind === "thread") ? Math.max(base * 4, 120_000) : base;
}

/**
 * The desktop engine answers first. A result, or a refusal meant for the user (a message
 * with no fallback, such as "No solid geometry to export as STEP"), is final. Anything
 * else (no reply, a crash, a timeout, or an answer it could not finish) falls through to
 * the browser kernel, so the desktop app never does worse than the browser.
 */
async function tryNativeKernel(request: OcctKernelRequest, requestId: number): Promise<{ hit: boolean; value: unknown | null }> {
  const api = desktopKernel();
  if (!api?.request) return { hit: false, value: null };
  const job = nativeJobFor(request, requestId);
  if (!job) return { hit: false, value: null };
  let reply: NativeKernelReply | null;
  try {
    reply = plainNativeReply(await api.request(job, nativeJobTimeoutMs(job)));
  } catch {
    return { hit: false, value: null };
  }
  const value = nativeReplyToResult(request, reply);
  if (value !== null) {
    lastWorkerError = null;
    return { hit: true, value };
  }
  if (reply && reply.ok === false && reply.fallback === false) {
    lastWorkerError = reply.message || "CAD kernel failed";
    return { hit: true, value: null };
  }
  return { hit: false, value: null };
}

function postKernelRequest(request: OcctKernelRequest): Promise<unknown> {
  if (typeof window === "undefined") return Promise.resolve(null);
  const job = () => new Promise((resolve) => {
    const active = ensureWorker();
    const requestId = nextRequestId;
    nextRequestId += 1;
    const timeout = setTimeout(() => {
      lastWorkerError = "CAD worker timed out";
      settle(requestId, null);
      recycleWorker();
    }, cadModifierRequestTimeoutMs());
    pending.set(requestId, { resolve, timeout });
    try {
      active.postMessage({ ...request, requestId });
    } catch {
      settle(requestId, null);
      recycleWorker();
    }
  });
  const run = chain.then(job, job);
  chain = run.then(() => undefined, () => undefined);
  return run;
}

export async function runOcctKernelInWorker(request: OcctKernelBooleanRequest): Promise<OcctBooleanMeshResult | null>;
export async function runOcctKernelInWorker(request: OcctKernelExportRequest): Promise<StepExportResult | null>;
export async function runOcctKernelInWorker(request: OcctKernelSketchExtrudeRequest): Promise<WorkplaneShape | null>;
export async function runOcctKernelInWorker(request: OcctKernelSketchSweepRequest): Promise<SweepShapeResult | null>;
export async function runOcctKernelInWorker(request: OcctKernelGridfinityRequest): Promise<WorkplaneShape | null>;
export async function runOcctKernelInWorker(request: OcctKernelLoftRequest): Promise<WorkplaneShape | null>;
export async function runOcctKernelInWorker(request: OcctKernelReshapeRequest): Promise<ReshapeBuildResult | null>;
export async function runOcctKernelInWorker(request: OcctKernelGeneratedRevolveRequest): Promise<WorkplaneShape | null>;
export async function runOcctKernelInWorker(request: OcctKernelRequest): Promise<unknown> {
  const requestId = nextRequestId;
  nextRequestId += 1;
  const native = await tryNativeKernel(request, requestId);
  if (native.hit) return native.value;
  // Only the Mintr engine lofts; without it the preview mesh stays as the body.
  if (request.type === "loft" || request.type === "reshape") {
    lastWorkerError = null;
    return null;
  }
  return postKernelRequest(request);
}
