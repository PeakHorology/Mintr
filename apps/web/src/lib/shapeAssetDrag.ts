import type { ShapeAsset } from "@/types/sketchforge";

/** HTML5 DnD cannot read payload during dragover — keep the active asset here. */
let activeAsset: ShapeAsset | null = null;
let transparentDragImage: HTMLCanvasElement | null = null;

export function beginShapeAssetDrag(asset: ShapeAsset) {
  activeAsset = asset;
}

export function endShapeAssetDrag() {
  activeAsset = null;
}

export function getShapeAssetDrag() {
  return activeAsset;
}

/**
 * Dragging a shape out of the catalog with a finger or the Pencil. The browser's own drag and
 * drop needs a mouse, so the catalog tile follows the finger itself and tells the 3D view where
 * it is through these events. The view shows the solid under the finger and adds it on lift.
 */
export const FINGER_SHAPE_DRAG_EVENT = "mintr:finger-shape-drag";
export type FingerShapeDrag = { phase: "move" | "drop" | "cancel"; x: number; y: number };

/** How far a finger moves before a press on a catalog tile counts as a drag. */
export const FINGER_DRAG_START = 12;

/**
 * Whether a finger that moved this far from where it landed is dragging the shape out. The
 * catalog scrolls up and down, so only a move that is mostly sideways drags; an up-and-down move
 * is left to scroll the list.
 */
export function fingerDragStarts(dx: number, dy: number) {
  return Math.hypot(dx, dy) >= FINGER_DRAG_START && Math.abs(dx) > Math.abs(dy);
}

export function sendFingerShapeDrag(detail: FingerShapeDrag) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<FingerShapeDrag>(FINGER_SHAPE_DRAG_EVENT, { detail }));
}

/** Hide the browser's default icon/image ghost so the viewport can show a real solid. */
export function applyTransparentDragImage(dataTransfer: DataTransfer) {
  if (typeof document === "undefined") {
    return;
  }
  if (!transparentDragImage) {
    transparentDragImage = document.createElement("canvas");
    transparentDragImage.width = 1;
    transparentDragImage.height = 1;
    transparentDragImage.style.position = "fixed";
    transparentDragImage.style.left = "-100px";
    transparentDragImage.style.top = "0";
    transparentDragImage.style.pointerEvents = "none";
    document.body.appendChild(transparentDragImage);
  }
  dataTransfer.setDragImage(transparentDragImage, 0, 0);
}
