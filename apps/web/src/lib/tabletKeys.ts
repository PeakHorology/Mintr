// Number boxes on iPad. Tapping one selects what is in it, so typing replaces the old number
// instead of adding to it, and opens Mintr's own number pad (tabletNumberPad.ts) in the bottom
// dock's space. The iPad's keyboard stays closed for these boxes: it covers half the design and
// its number keys have no easy way to finish. Boxes for words still get the iPad keyboard.
// Only the iPad layout installs this (see page.tsx); Windows and the web never do.

import { createNumberPad, padKeyResult, padLabelFor, padStepResult, typeInto, type NumberPad, type PadKey } from "@/lib/tabletNumberPad";

/** Set on a number box once Mintr's pad has taken it over (its inputMode is then "none"). */
const PAD_MARK = "mintrNumberBox";

/** A box that takes a number: the ones that ask for number keys, or a real number field. */
export function isNumberBox(target: EventTarget | null): target is HTMLInputElement {
  if (!(target instanceof HTMLInputElement) || target.disabled || target.readOnly) return false;
  if (target.type === "number") return true;
  if (target.type !== "text" && target.type !== "") return false;
  return target.inputMode === "decimal" || target.inputMode === "numeric" || target.dataset[PAD_MARK] === "1";
}

/** True when `draft` is something a real number field will accept as it stands. */
export function completeNumber(draft: string): boolean {
  return /^-?(\d+\.?\d*|\.\d+)$/.test(draft.trim()) && !draft.trim().endsWith(".");
}

function pressEnter(input: HTMLInputElement) {
  const init = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true };
  input.dispatchEvent(new KeyboardEvent("keydown", init));
  input.dispatchEvent(new KeyboardEvent("keyup", init));
  // Boxes that save on blur rather than on Enter save now; either way the keyboard goes away.
  if (document.activeElement === input) input.blur();
}

/** Turns the number pad on. Returns a function that turns it off again. */
export function installTabletNumberKeys(): () => void {
  let active: HTMLInputElement | null = null;
  let pad: NumberPad | null = null;
  // What has been typed so far. Kept apart from the box, which may tidy what it is given
  // ("1." becomes "1"), so the next key still builds on what the person actually typed.
  let draft = "";
  // The first key after opening starts a new number: the old one is selected.
  let replaceNext = true;

  /** The iPad keyboard stays closed for a box whose inputMode is "none". */
  const claim = (input: HTMLInputElement) => {
    input.dataset[PAD_MARK] = "1";
    if (input.inputMode !== "none") input.inputMode = "none";
  };

  const write = () => {
    if (!active) return;
    pad?.show(padLabelFor(active), draft);
    // A real number field refuses a half-typed number ("1." or "-"); it gets the next whole one.
    if (active.type === "number" && draft !== "" && !completeNumber(draft)) return;
    typeInto(active, draft);
  };

  const hide = () => {
    pad?.destroy();
    pad = null;
    active = null;
    document.documentElement.removeAttribute("data-number-pad");
  };

  const show = (input: HTMLInputElement) => {
    active = input;
    draft = input.value;
    replaceNext = true;
    if (!pad) {
      pad = createNumberPad({
        onKey: (key: PadKey) => {
          draft = padKeyResult(draft, key, replaceNext);
          replaceNext = false;
          write();
        },
        onStep: (direction) => {
          const step = Number(active?.step);
          draft = padStepResult(draft, direction, Number.isFinite(step) && step > 0 ? step : 1);
          replaceNext = false;
          write();
        },
        onDone: () => {
          const input = active;
          hide();
          if (input) pressEnter(input);
        },
      });
      document.body.appendChild(pad.element);
      // Lets the styles move things clear of the pad while it is up.
      document.documentElement.setAttribute("data-number-pad", "");
    }
    pad.show(padLabelFor(input), draft);
  };

  // Before the tap focuses the box, so the iPad keyboard never starts to rise.
  const onPointerDown = (event: Event) => {
    if (isNumberBox(event.target)) claim(event.target);
  };

  const onFocusIn = (event: FocusEvent) => {
    const input = event.target;
    if (!isNumberBox(input)) return;
    claim(input);
    show(input);
    // Select after the tap has placed its caret, or the caret wins.
    window.setTimeout(() => {
      if (document.activeElement === input) input.select();
    }, 0);
  };

  const onFocusOut = (event: FocusEvent) => {
    if (event.target === active) window.setTimeout(() => {
      if (document.activeElement !== active) hide();
    }, 0);
  };

  // Typing on a hardware keyboard changes the box directly; the pad follows along.
  const onInput = (event: Event) => {
    if (event.target !== active || !active || active.value === draft) return;
    if (active.type === "number" && !completeNumber(active.value) && active.value === "") return;
    draft = active.value;
    replaceNext = false;
    pad?.show(padLabelFor(active), draft);
  };

  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("touchstart", onPointerDown, { capture: true, passive: true });
  document.addEventListener("focusin", onFocusIn);
  document.addEventListener("focusout", onFocusOut);
  document.addEventListener("input", onInput);
  return () => {
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("touchstart", onPointerDown, true);
    document.removeEventListener("focusin", onFocusIn);
    document.removeEventListener("focusout", onFocusOut);
    document.removeEventListener("input", onInput);
    hide();
  };
}
