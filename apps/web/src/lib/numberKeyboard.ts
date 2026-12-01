/**
 * Which on-screen keyboard a number box asks for on a tablet or phone.
 *
 * A plain number box asks for the number keys. A box that also takes a named value or a sum
 * (Pro values) needs letters too. An iPad's number keys still have an ABC key, so it asks for
 * numbers there as well; a phone's number pad has no letters, so a phone gets the full keyboard.
 */
export function numberInputMode(takesWords: boolean, phone = phoneSized()): "decimal" | "text" {
  return takesWords && phone ? "text" : "decimal";
}

/** A small touch screen: a phone, not an iPad or a computer. */
export function phoneSized() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(pointer: coarse) and (max-width: 600px)").matches;
}
