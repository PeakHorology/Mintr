/**
 * Switching a design between 3D print and laser cut. The parts never change:
 * only the tools, the files and what new parts start as. This says so in plain
 * words before the switch is made.
 */

import { isCrystalDesign, laserDesignWorkspace, materialById, materialLabel, type DesignKind, type LaserSettings } from "@/lib/laserMachine";
import { toolbarShapeAssets } from "@/lib/shapeCatalog";
import type { WorkplaneShape } from "@/types/sketchforge";

export const DESIGN_KIND_LABEL: Record<DesignKind, string> = {
  print: "3D print",
  laser: "Laser cut",
};

/** The kind in the middle of a sentence: "a 3D print design", "a laser cut design". */
export const DESIGN_KIND_WORDS: Record<DesignKind, string> = {
  print: "3D print",
  laser: "laser cut",
};

/**
 * How the switch shows at the top of a design: as a switch, as a plain label, or not at all.
 * Someone with only a 3D printer has nothing to switch to. A tutorial checks each step against
 * the parts it expects, and a laser design starts parts at the sheet's thickness, so a tutorial
 * shows a label, and never the switch or its message. A guide that switches has a step for it,
 * with its own button in the tutorial card.
 */
export function designKindControl(kind: DesignKind, options: { hasLaser: boolean; tutorial: boolean }): "switch" | "label" | "hidden" {
  if (kind !== "laser" && !options.hasLaser) return "hidden";
  return options.tutorial ? "label" : "switch";
}

/** What the label says when hovered in a tutorial. */
export function tutorialKindNote(kind: DesignKind) {
  return `This tutorial is a ${DESIGN_KIND_WORDS[kind]} design for now. It switches only at a step that asks you to, so its steps keep working.`;
}

type SwitchShape = Pick<WorkplaneShape, "kind" | "hole" | "generated" | "toolboxLabel" | "pictureKeychain" | "laserJob">;

/** The workspace after the switch. Going to laser, the plate grows to hold the laser's bed. */
export function switchDesignKind<T extends LaserSettings & { width: number; depth: number; sizePreset: string }>(workspace: T, to: DesignKind): T {
  if (workspace.designKind === to) return workspace;
  return to === "laser" ? laserDesignWorkspace(workspace) : { ...workspace, designKind: "print" };
}

/** The catalog name of a shape made only for 3D printing, such as Dice or Threads. */
function printOnlyName(shape: SwitchShape): string | null {
  const printOnly = toolbarShapeAssets.filter((asset) => asset.printOnly);
  const found = shape.toolboxLabel
    ? printOnly.find((asset) => asset.toolboxLabel)
    : shape.pictureKeychain
      ? printOnly.find((asset) => asset.pictureKeychain)
      // A generated shape is told by its form: a Threaded Hole is not Threads.
      : shape.generated
        ? printOnly.find((asset) => asset.generated?.form === shape.generated?.form)
        : printOnly.find((asset) => asset.kind !== "mesh" && asset.kind === shape.kind);
  return found?.name ?? null;
}

/** The 3D-print-only shapes in a design, each named once, in the order they were added. */
export function printOnlyShapeNames(shapes: readonly SwitchShape[]): string[] {
  const names: string[] = [];
  for (const shape of shapes) {
    const name = printOnlyName(shape);
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

function listed(names: readonly string[]) {
  if (names.length <= 1) return names.join("");
  if (names.length > 3) return `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export type DesignSwitchPlan = {
  to: DesignKind;
  /** False for an empty design: there is nothing to explain, so it switches at once. */
  ask: boolean;
  title: string;
  /** What happens, most important first. */
  points: string[];
  /** A tip under the points, or null. */
  note: string | null;
  confirm: string;
  cancel: string;
};

/** What switching this design does, in the words the confirmation shows. */
export function designSwitchPlan(
  shapes: readonly SwitchShape[],
  workspace: Pick<LaserSettings, "designKind" | "materialPreset" | "materialThickness" | "laserType">,
  to: DesignKind,
  options: { canSendToLaser?: boolean } = {},
): DesignSwitchPlan {
  const parts = shapes.filter((shape) => !shape.hole);
  const ask = shapes.length > 0;
  const kept = "Your parts stay just as they are. Nothing is deleted.";
  const back = "You can switch back any time.";
  if (to === "laser") {
    // The design is still a print design here, so ask as the laser design it is about to be.
    const crystal = isCrystalDesign({ ...workspace, designKind: "laser" });
    const sheet = crystal ? null : materialLabel(materialById(workspace.materialPreset), workspace.materialThickness);
    const printOnly = printOnlyShapeNames(shapes);
    const points = [kept];
    if (parts.length > 0 && !crystal) points.push("A laser cuts flat shapes from a sheet, so each part is cut as its outline seen from above.");
    if (printOnly.length > 0) {
      points.push(`${listed(printOnly)} ${printOnly.length === 1 ? "is" : "are"} made for 3D printing. ${printOnly.length === 1 ? "It stays" : "They stay"} in your design, but you can't add more while it is a laser design.`);
    }
    points.push(sheet
      ? `You get the laser tools and cut files in place of the 3D printing ones. New parts start as thick as your sheet (${sheet}).`
      : "You get the laser tools in place of the 3D printing ones.");
    points.push(back);
    return {
      to,
      ask,
      title: "Switch this design to laser cut?",
      points,
      note: options.canSendToLaser && parts.length > 0
        ? "Want to keep this 3D design and make a laser copy? Use Send to laser in Export."
        : null,
      confirm: "Switch to laser cut",
      cancel: "Stay on 3D print",
    };
  }
  const points = [kept, "You get the 3D printing tools and files in place of the laser ones."];
  if (parts.some((shape) => shape.laserJob === "score" || shape.laserJob === "engrave")) {
    points.push("Your cut, score and engrave choices are kept for when you switch back.");
  }
  points.push(back);
  return {
    to,
    ask,
    title: "Switch this design to 3D print?",
    points,
    note: null,
    confirm: "Switch to 3D print",
    cancel: "Stay on laser cut",
  };
}

const SWITCH_ASK_KEY = "mintr:design-switch-ask";
export const SWITCH_ASK_EVENT = "mintr:design-switch-ask-changed";

/** Whether switching a design explains what will happen first. It does until "Don't show this again" is ticked. */
export function loadSwitchAsk(): boolean {
  try {
    if (typeof window === "undefined") return true;
    return window.localStorage.getItem(SWITCH_ASK_KEY) !== "off";
  } catch {
    return true;
  }
}

export function saveSwitchAsk(ask: boolean) {
  if (typeof window === "undefined") return;
  try {
    if (ask) window.localStorage.removeItem(SWITCH_ASK_KEY);
    else window.localStorage.setItem(SWITCH_ASK_KEY, "off");
  } catch {
    // The choice still applies until Mintr closes.
  }
  window.dispatchEvent(new CustomEvent(SWITCH_ASK_EVENT, { detail: ask }));
}
