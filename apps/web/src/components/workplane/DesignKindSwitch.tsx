"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { LaserIcon, Printer3dIcon } from "@/components/icons";
import { DESIGN_KIND_LABEL, DESIGN_KIND_WORDS, designKindControl, designSwitchPlan, loadSwitchAsk, saveSwitchAsk, switchDesignKind, tutorialKindNote, type DesignSwitchPlan } from "@/lib/designKindSwitch";
import { machineHasLaser, type DesignKind } from "@/lib/laserMachine";
import type { WorkplaneShape, WorkplaneWorkspaceSettings } from "@/types/sketchforge";
import { useMachineChoice } from "./MachineSettings";

const KINDS: readonly DesignKind[] = ["print", "laser"];

/**
 * 3D print or Laser cut, at the top of a design. Clicking the other one says what
 * will happen to the parts, then switches. Shown to people who have a laser.
 */
export function DesignKindSwitch({
  workspace,
  shapes,
  onChange,
  tutorial = false,
}: {
  workspace: WorkplaneWorkspaceSettings;
  shapes: readonly WorkplaneShape[];
  onChange: (workspace: WorkplaneWorkspaceSettings) => void;
  /** A tutorial keeps its kind, so it shows a label in place of the switch. */
  tutorial?: boolean;
}) {
  const machines = useMachineChoice();
  const [plan, setPlan] = useState<DesignSwitchPlan | null>(null);
  const [dontShow, setDontShow] = useState(false);
  const kind = workspace.designKind;

  useEffect(() => {
    if (!plan) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setPlan(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [plan]);

  const control = designKindControl(kind, { hasLaser: machineHasLaser(machines), tutorial });
  if (control === "hidden") return null;
  if (control === "label") {
    return (
      <div className="design-kind-switch design-kind-label" title={tutorialKindNote(kind)} data-sage-key="design-kind">
        <span className={`design-kind-${kind} active`}>
          {kind === "laser" ? <LaserIcon size={15} /> : <Printer3dIcon size={15} />}
          <span>{DESIGN_KIND_LABEL[kind]}</span>
        </span>
      </div>
    );
  }

  const choose = (to: DesignKind) => {
    if (to === kind) return;
    const next = designSwitchPlan(shapes, workspace, to, { canSendToLaser: true });
    if (next.ask && loadSwitchAsk()) {
      setDontShow(false);
      setPlan(next);
    } else onChange(switchDesignKind(workspace, to));
  };

  return (
    <>
      <div className="design-kind-switch" role="radiogroup" aria-label="What this design is made on">
        {KINDS.map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            data-sage-key="design-kind"
            aria-checked={kind === option}
            className={`design-kind-${option}${kind === option ? " active" : ""}`}
            title={kind === option ? `This design is a ${DESIGN_KIND_WORDS[option]} design` : `Switch this design to ${DESIGN_KIND_WORDS[option]}`}
            onClick={() => choose(option)}
          >
            {option === "laser" ? <LaserIcon size={15} /> : <Printer3dIcon size={15} />}
            <span>{DESIGN_KIND_LABEL[option]}</span>
          </button>
        ))}
      </div>
      {/* On the page itself, so the dialog sits above the whole editor and not just the 3D view. */}
      {plan ? createPortal(
        <section
          className="dashboard-confirm-overlay editor-unsaved-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="design-kind-title"
          onPointerDown={() => setPlan(null)}
        >
          <div className="dashboard-confirm-dialog design-kind-dialog" onPointerDown={(event) => event.stopPropagation()}>
            <header>
              <strong id="design-kind-title">{plan.title}</strong>
              <button type="button" aria-label={plan.cancel} onClick={() => setPlan(null)}>
                <X size={18} />
              </button>
            </header>
            <ul className="design-kind-points">
              {plan.points.map((point) => <li key={point}>{point}</li>)}
            </ul>
            {plan.note ? <p className="design-kind-note">{plan.note}</p> : null}
            <label className="design-kind-dont-show">
              <input type="checkbox" checked={dontShow} onChange={(event) => setDontShow(event.currentTarget.checked)} />
              <span>Don&apos;t show this again</span>
            </label>
            <div className="dashboard-confirm-actions">
              <button type="button" className="dashboard-confirm-cancel" onClick={() => setPlan(null)}>{plan.cancel}</button>
              <button
                type="button"
                className="dashboard-confirm-save"
                autoFocus
                onClick={() => {
                  // Only kept when the switch goes ahead; Settings → Machines brings the message back.
                  if (dontShow) saveSwitchAsk(false);
                  onChange(switchDesignKind(workspace, plan.to));
                  setPlan(null);
                }}
              >
                {plan.confirm}
              </button>
            </div>
          </div>
        </section>,
        document.body,
      ) : null}
    </>
  );
}
