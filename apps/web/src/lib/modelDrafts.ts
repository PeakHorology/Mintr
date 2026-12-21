import { reviewInWorker, draftMeshes } from "@/lib/modelReviewClient";
import { linkedChanges, projectInputs, rebuildLinked } from "@/lib/projectValues";
import { meshAabb } from "@/lib/editorShapeMesh";
import { canReshape, compactReshape, fullReshape, reshapeFor, RESHAPE_SIDES } from "@/lib/shapeReshape";
import { measureWorkplaneShape } from "@/lib/shapeMeasure";
import { drivablePropertyLabels, inspectDrivableSettings, drivenPartChanges } from "@/components/workplane/valueDrivenPatches";
import { buildGroupedShapeFromSelection } from "@/lib/editorBoolean";
import { groupedShape } from "@/lib/editorGroup";
import { projectShapesFingerprint } from "@/lib/editorHistory";
import { createLocalId } from "@/lib/localIds";
import { partStepSize, stepsCanReplay } from "@/lib/partFeatures";
import { applyDrivenPatch, rebuildBody, valueProblems, withDrivenSettings } from "@/lib/parametricRebuild";
import { expressionNames, resolveValues, valueNameProblem, valueRangeProblem } from "@/lib/parametricValues";
import { makeShapeFromAsset, toolbarShapeAssets } from "@/lib/shapeCatalog";
import type { ValuesHost } from "@/lib/valuesController";
import { shapeDepth, shapeWidth } from "@/lib/workplaneShapes";
import type { ShapeValue, WorkplaneShape as Part } from "@/types/sketchforge";

type Input = Record<string, unknown>;
type Host = Pick<ValuesHost, "shapes" | "unitMm" | "engine" | "toolBusy" | "commitShapes"> & {
  review?: typeof reviewInWorker;
  show?: (parts:Part[], face:string, summary:string)=>{dataUrl:string;face:string;bytesApprox:number};
  pro: () => boolean;
  project: () => string | null;
  laser: () => boolean;
};
const assets = toolbarShapeAssets.filter(a => !a.pictureKeychain && !a.toolboxLabel && a.kind !== "thread" && !a.kind.startsWith("gridfinity"));
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
function object(v: unknown, keys: string[]): Input {
  check(v && typeof v === "object" && !Array.isArray(v), "Expected an object.");
  for (const k of Object.keys(v)) check(keys.includes(k), "Unknown field " + k);
  return v as Input;
}
function list(v: unknown, limit = 128): unknown[] {
  if (v === undefined) return [];
  check(Array.isArray(v) && v.length <= limit, "Expected a list with at most " + limit + " items.");
  return v;
}
function text(v: unknown): string {
  check(typeof v === "string" && v.trim() && v.length <= 512, "Use nonempty text up to 512 characters.");
  return v.trim();
}
function num(v: unknown): number {
  check(typeof v === "number" && Number.isFinite(v), "Expected a finite number.");
  return v;
}
function visit(part: Part, fn: (part: Part) => void) {
  fn(part);
  part.groupedShapes?.forEach(child => visit(child, fn));
}

function describe(part: Part, unit: number, outer?: Map<string, number>, siblings?: Part[]): Input {
  const { scope, own } = resolveValues(part.values, outer, unit);

  return {
    id: part.id, name: part.name, kind: part.kind, hole: !!part.hole, locked: !!part.locked,
    sizeMm: [shapeWidth(part), shapeDepth(part), part.height],
    localMm: [part.x, part.z, part.elevation ?? 0],
    rotationDegrees: [part.rotationX ?? 0, part.rotation, part.rotationZ ?? 0],
    reshape: part.reshape, operation: part.csg?.op, generator: part.generated?.form, pattern: part.patternFeature?.role,
    values: part.values?.map(v => ({ ...v, result: own.get(v.name), uses: expressionNames(v.expression) })) ?? [],
    settings: inspectDrivableSettings(part, { siblings }),
    source: part.groupedShapes?.length ? "group" : part.generated ? "generator" : part.sketchDoc ? "sketch" :
      part.featureBase ? "feature base" : part.importedMesh ? "imported geometry" : "shape",
    sketch: part.sketchDoc && { entities: part.sketchDoc.entities, constraints: part.sketchDoc.constraints },
    steps: part.features?.map(step => ({ id: step.id, kind: step.kind, query: (step.kind==="fillet" || step.kind==="chamfer") && step.edges.rule==="picked" ? step.edges.query : undefined, sizeMm: partStepSize(step), expression: step.sizeFollows, suppressed: step.suppressed, failed: step.failed })),
    dimensions: part.sketchDoc?.dimensions,
    children: part.groupedShapes?.map(child => describe(child, unit, scope, part.groupedShapes)),
  };
}

function setValues(old: ShapeValue[] | undefined, input: unknown) {
  const values = new Map((old ?? []).map(v => [v.name, v]));
  check(values.size === (old?.length ?? 0), "Fix duplicate Value names first.");
  const seen = new Set<string>();
  for (const entry of list(input)) {
    const v = object(entry, ["name", "expression", "min", "max", "note", "shared"]);
    const name = text(v.name);
    check(!seen.has(name), "Duplicate Value " + name);
    seen.add(name);
    const problem = valueNameProblem(name);
    check(!problem, problem ?? "");
    if (v.expression === null) {
      check(values.delete(name), "Unknown Value " + name);
      continue;
    }
    const next: ShapeValue = { ...values.get(name), name, expression: text(v.expression) };
    for (const k of ["min","max"] as const) {
      if (v[k] === null) delete next[k];
      else if (v[k] !== undefined) next[k] = num(v[k]);
    }
    if (next.min !== undefined && next.max !== undefined) check(next.min < next.max, "Minimum must be below maximum.");
    if (v.shared !== undefined) {
      check(typeof v.shared === "boolean", "Use true or false for shared.");
      next.shared = v.shared || undefined;
    }
    if (v.note === null) delete next.note;
    else if (v.note !== undefined) next.note = text(v.note);
    values.set(name, next);
  }
  return values.size ? [...values.values()] : undefined;
}

function bind(part: Part, input: unknown, siblings?: Part[]) {
  let next = part;
  const seen = new Set<string>();
  for (const entry of list(input)) {
    const b = object(entry, ["kind", "key", "expression"]);
    const key = text(b.key);
    const kind = text(b.kind);
    const pair = kind + ":" + key;
    check(!seen.has(pair), "Duplicate link " + pair);
    seen.add(pair);
    const expression = b.expression === null ? undefined : text(b.expression);
    if (kind === "setting") {
      const options = drivablePropertyLabels(next, { siblings });
      check(options.includes(key), "Unknown setting " + key + " on " + part.name + ". Available settings: " + options.join(", "));
      const links = { ...next.drivenBy };
      if (expression) links[key] = expression;
      else delete links[key];
      next = { ...next, drivenBy: Object.keys(links).length ? links : undefined };
    } else if (kind === "step") {
      check(next.features && next.features.some(f => f.id === key) && stepsCanReplay(next.features), "Choose a replayable step.");
      next = { ...next, features: next.features.map(f => f.id === key ? { ...f, sizeFollows: expression } : f) };
    } else {
      check(kind === "dimension" && next.sketchDoc && next.sketchDoc.dimensions.some(d => d.id === key && d.driving), "Choose a driving sketch dimension.");
      const doc = next.sketchDoc;
      next = { ...next, sketchDoc: { ...doc, dimensions: doc.dimensions.map(d => d.id === key ? { ...d, expression } : d) } };
    }
  }
  return next;
}

function validate(part: Part, unit: number, outer?: Map<string, number>) {
  const values = resolveValues(part.values, outer, unit);
  check(!values.errors.size, [...values.errors.values()].join(" "));
  for (const v of part.values ?? []) {
    const error = valueRangeProblem(v, values.own.get(v.name));
    check(!error, v.name + " " + error);
  }
  for (const child of part.groupedShapes ?? []) validate(child, unit, values.scope);
}
// Paths use the names already visible in Parts. Refuse to guess if a name repeats.
function targetId(root: Part, edit: Input) {
  if (edit.path === undefined) return text(edit.id);
  check(edit.id === undefined, "Choose a part by ID or by name path.");
  let at = root;
  for (const segment of list(edit.path, 32)) {
    const name = text(segment);
    const matches = at.groupedShapes?.filter(child => child.name === name);
    check(matches?.length === 1, "Use an exact ID for missing or ambiguous part " + name);
    at = matches[0];
  }
  return at.id;
}

function envelope(part: Part) {
  const b = meshAabb(part);
  const width = b.maxX - b.minX, depth = b.maxZ - b.minZ, height = b.maxY - b.minY;
  check([width, depth, height].every(n => Number.isFinite(n) && n >= 0), "Couldn't measure " + part.name);
  return { width, depth, height, centerX: b.minX + width / 2, centerZ: b.minZ + depth / 2, bottom: b.minY };
}

function checkSize(part: Part, expected: unknown) {
  const actual = envelope(part);
  const constraints = object(expected ?? {}, [...Object.keys(actual), "tolerance"]);
  const tolerance = num(constraints.tolerance ?? 0.05);
  check(tolerance >= 0, "Use a nonnegative tolerance.");
  for (const [field, measured] of Object.entries(actual)) {
    if (constraints[field] === undefined) continue;
    const wanted = num(constraints[field]);
    check(Math.abs(measured - wanted) <= tolerance + 1e-8,
      part.name + " " + field + " measures " + measured + " mm, expected " + wanted + " mm.");
  }
  return actual;
}

async function rebuild(source: Part, edited: Part, host: Host, cancelled: () => boolean) {
  const unit = host.unitMm();
  validate(edited, unit);
  const result = await rebuildBody(edited, undefined, host.engine(), { live: source, unitMm: unit, cancelled });
  check(result.status !== "cancelled", "The model changed during the draft.");
  check(!result.problems.length, result.problems.join(" "));
  check(result.status !== "rebuilt" || !result.legacyEdgeSteps, "Update this older part's edge steps in Mintr first.");
  const output = result.status === "settings" ? withDrivenSettings(result.body, undefined, unit) : result.body;
  const problems = valueProblems(output, unit);
  check(!problems.length, problems.join(" "));
  return output;
}

// Rebuild a few alternate parameter sets from the same source, retaining just measurements.
async function trials(part: Part, variants: unknown, host: Host, cancelled: () => boolean) {
  const results = [];
  for (const input of list(variants, 8)) {
    const variant = object(input, ["name","values","expectMm"]);
    const name = text(variant.name);
    const values = list(variant.values);
    check(values.length, "Provide at least one trial Value.");
    for (const v of values) {
      const item = object(v, ["name","expression"]);
      check(item.expression !== null && part.values?.some(val => val.name === item.name), "Trials use existing Values.");
    }
    const candidate = await rebuild(part, { ...part, values: setValues(part.values, values) }, host, cancelled);
    results.push({ name, boundsMm: checkSize(candidate, variant.expectMm) });
  }
  return results;
}

function reshaped(part: Part, spec: unknown): Part {
  if (spec === undefined) return part;
  check(canReshape(part), "Reshape is unavailable for " + part.name);
  const r = object(spec, ["top","bottom","turn","leanX","leanZ","slope","narrow"]);
  const normalized = fullReshape();
  for (const field of ["top","bottom","turn","leanX","leanZ"] as const) {
    if (r[field] !== undefined) normalized[field] = num(r[field]);
  }
  for (const field of ["slope","narrow"] as const) {
    if (r[field] === undefined) continue;
    const side = object(r[field], field === "slope" ? ["side","end","curve"] : ["side","end","start","curve"]);
    const direction = RESHAPE_SIDES.find(s => s === side.side);
    check(direction, "Choose right, left, front or back.");
    normalized[field].side = direction;
    normalized[field].end = num(side.end);
    normalized[field].curve = num(side.curve ?? 0);
    if (field === "narrow") normalized.narrow.start = num(side.start ?? 0);
  }
  check(Math.max(normalized.top, normalized.bottom) >= 5, "Leave one end at least 5% wide.");
  const next = { ...part, reshape: compactReshape(normalized), reshapeBrep: undefined, reshapeBuilt: undefined };
  check(JSON.stringify(reshapeFor(next) ?? fullReshape()) === JSON.stringify(fullReshape(normalized)) &&
    JSON.stringify(normalized) === JSON.stringify(fullReshape(normalized)), "Unsupported or out-of-range Reshape settings.");
  return next;
}

function existing(body: Part, input: Input) {
  const edits = new Map<string, Input>();
  for (const entry of list(input.edits)) {
    const edit = object(entry, ["id","path","values","links"]);
    const id = targetId(body, edit);
    check(!edits.has(id), "Use one edit per part.");
    check(list(edit.values).length || list(edit.links).length, "Include Values or links in the edit.");
    edits.set(id, edit);
  }
  const ids = new Set<string>();
  visit(body, p => {
    check(!p.locked, "Unlock " + p.name + " first.");
    check(!ids.has(p.id), "Duplicate part IDs. Edit this group in Mintr first.");
    ids.add(p.id);
  });
  for (const id of edits.keys()) check(ids.has(id), "Unknown part " + id);
  function patch(p: Part, siblings?: Part[]): Part {
    const edit = edits.get(p.id);
    if (p !== body && edit) for (const v of list(edit.values)) check(!(v as Input)?.shared, "Share Values on the outer part.");
    let next = p;
    if (edit) {
      check(p.patternFeature?.role !== "instance", "Edit the pattern source.");
      next = bind({ ...p, values: setValues(p.values, edit.values) }, edit.links, siblings);
    }
    const children = p.groupedShapes?.map(child => patch(child, p.groupedShapes));
    return children?.some((child, i) => child !== p.groupedShapes![i]) ? { ...next, groupedShapes: children } : next;
  }
  check(edits.size, "Include at least one edit.");
  return patch(body);
}

async function create(input: Input, unit: number, warnings: string[]) {
  const name = text(input.name);
  const values = setValues(undefined, input.values);
  const scope = resolveValues(values, undefined, unit);
  check(!scope.errors.size, [...scope.errors.values()].join(" "));
  const parts: Part[] = [];
  if (input.combine !== undefined) check(input.combine === "group" || input.combine === "tie", "Use group or tie.");
  for (const entry of list(input.parts, 64)) {
    const part = object(entry, ["asset","reshape","name","color","hole","x","z","elevation","rotation","rotationX","rotationZ","links","text"]);
    const asset = assets.find(a => a.id === part.asset);
    check(asset, "Choose an asset from inspect_model.");
    check(part.hole === undefined || typeof part.hole === "boolean", "Hole must be true or false.");
    const position = { x: num(part.x ?? 0), z: num(part.z ?? 0), elevation: num(part.elevation ?? 0) };
    const made = makeShapeFromAsset(asset, position);
    check(!asset.generated || made.generated, "Could not create " + asset.name);
    const color = part.color === undefined ? made.color : text(part.color);
    if (part.color !== undefined) check(/^#[a-f0-9]{6}$/i.test(color), "Use a six-digit hex color.");
    if (part.text !== undefined) check(asset.id === "text", "Lettering needs a text part.");
    const base = { ...made, ...position, name: text(part.name), color, hole: part.hole === undefined ? Boolean(made.hole) : part.hole === true,
      rotation: num(part.rotation ?? 0), rotationX: num(part.rotationX ?? 0), rotationZ: num(part.rotationZ ?? 0),
      ...(part.text !== undefined ? { text: text(part.text) } : {}) };
    const siblings = [...parts, base];
    const linked = bind(base, part.links, siblings);
    const driven = drivenPartChanges(linked, scope.scope, unit, { siblings });
    check(!driven.problems.length, driven.problems.join(" "));
    parts.push(reshaped(applyDrivenPatch(linked, driven.patch), part.reshape));
  }
  check(parts.length && !parts[0].hole, "Start with a solid part.");
  if (parts.length === 1) return { ...parts[0], values, name };
  if (new Set(parts.map(p => p.name)).size !== parts.length) warnings.push("Repeated part names. Use IDs when editing those parts.");
  let group: Part | null;
  if (input.combine === "tie") {
    check(!parts.some(p => p.hole), "Use group to cut holes.");
    group = groupedShape(parts);
  } else {
    check(input.combine === "group", "Choose group or tie for multiple parts.");
    const result = await buildGroupedShapeFromSelection(parts);
    check(result.group && !result.leftOutShapes?.length, result.failureNotice || "Could not keep every part.");
    group = result.group;
    if (result.qualityNotice) warnings.push(result.qualityNotice);
  }
  check(group?.groupedShapes?.length === parts.length, "Could not preserve the editable parts.");
  return { ...group, values, name };
}

function revision(host: Host) {
  return JSON.stringify([host.project(), host.unitMm(), host.laser(), host.pro(), projectShapesFingerprint(host.shapes())]);
}

// A draft belongs to one editor. Only the explicit apply path touches live shapes.
export function createModelDrafts() {
  let pending: { token: string; revision: string; bodies: Part[]; owner: string; summary: string } | undefined;
  let busy = false;
  let generation = 0;
  async function execute(action: string, args: Input, host: Host, owner: string) {
    const unit = host.unitMm();
    const live = host.shapes();
    const version = generation;
    const stamp = revision(host);
    if (action === "inspect_model") {
      if (args.asset !== undefined) {
        const asset = assets.find(a => a.id === args.asset);
        check(asset, "Unknown asset. Call inspect_model without an asset for available IDs.");
        const sample = makeShapeFromAsset(asset);
        return { revision: stamp, unitMm: unit, asset: asset.id, sample: describe(sample, unit),
          groupOffsets: ["Offset right", "Offset forward", "Offset up"] };
      }
      const selected = live.filter(p => args.id === undefined || args.id === p.id);
      check(args.id === undefined || selected.length, "Choose a top-level part ID.");
      let measurements;
      if (args.measure === true) {
        check(args.id && selected.length === 1, "Choose one body ID for measurement.");
        const part = selected[0];
        measurements = { boundsMm: envelope(part), body: await measureWorkplaneShape(part) };
        check(stamp === revision(host), "The design changed. Measure again.");
      }
      return { revision: stamp, unitMm: unit, measurements, pro: host.pro(), laser: host.laser(),
        assets: assets.map(a => a.id),
        projectValues: projectInputs(live),
        parts: selected.map(p => args.id === undefined ? { id: p.id, name: p.name, kind: p.kind, locked: !!p.locked, children: p.groupedShapes?.length ?? 0, values: p.values?.map(v => v.name) ?? [] } : { ...describe(p, unit), problems: valueProblems(p, unit) }) };
    }
    check(!busy, "Wait for the current draft to finish.");
    if (action === "discard_model_draft") {
      check(pending && pending.owner === owner && pending.token === args.token, "Unknown draft.");
      pending = undefined;
      return { discarded: true };
    }
    check(host.pro(), "Turn on free Mintr Pro to edit Values.");
    check(!host.laser(), "Open a 3D design for editable model drafts.");
    check(!host.toolBusy(), "Finish the current tool first.");
    if (action === "apply_model_draft" || action === "preview_model_draft") {
      check(pending && pending.owner === owner && pending.token === args.token, "Unknown or already applied draft.");
      check(pending.revision === stamp, "The design changed. Inspect it and make a new draft.");
      const bodies = pending.bodies;
      if(action === "preview_model_draft") {
        check(host.show,"Preview unavailable.");
        return host.show(bodies,text(args.face ?? "angled"),pending.summary);
      }
      const changes = new Map(bodies.map(b => [b.id, b]));
      const next = live.map(p => changes.get(p.id) ?? p);
      for (const p of bodies) if (!live.some(s => s.id === p.id)) next.push(p);
      pending = undefined;
      host.commitShapes(next, bodies[0].id, "Applied editable model draft");
      return { applied: bodies.map(b => b.id), revision: revision(host) };
    }
    check(action === "draft_model" && stamp === args.revision, "Inspect the current model before drafting changes.");
    busy = true;
    pending = undefined;
    const bodies: Part[] = [];
    const warnings: string[] = [];
    const reports: Input[] = [];
    const specs = new Map<string, Input>();
    const project = host.project();
    const cancelled = () => version !== generation || host.shapes() !== live || host.project() !== project || host.unitMm() !== unit || host.toolBusy();
    try {
      for (const item of list(args.bodies, 16)) {
        check(!cancelled(), "The design changed while building the draft.");
        const op = object(item, ["id","edits","name","parts","values","combine","expectMm","trials","throughMm","singlePiece"]);
        let body: Part;
        if (op.id === undefined) {
          check(!op.edits, "Use links on each new part.");
          body = await create(op, unit, warnings);
        } else {
          check(Object.keys(op).every(k => ["id","edits","expectMm","trials","throughMm","singlePiece"].includes(k)), "Use only id and edits for existing bodies.");
          const source = live.find(p => p.id === op.id);
          check(source && !bodies.some(p => p.id === source.id), "Unknown or repeated top-level ID.");
          const edited = existing(source, op);
          body = await rebuild(source, edited, host, cancelled);
        }
        specs.set(body.id,op);
        bodies.push(body);
      }
      for (const linked of linkedChanges(live,bodies)) {
        const index = bodies.findIndex(p=>p.id===linked.id);
        const source = index < 0 ? live.find(p=>p.id===linked.id)! : bodies[index];
        const result = await rebuildLinked(source,linked,host.engine(),unit,cancelled);
        if (index < 0) bodies.push(result);
        else bodies[index] = result;
      }
      for (const body of bodies) {
        const op = specs.get(body.id) ?? {};
        validate(body, unit);
        const problems = valueProblems(body, unit);
        check(!problems.length, problems.join(" "));
        reports.push({ boundsMm: checkSize(body, op.expectMm), trials: await trials(body, op.trials, host, cancelled) });
      }
      check(bodies.length, "Add at least one body.");
      const mode=args.overlaps ?? "skip";
      check(mode==="skip" || mode==="report" || mode==="reject","Choose report, reject or skip for overlaps.");
      let review;
      if(mode!=="skip" || [...specs.values()].some(s=>s.singlePiece!==undefined || s.throughMm!==undefined)) {
        const context=mode==="skip" ? [] : live.filter(p=>!p.hole && !p.hidden && !bodies.some(b=>b.id===p.id));
        const items=draftMeshes([...bodies,...context]).map((item,i)=>{
          const op=specs.get(item.id);
          check(op?.singlePiece===undefined || typeof op.singlePiece==="boolean","Use true or false for singlePiece.");
          const through=list(op?.throughMm,32).map(p=>{
            check(Array.isArray(p) && p.length===2,"A through check needs [x,z] in mm.");
            return [num(p[0]),num(p[1])] as [number,number];
          });
          return {...item,changed:i<bodies.length,through};
        });
        review=await (host.review ?? reviewInWorker)({items,overlaps:mode!=="skip"});
        const name=(id:string)=>items.find(i=>i.id===id)?.name ?? id;
        for(const p of review.parts) {
          check(!p.blocked.length,name(p.id)+" — no clear through path at "+JSON.stringify(p.blocked)+" mm. Check the cut and its position.");
          if(p.pieces!==1) {
            const issue=name(p.id)+" has "+p.pieces+" separate solids.";
            check(!specs.get(p.id)?.singlePiece,issue);
            warnings.push(issue);
          }
        }
        for(const c of review.collisions) {
          const issue=name(c.a)+" and "+name(c.b)+" overlap by "+c.volumeMm3.toPrecision(5)+" mm³.";
          check(mode!=="reject",issue);
          warnings.push(issue);
        }
      }
      check(!cancelled() && revision(host) === stamp, "The design changed. Inspect it again.");
      const preview = bodies.map((p,i) => ({ ...describe(p, unit), ...reports[i] }));
      const token = createLocalId("draft");
      const descriptions = bodies.map(body => {
        const before = live.find(p => p.id === body.id);
        const b = envelope(body);
        const size = [b.width, b.depth, b.height].map(n => Number(n.toFixed(3))).join(" × ");
        const changed = body.values?.filter(v => before?.values?.find(old => old.name === v.name)?.expression !== v.expression);
        const details = changed?.slice(0, 3).map(v => v.name + " = " + v.expression.slice(0, 28)).join(", ");
        const oldSize = before && envelope(before);
        const from = oldSize ? [oldSize.width,oldSize.depth,oldSize.height].map(n => Number(n.toFixed(3))).join(" × ") + " → " : "";
        return (before ? "Update " : "Add ") + body.name.slice(0, 48) + " (" + from + size + " mm)" + (details ? " · " + details : "");
      });
      const summary = descriptions.join(". ");
      pending = { token, revision: stamp, bodies, owner, summary: warnings.length ? summary + ". " + warnings[0] : summary };
      return { token, summary, preview, warnings, review, unitMm: unit };
    } finally {
      busy = false;
    }
  }
  return Object.assign(execute, {
    clear() { generation++; pending = undefined; },
    summary(token: unknown, owner: string) {
      return pending && token === pending.token && owner === pending.owner ? pending.summary : undefined;
    },
  });
}
