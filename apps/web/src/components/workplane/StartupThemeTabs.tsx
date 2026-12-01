"use client";

import { useEffect, useRef, useState } from "react";
import {
  loadUiThemePreference,
  setUiThemeWithTransition,
  UI_THEME_CHANGED_EVENT,
  type UiThemePreference,
} from "@/lib/uiTheme";

/** Center of the whole pill, so both wipes start in the same place. */
function originOfPill(pill: HTMLElement) {
  const rect = pill.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

const CHOICES: Array<{ value: UiThemePreference; label: string; title: string }> = [
  { value: "light", label: "Light", title: "Always light" },
  { value: "dark", label: "Dark", title: "Always dark" },
  { value: "auto", label: "Auto", title: "Follow this device's light or dark setting" },
];

export function StartupThemeTabs() {
  const [choice, setChoice] = useState<UiThemePreference>(() => loadUiThemePreference());
  const pillRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sync = () => setChoice(loadUiThemePreference());
    sync();
    window.addEventListener(UI_THEME_CHANGED_EVENT, sync);
    return () => window.removeEventListener(UI_THEME_CHANGED_EVENT, sync);
  }, []);

  const choose = (next: UiThemePreference) => {
    if (next === choice) return;
    setChoice(next);
    const pill = pillRef.current;
    setUiThemeWithTransition(next, pill ? originOfPill(pill) : undefined);
  };

  return (
    <div ref={pillRef} className="startup-theme-tabs" data-mode={choice} role="tablist" aria-label="Appearance">
      <div className="startup-theme-tabs-pill" aria-hidden="true" />
      {CHOICES.map(({ value, label, title }) => (
        <button
          key={value}
          className={choice === value ? "active" : ""}
          type="button"
          role="tab"
          title={title}
          aria-selected={choice === value}
          onClick={() => choose(value)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
