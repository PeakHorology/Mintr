"use client";

import { useLayoutEffect, type RefObject } from "react";

// The tutorial card sits at the top left of the view. On a narrow screen, such as an iPad held
// upright, the Geometry / Sketch switch and the Extrude box land on top of it. The card moves down
// just below whatever covers it, and goes back when that closes.

/** What the card keeps clear of. */
export const COACH_OBSTACLES = ".editor-mode-notch, .sketch-revolve-prompt";

type Box = { top: number; bottom: number; left: number; right: number };

/**
 * Where the card's top goes so it covers none of the obstacles, or null when it can stay where
 * it is. It only ever moves down, past each obstacle it would overlap, with a small gap.
 */
export function coachTopClear(card: Box, obstacles: Box[], gap = 12): number | null {
  const height = card.bottom - card.top;
  let top = card.top;
  const sorted = [...obstacles].sort((a, b) => a.top - b.top);
  for (let pass = 0; pass < sorted.length + 1; pass += 1) {
    let moved = false;
    for (const box of sorted) {
      const across = box.left < card.right && box.right > card.left;
      const down = box.top < top + height && box.bottom > top;
      if (across && down) {
        top = box.bottom + gap;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return top === card.top ? null : Math.round(top);
}

/** Keeps the card clear of the switch and tool boxes while it's on screen. */
export function useCoachClearance(ref: RefObject<HTMLElement | null>, obstacles: string = COACH_OBSTACLES) {
  useLayoutEffect(() => {
    const card = ref.current;
    if (!card || typeof window === "undefined") return;
    let frame = 0;
    const place = () => {
      frame = 0;
      card.style.top = "";
      const natural = card.getBoundingClientRect();
      const boxes = Array.from(document.querySelectorAll<HTMLElement>(obstacles))
        .filter((element) => !card.contains(element))
        .map((element) => element.getBoundingClientRect())
        .filter((box) => box.width > 0 && box.height > 0);
      const top = coachTopClear(natural, boxes);
      // Never pushed off the bottom of the screen; then it stays put.
      if (top != null && top + Math.min(natural.height, 160) < window.innerHeight) card.style.top = `${top}px`;
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(place);
    };
    schedule();
    const mutations = new MutationObserver(schedule);
    mutations.observe(document.body, { childList: true, subtree: true });
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    sizes?.observe(card);
    window.addEventListener("resize", schedule);
    // Boxes glide in; look again once they've settled.
    const settle = window.setInterval(schedule, 600);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      mutations.disconnect();
      sizes?.disconnect();
      window.removeEventListener("resize", schedule);
      window.clearInterval(settle);
      card.style.top = "";
    };
  }, [ref, obstacles]);
}
