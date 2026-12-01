"use client";

import { Bot, Check, FolderDown, GraduationCap, Grid3X3, Hand, Info, Keyboard, LifeBuoy, Palette, Pencil, Ruler, ScrollText, SlidersHorizontal, Type, X } from "lucide-react";
import { FontSettings } from "./FontSettings";
import { MachineSettings, useMachineChoice } from "./MachineSettings";
import { WorkspaceSelect, WorkspaceToggle } from "./SettingsControls";
import { LaserIcon, Printer3dIcon, ToolbarSageIcon } from "@/components/icons";
import { SageHomePanel, SageSettingsSearch } from "@/components/SageHomePanel";
import { GuideAuthorBadge } from "@/components/GuideAuthorBadge";
import { useSageEnabled, writeSageEnabled } from "@/lib/sagePreference";
import { SETTING_TIPS, settingSageKey, type SettingsSectionId } from "@/lib/settingGuides";
import { useCallback, useEffect, useRef, useState } from "react";
import { PeakTipButton, PeakTipLabel } from "@/components/workplane/ToolNameTooltip";
import {
  cloneHotkeyBindings,
  eventToChord,
  findHotkeyConflict,
  formatHotkeyBinding,
  HOTKEY_ACTIONS,
  HOTKEY_CATEGORIES,
  loadHotkeyBindings,
  resetHotkeyBindings,
  saveHotkeyBindings,
  setHotkeyBinding,
  setHotkeyRecordingActive,
  type HotkeyActionId,
  type HotkeyBindings,
} from "@/lib/hotkeys";
import { normalizeScaleForUnits, scaleOptionsForUnits, WORKSPACE_UNIT_OPTIONS } from "@/lib/measurementUnits";
import { DISPLAY_QUALITY_OPTIONS } from "@/lib/displayTessellation";
import { HelpFeedbackForm } from "@/components/workplane/HelpFeedbackForm";
import { ModelBridgeSettings } from "@/components/workplane/ModelBridgeSettings";
import { noteIsFeatured, RELEASE_NOTES, releaseNotesFor } from "@/lib/releaseNotes";
import { DOWNLOAD_FOLDER_STORAGE_KEY } from "@/lib/downloadFile";
import { hasDesktopProjectFiles, transitionDesktopPeakcadFiles, type ProjectFileTransition } from "@/lib/peakcadFile";
import { SlicerSettingsFields } from "@/components/workplane/SlicerSettingsFields";
import { loadUiThemePreference, setUiTheme, type UiThemePreference } from "@/lib/uiTheme";
import { insideIpadApp } from "@/lib/tabletLayout";
import { mintrOnMac } from "@/lib/macShell";
import { useTabletLayout } from "@/lib/useTabletLayout";
import { TABLET_CONTROLS } from "@/lib/tabletControls";
import { loadIpadAppIcon, setIpadAppIcon, type IpadAppIcon } from "@/lib/ipadFiles";
import { completedTutorialIds, isShippedTutorialId, isTutorialCompleted, setTutorialsHidden, TUTORIALS, tutorialsAreHidden } from "@/lib/introProject";
import { GuideKindTag } from "@/components/GuideKindTag";
import { guideCardKinds, readGuideCatalog, type GuideCatalogEntry } from "@/lib/mintrGuide";
import { DEFAULT_WORKPLANE_WORKSPACE, savePeakcadPro } from "@/lib/workplaneSettings";
import { brandForPreset, brandsForKind, defaultPrinterForKind, kindForPreset, printersForBrand, type PrinterKind } from "@/lib/printerBed";
import { MAX_NOZZLE_MM, MIN_NOZZLE_MM, normalizeNozzleMm } from "@/lib/thinWalls";
import type { DisplayQuality, GridSize, WorkplaneWorkspaceSettings } from "@/types/sketchforge";

type WorkspaceSettings = WorkplaneWorkspaceSettings;
type WorkspaceSettingsSection = SettingsSectionId;
type WorkspaceSettingsContext = "project" | "app";
type LegalDocumentId = "privacy" | "license" | "notices" | "offer";

const PEAKCAD_VERSION = process.env.NEXT_PUBLIC_PEAKCAD_VERSION ?? "";

// Staged into public/legal by scripts/stage-legal-notices.mjs; relative so it resolves under the desktop shell's static server too.
const LEGAL_DOCUMENTS: { id: LegalDocumentId; label: string; path: string }[] = [
  { id: "privacy", label: "Privacy", path: "legal/PRIVACY.txt" },
  { id: "license", label: "View GPL-3.0 license", path: "legal/LICENSE.txt" },
  { id: "notices", label: "Third-party notices", path: "legal/THIRD-PARTY-NOTICES.txt" },
  { id: "offer", label: "Source code offer", path: "legal/SOURCE-OFFER.txt" },
];

function loadDownloadFolder() {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(DOWNLOAD_FOLDER_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function saveDownloadFolder(value: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DOWNLOAD_FOLDER_STORAGE_KEY, value);
  } catch {
    // Path still applies for this session via caller state when provided.
  }
}

const GRID_SIZES: GridSize[] = ["Off", "0.1 mm", "0.25 mm", "0.5 mm", "1.0 mm", "2.0 mm", "5.0 mm"];
const MIN_WORKSPACE_SIZE = 60;
const MAX_WORKSPACE_SIZE = 2000;
const MIN_GRID_BLOCK_SIZE = 1;
const MAX_GRID_BLOCK_SIZE = 200;
const WORKSPACE_SIZE_PRESETS = [
  { label: "200 x 200 mm", width: 200, depth: 200 },
  { label: "300 x 300 mm", width: 300, depth: 300 },
  { label: "500 x 500 mm", width: 500, depth: 500 },
  { label: "1000 x 1000 mm", width: 1000, depth: 1000 },
  { label: "2000 x 2000 mm", width: 2000, depth: 2000 },
  { label: "Custom", width: 200, depth: 200 },
];
const GRID_BLOCK_PRESETS = ["1 mm", "2.5 mm", "5 mm", "10 mm", "20 mm", "50 mm", "100 mm", "Custom"] as const;
const PRINTER_PROCESS_OPTIONS = ["Filament", "Resin"] as const;

function printerKindFromLabel(label: string): PrinterKind {
  return label === "Resin" ? "resin" : "filament";
}

function printerKindLabel(kind: PrinterKind) {
  return kind === "resin" ? "Resin" : "Filament";
}


function transitionResultNotice(result: ProjectFileTransition) {
  const changed = result.renamed.length;
  const already = result.already.length;
  const failed = result.failed[0]?.message;
  if (changed === 0 && already === 0 && !failed) return "No project files to move. New designs will be saved in Documents\\Mintr.";
  const parts: string[] = [];
  if (changed > 0) parts.push(`Moved ${changed} ${changed === 1 ? "file" : "files"} into Documents\\Mintr.`);
  if (already > 0) {
    parts.push(`${already} ${already === 1 ? "was" : "were"} left in place because a .mintr file was already there.`);
  }
  if (failed) parts.push(failed);
  return parts.join(" ");
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function gridBlockSizeForPreset(preset: string, fallback: number) {
  if (preset === "Custom") {
    return clamp(fallback, MIN_GRID_BLOCK_SIZE, MAX_GRID_BLOCK_SIZE);
  }
  return clamp(Number.parseFloat(preset) || DEFAULT_WORKPLANE_WORKSPACE.gridBlockSize, MIN_GRID_BLOCK_SIZE, MAX_GRID_BLOCK_SIZE);
}

export function WorkspaceSettingsModal({
  workspace,
  snap,
  onWorkspaceChange,
  onSnapChange,
  onMakeDefault,
  onClose,
  context = "project",
  downloadFolder,
  onDownloadFolderChange,
  sketchGuides,
  tutorialsHidden,
  onTutorialsHiddenChange,
  onOpenTutorial,
  initialSection,
  onAddFitTest,
}: {
  workspace: WorkspaceSettings;
  snap: GridSize;
  onWorkspaceChange: (next: WorkspaceSettings) => void;
  onSnapChange: (next: GridSize) => void;
  onMakeDefault: () => void;
  onClose: () => void;
  context?: WorkspaceSettingsContext;
  downloadFolder?: string;
  onDownloadFolderChange?: (value: string) => void;
  sketchGuides?: {
    showGuides: boolean;
    drawAsGuides: boolean;
    onChange: (patch: { showConstruction?: boolean; constructionMode?: boolean }) => void;
  };
  tutorialsHidden?: boolean;
  onTutorialsHiddenChange?: (hidden: boolean) => void;
  onOpenTutorial?: (tutorialId: string) => void;
  /** The tab to open on, such as Machines from a laser design's label. */
  initialSection?: WorkspaceSettingsSection;
  /** In a laser design: adds a fit test to the design and closes settings. */
  onAddFitTest?: () => void;
}) {
  const [leaving, setLeaving] = useState(false);
  const leaveTimerRef = useRef<number | null>(null);
  const requestClose = useCallback(() => {
    if (leaving) return;
    const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      onClose();
      return;
    }
    setLeaving(true);
    leaveTimerRef.current = window.setTimeout(() => onClose(), 140);
  }, [context, leaving, onClose]);
  useEffect(() => () => {
    if (leaveTimerRef.current !== null) window.clearTimeout(leaveTimerRef.current);
  }, []);
  const [defaultSaved, setDefaultSaved] = useState(false);
  const [activeSection, setActiveSection] = useState<WorkspaceSettingsSection>(initialSection ?? (sketchGuides ? "sketch" : "general"));
  const sageEnabled = useSageEnabled();
  const machines = useMachineChoice();
  // Printer settings show under Machines for 3D printer or Both, or in a 3D print design.
  const showPrinting = machines !== "laser" || (context === "project" && workspace.designKind === "print");
  const cardRef = useRef<HTMLDivElement | null>(null);
  // A tool picked from Sage's search opens in the Sage tab; the nonce reopens it even if picked twice.
  const [sageFocus, setSageFocus] = useState<{ id: string; nonce: number } | null>(null);
  // A setting picked from Sage's search: its row lights up once its tab is showing.
  const [sageFound, setSageFound] = useState<string | null>(null);

  const showSageSetting = useCallback((section: WorkspaceSettingsSection, settingId: string) => {
    setActiveSection(section);
    setSageFound(settingId);
  }, []);

  useEffect(() => {
    if (!sageFound) return;
    const frame = window.requestAnimationFrame(() => {
      const row = cardRef.current?.querySelector(`[data-sage-key="${sageFound}"]`);
      if (row instanceof HTMLElement) {
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        row.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
        row.classList.remove("is-sage-found");
        void row.offsetWidth;
        row.classList.add("is-sage-found");
      }
      setSageFound(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeSection, sageFound]);
  const [storedTutorialsHidden, setStoredTutorialsHidden] = useState(() => tutorialsAreHidden());
  const [finishedTutorialIds, setFinishedTutorialIds] = useState<readonly string[]>(() => completedTutorialIds());
  const [guideCards, setGuideCards] = useState<GuideCatalogEntry[]>([]);
  const hideTutorials = tutorialsHidden ?? storedTutorialsHidden;
  useEffect(() => {
    if (tutorialsHidden !== undefined) setStoredTutorialsHidden(tutorialsHidden);
  }, [tutorialsHidden]);
  useEffect(() => {
    if (activeSection === "tutorials") {
      setFinishedTutorialIds(completedTutorialIds());
      setGuideCards(readGuideCatalog().filter((guide) => !isShippedTutorialId(guide.id)));
    }
  }, [activeSection]);
  const changeTutorialsHidden = (hidden: boolean) => {
    setTutorialsHidden(hidden);
    setStoredTutorialsHidden(hidden);
    onTutorialsHiddenChange?.(hidden);
  };
  const [uiTheme, setUiThemeState] = useState<UiThemePreference>(() => loadUiThemePreference());
  // Inside the iPad app: no download folder or AI pairing, and a choice of app icon.
  const [ipadApp, setIpadApp] = useState(false);
  const [onMac, setOnMac] = useState(false);
  const notes = releaseNotesFor(ipadApp);
  const [appIcon, setAppIconState] = useState<IpadAppIcon>("auto");
  useEffect(() => {
    if (!insideIpadApp()) return;
    setIpadApp(true);
    // A Mac keeps one icon in the Dock, so there is no icon to choose there.
    setOnMac(mintrOnMac());
    setAppIconState(loadIpadAppIcon());
  }, []);
  // The iPad layout (the app, or a browser trying it): Controls takes the place of Keyboard
  // shortcuts and explains touch and the Apple Pencil. The shortcut list stays one tap away for
  // anyone with a keyboard connected.
  const tablet = useTabletLayout();
  const [showKeyboardKeys, setShowKeyboardKeys] = useState(false);
  const [localDownloadFolder, setLocalDownloadFolder] = useState(() => downloadFolder ?? loadDownloadFolder());
  const [hotkeyQuery, setHotkeyQuery] = useState("");
  const [hotkeys, setHotkeys] = useState<HotkeyBindings>(() => loadHotkeyBindings());
  const [recordingAction, setRecordingAction] = useState<HotkeyActionId | null>(null);
  const [hotkeyNotice, setHotkeyNotice] = useState<string | null>(null);
  const [legalDocument, setLegalDocument] = useState<LegalDocumentId | null>(null);
  const [legalText, setLegalText] = useState<string | null>(null);
  const [canTransitionFiles, setCanTransitionFiles] = useState(false);
  const [transitionConfirm, setTransitionConfirm] = useState(false);
  const [transitionBusy, setTransitionBusy] = useState(false);
  const [transitionNotice, setTransitionNotice] = useState<string | null>(null);
  const [dimensionDrafts, setDimensionDrafts] = useState(() => ({
    width: workspace.width.toFixed(workspace.accuracy),
    depth: workspace.depth.toFixed(workspace.accuracy),
  }));
  const [printerDrafts, setPrinterDrafts] = useState(() => ({
    printerWidth: String(workspace.printerWidth),
    printerDepth: String(workspace.printerDepth),
    printerHeight: String(workspace.printerHeight),
    overhangAngle: String(workspace.overhangAngle),
    nozzleMm: String(workspace.nozzleMm),
  }));
  const printerKind: PrinterKind = workspace.printerPreset === "custom"
    ? workspace.printerKind
    : kindForPreset(workspace.printerPreset);
  const printerBrand = brandForPreset(workspace.printerPreset);
  const printerModels = printersForBrand(printerBrand, printerKind);
  const downloadFolderValue = downloadFolder ?? localDownloadFolder;
  const scaleOptions = scaleOptionsForUnits(workspace.units);
  const scaleValue = normalizeScaleForUnits(workspace.units, workspace.scale);

  useEffect(() => {
    if (typeof downloadFolder === "string") {
      setLocalDownloadFolder(downloadFolder);
    }
  }, [downloadFolder]);
  useEffect(() => {
    setCanTransitionFiles(hasDesktopProjectFiles());
  }, []);
  const hotkeyQueryNormalized = hotkeyQuery.trim().toLowerCase();
  const filteredHotkeyActions = !hotkeyQueryNormalized
    ? HOTKEY_ACTIONS
    : HOTKEY_ACTIONS.filter((entry) => (
      entry.label.toLowerCase().includes(hotkeyQueryNormalized)
      || entry.category.toLowerCase().includes(hotkeyQueryNormalized)
      || entry.description.toLowerCase().includes(hotkeyQueryNormalized)
      || formatHotkeyBinding(hotkeys[entry.id]).toLowerCase().includes(hotkeyQueryNormalized)
    ));
  useEffect(() => {
    setDimensionDrafts({
      width: workspace.width.toFixed(workspace.accuracy),
      depth: workspace.depth.toFixed(workspace.accuracy),
    });
    setPrinterDrafts({
      printerWidth: String(workspace.printerWidth),
      printerDepth: String(workspace.printerDepth),
      printerHeight: String(workspace.printerHeight),
      overhangAngle: String(workspace.overhangAngle),
      nozzleMm: String(workspace.nozzleMm),
    });
  }, [workspace.accuracy, workspace.depth, workspace.nozzleMm, workspace.overhangAngle, workspace.printerDepth, workspace.printerHeight, workspace.printerWidth, workspace.width]);
  useEffect(() => {
    setHotkeyRecordingActive(Boolean(recordingAction));
    return () => setHotkeyRecordingActive(false);
  }, [recordingAction]);
  useEffect(() => {
    if (recordingAction) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      requestClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [recordingAction, requestClose]);
  useEffect(() => {
    if (!recordingAction) return;
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const key = event.key;
      if (key === "Escape") {
        setRecordingAction(null);
        setHotkeyNotice("Recording cancelled");
        return;
      }
      if (key === "Control" || key === "Shift" || key === "Alt" || key === "Meta") {
        return;
      }
      const nextChord = eventToChord(event);
      const conflict = findHotkeyConflict(hotkeys, recordingAction, nextChord);
      const conflictLabel = conflict
        ? HOTKEY_ACTIONS.find((entry) => entry.id === conflict)?.label ?? conflict
        : null;
      const next = setHotkeyBinding(hotkeys, recordingAction, [nextChord], { clearConflicts: true });
      const saved = saveHotkeyBindings(next);
      setHotkeys(saved);
      setRecordingAction(null);
      setHotkeyNotice(
        conflictLabel
          ? `Mapped · removed from ${conflictLabel}`
          : "Hotkey saved",
      );
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [hotkeys, recordingAction]);
  useEffect(() => {
    if (!hotkeyNotice) return;
    const timer = window.setTimeout(() => setHotkeyNotice(null), 2200);
    return () => window.clearTimeout(timer);
  }, [hotkeyNotice]);
  useEffect(() => {
    const source = LEGAL_DOCUMENTS.find((entry) => entry.id === legalDocument);
    setLegalText(null);
    if (!source) return;
    let cancelled = false;
    fetch(source.path)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.text();
      })
      .then(
        (text) => {
          if (!cancelled) setLegalText(text);
        },
        () => {
          if (!cancelled) {
            setLegalText("This file could not be loaded. The same license files ship in the Mintr install folder (LICENSE.txt, THIRD-PARTY-NOTICES.txt, SOURCE-OFFER.txt) and at https://www.gnu.org/licenses/gpl-3.0.txt.");
          }
        },
      );
    return () => {
      cancelled = true;
    };
  }, [legalDocument]);
  const patchWorkspace = (patch: Partial<WorkspaceSettings>) => {
    setDefaultSaved(false);
    const next = { ...workspace, ...patch };
    onWorkspaceChange({ ...next, scale: normalizeScaleForUnits(next.units, next.scale) });
  };
  const setDimension = (key: "width" | "depth", value: string) => {
    const parsed = Number.parseFloat(value);
    const next = clamp(Number.isFinite(parsed) ? parsed : workspace[key], MIN_WORKSPACE_SIZE, MAX_WORKSPACE_SIZE);
    setDimensionDrafts((current) => ({ ...current, [key]: next.toFixed(workspace.accuracy) }));
    patchWorkspace({ [key]: next, sizePreset: "Custom" } as Partial<WorkspaceSettings>);
  };
  const setWorkspaceSizePreset = (sizePreset: string) => {
    const preset = WORKSPACE_SIZE_PRESETS.find((entry) => entry.label === sizePreset);
    if (!preset || sizePreset === "Custom") {
      patchWorkspace({ sizePreset: "Custom" });
      return;
    }
    patchWorkspace({ sizePreset, width: preset.width, depth: preset.depth });
  };
  const applyPrinterPreset = (preset: { id: string; kind: PrinterKind; width: number; depth: number; height: number }) => {
    setPrinterDrafts((current) => ({
      ...current,
      printerWidth: String(preset.width),
      printerDepth: String(preset.depth),
      printerHeight: String(preset.height),
    }));
    patchWorkspace({
      printerPreset: preset.id,
      printerKind: preset.id === "custom" ? printerKind : preset.kind,
      printerWidth: preset.width,
      printerDepth: preset.depth,
      printerHeight: preset.height,
    });
  };
  const setPrinterKind = (nextKind: PrinterKind) => {
    if (printerKind === nextKind) return;
    if (workspace.printerPreset === "custom") {
      patchWorkspace({ printerKind: nextKind });
      return;
    }
    applyPrinterPreset(defaultPrinterForKind(nextKind, printerBrand));
  };
  const setPrinterBrand = (brand: string) => {
    if (printerBrand === brand) return;
    const preset = printersForBrand(brand, printerKind)[0];
    if (!preset || preset.id === "custom") {
      patchWorkspace({ printerPreset: "custom", printerKind });
      return;
    }
    applyPrinterPreset(preset);
  };
  const setPrinterPreset = (label: string) => {
    const preset = printerModels.find((entry) => entry.label === label);
    if (!preset || preset.id === "custom") {
      patchWorkspace({ printerPreset: "custom", printerKind });
      return;
    }
    applyPrinterPreset(preset);
  };
  const setNozzleMm = (value: string, commit = false) => {
    const parsed = Number.parseFloat(value);
    if (!Number.isFinite(parsed) && !commit) return;
    const next = normalizeNozzleMm(Number.isFinite(parsed) ? parsed : workspace.nozzleMm);
    setPrinterDrafts((current) => ({ ...current, nozzleMm: String(next) }));
    if (next !== workspace.nozzleMm) patchWorkspace({ nozzleMm: next });
  };
  const setPrinterSize = (key: "printerWidth" | "printerDepth" | "printerHeight", value: string) => {
    const parsed = Number.parseFloat(value);
    const fallback = workspace[key];
    const next = clamp(Number.isFinite(parsed) ? parsed : fallback, key === "printerHeight" ? 20 : 40, 2000);
    patchWorkspace({ printerPreset: "custom", printerKind, [key]: next });
  };
  const setGridBlockPreset = (gridBlockPreset: string) => {
    patchWorkspace({ gridBlockPreset, gridBlockSize: gridBlockSizeForPreset(gridBlockPreset, workspace.gridBlockSize) });
  };
  const setGridBlockSize = (value: string) => {
    const next = clamp(Number.parseFloat(value) || DEFAULT_WORKPLANE_WORKSPACE.gridBlockSize, MIN_GRID_BLOCK_SIZE, MAX_GRID_BLOCK_SIZE);
    patchWorkspace({ gridBlockPreset: "Custom", gridBlockSize: next });
  };

  return (
    // The same side sheet everywhere; on the home page it opens below the dashboard bar.
    <div className={`workspace-modal workspace-modal-sheet${context === "app" ? " workspace-modal-app" : ""}${leaving ? " is-leaving" : ""}`} role="dialog" aria-modal="true" aria-label="Settings">
      <div ref={cardRef} className="workspace-modal-card" onPointerDown={(event) => event.stopPropagation()}>
        <header className="workspace-modal-header">
          <strong>Settings</strong>
          <button aria-label="Close settings" onClick={requestClose}>
            <X size={18} />
          </button>
        </header>
        {sageEnabled ? (
          <div className="workspace-sage-bar">
            <SageSettingsSearch
              onPickSetting={showSageSetting}
              onPickTool={(id) => {
                setActiveSection("tools");
                setSageFocus((current) => ({ id, nonce: (current?.nonce ?? 0) + 1 }));
              }}
            />
          </div>
        ) : null}

        <div className="workspace-modal-layout">
          <nav className="workspace-settings-nav" aria-label="Settings sections">
            <button className={activeSection === "general" ? "active" : ""} aria-current={activeSection === "general" ? "page" : undefined} onClick={() => setActiveSection("general")}>
              <SlidersHorizontal size={18} />
              <span>General</span>
            </button>
            <button className={activeSection === "appearance" ? "active" : ""} aria-current={activeSection === "appearance" ? "page" : undefined} onClick={() => setActiveSection("appearance")}>
              <Palette size={18} />
              <span>Appearance</span>
            </button>
            <button className={activeSection === "measurement" ? "active" : ""} aria-current={activeSection === "measurement" ? "page" : undefined} onClick={() => setActiveSection("measurement")}>
              <Ruler size={18} />
              <span>Measurement</span>
            </button>
            <button className={activeSection === "workplane" ? "active" : ""} aria-current={activeSection === "workplane" ? "page" : undefined} onClick={() => setActiveSection("workplane")}>
              <Grid3X3 size={18} />
              <span>Workplane</span>
            </button>
            {sketchGuides ? (
              <button className={activeSection === "sketch" ? "active" : ""} aria-current={activeSection === "sketch" ? "page" : undefined} onClick={() => setActiveSection("sketch")}>
                <Pencil size={18} />
                <span>Sketch</span>
              </button>
            ) : null}
            <button className={activeSection === "machines" ? "active" : ""} aria-current={activeSection === "machines" ? "page" : undefined} onClick={() => setActiveSection("machines")}>
              {machines === "laser" ? <LaserIcon size={18} /> : <Printer3dIcon size={18} />}
              <span>Machines</span>
            </button>
            {/* The iPad app saves through the share sheet, so it has no download folder. */}
            {ipadApp ? null : (
              <button className={activeSection === "files" ? "active" : ""} aria-current={activeSection === "files" ? "page" : undefined} onClick={() => setActiveSection("files")}>
                <FolderDown size={18} />
                <span>Files</span>
              </button>
            )}
            <button className={activeSection === "fonts" ? "active" : ""} aria-current={activeSection === "fonts" ? "page" : undefined} onClick={() => setActiveSection("fonts")}>
              <Type size={18} />
              <span>Fonts</span>
            </button>
            <button className={activeSection === "hotkeys" ? "active" : ""} aria-current={activeSection === "hotkeys" ? "page" : undefined} onClick={() => setActiveSection("hotkeys")}>
              {tablet ? <Hand size={18} /> : <Keyboard size={18} />}
              <span>{tablet ? "Controls" : "Keyboard shortcuts"}</span>
            </button>
            <button className={activeSection === "tools" ? "active" : ""} aria-current={activeSection === "tools" ? "page" : undefined} onClick={() => setActiveSection("tools")}>
              <ToolbarSageIcon width={18} height={18} />
              <span>Sage</span>
            </button>
            <button className={activeSection === "tutorials" ? "active" : ""} aria-current={activeSection === "tutorials" ? "page" : undefined} onClick={() => setActiveSection("tutorials")}>
              <GraduationCap size={18} />
              <span>Tutorials</span>
            </button>
            {/* AI models pair with a program on a computer, which the iPad app can't reach. */}
            {ipadApp ? null : (
              <button className={activeSection === "models" ? "active" : ""} aria-current={activeSection === "models" ? "page" : undefined} onClick={() => setActiveSection("models")}>
                <Bot size={18} />
                <span>AI models</span>
              </button>
            )}
            <button className={activeSection === "updates" ? "active" : ""} aria-current={activeSection === "updates" ? "page" : undefined} onClick={() => setActiveSection("updates")}>
              <ScrollText size={18} />
              <span>Updates</span>
            </button>
            <button className={activeSection === "help" ? "active" : ""} aria-current={activeSection === "help" ? "page" : undefined} onClick={() => setActiveSection("help")}>
              <LifeBuoy size={18} />
              <span>Help/Feedback</span>
            </button>
            <button className={activeSection === "about" ? "active" : ""} aria-current={activeSection === "about" ? "page" : undefined} onClick={() => setActiveSection("about")}>
              <Info size={18} />
              <span>About</span>
            </button>
          </nav>

          <div className="workspace-modal-content">
            <div className="workspace-modal-body">
              {activeSection === "general" ? (
                <>
                  <div className="workspace-section-heading">
                    <strong>General</strong>
                    <span>How Mintr behaves while you work.</span>
                  </div>
                  {/* Mintr Pro is still being built: a little building site around its switch. */}
                  <div className="mintr-pro-site">
                    <ConstructionTruckIcon className="mintr-pro-truck" />
                    <WorkspaceToggle
                      label="Mintr Pro"
                      tip={SETTING_TIPS.peakcadPro}
                      checked={workspace.peakcadPro}
                      onChange={(peakcadPro) => {
                        savePeakcadPro(peakcadPro);
                        patchWorkspace({ peakcadPro });
                      }}
                    />
                    {/* The App Store turns away apps that show unfinished parts, so the app leaves the note out. */}
                    {ipadApp ? null : (
                      <p className="mintr-pro-note">
                        <ConstructionConeIcon />
                        <span>Under construction, a free addition to Mintr coming soon</span>
                        <ConstructionDiggerIcon className="mintr-pro-digger" />
                      </p>
                    )}
                  </div>
                  <WorkspaceToggle
                    label="Hide tips and reminders"
                    tip={SETTING_TIPS.failureNoticesOnly}
                    checked={workspace.failureNoticesOnly}
                    onChange={(failureNoticesOnly) => patchWorkspace({ failureNoticesOnly })}
                  />
                  <WorkspaceToggle
                    label="Move the camera while placing a shape"
                    tip={SETTING_TIPS.cruiseShapes}
                    checked={workspace.cruiseShapes}
                    onChange={(cruiseShapes) => patchWorkspace({ cruiseShapes })}
                  />
                  <PeakTipLabel data-sage-key="setting:zoomspeed" label={SETTING_TIPS.zoomSpeed} helpTitle="Zoom speed" description={SETTING_TIPS.zoomSpeed} className="workspace-range">
                    <span>Zoom speed</span>
                    <input
                      type="range"
                      min={1}
                      max={10}
                      value={workspace.zoomSpeed}
                      onChange={(event) => patchWorkspace({ zoomSpeed: Number(event.currentTarget.value) })}
                    />
                    <small>
                      <span>Slow</span>
                      <span>Fast</span>
                    </small>
                  </PeakTipLabel>
                  <p className="workspace-about-credit">Mintr is made by Peak Horology.</p>
                </>
              ) : null}

              {activeSection === "appearance" ? (
                <>
                  <div className="workspace-section-heading">
                    <strong>Appearance</strong>
                    <span>The theme, and how the 3D view is drawn.</span>
                  </div>
                  <WorkspaceSelect
                    label="Theme"
                    tip={SETTING_TIPS.uiTheme}
                    value={uiTheme === "dark" ? "Dark" : uiTheme === "light" ? "Light" : "Automatic"}
                    options={["Light", "Dark", "Automatic"]}
                    onChange={(label) => {
                      const next: UiThemePreference = label === "Dark" ? "dark" : label === "Light" ? "light" : "auto";
                      setUiThemeState(next);
                      setUiTheme(next);
                    }}
                  />
                  {ipadApp && !onMac ? (
                    <WorkspaceSelect
                      label="App icon"
                      tip={SETTING_TIPS.appIcon}
                      value={appIcon === "dark" ? "Dark" : appIcon === "light" ? "Light" : "Automatic"}
                      options={["Light", "Dark", "Automatic"]}
                      onChange={(label) => {
                        const next: IpadAppIcon = label === "Dark" ? "dark" : label === "Light" ? "light" : "auto";
                        setAppIconState(next);
                        void setIpadAppIcon(next);
                      }}
                    />
                  ) : null}
                  <WorkspaceToggle
                    label="Show shadows"
                    tip={SETTING_TIPS.showShadows}
                    checked={workspace.showShadows}
                    onChange={(showShadows) => patchWorkspace({ showShadows })}
                  />
                  <WorkspaceToggle
                    label="Show grid"
                    tip={SETTING_TIPS.showGrid}
                    checked={workspace.showGrid}
                    onChange={(showGrid) => patchWorkspace({ showGrid })}
                  />
                  <WorkspaceSelect
                    label="Display quality"
                    tip={SETTING_TIPS.displayQuality}
                    value={workspace.displayQuality === "draft" ? "Draft" : workspace.displayQuality === "standard" ? "Standard" : "Smooth"}
                    options={["Draft", "Standard", "Smooth"]}
                    onChange={(label) => {
                      const displayQuality = (
                        label === "Draft" ? "draft" : label === "Standard" ? "standard" : "smooth"
                      ) as DisplayQuality;
                      if (!DISPLAY_QUALITY_OPTIONS.includes(displayQuality)) return;
                      patchWorkspace({ displayQuality });
                    }}
                  />
                </>
              ) : null}

              {activeSection === "tutorials" ? (
                <>
                  <div className="workspace-section-heading">
                    <strong>Tutorials</strong>
                    <span>Guided modeling. A finished tutorial leaves the home page and keeps its check here.</span>
                  </div>
                  <WorkspaceToggle
                    label="Hide tutorials"
                    tip={SETTING_TIPS.hideTutorials}
                    checked={hideTutorials}
                    onChange={changeTutorialsHidden}
                  />
                  <ul className="settings-tutorial-list">
                    {TUTORIALS.map((tutorial) => {
                      const done = finishedTutorialIds.includes(tutorial.id);
                      const body = (
                        <>
                          <span className={done ? "settings-tutorial-check is-done" : "settings-tutorial-check"} aria-hidden="true">
                            {done ? <Check size={14} strokeWidth={3} /> : null}
                          </span>
                          <span className="settings-tutorial-copy">
                            <strong>{tutorial.title}</strong>
                            <small>{done ? "Completed" : tutorial.length}</small>
                            <p className="tutorial-card-meta"><GuideAuthorBadge author="Mintr" official size="sm" /><GuideKindTag kinds={tutorial.kinds} /></p>
                            <p>{tutorial.summary}</p>
                          </span>
                        </>
                      );
                      return (
                        <li key={tutorial.id}>
                          {onOpenTutorial ? (
                            <button type="button" aria-label={done ? `${tutorial.title}, completed` : tutorial.title} onClick={() => onOpenTutorial(tutorial.id)}>
                              {body}
                            </button>
                          ) : (
                            <div role="group" aria-label={done ? `${tutorial.title}, completed` : tutorial.title}>{body}</div>
                          )}
                        </li>
                      );
                    })}
                    {guideCards.map((guide) => {
                      const done = isTutorialCompleted(guide.id);
                      const body = (
                        <>
                          <span className={done ? "settings-tutorial-check is-done" : "settings-tutorial-check"} aria-hidden="true">
                            {done ? <Check size={14} strokeWidth={3} /> : null}
                          </span>
                          <span className="settings-tutorial-copy">
                            <strong>{guide.title}</strong>
                            <small>{done ? "Completed" : `${guide.steps} ${guide.steps === 1 ? "step" : "steps"}`}</small>
                            <p className="tutorial-card-meta"><GuideAuthorBadge author={guide.author} color={guide.color} avatar={guide.avatar} official={guide.official} size="sm" /><GuideKindTag kinds={guideCardKinds(guide)} /></p>
                          </span>
                        </>
                      );
                      return (
                        <li key={guide.id}>
                          {onOpenTutorial ? (
                            <button type="button" aria-label={done ? `${guide.title}, completed` : guide.title} onClick={() => onOpenTutorial(guide.id)}>
                              {body}
                            </button>
                          ) : (
                            <div role="group" aria-label={done ? `${guide.title}, completed` : guide.title}>{body}</div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : null}

              {activeSection === "measurement" ? (
                <>
                  <div className="workspace-section-heading">
                    <strong>Measurement</strong>
                    <span>Choose units, precision, scale, and snapping.</span>
                  </div>
                  <WorkspaceSelect
                    label="Units"
                    tip={SETTING_TIPS.units}
                    value={workspace.units}
                    options={WORKSPACE_UNIT_OPTIONS}
                    onChange={(units) => patchWorkspace({ units })}
                  />
                  <WorkspaceSelect
                    label="Scale"
                    tip={SETTING_TIPS.scale}
                    value={scaleValue}
                    options={scaleOptions}
                    onChange={(scale) => patchWorkspace({ scale })}
                  />
                  <WorkspaceSelect
                    label="Accuracy"
                    tip={SETTING_TIPS.accuracy}
                    value={`0.${"0".repeat(workspace.accuracy)}`}
                    options={["0.0", "0.00", "0.000"]}
                    onChange={(accuracy) => patchWorkspace({ accuracy: accuracy.slice(2).length as WorkspaceSettings["accuracy"] })}
                  />
                  <WorkspaceSelect
                    label="Snap grid"
                    tip={SETTING_TIPS.snapGrid}
                    value={snap}
                    options={GRID_SIZES}
                    onChange={(next) => {
                      setDefaultSaved(false);
                      onSnapChange(next as GridSize);
                    }}
                  />
                </>
              ) : null}

              {activeSection === "workplane" ? (
                <>
                  <div className="workspace-section-heading">
                    <strong>Workplane</strong>
                    <span>Set the plate dimensions and visible grid spacing.</span>
                  </div>
                  <WorkspaceSelect
                    label="Workplane size"
                    tip={SETTING_TIPS.workplaneSize}
                    value={workspace.sizePreset}
                    options={WORKSPACE_SIZE_PRESETS.map((preset) => preset.label)}
                    onChange={setWorkspaceSizePreset}
                  />
                  <div className="workspace-dimensions">
                    <PeakTipLabel data-sage-key="setting:width" label={SETTING_TIPS.width} helpTitle="Width" description={SETTING_TIPS.width}>
                      <span>Width</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        value={dimensionDrafts.width}
                        min={MIN_WORKSPACE_SIZE}
                        max={MAX_WORKSPACE_SIZE}
                        step={1}
                        onChange={(event) => {
                          const value = event.currentTarget.value;
                          setDimensionDrafts((current) => ({ ...current, width: value }));
                        }}
                        onBlur={(event) => setDimension("width", event.currentTarget.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") event.currentTarget.blur();
                        }}
                      />
                    </PeakTipLabel>
                    <PeakTipLabel data-sage-key="setting:length" label={SETTING_TIPS.length} helpTitle="Length" description={SETTING_TIPS.length}>
                      <span>Length</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        value={dimensionDrafts.depth}
                        min={MIN_WORKSPACE_SIZE}
                        max={MAX_WORKSPACE_SIZE}
                        step={1}
                        onChange={(event) => {
                          const value = event.currentTarget.value;
                          setDimensionDrafts((current) => ({ ...current, depth: value }));
                        }}
                        onBlur={(event) => setDimension("depth", event.currentTarget.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") event.currentTarget.blur();
                        }}
                      />
                    </PeakTipLabel>
                  </div>
                  <WorkspaceSelect
                    label="Grid block size"
                    tip={SETTING_TIPS.gridBlockSize}
                    value={workspace.gridBlockPreset}
                    options={GRID_BLOCK_PRESETS}
                    onChange={setGridBlockPreset}
                  />
                  {workspace.gridBlockPreset === "Custom" ? (
                    <div className="workspace-dimensions workspace-grid-dimensions">
                      <PeakTipLabel data-sage-key="setting:blocksize" label={SETTING_TIPS.blockSize} helpTitle="Block size" description={SETTING_TIPS.blockSize}>
                        <span>Block size</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          value={workspace.gridBlockSize.toFixed(workspace.accuracy)}
                          min={MIN_GRID_BLOCK_SIZE}
                          max={MAX_GRID_BLOCK_SIZE}
                          step={0.5}
                          onChange={(event) => setGridBlockSize(event.currentTarget.value)}
                        />
                      </PeakTipLabel>
                    </div>
                  ) : null}
                </>
              ) : null}

              {activeSection === "machines" ? (
                <MachineSettings
                  workspace={workspace}
                  patchWorkspace={patchWorkspace}
                  context={context}
                  onAddFitTest={onAddFitTest ? () => { onAddFitTest(); onClose(); } : undefined}
                  printerSettings={showPrinting ? (
                    <>
                  <WorkspaceSelect
                    label="Process"
                    tip={SETTING_TIPS.printerProcess}
                    value={printerKindLabel(printerKind)}
                    options={PRINTER_PROCESS_OPTIONS}
                    onChange={(label) => setPrinterKind(printerKindFromLabel(label))}
                  />
                  <WorkspaceSelect
                    label="Brand"
                    tip={SETTING_TIPS.printerBrand}
                    value={printerBrand}
                    options={brandsForKind(printerKind)}
                    onChange={setPrinterBrand}
                  />
                  <WorkspaceSelect
                    label="Printer"
                    tip={SETTING_TIPS.printer}
                    value={printerModels.find((preset) => preset.id === workspace.printerPreset)?.label ?? "Custom size"}
                    options={printerModels.map((preset) => preset.label)}
                    onChange={setPrinterPreset}
                  />
                  <div className="workspace-dimensions">
                    <PeakTipLabel data-sage-key="setting:printer" label="Bed width in millimetres." helpTitle="Bed width" description="Bed width in millimetres.">
                      <span>Width</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        value={printerDrafts.printerWidth}
                        min={40}
                        max={2000}
                        step={1}
                        aria-label="Printer bed width"
                        onChange={(event) => { const value = event.currentTarget.value; setPrinterDrafts((current) => ({ ...current, printerWidth: value })); }}
                        onBlur={(event) => setPrinterSize("printerWidth", event.currentTarget.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") event.currentTarget.blur();
                        }}
                      />
                    </PeakTipLabel>
                    <PeakTipLabel data-sage-key="setting:printer" label="Bed depth in millimetres." helpTitle="Bed depth" description="Bed depth in millimetres.">
                      <span>Depth</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        value={printerDrafts.printerDepth}
                        min={40}
                        max={2000}
                        step={1}
                        aria-label="Printer bed depth"
                        onChange={(event) => { const value = event.currentTarget.value; setPrinterDrafts((current) => ({ ...current, printerDepth: value })); }}
                        onBlur={(event) => setPrinterSize("printerDepth", event.currentTarget.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") event.currentTarget.blur();
                        }}
                      />
                    </PeakTipLabel>
                  </div>
                  <div className="workspace-dimensions">
                    <PeakTipLabel data-sage-key="setting:printer" label="Usable height above the bed, in millimetres." helpTitle="Bed height" description="Usable height above the bed, in millimetres.">
                      <span>Height</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        value={printerDrafts.printerHeight}
                        min={20}
                        max={2000}
                        step={1}
                        aria-label="Printer height"
                        onChange={(event) => { const value = event.currentTarget.value; setPrinterDrafts((current) => ({ ...current, printerHeight: value })); }}
                        onBlur={(event) => setPrinterSize("printerHeight", event.currentTarget.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") event.currentTarget.blur();
                        }}
                      />
                    </PeakTipLabel>
                  </div>
                  <WorkspaceToggle
                    label="Show printer bed"
                    tip={SETTING_TIPS.showPrinterBed}
                    checked={workspace.showPrinterBed}
                    onChange={(showPrinterBed) => patchWorkspace({ showPrinterBed })}
                  />
                  <div className="workspace-section-heading">
                    <strong>Overhangs</strong>
                    <span>For filament. Faces that lean past this angle are marked in gold. Resin usually needs less, or none.</span>
                  </div>
                  <div className="workspace-dimensions">
                    <PeakTipLabel data-sage-key="setting:overhang" label={SETTING_TIPS.overhang} helpTitle="Overhang" description={SETTING_TIPS.overhang}>
                      <span>Overhang °</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        value={printerDrafts.overhangAngle}
                        min={0}
                        max={85}
                        step={1}
                        aria-label="Overhang angle in degrees"
                        onChange={(event) => {
                          const value = event.currentTarget.value;
                          setPrinterDrafts((current) => ({ ...current, overhangAngle: value }));
                          const parsed = Number.parseFloat(value);
                          if (!Number.isFinite(parsed)) return;
                          patchWorkspace({ overhangAngle: Math.max(0, Math.min(85, Math.round(parsed))) });
                        }}
                        onBlur={(event) => {
                          const parsed = Number.parseFloat(event.currentTarget.value);
                          const next = Number.isFinite(parsed) ? Math.max(0, Math.min(85, Math.round(parsed))) : workspace.overhangAngle;
                          setPrinterDrafts((current) => ({ ...current, overhangAngle: String(next) }));
                          if (next !== workspace.overhangAngle) patchWorkspace({ overhangAngle: next });
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") event.currentTarget.blur();
                        }}
                      />
                    </PeakTipLabel>
                  </div>
                  <PeakTipLabel data-sage-key="setting:overhang" label={SETTING_TIPS.overhang} helpTitle="Overhang" description={SETTING_TIPS.overhang} className="workspace-range">
                    <span>Starts at</span>
                    <input
                      type="range"
                      min={0}
                      max={85}
                      step={1}
                      value={workspace.overhangAngle}
                      aria-label="Overhang starts at degrees from vertical"
                      onChange={(event) => {
                        const next = Number(event.currentTarget.value);
                        setPrinterDrafts((current) => ({ ...current, overhangAngle: String(next) }));
                        patchWorkspace({ overhangAngle: next });
                      }}
                    />
                    <small>
                      <span>0°</span>
                      <span>{workspace.overhangAngle}° from vertical</span>
                      <span>85°</span>
                    </small>
                  </PeakTipLabel>
                  <WorkspaceToggle
                    label="Show overhangs"
                    tip={SETTING_TIPS.showOverhangStripes}
                    checked={workspace.showOverhangStripes}
                    onChange={(showOverhangStripes) => patchWorkspace({ showOverhangStripes })}
                  />
                  <div className="workspace-section-heading">
                    <strong>Thin walls and small holes</strong>
                    <span>{printerKind === "resin" ? "Walls and holes smaller than this minimum are marked in mint." : "Walls and holes smaller than the nozzle are marked in mint."}</span>
                  </div>
                  <div className="workspace-dimensions">
                    <PeakTipLabel data-sage-key="setting:nozzle" label={SETTING_TIPS.nozzle} helpTitle={printerKind === "resin" ? "Minimum wall" : "Nozzle"} description={SETTING_TIPS.nozzle}>
                      <span>{printerKind === "resin" ? "Minimum wall" : "Nozzle"}</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        value={printerDrafts.nozzleMm}
                        min={MIN_NOZZLE_MM}
                        max={MAX_NOZZLE_MM}
                        step={0.05}
                        aria-label={printerKind === "resin" ? "Minimum wall in millimetres" : "Nozzle size in millimetres"}
                        onChange={(event) => {
                          const value = event.currentTarget.value;
                          setPrinterDrafts((current) => ({ ...current, nozzleMm: value }));
                          const parsed = Number.parseFloat(value);
                          if (!Number.isFinite(parsed)) return;
                          const next = normalizeNozzleMm(parsed);
                          if (next !== workspace.nozzleMm) patchWorkspace({ nozzleMm: next });
                        }}
                        onBlur={(event) => setNozzleMm(event.currentTarget.value, true)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") event.currentTarget.blur();
                        }}
                      />
                    </PeakTipLabel>
                  </div>
                  <PeakTipLabel data-sage-key="setting:nozzle" label={SETTING_TIPS.nozzle} helpTitle={printerKind === "resin" ? "Minimum wall" : "Nozzle"} description={SETTING_TIPS.nozzle} className="workspace-range">
                    <span>{printerKind === "resin" ? "Minimum" : "Nozzle"}</span>
                    <input
                      type="range"
                      min={MIN_NOZZLE_MM}
                      max={MAX_NOZZLE_MM}
                      step={0.05}
                      value={workspace.nozzleMm}
                      aria-label={printerKind === "resin" ? "Minimum wall in millimetres" : "Nozzle size in millimetres"}
                      onChange={(event) => {
                        const next = normalizeNozzleMm(Number(event.currentTarget.value));
                        setPrinterDrafts((current) => ({ ...current, nozzleMm: String(next) }));
                        if (next !== workspace.nozzleMm) patchWorkspace({ nozzleMm: next });
                      }}
                    />
                    <small>
                      <span>{MIN_NOZZLE_MM} mm</span>
                      <span>{workspace.nozzleMm} mm</span>
                      <span>{MAX_NOZZLE_MM} mm</span>
                    </small>
                  </PeakTipLabel>
                  <WorkspaceToggle
                    label="Show thin walls"
                    tip={SETTING_TIPS.showThinWalls}
                    checked={workspace.showThinWalls}
                    onChange={(showThinWalls) => patchWorkspace({ showThinWalls })}
                  />
                  <WorkspaceToggle
                    label="Show small holes"
                    tip={SETTING_TIPS.showSmallHoles}
                    checked={workspace.showSmallHoles}
                    onChange={(showSmallHoles) => patchWorkspace({ showSmallHoles })}
                  />
                  <div className="workspace-section-heading">
                    <strong>Trapped resin</strong>
                    <span>Sealed cavities that cannot drain are marked in gold. Open a hole to the outside to clear them.</span>
                  </div>
                  <WorkspaceToggle
                    label="Show trapped resin"
                    tip={SETTING_TIPS.showTrappedResin}
                    checked={workspace.showTrappedResin}
                    onChange={(showTrappedResin) => patchWorkspace({ showTrappedResin })}
                  />
                  {/* Slicers are programs on a computer; the iPad app has none to open. */}
                  {ipadApp ? null : <SlicerSettingsFields />}
                    </>
                  ) : null}
                />
              ) : null}


              {activeSection === "sketch" && sketchGuides ? (
                <>
                  <div className="workspace-section-heading">
                    <strong>Sketch</strong>
                    <span>Guide lines stay out of the solid. Use them for layout, then turn them off to draw the part.</span>
                  </div>
                  <WorkspaceToggle
                    label="Show guides"
                    tip="Show or hide guide lines already in this sketch."
                    checked={sketchGuides.showGuides}
                    onChange={(showGuides) => sketchGuides.onChange({ showConstruction: showGuides })}
                  />
                  <WorkspaceToggle
                    label="Draw as guides"
                    tip="New lines are guides. They will not become a solid until you turn this off."
                    checked={sketchGuides.drawAsGuides}
                    onChange={(drawAsGuides) => sketchGuides.onChange({ constructionMode: drawAsGuides })}
                  />
                </>
              ) : null}

              {/* Hidden in the app even when Sage's search points at them. */}
              {activeSection === "files" && !ipadApp ? (
                <>
                  <div className="workspace-section-heading">
                    <strong>Files</strong>
                    <span>Choose where Mintr saves exported files on this computer.</span>
                  </div>
                  <PeakTipLabel
                    data-sage-key="setting:downloadfolder"
                    label={SETTING_TIPS.downloadFolder}
                    helpTitle="Download folder"
                    description={SETTING_TIPS.downloadFolder}
                    className="workspace-select workspace-download-folder"
                  >
                    <span>Download folder</span>
                    <input
                      type="text"
                      value={downloadFolderValue}
                      onChange={(event) => {
                        const next = event.currentTarget.value;
                        setLocalDownloadFolder(next);
                        saveDownloadFolder(next);
                        onDownloadFolderChange?.(next);
                      }}
                      placeholder="C:\\Users\\You\\Downloads"
                      aria-label="Download folder path"
                    />
                  </PeakTipLabel>
                  {canTransitionFiles ? (
                    <div className="workspace-file-transition">
                      <strong>Move projects to Documents\Mintr</strong>
                      <p>
                        Changes each .peakcad project to .mintr and moves your project files into Documents\Mintr.
                        The design inside each file stays the same. Nothing is replaced if a .mintr file is already there.
                        After this, new designs are saved in Documents\Mintr.
                      </p>
                      {transitionConfirm ? (
                        <div className="workspace-file-transition-actions">
                          <button
                            type="button"
                            className="workspace-file-transition-cancel"
                            disabled={transitionBusy}
                            onClick={() => setTransitionConfirm(false)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="make-default-button"
                            disabled={transitionBusy}
                            onClick={() => {
                              setTransitionBusy(true);
                              setTransitionNotice(null);
                              void transitionDesktopPeakcadFiles()
                                .then((result) => {
                                  setTransitionNotice(transitionResultNotice(result));
                                  setTransitionConfirm(false);
                                })
                                .catch((error: unknown) => {
                                  setTransitionNotice(error instanceof Error ? error.message : "Could not change those files.");
                                })
                                .finally(() => setTransitionBusy(false));
                            }}
                          >
                            {transitionBusy ? "Moving…" : "Move files"}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="make-default-button"
                          onClick={() => {
                            setTransitionNotice(null);
                            setTransitionConfirm(true);
                          }}
                        >
                          Move projects to Documents\Mintr
                        </button>
                      )}
                      {transitionNotice ? <p className="workspace-hotkey-notice">{transitionNotice}</p> : null}
                    </div>
                  ) : null}
                </>
              ) : null}

              {activeSection === "fonts" ? <FontSettings /> : null}

              {activeSection === "tools" ? (
                <>
                  <div className="workspace-section-heading">
                    <strong>Sage</strong>
                    <span>{tablet
                      ? "Ask about any tool or setting. In a design, press and hold a tool or a setting to see what it does."
                      : "Ask about any tool or setting. With Sage showing in a design, hover a tool or a setting to see what it does."}</span>
                  </div>
                  <WorkspaceToggle
                    label="Show Sage"
                    tip={SETTING_TIPS.sageEnabled}
                    checked={sageEnabled}
                    onChange={writeSageEnabled}
                  />
                  {sageEnabled ? (
                    <SageHomePanel
                      key={sageFocus?.nonce ?? 0}
                      variant="settings"
                      focusId={sageFocus?.id}
                      onShowSetting={showSageSetting}
                    />
                  ) : (
                    <p className="workspace-sage-off">
                      {tablet
                        ? "Sage is hidden: no Sage cards or search. Switch Show Sage back on to bring it back."
                        : "Sage is hidden: no Sage button, shortcut, or search. Switch Show Sage back on to bring it back."}
                    </p>
                  )}
                </>
              ) : null}

              {activeSection === "hotkeys" && tablet ? (
                <>
                  <div className="workspace-section-heading">
                    <strong>Controls</strong>
                    <span>How to work in Mintr with your fingers and an Apple Pencil.</span>
                  </div>
                  <div className="workspace-hotkey-index">
                    {TABLET_CONTROLS.map((group) => (
                      <section key={group.title} className="workspace-hotkey-category" aria-label={group.title}>
                        <h3>{group.title}</h3>
                        <ul>
                          {group.rows.map((row) => (
                            <li key={row.name}>
                              <div className="workspace-hotkey-copy">
                                <strong>{row.name}</strong>
                                <p>{row.how}</p>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ))}
                    <section className="workspace-hotkey-category" aria-label="Keyboard">
                      <h3>Keyboard</h3>
                      <ul>
                        <li>
                          <div className="workspace-hotkey-copy">
                            <strong>Using a keyboard?</strong>
                            <p>A keyboard connected to your iPad works too. Its shortcuts are listed here.</p>
                          </div>
                          <div className="workspace-hotkey-actions">
                            <button
                              type="button"
                              className="workspace-hotkey-reset"
                              aria-expanded={showKeyboardKeys}
                              onClick={() => {
                                setShowKeyboardKeys((shown) => !shown);
                                setRecordingAction(null);
                              }}
                            >
                              {showKeyboardKeys ? "Hide shortcuts" : "Show shortcuts"}
                            </button>
                          </div>
                        </li>
                      </ul>
                    </section>
                  </div>
                </>
              ) : null}

              {/* Windows and the web always show the list; the iPad shows it when asked. */}
              {activeSection === "hotkeys" && (!tablet || showKeyboardKeys) ? (
                <>
                  <div className="workspace-section-heading">
                    <strong>Keyboard shortcuts</strong>
                    <span>{tablet
                      ? "For a keyboard attached to the iPad. Tap a shortcut, then press the new keys to remap it. Sketch and geometry can share a letter; conflicts in the same mode still clear the other action."
                      : "Click a shortcut to remap it. Esc cancels recording. Sketch and geometry can share a letter; conflicts in the same mode still clear the other action."}</span>
                  </div>
                  <div className="workspace-hotkey-toolbar">
                    <label className="workspace-tool-search">
                      <input
                        type="search"
                        value={hotkeyQuery}
                        placeholder={tablet ? "Search shortcuts…" : "Search hotkeys…"}
                        aria-label={tablet ? "Search shortcuts" : "Search hotkeys"}
                        onChange={(event) => setHotkeyQuery(event.currentTarget.value)}
                      />
                    </label>
                    <button
                      type="button"
                      className="workspace-hotkey-reset"
                      onClick={() => {
                        const next = resetHotkeyBindings();
                        setHotkeys(cloneHotkeyBindings(next));
                        setRecordingAction(null);
                        setHotkeyNotice("Restored default hotkeys");
                      }}
                    >
                      Reset defaults
                    </button>
                  </div>
                  {hotkeyNotice ? <p className="workspace-hotkey-notice">{hotkeyNotice}</p> : null}
                  <div className="workspace-hotkey-index">
                    {HOTKEY_CATEGORIES.map((category) => {
                      const entries = filteredHotkeyActions.filter((entry) => entry.category === category);
                      if (!entries.length) return null;
                      return (
                        <section key={category} className="workspace-hotkey-category" aria-label={category}>
                          <h3>{category}</h3>
                          <ul>
                            {entries.map((entry) => {
                              const recording = recordingAction === entry.id;
                              return (
                                <li key={entry.id}>
                                  <div className="workspace-hotkey-copy">
                                    <strong>{entry.label}</strong>
                                    <p>{entry.description}</p>
                                  </div>
                                  <div className="workspace-hotkey-actions">
                                    <button
                                      type="button"
                                      className={recording ? "workspace-hotkey-bind recording" : "workspace-hotkey-bind"}
                                      onClick={() => {
                                        setRecordingAction(entry.id);
                                        setHotkeyNotice(`Press a key for ${entry.label}…`);
                                      }}
                                    >
                                      {recording ? "Press a key…" : formatHotkeyBinding(hotkeys[entry.id])}
                                    </button>
                                    {(hotkeys[entry.id]?.length ?? 0) > 0 ? (
                                      <button
                                        type="button"
                                        className="workspace-hotkey-clear"
                                        aria-label={`Clear ${entry.label} hotkey`}
                                        onClick={() => {
                                          const next = setHotkeyBinding(hotkeys, entry.id, []);
                                          setHotkeys(saveHotkeyBindings(next));
                                          setHotkeyNotice(`Cleared ${entry.label}`);
                                        }}
                                      >
                                        Clear
                                      </button>
                                    ) : null}
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        </section>
                      );
                    })}
                    {!filteredHotkeyActions.length ? (
                      <p className="workspace-tool-empty">No hotkeys match “{hotkeyQuery.trim()}”.</p>
                    ) : null}
                  </div>
                </>
              ) : null}

              {activeSection === "models" && !ipadApp ? <ModelBridgeSettings /> : null}

              {activeSection === "updates" ? (
                <>
                  <div className="workspace-section-heading">
                    <strong>Updates</strong>
                    <span>What changed in each version.</span>
                  </div>
                  <div className="workspace-updates">
                    {notes.unreleased.length > 0 ? (
                      <section className="workspace-update">
                        <h3>Since {RELEASE_NOTES[0]?.version ?? "the last release"}</h3>
                        <ul>
                          {notes.unreleased.map((item) => (
                            <li key={item} className={noteIsFeatured(item) ? "is-highlight" : undefined}>{item}</li>
                          ))}
                        </ul>
                      </section>
                    ) : null}
                    {notes.releases.map((release) => (
                      <section className="workspace-update" key={release.version}>
                        <h3>
                          {release.version}
                          {PEAKCAD_VERSION === release.version ? <span>Current</span> : null}
                        </h3>
                        <ul>
                          {release.items.map((item) => (
                            <li key={item} className={noteIsFeatured(item) ? "is-highlight" : undefined}>{item}</li>
                          ))}
                        </ul>
                      </section>
                    ))}
                  </div>
                </>
              ) : null}

              {activeSection === "help" ? (
                <>
                  <div className="workspace-section-heading">
                    <strong>Help/Feedback</strong>
                    <span>Tell us what you think, or describe a problem. Your design is not sent.</span>
                  </div>
                  <HelpFeedbackForm version={PEAKCAD_VERSION} />
                </>
              ) : null}

              {activeSection === "about" ? (
                <>
                  <div className="workspace-section-heading">
                    <strong>About Mintr</strong>
                    <span>{PEAKCAD_VERSION ? `Version ${PEAKCAD_VERSION}` : "Mintr"} · GPL-3.0-or-later</span>
                  </div>
                  <div className="workspace-about-notice">
                    <p className="workspace-about-copyright">Copyright © PeakHorologyLLC</p>
                    <p>
                      Mintr is free software: you can redistribute it and/or modify it under the terms of the GNU General
                      Public License as published by the Free Software Foundation, either version 3 of the License, or (at
                      your option) any later version.
                    </p>
                    <p>
                      Mintr is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the
                      implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public
                      License for more details.
                    </p>
                    <p>
                      Mintr includes OpenCascade Technology (LGPL-2.1 with the Open CASCADE exception), brepjs and
                      manifold-3d (Apache-2.0), three.js, React, Next.js, {ipadApp ? "Capacitor" : "Electron"}, and other components under their own
                      licenses. See the third-party notices for the full list and license texts.
                    </p>
                  </div>
                  <div className="workspace-about-actions">
                    {LEGAL_DOCUMENTS.map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        className={`workspace-hotkey-reset${legalDocument === entry.id ? " active" : ""}`}
                        aria-pressed={legalDocument === entry.id}
                        onClick={() => setLegalDocument((current) => (current === entry.id ? null : entry.id))}
                      >
                        {entry.label}
                      </button>
                    ))}
                  </div>
                  {legalDocument ? (
                    <pre className="workspace-about-document" tabIndex={0} aria-label={LEGAL_DOCUMENTS.find((entry) => entry.id === legalDocument)?.label}>
                      {legalText ?? "Loading…"}
                    </pre>
                  ) : null}
                </>
              ) : null}
            </div>

            <div className="workspace-modal-footer">
              {activeSection === "hotkeys" && tablet && !showKeyboardKeys ? (
                <span>These controls are always on. There is nothing to set up.</span>
              ) : activeSection === "hotkeys" ? (
                <span>{tablet
                  ? "Shortcuts save as you change them. L is Align in geometry and Line in a sketch; D is Drop vs Dimension."
                  : "Hotkeys save as you change them. L is Align in geometry and Line in a sketch; D is Drop vs Dimension."}</span>
              ) : activeSection === "tools" || activeSection === "files" || activeSection === "fonts" || activeSection === "about" || activeSection === "help" ? (
                <span>
                  {activeSection === "tools"
                    ? "Tool help is a reference only — it does not change project defaults."
                    : activeSection === "help"
                      ? ipadApp
                        ? "Your design is not included."
                        : "Your design is not included. A problem report can add a saved crash note."
                    : activeSection === "fonts"
                      ? tablet
                        ? "Fonts are kept on this iPad and saved inside the designs that use them."
                        : "Fonts are kept on this computer and saved inside the designs that use them."
                    : activeSection === "about"
                      ? tablet || ipadApp
                        ? `${tablet ? "Tap" : "Click"} a button above to read the full text.`
                        : "The desktop app also ships LICENSE.txt, THIRD-PARTY-NOTICES.txt, and SOURCE-OFFER.txt in its install folder, and under Help in the menu bar."
                      : "Download folder is remembered on this computer."}
                </span>
              ) : (
                <>
                  <span>
                    {context === "app"
                      ? "Save these settings as the default for new projects."
                      : "Save the current settings for this project."}
                  </span>
                  <PeakTipButton
                    className="make-default-button"
                    label="Make default"
                    description={context === "app" ? SETTING_TIPS.makeDefaultApp : SETTING_TIPS.makeDefault}
                    onClick={() => {
                      onMakeDefault();
                      setDefaultSaved(true);
                    }}
                  >
                    {defaultSaved ? "Default saved" : "Make default"}
                  </PeakTipButton>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
      <button className="workspace-modal-backdrop" aria-label="Close settings" onClick={requestClose} />
    </div>
  );
}

/** Little line-art site vehicles for the Mintr Pro "under construction" row. */
function ConstructionTruckIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 28 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 9.5 4.5 4h10l1.2 5.5Z" />
      <path d="M2 13.5h22.5" />
      <path d="M17.5 13.5V7h4l2.5 3.5v3" />
      <path d="M19 8.5h2l1.3 2H19Z" />
      <circle cx="7" cy="15.5" r="2" />
      <circle cx="20.5" cy="15.5" r="2" />
    </svg>
  );
}

function ConstructionDiggerIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 28 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="14" width="14" height="4" rx="2" />
      <path d="M4 14v-4h8v4" />
      <path d="M8 10V6.5h4V10" />
      <path d="M12 9 18 3.5l4.5 5" />
      <path d="M22.5 8.5 25 11.5l-2.5 1.5-1.5-2.5" />
    </svg>
  );
}

function ConstructionConeIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 2.5 6.5 15.5h7Z" />
      <path d="M8.3 9h3.4M7.5 12.3h5" />
      <path d="M4 17.5h12" />
    </svg>
  );
}
