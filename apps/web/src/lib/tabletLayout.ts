// The iPad app gets its own layout: bigger touch targets, tools along the edge, panels that
// tuck away. It is the same Mintr underneath; only the look changes, and only when the page
// runs inside the iPad app (or someone turns it on with ?tablet=1 to try it in a browser).
// Windows and the web version never see it unless asked. The same app running on a Mac has a
// mouse and keyboard, so it keeps the desktop layout (?tablet=1 still turns the iPad one on).

export const TABLET_LAYOUT_KEY = "mintr:tabletLayout";

export type TabletLayoutInputs = {
  /** True inside the iPad app shell. */
  native: boolean;
  /** True when that app is running on a Mac. */
  mac?: boolean;
  /** The page's query string, e.g. "?tablet=1". */
  search: string;
  /** What was saved from an earlier ?tablet=1 or ?tablet=0. */
  stored: string | null;
};

/** What to remember after this visit: "1" keeps the layout on, null forgets it, undefined leaves it. */
export function tabletLayoutMemory(search: string): "1" | null | undefined {
  const asked = new URLSearchParams(search).get("tablet");
  if (asked === "1") return "1";
  if (asked === "0") return null;
  return undefined;
}

export function wantsTabletLayout({ native, mac = false, search, stored }: TabletLayoutInputs): boolean {
  if (native && !mac) return true;
  const memory = tabletLayoutMemory(search);
  if (memory !== undefined) return memory === "1";
  return stored === "1";
}

/** True inside the iPad app itself (not a browser trying the layout with ?tablet=1). */
export function insideIpadApp(): boolean {
  if (typeof window === "undefined") return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; platform?: string } }).Capacitor;
  if (!cap) return false;
  return typeof cap.isNativePlatform === "function" ? cap.isNativePlatform() : Boolean(cap.platform && cap.platform !== "web");
}

/** True once the boot script has switched the iPad layout on. */
export function tabletLayoutActive(): boolean {
  return typeof document !== "undefined" && document.documentElement.dataset.device === "tablet";
}

// Runs before the page draws, so the iPad never flashes the desktop layout first. Capacitor's
// bridge is in place by then: it injects window.Capacitor and its "bridge" message handler at
// document start, and the app sets window.mintrShell.mac then too when it runs on a Mac.
// Keep this in step with wantsTabletLayout above.
// Inside the app it also lets the page reach under the status bar and home bar
// (viewport-fit=cover), so tablet.css can paint those strips in Mintr's colours. Browsers
// trying ?tablet=1 keep their normal viewport.
export const tabletLayoutBootScript = `(function(){try{var k=${JSON.stringify(TABLET_LAYOUT_KEY)};var q=new URLSearchParams(location.search).get("tablet");if(q==="1")localStorage.setItem(k,"1");if(q==="0")localStorage.removeItem(k);var c=window.Capacitor;var w=window.webkit&&window.webkit.messageHandlers;var s=window.mintrShell;var mac=!!(s&&s.mac);var n=!!(c&&(typeof c.isNativePlatform==="function"?c.isNativePlatform():c.platform&&c.platform!=="web"))||!!(w&&w.bridge);if((n&&!mac)||localStorage.getItem(k)==="1")document.documentElement.dataset.device="tablet";if(n){var m=document.querySelector('meta[name="viewport"]');if(m&&m.content.indexOf("viewport-fit")<0)m.content+=", viewport-fit=cover";}}catch(e){}})();`;
