"use client";

import { useEffect } from "react";
import { installMacShell } from "@/lib/macShell";

// As early as possible, so the Mac's scroll wheel and Edit menu work from the first screen.
// Does nothing unless this is the Mintr app running on a Mac (see lib/macShell.ts).
installMacShell();

export function MacShell() {
  useEffect(() => installMacShell(), []);
  return null;
}
