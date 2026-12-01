"use client";

import { useCallback, useEffect, useState } from "react";
import { macShortcutText, mintrOnMac } from "@/lib/macShell";
import { tabletLayoutActive } from "@/lib/tabletLayout";
import { useTabletLayout } from "@/lib/useTabletLayout";

/**
 * Words for fingers. Mintr's copy was written for a mouse and keyboard: "click", "right-click",
 * "hover", "hold Shift", "Esc to cancel". On the iPad there is no right button, no hover and
 * usually no keyboard, so the iPad layout shows its own wording instead. Windows and the web keep
 * their wording exactly as it is: nothing here changes text unless the iPad layout is on.
 *
 * A press and hold does what a right-click does on the iPad (lib/touchContextMenu.ts), so
 * "right-click" becomes "press and hold". Hover becomes "press and hold" too. Hints that only
 * make sense with a key held down are dropped.
 */

/** Whole phrases with a better iPad wording than the word-by-word swap below gives. */
const PHRASES: Array<[RegExp, string]> = [
  // Smooth: the Drag setting does what holding Ctrl does.
  [
    /Hold Ctrl while dragging to pull straight in and out( of the surface)?, or set Drag to In and out to always do that\./g,
    "Set Drag to In and out to pull straight in and out$1.",
  ],
  // On the iPad a tap on another point adds it (see WorkplaneViewport's smooth points).
  [/Shift-click or Alt-drag a box to pick several\./g, "Tap more points to pick several."],
  // Trace from photo: a press and hold marks what is not the object.
  [/Shift-click (shadows|a shadow)/g, "press and hold $1"],
  // Touch and hold in the 3D view adds a part to the selection (lib/touchHold.ts).
  [/then hold Shift and click (the \w+)/g, "then press and hold $1 to add it"],
  [/,? or Alt-click a feature,? then Edit sketch/g, ", or pick a feature in the Parts tab, then Edit sketch"],
  [/Press Ctrl\+Z to undo\./g, "Tap Undo to bring it back."],
  [/, type 50<30, or hold Shift for 15° steps/g, ", or type 50<30 for a length and angle"],
  [/scroll the mouse wheel/g, "pinch"],
  // The iPad has no Sage button: Sage is always on, and a press and hold asks it (Sage.tsx).
  [/the Sage button, its shortcut, and Sage search/g, "Sage's help cards and Sage search"],
  [/Explains the tool under your pointer\./g, "Explains the tool you press and hold."],
  [/Click the Sage button at the top, or press its shortcut\./g, "Sage is always on, so there is no button for it."],
  [/Click the Sage button again to hide Sage\./g, "To hide Sage, switch off Show Sage in Settings."],
  // A placed picture has no wheel to size it with; its size is set in the panel.
  [/Drag to move it, and scroll over it to change its size\./g, "Drag to move it."],
  [/\b(this|your) computer\b/g, "$1 iPad"],
  // "Click Undo, or press the shortcut." / "or press its shortcut"
  [/,? or press (?:its|the) shortcut/g, ""],
  [/,? or press (?:Esc|Escape),?/g, ""],
  // "…, or hold Shift to snap in 15° steps." The rest of the sentence still helps.
  [/,? or hold (?:Shift|Ctrl|Alt) (?:to|for) [^.;]*/g, ""],
];

/** One word swapped for another, keeping a capital letter where there was one. */
const WORDS: Array<[RegExp, string]> = [
  [/\bright-click(?:ing)\b/gi, "pressing and holding"],
  [/\bright-click(?:ed)\b/gi, "pressed and held"],
  [/\bright[- ]click(?:s)?\b/gi, "press and hold"],
  [/\bdouble-click(ed)\b/gi, "double-tapped"],
  [/\bdouble-click(ing)\b/gi, "double-tapping"],
  [/\bdouble-click(s)?\b/gi, "double-tap$1"],
  [/\bclick and drag\b/gi, "drag"],
  [/\bclicked\b/gi, "tapped"],
  [/\bclicking\b/gi, "tapping"],
  [/\bclick(s)?\b/gi, "tap$1"],
  [/\bhover(?:ing)? over\b/gi, "press and hold"],
  [/\bhovering\b/gi, "holding"],
  [/\bhover\b/gi, "press and hold"],
];

/** A sentence that only works with a key held or pressed. */
const KEY_ONLY = /\b(?:[Hh]old|[Hh]olding|[Pp]ress|[Pp]ressing)\s+(?:Shift|Ctrl|Alt|Cmd)\b|\b(?:Shift|Ctrl|Alt|Cmd)[-+]|\bEsc\b|\bEscape\b|\b[Pp]ress F\d+\b/;

/** Split after ". ", "! " or "? " (not inside numbers like 0.25). No look-behind: older iPads lack it. */
function sentencesOf(text: string): string[] {
  const parts: string[] = [];
  const end = /[.!?]\s+/g;
  let start = 0;
  let match: RegExpExecArray | null;
  while ((match = end.exec(text))) {
    parts.push(text.slice(start, match.index + 1));
    start = match.index + match[0].length;
  }
  parts.push(text.slice(start));
  return parts.filter((part) => part.length > 0);
}

function keepCase(found: string, replacement: string) {
  return found[0] === found[0].toUpperCase() && found[0] !== found[0].toLowerCase()
    ? replacement[0].toUpperCase() + replacement.slice(1)
    : replacement;
}

/**
 * The iPad wording for a piece of mouse-and-keyboard copy. Pure, so it is the same on any device;
 * touchText below decides when to use it.
 */
export function touchWords(text: string): string {
  if (!text) return text;
  let out = text;
  for (const [pattern, replacement] of PHRASES) out = out.replace(pattern, replacement);
  for (const [pattern, replacement] of WORDS) {
    out = out.replace(pattern, (found, ...groups) => {
      const filled = replacement.replace(/\$1/g, typeof groups[0] === "string" ? groups[0] : "");
      return keepCase(found, filled);
    });
  }
  // Drop sentences that only work with a key held down, such as "Esc cancels" or "Hold Shift to …".
  const sentences = sentencesOf(out);
  const kept = sentences.filter((sentence) => !KEY_ONLY.test(sentence));
  if (kept.length !== sentences.length) out = kept.join(" ");
  return out.replace(/\s{2,}/g, " ").replace(/\s+([.,;])/g, "$1").trim();
}

/** The copy to show: the iPad wording on the iPad, the desktop wording everywhere else. */
export function pickTouchText(tablet: boolean, desktop: string, ipad?: string): string {
  if (!tablet) return desktop;
  return ipad ?? touchWords(desktop);
}

/**
 * The copy to show right now. Leave out `ipad` to use the word-by-word iPad wording. For text that
 * is drawn at first paint, use useTouchText instead, so the prebuilt page and the first render
 * agree.
 */
export function touchText(desktop: string, ipad?: string): string {
  const tablet = tabletLayoutActive();
  // On a Mac, shortcuts name the Mac's keys (⌘ and Option rather than Ctrl and Alt).
  return tablet ? pickTouchText(true, desktop, ipad) : macShortcutText(desktop);
}

/** touchText for components: desktop wording on the first render, then the iPad wording. */
export function useTouchText(): (desktop: string, ipad?: string) => string {
  const tablet = useTabletLayout();
  // Mac key names, also only after the first render.
  const [mac, setMac] = useState(false);
  useEffect(() => setMac(mintrOnMac()), []);
  return useCallback(
    (desktop: string, ipad?: string) => (tablet ? pickTouchText(true, desktop, ipad) : macShortcutText(desktop, mac)),
    [tablet, mac],
  );
}
