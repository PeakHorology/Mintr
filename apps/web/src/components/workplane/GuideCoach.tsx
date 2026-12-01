"use client";

import { Check } from "lucide-react";
import { useRef, useState } from "react";
import { useCoachClearance } from "@/lib/coachClearance";
import { LaserIcon, Printer3dIcon } from "@/components/icons";
import { GuideAuthorBadge } from "@/components/GuideAuthorBadge";
import type { GuideAuthorColor, GuidePrompt } from "@/lib/mintrGuide";
import { useTouchText } from "@/lib/touchText";

export function GuideCoach({
  prompt,
  author,
  color,
  avatar,
  official = false,
  onSwitchKind,
  onDismiss,
}: {
  prompt: GuidePrompt;
  author: string;
  color?: GuideAuthorColor;
  avatar?: string;
  official?: boolean;
  /** For a step that switches the design between 3D print and Laser cut: its button does it. */
  onSwitchKind?: (kind: "print" | "laser") => void;
  onDismiss: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const touchCopy = useTouchText();
  const cardRef = useRef<HTMLElement>(null);
  useCoachClearance(cardRef);
  const checklist = prompt.checklist ?? [];
  return (
    <aside ref={cardRef} className="intro-coach" aria-live="polite" aria-label="Tutorial">
      <header>
        <strong>{prompt.complete ? "Done" : `Step ${prompt.step} of ${prompt.total}`}</strong>
        <button type="button" aria-label="Close tutorial" onClick={onDismiss}>
          Close
        </button>
      </header>
      {author ? (
        <p className="intro-coach-note">
          <GuideAuthorBadge author={author} color={color} avatar={avatar} official={official} size="sm" />
        </p>
      ) : null}
      {prompt.heading && !prompt.complete ? <p className="intro-coach-heading">{prompt.heading}</p> : null}
      <p className="intro-coach-title">{prompt.title}</p>
      <p>{touchCopy(prompt.body)}</p>
      {prompt.switchTo && !prompt.complete && onSwitchKind ? (
        <button type="button" className="guide-switch-kind" data-lesson-target="designKind" onClick={() => onSwitchKind(prompt.switchTo!)}>
          {prompt.switchTo === "laser" ? <LaserIcon size={16} /> : <Printer3dIcon size={16} />}
          <span>Switch to {prompt.switchTo === "laser" ? "Laser cut" : "3D print"}</span>
        </button>
      ) : null}
      {prompt.tip && !prompt.complete && touchCopy(prompt.tip) ? <p className="guide-tip">Tip: {touchCopy(prompt.tip)}</p> : null}
      {checklist.length > 1 ? (
        <>
          <button type="button" className="intro-coach-toggle" aria-expanded={showAll} onClick={() => setShowAll((open) => !open)}>
            {showAll ? "Hide steps" : "All steps"}
          </button>
          {showAll ? (
            <ol className="intro-coach-checklist">
              {checklist.map((name, index) => {
                const done = prompt.complete || index < prompt.step - 1;
                const current = !prompt.complete && index === prompt.step - 1;
                return (
                  <li key={`${index}-${name}`} className={done ? "is-done" : current ? "is-current" : undefined}>
                    <span aria-hidden="true">{done ? <Check size={12} strokeWidth={3} /> : index + 1}</span>
                    {name}
                  </li>
                );
              })}
            </ol>
          ) : null}
        </>
      ) : null}
    </aside>
  );
}
