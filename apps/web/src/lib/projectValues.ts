import { expressionNames, resolveValues, valueRangeProblem } from "@/lib/parametricValues";
import { rebuildBody, valueProblems, withDrivenSettings, type RebuildEngine } from "@/lib/parametricRebuild";
import type { WorkplaneShape as Part } from "@/types/sketchforge";

// A linked input lives on each participating body, so copying one part into an
// empty project and opening a design with an older editor both retain its size.
export function projectInputs(parts: readonly Part[]) {
  const byName = new Map<string, { name: string; expression: string; members: string[] }>();
  for (const part of parts) for (const value of part.values ?? []) {
    if (!value.shared) continue;
    const input = byName.get(value.name) ?? {name:value.name, expression:value.expression, members:[]};
    input.members.push(part.id);
    byName.set(value.name, input);
  }
  return [...byName.values()];
}

function locked(p: Part): boolean {
  return !!p.locked || !!p.groupedShapes?.some(locked);
}

export function linkedChanges(live: readonly Part[], proposals: readonly Part[]) {
  const before = new Map(live.map(p => [p.id,p]));
  const replacements = new Map(proposals.map(p => [p.id,p]));
  const updates = new Map<string,string>();
  const joined = new Set<string>();
  for (const p of proposals) for (const v of p.values ?? []) {
    if (!v.shared) continue;
    if (expressionNames(v.expression).length) throw Error("Share a number or a sum without local names. Use that number in each part’s formulas.");
    const prior = before.get(p.id)?.values?.find(old => old.name === v.name && old.shared);
    if (!prior) { joined.add(v.name); continue; }
    if (v.expression === prior.expression) continue;
    const other = updates.get(v.name);
    if (other !== undefined && other !== v.expression) throw Error("Conflicting changes to " + v.name);
    updates.set(v.name,v.expression);
  }
  // A new participant adopts the existing input. Two new definitions must agree.
  for (const name of joined) {
    const existing = live.flatMap(p => (replacements.get(p.id) ?? p).values ?? []).find(v => v.shared && v.name === name);
    const established = live.flatMap(p => p.values ?? []).find(v => v.shared && v.name === name);
    const first = updates.get(name) ?? established?.expression ?? existing?.expression ??
      proposals.flatMap(p => p.values ?? []).find(v => v.shared && v.name === name)!.expression;
    for (const p of proposals) {
      const v = p.values?.find(v => v.name === name && v.shared);
      if (v && !established && v.expression !== first) throw Error("Use the same starting size for " + name);
    }
    updates.set(name,first);
  }
  const changes: Part[] = [];
  for (const p of [...live.map(p => replacements.get(p.id) ?? p), ...proposals.filter(p => !before.has(p.id))]) {
    if (!p.values?.some(v => v.shared && updates.has(v.name) && updates.get(v.name) !== v.expression)) continue;
    if (locked(p)) throw Error("Unlock " + p.name + " before changing a shared Value.");
    const values = p.values.map(v => v.shared && updates.has(v.name) ? {...v, expression:updates.get(v.name)!} : v);
    changes.push({...p, values});
  }
  return changes;
}

export async function rebuildLinked(source: Part, next: Part, engine: RebuildEngine, unitMm: number, cancelled: () => boolean) {
  if (locked(source)) throw Error("Unlock " + source.name + " before changing a shared Value.");
  const resolved = resolveValues(next.values, undefined, unitMm);
  for (const v of next.values ?? []) {
    const issue = valueRangeProblem(v, resolved.own.get(v.name));
    if (issue) throw Error(next.name + " · " + v.name + " — " + issue);
  }
  const result = await rebuildBody(next,undefined,engine,{ live:source, unitMm, cancelled });
  if (result.status === "cancelled" || cancelled()) throw Error("The design changed. Please try again.");
  if (result.status === "rebuilt" && result.legacyEdgeSteps) throw Error("Update the older edge steps on " + next.name + " first.");
  const part = result.status === "settings" ? withDrivenSettings(result.body,undefined,unitMm) : result.body;
  // Only what this change breaks stops it. A part with older problems could otherwise never be fixed or unlinked.
  const already = new Set(valueProblems(source,unitMm));
  const issues = [...result.problems, ...valueProblems(part,unitMm)].filter(issue => !already.has(issue));
  if (issues.length) throw Error(next.name + " — " + issues[0]);
  return part;
}
