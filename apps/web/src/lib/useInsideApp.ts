"use client";

import { useEffect, useState } from "react";
import { insideIpadApp } from "@/lib/tabletLayout";

/**
 * True inside the iPad and Mac app. Starts false and switches after the first draw, so the page
 * matches what was built ahead of time.
 */
export function useInsideApp(): boolean {
  const [inside, setInside] = useState(false);
  useEffect(() => setInside(insideIpadApp()), []);
  return inside;
}
