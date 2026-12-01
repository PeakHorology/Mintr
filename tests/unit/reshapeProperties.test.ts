import { describe, expect, it } from "vitest";
import { reshapeProperties } from "@/components/workplane/reshapeProperties";
import type { WorkplaneShape } from "@/types/sketchforge";

function part(kind: WorkplaneShape["kind"], extra: Partial<WorkplaneShape> = {}): WorkplaneShape {
  return { id: "p", name: kind, kind, color: "#2aa77e", x: 0, z: 0, elevation: 0, size: 30, width: 30, depth: 20, height: 24, rotation: 0, ...extra };
}

function rows(shape: WorkplaneShape) {
  let patch: Partial<WorkplaneShape> = {};
  const list = reshapeProperties(shape, (next) => { patch = next as Partial<WorkplaneShape>; });
  const change = (label: string, value: number | string) => {
    const row = list.find((entry) => entry.label === label);
    if (!row) throw new Error(`no row ${label}`);
    (row.onChange as (value: number | string) => void)(value);
    return patch;
  };
  return { labels: list.map((entry) => entry.label), change };
}

describe("Reshape card", () => {
  it("never lets both ends reach nothing", () => {
    const { change } = rows(part("box", { reshape: { bottom: 0 } }));
    expect(change("Top size", 0).reshape).toEqual({ top: 0, bottom: 5 });
  });

  it("first slopes and narrows along the longer side", () => {
    expect(rows(part("box")).change("Slope", 40).reshape?.slope?.side).toBe("right");
    expect(rows(part("box", { width: 10, depth: 40 })).change("Narrow", 40).reshape?.narrow?.side).toBe("front");
  });

  it("keeps a chosen side once there is some slope", () => {
    const { change } = rows(part("box", { reshape: { slope: { side: "back", end: 50 } } }));
    expect(change("Slope", 70).reshape?.slope?.side).toBe("back");
  });

  it("hides Twist on a round part where it would show nothing", () => {
    expect(rows(part("cylinder", { width: 20, depth: 20 })).labels).not.toContain("Twist");
    expect(rows(part("cylinder", { width: 30, depth: 20 })).labels).toContain("Twist");
    expect(rows(part("box")).labels).toContain("Twist");
  });
});
