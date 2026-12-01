/**
 * Settings → Controls on the iPad: how to work in Mintr with fingers and an Apple Pencil. It takes
 * the place of the keyboard shortcut list, which Windows and the web keep as it is.
 *
 * Every line here says what the code does, so change them together:
 * - the 3D view: components/WorkplaneViewport.tsx (one finger turns the view, two pan and pinch,
 *   a tap picks) with lib/touchHold.ts (press and hold adds a part, or starts a box)
 * - adding a shape by tap or finger drag: ShapeToolButton in components/workplane/ShapeSidebar.tsx
 * - the Pencil and resting hands: lib/pencilInput.ts
 * - sketches: the "Fingers on a tablet" notes in components/SketchWorkspace.tsx
 * - press and hold for help and menus: lib/touchContextMenu.ts and components/workplane/Sage.tsx
 * - number boxes: lib/tabletKeys.ts and lib/tabletNumberPad.ts
 */

export type TabletControl = {
  /** What the person wants to do. */
  name: string;
  /** How to do it by touch. */
  how: string;
};

export type TabletControlGroup = { title: string; rows: readonly TabletControl[] };

export const TABLET_CONTROLS: readonly TabletControlGroup[] = [
  {
    title: "Look around",
    rows: [
      { name: "Turn the view", how: "Drag one finger across an empty spot." },
      { name: "Slide the view", how: "Drag two fingers." },
      { name: "Zoom", how: "Pinch two fingers together or apart." },
    ],
  },
  {
    title: "Pick and move parts",
    rows: [
      { name: "Add a shape", how: "Tap it in the Shapes list, or drag it onto the workplane." },
      { name: "Pick a part", how: "Tap it. Tap an empty spot to let go of it." },
      { name: "Move a part", how: "Drag it with one finger." },
      { name: "Resize, lift or turn a part", how: "Pick it, then drag one of the handles around it." },
      { name: "Pick more than one", how: "With one part picked, press and hold another to add it. Press and hold it again to take it out." },
      { name: "Pick with a box", how: "Press and hold an empty spot, then drag a box around the parts." },
    ],
  },
  {
    title: "Apple Pencil",
    rows: [
      { name: "Pick, drag and draw", how: "The Pencil picks, drags and draws, with a finer tip than a finger." },
      { name: "Pick with a box", how: "Drag the Pencil across an empty spot to draw a box around parts." },
      { name: "Fingers after the Pencil", how: "Once you use the Pencil, a finger turns the view and taps to pick. To move a part with a finger, tap it first, then drag it." },
      { name: "Pick more than one, after the Pencil", how: "Draw a box around the parts with the Pencil. Press and hold with a finger no longer adds parts." },
      { name: "Rest your hand", how: "Your hand can rest on the screen while the Pencil is down. Mintr ignores it." },
    ],
  },
  {
    title: "Sketching",
    rows: [
      { name: "Draw", how: "Use one finger or the Pencil." },
      { name: "Move the sketch", how: "Drag two fingers. Pinch to zoom." },
      { name: "After the Pencil", how: "Once you use the Pencil, it does the drawing and one finger moves the sketch." },
    ],
  },
  {
    title: "Help and numbers",
    rows: [
      { name: "See what a tool does", how: "Press and hold the tool." },
      { name: "More choices", how: "In the Parts list, press and hold a part or a step to see what you can do with it." },
      { name: "Type a number", how: "Tap a number box and Mintr's number pad opens. Tap Done when you finish." },
    ],
  },
];
