// Files in and out of the iPad app. A browser download has nowhere to go inside the app, so
// exports and Save as… open the iPad's share sheet instead (Save to Files, AirDrop, Mail…), and
// Import and Open use the iPad's own file picker. Both run through native plugins that only the
// iPad app has (apps/ipad); everywhere else these return false and Mintr does what it always did.

import type { CloudPlugin } from "@/lib/cloudSync";

type NativePlugin = Record<string, ((options?: unknown) => Promise<unknown>) | undefined>;

type CapacitorGlobal = {
  isNativePlatform?: () => boolean;
  convertFileSrc?: (path: string) => string;
  Plugins?: Record<string, NativePlugin | undefined>;
};

function capacitor(): CapacitorGlobal | undefined {
  if (typeof window === "undefined") return undefined;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  if (!cap?.isNativePlatform?.()) return undefined;
  return cap;
}

function plugin(name: string): NativePlugin | undefined {
  return capacitor()?.Plugins?.[name];
}

/** The person closed the share sheet or the picker without choosing anything. */
function wasCancelled(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /cancel/i.test(message);
}

/** File names the iPad's Files app accepts. */
export function safeShareName(filename: string) {
  const cleaned = filename.replace(/[\\/:*?"<>|]+/g, "-").trim();
  return cleaned || "Mintr file";
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result ?? "");
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the file."));
    reader.readAsDataURL(blob);
  });
}

export function canShareFilesOnIpad() {
  return Boolean(plugin("Filesystem")?.writeFile && plugin("Share")?.share);
}

/**
 * Hands a finished file to the iPad's share sheet. Returns false when this is not the iPad app,
 * so the caller can fall back to a normal download.
 */
export function shareFileOnIpad(filename: string, blob: Blob): boolean {
  const files = plugin("Filesystem");
  const share = plugin("Share");
  if (!files?.writeFile || !share?.share) return false;
  const name = safeShareName(filename);
  void (async () => {
    try {
      const data = await blobToBase64(blob);
      const written = (await files.writeFile!({ path: `Exports/${name}`, data, directory: "CACHE", recursive: true })) as { uri?: string };
      if (!written?.uri) throw new Error(mintrAppOnMac() ? "Mintr could not save the file." : "The iPad did not save the file.");
      // On a Mac, the usual Save window, so the file can go in any folder.
      const save = plugin("MintrSave");
      if (mintrAppOnMac() && save?.saveFile) {
        await save.saveFile({ uri: written.uri });
        return;
      }
      await share.share!({ title: name, files: [written.uri], dialogTitle: `Save ${name}` });
    } catch (error) {
      if (wasCancelled(error)) return;
      window.dispatchEvent(new CustomEvent("mintr:ipad-file-error", { detail: error instanceof Error ? error.message : String(error) }));
    }
  })();
  return true;
}

/**
 * Keeps the iPad's clock and battery readable: dark text on Mintr's light theme, light text on
 * the dark theme. Follows theme changes. Does nothing outside the iPad app.
 */
export function followThemeWithIpadStatusBar(): () => void {
  const bar = plugin("StatusBar");
  if (!bar?.setStyle) return () => undefined;
  const root = document.documentElement;
  // Capacitor's "DARK" style means light text, for dark backgrounds.
  const apply = () => void bar.setStyle!({ style: root.dataset.theme === "dark" ? "DARK" : "LIGHT" }).catch(() => undefined);
  apply();
  const observer = new MutationObserver(apply);
  observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

type SafeArea = { top?: number; bottom?: number };

/** Sets the room the status bar and home bar take, as --tablet-safe-top and --tablet-safe-bottom. */
export function applyIpadSafeArea(root: HTMLElement, area: SafeArea | null | undefined) {
  if (!area) return;
  const px = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? `${Math.round(value)}px` : null);
  const top = px(area.top);
  const bottom = px(area.bottom);
  if (top) root.style.setProperty("--tablet-safe-top", top);
  if (bottom) root.style.setProperty("--tablet-safe-bottom", bottom);
}

/**
 * The iPad app draws Mintr under the status bar and the home bar. The web view reports those
 * sizes as 0, so the app measures them itself (MintrScreen in apps/ipad) and Mintr keeps clear.
 */
export function followIpadSafeArea(): () => void {
  const cap = capacitor();
  if (!cap) return () => undefined;
  const root = document.documentElement;
  // Until the iPad says otherwise, keep clear of a standard status bar and home bar, so the
  // top bar never sits under the clock even if the measurement below never arrives.
  applyIpadSafeArea(root, { top: 24, bottom: 20 });
  // The app's last measurement, left on the page in case it arrived before Mintr was listening.
  applyIpadSafeArea(root, (window as unknown as { mintrSafeArea?: SafeArea }).mintrSafeArea);
  const screen = plugin("MintrScreen");
  const ask = () => {
    if (!screen?.getSafeArea) return;
    void screen.getSafeArea().then((area) => applyIpadSafeArea(root, area as SafeArea)).catch(() => undefined);
  };
  const onPush = (event: Event) => applyIpadSafeArea(root, (event as CustomEvent<SafeArea>).detail);
  ask();
  window.addEventListener("mintr:safe-area", onPush);
  window.addEventListener("resize", ask);
  return () => {
    window.removeEventListener("mintr:safe-area", onPush);
    window.removeEventListener("resize", ask);
  };
}

/** The iPad app's icon: Light, Dark, or Automatic (follows the iPad's light or dark mode). */
export type IpadAppIcon = "light" | "dark" | "auto";

const APP_ICON_KEY = "mintr:appIcon";

export function loadIpadAppIcon(): IpadAppIcon {
  try {
    const stored = window.localStorage.getItem(APP_ICON_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // Fall through to Automatic.
  }
  return "auto";
}

/** The icon set's name in the Xcode project (apps/ipad), or null for the automatic main icon. */
export function ipadAppIconName(choice: IpadAppIcon): string | null {
  if (choice === "light") return "AppIcon-Light";
  if (choice === "dark") return "AppIcon-Dark";
  return null;
}

/** Changes the icon on the iPad's home screen. The iPad shows a short note saying so. */
export async function setIpadAppIcon(choice: IpadAppIcon): Promise<void> {
  try {
    window.localStorage.setItem(APP_ICON_KEY, choice);
  } catch {
    // The icon still changes; the setting just won't show it next time.
  }
  const icons = plugin("MintrAppIcon");
  if (!icons?.setIcon) return;
  try {
    await icons.setIcon({ name: ipadAppIconName(choice) });
  } catch (error) {
    // Older iPads can't switch icons; the choice is kept and nothing else changes.
    console.warn("Mintr could not change the app icon", error);
  }
}

export function canPickFilesOnIpad() {
  return Boolean(plugin("FilePicker")?.pickFiles);
}

type PickedFile = { name?: string; mimeType?: string; path?: string; data?: string };

async function pickedToFile(picked: PickedFile): Promise<File> {
  const name = picked.name ?? "file";
  const type = picked.mimeType ?? "";
  if (picked.data) {
    const bytes = Uint8Array.from(atob(picked.data), (char) => char.charCodeAt(0));
    return new File([bytes], name, { type });
  }
  const cap = capacitor();
  if (picked.path && cap?.convertFileSrc) {
    const response = await fetch(cap.convertFileSrc(picked.path));
    if (!response.ok) throw new Error(`Could not read ${name}.`);
    return new File([await response.blob()], name, { type: type || response.headers.get("Content-Type") || "" });
  }
  throw new Error(`Could not read ${name}.`);
}

/**
 * Opens the iPad's file picker (the Files app, iCloud Drive and the rest). Resolves to the
 * chosen files, to [] when the person cancels, or to null when this is not the iPad app.
 */
export async function pickFilesOnIpad({ multiple = false }: { multiple?: boolean } = {}): Promise<File[] | null> {
  const picker = plugin("FilePicker");
  if (!picker?.pickFiles) return null;
  try {
    const result = (await picker.pickFiles({ limit: multiple ? 0 : 1, readData: false })) as { files?: PickedFile[] };
    return await Promise.all((result?.files ?? []).map(pickedToFile));
  } catch (error) {
    if (wasCancelled(error)) return [];
    throw error;
  }
}

/**
 * Mintr's iCloud Drive folder (MintrCloud in apps/ipad), or null outside the iPad and Mac app.
 * Whether iCloud is actually on is asked separately, with status().
 */
export function ipadCloudPlugin(): CloudPlugin | null {
  const cloud = plugin("MintrCloud");
  if (!cloud?.status || !cloud.list || !cloud.read || !cloud.write || !cloud.resolveConflicts) return null;
  return cloud as unknown as CloudPlugin;
}

/** True when the iPad app is running on a Mac. The app says so before the page loads. */
export function mintrAppOnMac(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean((window as unknown as { mintrShell?: { mac?: boolean } }).mintrShell?.mac);
}
