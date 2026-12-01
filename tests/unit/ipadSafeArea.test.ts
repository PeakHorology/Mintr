import { describe, expect, it } from "vitest";
import { applyIpadSafeArea } from "@/lib/ipadFiles";

function fakeRoot() {
  const values = new Map<string, string>();
  return {
    values,
    root: { style: { setProperty: (name: string, value: string) => values.set(name, value) } } as unknown as HTMLElement,
  };
}

describe("the iPad status bar and home bar room", () => {
  it("sets both sizes from what the app measured", () => {
    const { root, values } = fakeRoot();
    applyIpadSafeArea(root, { top: 24, bottom: 20.4 });
    expect(values.get("--tablet-safe-top")).toBe("24px");
    expect(values.get("--tablet-safe-bottom")).toBe("20px");
  });

  it("ignores missing or nonsense values", () => {
    const { root, values } = fakeRoot();
    applyIpadSafeArea(root, null);
    applyIpadSafeArea(root, { top: Number.NaN, bottom: -3 });
    expect(values.size).toBe(0);
  });
});
