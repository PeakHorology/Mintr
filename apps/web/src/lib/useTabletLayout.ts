"use client";

import { useEffect, useState } from "react";
import { tabletLayoutActive } from "@/lib/tabletLayout";

/**
 * For components that lay themselves out differently on iPad. False on the first render, which
 * matches the prebuilt page, then true straight after if the iPad layout is on.
 */
export function useTabletLayout(): boolean {
  const [tablet, setTablet] = useState(false);
  useEffect(() => setTablet(tabletLayoutActive()), []);
  return tablet;
}

/** True while the iPad layout is on and the iPad is held upright, when the tools sit in the bottom dock. */
export function useTabletPortrait(): boolean {
  const [portrait, setPortrait] = useState(false);
  useEffect(() => {
    if (!tabletLayoutActive() || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(orientation: portrait)");
    const update = () => setPortrait(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return portrait;
}
