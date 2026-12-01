import { beforeEach, describe, expect, it } from "vitest";
import { notePointer, onPencilDown, pencilInUse, pencilIsDown, resetPencil, resetPointers } from "@/lib/pencilInput";

const pen = (type: string, pointerId = 7, buttons?: number) => ({ pointerType: "pen", pointerId, type, buttons });
const finger = (type: string, pointerId: number, isPrimary = false) => ({ pointerType: "touch", pointerId, type, isPrimary });

describe("Apple Pencil", () => {
  beforeEach(() => resetPencil());

  it("leaves fingers in charge until the Pencil is used", () => {
    expect(notePointer(finger("pointerdown", 1, true))).toBe(false);
    expect(notePointer({ pointerType: "mouse", pointerId: 2, type: "pointerdown" })).toBe(false);
    expect(pencilInUse()).toBe(false);
    expect(pencilIsDown()).toBe(false);
  });

  it("counts the Pencil as down from press to lift, and remembers it was used", () => {
    notePointer(pen("pointerdown"));
    expect(pencilInUse()).toBe(true);
    expect(pencilIsDown()).toBe(true);
    notePointer(pen("pointerup"));
    expect(pencilIsDown()).toBe(false);
    expect(pencilInUse()).toBe(true);
  });

  it("lets go when the system cancels the Pencil, or when it hovers again", () => {
    notePointer(pen("pointerdown", 3));
    notePointer(pen("pointercancel", 3));
    expect(pencilIsDown()).toBe(false);
    notePointer(pen("pointerdown", 4));
    notePointer(pen("pointermove", 4, 0));
    expect(pencilIsDown()).toBe(false);
  });

  it("ignores lifting a Pencil that was never seen going down", () => {
    notePointer(pen("pointerup", 9));
    expect(pencilIsDown()).toBe(false);
    expect(pencilInUse()).toBe(false);
  });

  it("swallows a finger that lands while the Pencil is down, for its whole touch", () => {
    notePointer(pen("pointerdown"));
    expect(notePointer(finger("pointerdown", 20, true))).toBe(true);
    notePointer(pen("pointerup"));
    expect(notePointer(finger("pointermove", 20))).toBe(true);
    expect(notePointer(finger("pointerup", 20))).toBe(true);
    // A fresh finger afterwards is a finger again.
    expect(notePointer(finger("pointerdown", 21, true))).toBe(false);
  });

  it("treats a hand already resting when the Pencil lands as a palm, and tells the views", () => {
    let told = 0;
    onPencilDown(() => (told += 1));
    expect(notePointer(finger("pointerdown", 30, true))).toBe(false);
    notePointer(pen("pointerdown"));
    expect(told).toBe(1);
    expect(notePointer(finger("pointermove", 30))).toBe(true);
    expect(notePointer(finger("pointerup", 30))).toBe(true);
  });

  it("handles two Pencils (or a lost lift) without getting stuck", () => {
    notePointer(pen("pointerdown", 1));
    notePointer(pen("pointerdown", 2));
    notePointer(pen("pointerup", 1));
    expect(pencilIsDown()).toBe(true);
    resetPointers();
    expect(pencilIsDown()).toBe(false);
  });
});
