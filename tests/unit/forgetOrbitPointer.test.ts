import { describe, expect, it, vi } from "vitest";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { forgetOrbitPointer } from "@/components/viewport/camera";

function fakeControls(pointers: number[]) {
  const removeEventListener = vi.fn();
  const controls = {
    _pointers: [...pointers],
    _pointerPositions: Object.fromEntries(pointers.map((id) => [id, { x: 0, y: 0 }])),
    _onPointerMove: () => {},
    _onPointerUp: () => {},
    state: 0,
    domElement: { releasePointerCapture: vi.fn(), ownerDocument: { removeEventListener } },
    dispatchEvent: vi.fn(),
  };
  return { controls, removeEventListener, orbit: controls as unknown as OrbitControls };
}

describe("forgetting a finger the camera still thinks is down", () => {
  it("drops one finger and keeps a pinch's other finger", () => {
    const { controls, orbit, removeEventListener } = fakeControls([4, 5]);
    forgetOrbitPointer(orbit, 4);
    expect(controls._pointers).toEqual([5]);
    expect(controls._pointerPositions[4]).toBeUndefined();
    expect(removeEventListener).not.toHaveBeenCalled();
    expect(controls.state).toBe(0);
  });

  it("stops the camera once no finger is left", () => {
    const { controls, orbit, removeEventListener } = fakeControls([4]);
    forgetOrbitPointer(orbit, 4);
    expect(controls._pointers).toEqual([]);
    expect(removeEventListener).toHaveBeenCalledTimes(2);
    expect(controls.state).toBe(-1);
    expect(controls.dispatchEvent).toHaveBeenCalledWith({ type: "end" });
  });

  it("forgets every pointer when given none, and ignores ones it never knew", () => {
    const { controls, orbit } = fakeControls([1, 2, 3]);
    forgetOrbitPointer(orbit, 99);
    expect(controls._pointers).toEqual([1, 2, 3]);
    forgetOrbitPointer(orbit);
    expect(controls._pointers).toEqual([]);
    expect(controls.state).toBe(-1);
  });
});
