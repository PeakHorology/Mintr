"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { isHotkeyRecordingActive, loadHotkeyBindings, matchHotkeyAction } from "@/lib/hotkeys";
import { createPortal } from "react-dom";
import { SagePictureArt } from "@/components/workplane/SagePictures";
import { lookupSageGuide, sageShortcut, type SageGuide } from "@/lib/sageGuides";
import { useSageEnabled } from "@/lib/sagePreference";
import { tabletLayoutActive } from "@/lib/tabletLayout";
import { touchText } from "@/lib/touchText";

type SageContextValue = {
  active: boolean;
  toggle: () => void;
};

const SageContext = createContext<SageContextValue>({
  active: false,
  toggle: () => {},
});

export function useSageActive() {
  return useContext(SageContext).active;
}

export function useSageToggle() {
  return useContext(SageContext).toggle;
}

/** Sage stays on between sessions once turned on. Per viewer, and optional: a blocked store just starts off. */
const SAGE_STORAGE_KEY = "mintr:sage";

function readSageOn() {
  try {
    return window.localStorage.getItem(SAGE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeSageOn(on: boolean) {
  try {
    window.localStorage.setItem(SAGE_STORAGE_KEY, on ? "1" : "0");
  } catch {
    // Not remembered this time; Sage still works.
  }
}

function typingInto(target: EventTarget | null) {
  return target instanceof HTMLElement && Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
}

export function SageProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState(false);
  // Switched off in Settings → Sage: no button, no shortcut, no hover cards.
  const enabled = useSageEnabled();
  const shown = enabled && active;

  useEffect(() => {
    // On the iPad Sage has no button: it is always on, and a press and hold asks it about a button.
    if (tabletLayoutActive() || readSageOn()) setActive(true);
  }, []);

  useEffect(() => {
    writeSageOn(active);
  }, [active]);

  // The Sage shortcut (F1 unless changed) works anywhere in the editor except while typing.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!enabled || event.repeat || isHotkeyRecordingActive() || typingInto(event.target)) return;
      if (matchHotkeyAction(event, loadHotkeyBindings(), ["sage"]) !== "sage") return;
      event.preventDefault();
      setActive((on) => !on);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled]);

  return (
    <SageContext.Provider value={{ active: shown, toggle: () => { if (enabled) setActive((on) => !on); } }}>
      {children}
      {shown ? <SageHoverCard /> : null}
    </SageContext.Provider>
  );
}

type HoverTarget = {
  guide: SageGuide;
  title: string;
  shortcut?: string;
  rect: { left: number; top: number; width: number; height: number };
};

function SageHoverCard() {
  const [target, setTarget] = useState<HoverTarget | null>(null);

  useEffect(() => {
    let timer = 0;
    let current: HTMLElement | null = null;

    const show = (button: HTMLElement) => {
      const key = button.getAttribute("data-sage-key") || buttonName(button);
      const guide = lookupSageGuide(key);
      if (!guide) {
        current = null;
        setTarget(null);
        return;
      }
      const rect = button.getBoundingClientRect();
      setTarget({
        guide,
        // A setting row's text includes its current value, so use the setting's own name.
        title: key.startsWith("setting:") ? guide.title : buttonName(button) || guide.title,
        shortcut: sageShortcut(guide, button.getAttribute("data-tool-shortcut")),
        rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      });
    };

    // On the iPad a finger has no hover. A quick tap only runs the button; a press and hold shows
    // Sage's card (rather than the short note), and the card stays after the finger lifts.
    const tablet = tabletLayoutActive();
    const finger = (event: Event) => tablet && event instanceof PointerEvent && event.pointerType !== "mouse";

    const onOver = (event: Event) => {
      const button = eventTargetButton(event);
      if (finger(event)) {
        // Any new touch puts the open card away; only a hold (onMenu) brings one up.
        window.clearTimeout(timer);
        current = null;
        setTarget(null);
        return;
      }
      if (!button || button === current) return;
      window.clearTimeout(timer);
      current = button;
      timer = window.setTimeout(() => {
        if (current === button) show(button);
      }, 180);
    };

    const onOut = (event: PointerEvent) => {
      if (finger(event)) return;
      const button = eventTargetButton(event);
      if (!button || button !== current) return;
      const next = event.relatedTarget;
      if (next instanceof Node && button.contains(next)) return;
      window.clearTimeout(timer);
      current = null;
      setTarget(null);
    };

    const clear = () => {
      window.clearTimeout(timer);
      current = null;
      setTarget(null);
    };

    const onMenu = (event: MouseEvent) => {
      // A press and hold on the iPad (lib/touchContextMenu.ts): show Sage's card for that button,
      // and use the hold up so the button does not run.
      const held = tablet ? eventTargetButton(event) : null;
      if (held && lookupSageGuide(held.getAttribute("data-sage-key") || buttonName(held))) {
        event.preventDefault();
        event.stopPropagation();
        window.clearTimeout(timer);
        current = held;
        show(held);
        return;
      }
      clear();
    };

    const onMove = () => {
      if (current && !current.isConnected) clear();
    };

    document.addEventListener("pointerover", onOver);
    document.addEventListener("pointerout", onOut);
    document.addEventListener("pointermove", onMove);
    // Capture, so on the iPad Sage hears a hold before the button's own short note does.
    document.addEventListener("contextmenu", onMenu, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerout", onOut);
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("contextmenu", onMenu, true);
    };
  }, []);

  if (!target || typeof document === "undefined") return null;
  // Sage only shows once switched on, after the page has drawn, so this can read the layout now.
  const tablet = tabletLayoutActive();
  const steps = target.guide.steps.map((step) => touchText(step)).filter(Boolean);
  const width = 320;
  const left = Math.max(12, Math.min(target.rect.left, window.innerWidth - width - 12));
  const below = target.rect.top + target.rect.height + 8;
  const top = below + 180 > window.innerHeight ? Math.max(12, target.rect.top - 8) : below;
  const placeAbove = top < target.rect.top;

  return createPortal(
    <div
      className={`sage-card${target.guide.picture ? " has-art" : ""}`}
      role="tooltip"
      style={{
        left,
        top: placeAbove ? undefined : top,
        bottom: placeAbove ? window.innerHeight - target.rect.top + 8 : undefined,
        width,
      }}
    >
      {target.guide.picture ? <SagePictureArt key={target.guide.picture} picture={target.guide.picture} /> : null}
      <div className="sage-card-copy">
        <strong>{target.title}</strong>
        {target.shortcut && !tablet ? <span className="sage-card-shortcut">{target.shortcut}</span> : null}
        <p>{touchText(target.guide.what)}</p>
        <ol>
          {steps.map((step) => <li key={step}>{step}</li>)}
        </ol>
      </div>
    </div>,
    document.body,
  );
}

function buttonName(button: HTMLElement) {
  const named = button.getAttribute("data-sage-label") || button.getAttribute("aria-label");
  if (named?.trim()) return named.trim();
  const text = (button.innerText || "").replace(/\s+/g, " ").trim();
  return text.length > 0 && text.length < 40 ? text : "";
}

function eventTargetButton(event: Event) {
  const node = event.target;
  if (!(node instanceof Element)) return null;
  // Buttons, plus anything Sage has a guide for, such as a row in Settings.
  const button = node.closest("button, [data-sage-key]");
  if (!(button instanceof HTMLElement)) return null;
  if (!button.closest(".peakcad-editor")) return null;
  // The Export and Import panels stay in: Save cut file, Save as DXF, Open in and Send to laser have
  // guides, and a button there without one shows nothing. The card never takes clicks.
  if (button.closest(".sage-card, .modal, .value-dialog, .inline-value-dialog")) return null;
  return button;
}
