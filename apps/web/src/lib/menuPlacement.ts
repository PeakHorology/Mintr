// Small pop-up menus (the ⋮ menus on designs and folders) open lined up with their button. Near
// the edge of the screen, such as a folder at the far left on an iPad, that left part of the menu
// off screen. These slide it back in.

export const MENU_EDGE_MARGIN = 8;

/** How far to slide a menu sideways so it fits on screen (0 when it already fits). */
export function menuShiftToFit(left: number, right: number, screenWidth: number, margin = MENU_EDGE_MARGIN): number {
  if (right - left > screenWidth - margin * 2) return margin - left; // Wider than the screen: line up the left edge.
  if (left < margin) return margin - left;
  if (right > screenWidth - margin) return screenWidth - margin - right;
  return 0;
}

/** Use as a menu's ref: slides it fully on screen when it opens. */
export function keepMenuOnScreen(menu: HTMLElement | null) {
  if (!menu || typeof window === "undefined") return;
  menu.style.translate = "";
  // It grows in from its top right corner, so that edge is already where it ends up; the left
  // edge comes from its full width rather than its size part-way through growing.
  const right = menu.getBoundingClientRect().right;
  const shift = menuShiftToFit(right - menu.offsetWidth, right, window.innerWidth);
  if (shift) menu.style.translate = `${Math.round(shift)}px 0`;
}
