import { describe, expect, it } from "vitest";
import { noteFitsApp, releaseNotesFor, RELEASE_NOTES, UNRELEASED_NOTES } from "@/lib/releaseNotes";

describe("release notes in the iPad and Mac app", () => {
  it("leaves out notes about other versions of Mintr", () => {
    expect(noteFitsApp("Threads are true curves in the desktop app.")).toBe(false);
    expect(noteFitsApp("Mintr runs in your web browser at app.mintr3d.com, with nothing to install.")).toBe(false);
    expect(noteFitsApp("Export can open your part straight in your slicer.")).toBe(false);
    expect(noteFitsApp("PeakCAD tells you when a new version is ready.")).toBe(false);
    expect(noteFitsApp("Fixed: Ctrl+D or paste on a patterned part could delete the original.")).toBe(false);
    expect(noteFitsApp("Press F1 to turn Sage on or off.")).toBe(false);
  });

  it("keeps notes about what you can do", () => {
    expect(noteFitsApp("New in the inspector: Reshape.")).toBe(true);
    expect(noteFitsApp("Apple Pencil works too.")).toBe(true);
    expect(noteFitsApp("Fillets on webbed parts work.")).toBe(true);
  });

  it("shows everything outside the app and drops empty versions inside it", () => {
    expect(releaseNotesFor(false)).toEqual({ unreleased: UNRELEASED_NOTES, releases: RELEASE_NOTES });
    const app = releaseNotesFor(true);
    expect(app.releases.every((release) => release.items.length > 0)).toBe(true);
    expect([...app.unreleased, ...app.releases.flatMap((release) => release.items)].every(noteFitsApp)).toBe(true);
  });
});
