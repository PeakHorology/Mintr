/** App-wide UI theme (chrome + dashboard). Stored in localStorage. */

export const UI_THEME_STORAGE_KEY = "peakcad:uiTheme";
/** Legacy key from an earlier PeakCAD / SketchForge theme path. */
const LEGACY_THEME_STORAGE_KEY = "sketchForge.theme";
export const UI_THEME_CHANGED_EVENT = "peakcad:ui-theme-changed";

export type UiTheme = "light" | "dark";

export const DEFAULT_UI_THEME: UiTheme = "light";
export const DEFAULT_LIGHT_VIEWPORT_BACKGROUND = "#f8fbfc";
export const DEFAULT_DARK_VIEWPORT_BACKGROUND = "#141a18";
const STOCK_LIGHT_VIEWPORT_BACKGROUNDS = new Set(["#f4f1ee", "#f8fbfc"]);

export function isUiTheme(value: unknown): value is UiTheme {
  return value === "light" || value === "dark";
}

/**
 * What the person chose: always light, always dark, or "auto", which follows the computer's,
 * phone's or iPad's own light/dark setting. Nothing chosen yet counts as "auto".
 */
export type UiThemePreference = UiTheme | "auto";

export function isUiThemePreference(value: unknown): value is UiThemePreference {
  return isUiTheme(value) || value === "auto";
}

/** The theme a preference shows, given whether the device is in dark mode. */
export function resolveUiTheme(preference: UiThemePreference, systemDark: boolean): UiTheme {
  if (preference === "auto") return systemDark ? "dark" : "light";
  return preference;
}

export function systemPrefersDark(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function loadUiThemePreference(): UiThemePreference {
  if (typeof window === "undefined") return "auto";
  try {
    const stored = window.localStorage.getItem(UI_THEME_STORAGE_KEY)
      ?? window.localStorage.getItem(LEGACY_THEME_STORAGE_KEY);
    if (isUiThemePreference(stored)) return stored;
  } catch {
    // Storage unavailable: follow the device.
  }
  return "auto";
}

/** The theme to show right now. */
export function loadUiTheme(): UiTheme {
  if (typeof window === "undefined") return DEFAULT_UI_THEME;
  return resolveUiTheme(loadUiThemePreference(), systemPrefersDark());
}

export function saveUiTheme(preference: UiThemePreference) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(UI_THEME_STORAGE_KEY, preference);
    window.localStorage.removeItem(LEGACY_THEME_STORAGE_KEY);
  } catch {
    // Theme still applies in-memory for this session.
  }
}

export function applyUiTheme(theme: UiTheme) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (theme === "dark") {
    root.dataset.theme = "dark";
  } else {
    delete root.dataset.theme;
  }
  root.style.colorScheme = theme;
  // The desktop window frame follows too. On Automatic it follows Windows itself ("system"),
  // which also keeps the light/dark check above reading Windows' own setting.
  const desktop = (window as Window & { peakcadWindow?: { setTheme?: (theme: UiTheme | "system") => void } }).peakcadWindow;
  desktop?.setTheme?.(loadUiThemePreference() === "auto" ? "system" : theme);
}

/** Show a theme and tell the rest of Mintr, without changing what the person chose. */
function showUiTheme(theme: UiTheme) {
  applyUiTheme(theme);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(UI_THEME_CHANGED_EVENT, { detail: { theme } }));
  }
}

/** Choose light, dark or automatic, and show it. */
export function setUiTheme(preference: UiThemePreference) {
  saveUiTheme(preference);
  showUiTheme(resolveUiTheme(preference, systemPrefersDark()));
}

/**
 * While the choice is Automatic, switch when the device does (an iPad going dark at sunset,
 * Windows changing its mode). Returns a function that stops following.
 */
export function followSystemUiTheme(): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => undefined;
  const query = window.matchMedia("(prefers-color-scheme: dark)");
  const onChange = () => {
    if (loadUiThemePreference() !== "auto") return;
    const next = resolveUiTheme("auto", query.matches);
    if (next !== readAppliedUiTheme()) showUiTheme(next);
  };
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export type ThemeTransitionOrigin = { x: number; y: number };
export type ThemeTransitionKind = "skip" | "instant" | "view-transition";

export function themeTransitionKind(
  current: UiTheme,
  next: UiTheme,
  options: { reducedMotion: boolean; canViewTransition: boolean },
): ThemeTransitionKind {
  if (current === next) return "skip";
  if (options.reducedMotion || !options.canViewTransition) return "instant";
  return "view-transition";
}

export type ThemeWipeDirection = "expand" | "contract";

/**
 * Dark grows out of the control that chose it; light is uncovered as the dark
 * circle shrinks back into the control. Mirrored motions, same origin.
 */
export function themeWipeDirection(next: UiTheme): ThemeWipeDirection {
  return next === "dark" ? "expand" : "contract";
}

/** Circle that just covers the window when it expands from the control. */
export function themeRevealRadius(origin: ThemeTransitionOrigin, width: number, height: number) {
  return Math.hypot(Math.max(origin.x, width - origin.x), Math.max(origin.y, height - origin.y));
}

function canStartViewTransition(target: Document): target is Document & {
  startViewTransition: (update: () => void) => { finished: Promise<void> };
} {
  return typeof (target as Document & { startViewTransition?: unknown }).startViewTransition === "function";
}

function prefersReducedThemeMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Apply the choice with an Apple-style circle wipe from the control that chose it. */
export function setUiThemeWithTransition(preference: UiThemePreference, origin?: ThemeTransitionOrigin) {
  const theme = resolveUiTheme(preference, systemPrefersDark());
  const kind = themeTransitionKind(readAppliedUiTheme(), theme, {
    reducedMotion: prefersReducedThemeMotion(),
    canViewTransition: typeof document !== "undefined" && canStartViewTransition(document),
  });
  if (kind === "skip") {
    setUiTheme(preference);
    return;
  }
  if (kind === "instant" || typeof document === "undefined" || !canStartViewTransition(document)) {
    setUiTheme(preference);
    return;
  }

  const root = document.documentElement;
  if (origin && typeof window !== "undefined") {
    root.style.setProperty("--theme-origin-x", `${origin.x}px`);
    root.style.setProperty("--theme-origin-y", `${origin.y}px`);
    root.style.setProperty("--theme-spread", `${Math.ceil(themeRevealRadius(origin, window.innerWidth, window.innerHeight))}px`);
  }
  root.classList.add("is-theme-switching");
  root.dataset.themeWipe = themeWipeDirection(theme);
  const transition = document.startViewTransition(() => {
    setUiTheme(preference);
  });
  void transition.finished.finally(() => {
    root.classList.remove("is-theme-switching");
    delete root.dataset.themeWipe;
    root.style.removeProperty("--theme-origin-x");
    root.style.removeProperty("--theme-origin-y");
    root.style.removeProperty("--theme-spread");
  });
}

export function readAppliedUiTheme(): UiTheme {
  if (typeof document === "undefined") return DEFAULT_UI_THEME;
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

/** Use a dark clear color when the project still has the stock light background. */
export function resolveViewportBackground(storedBackground: string, theme: UiTheme = readAppliedUiTheme()): string {
  if (theme === "dark" && (!storedBackground || STOCK_LIGHT_VIEWPORT_BACKGROUNDS.has(storedBackground.toLowerCase()))) {
    return DEFAULT_DARK_VIEWPORT_BACKGROUND;
  }
  return storedBackground || DEFAULT_LIGHT_VIEWPORT_BACKGROUND;
}

/** Sketch line colours for the 3D view. Keep in step with `--sketch-line` and friends in foundations.css. */
export function sketchLineColors(theme: UiTheme = readAppliedUiTheme()) {
  return theme === "dark"
    ? { line: "#6cc4ff", construction: "#e0a868", preview: "#38c0f0" }
    : { line: "#173f60", construction: "#8a6232", preview: "#169fce" };
}

/** Sheet colour for the 3D workplane and the sketch plane (`--sketch-plane`). */
export function resolveWorkplaneBaseColor(theme: UiTheme = readAppliedUiTheme()): string {
  return theme === "dark" ? "#243640" : "#ddf8ff";
}
