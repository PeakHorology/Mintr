// Mintr's own number pad for iPad. Tapping a number box opens it in the bottom dock's space,
// instead of the iPad keyboard that covers half the design. It shows the value being typed, so a
// box hidden behind the pad (a tool's options sit in the same strip) can still be read.
// Only the iPad layout uses this (see tabletKeys.ts); Windows and the web never do.

export type PadKey = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "." | "sign" | "back" | "clear";

/**
 * What the box holds after one key. `replace` is true for the first key after the box opens:
 * the old number is selected, so typing starts a new one rather than adding to it.
 */
export function padKeyResult(value: string, key: PadKey, replace: boolean): string {
  if (key === "clear") return "";
  if (key === "back") return replace ? "" : value.slice(0, -1);
  if (key === "sign") {
    const current = value.trim();
    return current.startsWith("-") ? current.slice(1) : `-${current}`;
  }
  const base = replace ? "" : value;
  if (key === ".") {
    // One decimal point per number; a bare point reads as "0.".
    const lastNumber = base.split(/[^0-9.]/).pop() ?? "";
    if (lastNumber.includes(".")) return base;
    return base === "" || base === "-" ? `${base}0.` : `${base}.`;
  }
  // "0" then "5" is 5, not 05.
  if (base === "0") return key;
  if (base === "-0") return `-${key}`;
  return base + key;
}

/** The number one step up or down, kept to the decimals already showing. Not a plain number: unchanged. */
export function padStepResult(value: string, direction: 1 | -1, step = 1): string {
  const text = value.trim();
  if (!/^-?\d*\.?\d+$|^-?\d+\.$/.test(text)) return value;
  const decimals = Math.max((text.split(".")[1] ?? "").length, (String(step).split(".")[1] ?? "").length);
  const next = Number(text) + direction * step;
  return next.toFixed(decimals);
}

/** A short name for the box: its own label, the words beside it, or "Number". */
export function padLabelFor(input: HTMLInputElement): string {
  const own = input.getAttribute("aria-label")?.trim();
  if (own) return own;
  const label = input.closest("label") ?? (input.id ? document.querySelector(`label[for="${CSS.escape(input.id)}"]`) : null);
  if (label) {
    // The part of the label that names the box: not the box itself, and not its unit.
    const named = label.querySelector("[class*='name'], [class*='label']")?.textContent?.trim();
    if (named) return named.slice(0, 28);
    const loose = [...label.childNodes].find((node) => node.nodeType === 3 && node.textContent?.trim())?.textContent?.trim();
    if (loose) return loose.slice(0, 28);
    const plain = [...label.querySelectorAll("span, strong")].find((el) => !el.contains(input) && !/unit/.test(el.className) && el.textContent?.trim());
    if (plain?.textContent) return plain.textContent.trim().slice(0, 28);
  }
  const title = input.getAttribute("title")?.trim() || input.getAttribute("placeholder")?.trim();
  return title ? title.slice(0, 28) : "Number";
}

/** Writes into a box the way typing does, so React-controlled boxes see the change. */
export function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  if (setter) setter.call(input, value);
  else input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

const DIGIT_ROW: PadKey[] = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];

export type NumberPad = {
  element: HTMLDivElement;
  /** Shows the box's name and what it holds now. */
  show: (label: string, value: string) => void;
  destroy: () => void;
};

/** Builds the pad. The caller owns the box; the pad only reports which key was pressed. */
export function createNumberPad(handlers: {
  onKey: (key: PadKey) => void;
  onStep: (direction: 1 | -1) => void;
  onDone: () => void;
}): NumberPad {
  const pad = document.createElement("div");
  pad.className = "tablet-number-pad";
  pad.setAttribute("role", "group");
  pad.setAttribute("aria-label", "Number pad");

  const readout = document.createElement("div");
  readout.className = "tablet-number-pad-readout";
  const name = document.createElement("span");
  name.className = "tablet-number-pad-name";
  const value = document.createElement("strong");
  value.className = "tablet-number-pad-value";
  readout.append(name, value);

  const keys = document.createElement("div");
  keys.className = "tablet-number-pad-keys";

  const button = (text: string, label: string, onPress: () => void, extra = "") => {
    const key = document.createElement("button");
    key.type = "button";
    key.className = `tablet-number-pad-key${extra ? ` ${extra}` : ""}`;
    key.textContent = text;
    key.setAttribute("aria-label", label);
    // Keep the number box focused while the finger is down, so nothing saves or closes early.
    key.addEventListener("pointerdown", (event) => event.preventDefault());
    key.addEventListener("mousedown", (event) => event.preventDefault());
    key.addEventListener("click", onPress);
    keys.appendChild(key);
    return key;
  };

  for (const digit of DIGIT_ROW) button(digit, digit, () => handlers.onKey(digit));
  button("+/−", "Make negative or positive", () => handlers.onKey("sign"), "is-quiet");
  button(".", "Decimal point", () => handlers.onKey("."));
  button("⌫", "Delete the last digit", () => handlers.onKey("back"), "is-quiet");
  button("Clear", "Clear the number", () => handlers.onKey("clear"), "is-quiet is-wide");
  button("−1", "One less", () => handlers.onStep(-1), "is-quiet");
  button("+1", "One more", () => handlers.onStep(1), "is-quiet");
  button("Done", "Done", handlers.onDone, "is-done is-wide");

  pad.append(readout, keys);
  // A tap on the pad's own background must not take focus from the box either.
  pad.addEventListener("pointerdown", (event) => event.preventDefault());
  pad.addEventListener("mousedown", (event) => event.preventDefault());

  return {
    element: pad,
    show: (label, text) => {
      name.textContent = label;
      value.textContent = text === "" ? " " : text;
    },
    destroy: () => pad.remove(),
  };
}
