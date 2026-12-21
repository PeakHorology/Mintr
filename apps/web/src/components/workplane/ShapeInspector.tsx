"use client";

import { stlMegabytes } from "@/lib/laser/crystalFile";
import { numberInputMode } from "@/lib/numberKeyboard";
import { ChevronDown, ChevronUp, Copy, Spline, Split, X } from "lucide-react";
import { isLaserDesign } from "@/lib/laserMachine";
import { canReshape } from "@/lib/shapeReshape";
import { reshapeProperties } from "@/components/workplane/reshapeProperties";
import { LASER_JOB_LABEL, type LaserJob } from "@/lib/laser/cutFile";
import { useEffect, useRef, useState, type CSSProperties, type Dispatch, type ReactNode, type RefObject, type SetStateAction } from "react";
import { PartKindGlyph, StepKindGlyph, ToolbarChamferIcon, ToolbarCircularPatternIcon, ToolbarFilletIcon, ToolbarHideSelectedIcon, ToolbarHoleIcon, ToolbarLinearPatternIcon, ToolbarLockShapeIcon, ToolbarUnlockShapeIcon } from "@/components/icons";
import { designTreeOp } from "@/lib/designTree";
import { ShapeModeMark } from "@/components/workplane/ShapeModeMark";
import { InlineValueDialog } from "@/components/workplane/InlineValueDialog";
import { ThumbRangeInput } from "@/components/workplane/ThumbRangeInput";
import { PeakTipButton, PeakTipLabel } from "@/components/workplane/ToolNameTooltip";
import { useChromePresence } from "@/lib/chromePresence";
import { TOOL_DESCRIPTIONS } from "@/lib/toolDescriptions";
import { meshAabb } from "@/lib/editorShapeMesh";
import { displayStepFromMillimeters, displayToMillimeters, formatMeasurementNumber, formatVolumeWithMilliliters, lengthDisplayUnit, millimetersToDisplay } from "@/lib/measurementUnits";
import { partFeatureLabel, partFeatureShortLabel, partStepSize } from "@/lib/partFeatures";
import {
  clampRoofRidgeX,
  MAX_ROOF_ANGLE,
  MIN_ROOF_ANGLE,
  roofAnglesFromProfile,
  roofAnglesFromRidge,
  roofRidgeXFromLeftAngle,
  roofRidgeXFromRightAngle,
} from "@/lib/roofGeometry";
import {
  DEFAULT_THREAD_SIDES,
  defaultThreadClearance,
  effectiveThreadClearance,
  MAX_THREAD_CLEARANCE,
  MAX_THREAD_SIDES,
  MIN_THREAD_CLEARANCE,
  MIN_THREAD_SIDES,
  threadNutSize,
} from "@/lib/metricThreadSolid";
import { THREAD_SIZE_OPTIONS, type ThreadSeries } from "@/lib/metricThreads";
import { canMakeMatchingTappedHole, threadCanBeHole } from "@/lib/threadShape";
import { resolveShapeSides, resolveShapeSteps } from "@/lib/displayTessellation";
import {
  gearFootprint,
  gearFormFromLabel,
  gearFormLabel,
  gearInspectorHint,
  gearMetrics,
  normalizeGearSpec,
  type GearSpec,
} from "@/lib/gearProfile";
import {
  GRIDFINITY_BIN_CLEARANCE,
  GRIDFINITY_HEIGHT_UNIT,
  GRIDFINITY_LIP_HEIGHT,
  GRIDFINITY_MAX_COMPARTMENTS,
  GRIDFINITY_MAX_HEIGHT_UNITS,
  GRIDFINITY_MAX_PADDING,
  GRIDFINITY_MAX_UNITS,
  GRIDFINITY_PITCH,
  GRIDFINITY_SIDES,
  gridfinityDrawerFit,
  normalizeGridfinityBaseplateSpec,
  normalizeGridfinityBinSpec,
} from "@/lib/gridfinity";
import { withGridfinityBaseplateSpec, withGridfinityBinSpec } from "@/lib/gridfinityShape";
import { loftHasSteps, loftPatch, maxLoftWall, withLoftSettings, withLoftStarter } from "@/lib/loftShape";
import { parseDimensionEntry, parseDimensionEntryWithUnit } from "@/lib/dimensionEntry";
import { evaluateValueExpression, isValueExpression, renameValueInShape } from "@/lib/parametricValues";
import { ValuesCard } from "@/components/workplane/ValuesCard";
import { drivenLabelIsLength, groupHoldingPart, makeValueFromSetting, releaseDrivenPatch, valueScopeForPart, withChangedPart, withTypedSetting } from "@/components/workplane/valueDrivenPatches";
import { OFFSET_LABELS, proRangeProperties, type PartContext } from "@/components/workplane/proProperties";
import { cleanShapePatch } from "@/lib/editorBoolean";
import { valueProblems, valuesChangeIsInstant } from "@/lib/parametricRebuild";
import { canonicalizeShape } from "@/lib/workplaneShapes";
import { PRO_VALUES_NOTE, shapeCarriesProValues } from "@/lib/proContent";
import { uniformScalePatch } from "@/lib/uniformScale";
import { fallbackSolidColor, MAX_SHAPE_SIDES, resizedShapeSize, shapeDepth, shapeWidth, coneBaseRadius, coneIsFreeRange, conePatchForFootprint, conePatchForRadii, conePatchForStandardMode, coneTopRadius, coneVisibleProfile } from "@/lib/workplaneShapes";
import { findShapeInTree } from "@/lib/csgTree";
import { useTouchText } from "@/lib/touchText";
import { isConstructionShape } from "@/lib/holeFeature";
import { patternFeatureLabel } from "@/lib/patternFeature";
import { resolveEditableSketchShape, sketchDimensionText } from "@/lib/sketch";
import { DEFAULT_TEXT_FONT, textFontOptions } from "@/lib/textFonts";
import { measureWorkplaneShape, type ShapeMeasure } from "@/lib/shapeMeasure";
import type {
  GridfinityBaseplateSpec,
  GridfinityBinSpec,
  GridfinitySide,
  GridSize,
  LoftOutline,
  MeasurementAccuracy,
  SmoothSpec,
  WorkplaneShape,
  WorkplaneWorkspaceSettings,
} from "@/types/sketchforge";
import {
  MAX_SHAPE_STEPS,
  THREAD_SERIES_OPTIONS,
  THREAD_ROLE_OPTIONS,
  THREAD_HEAD_OPTIONS,
  THREAD_HAND_OPTIONS,
  THREAD_PROFILE_OPTIONS,
  threadSeriesLabel,
  threadRoleLabel,
  MIN_SHAPE_SIZE,
  TYPED_DIMENSION_MAX_MM,
  MAX_SHAPE_NAME_LENGTH,
  ON_OFF,
  onOff,
  WALL_OPTIONS,
  SCOOP_OPTIONS,
  GRIDFINITY_SIDE_LABELS,
  gridfinityBinProperties,
  gridfinityBaseplateProperties,
  fontChoices,
  LOFT_OUTLINE_LABELS,
  loftOutlineFromLabel,
  FINE_THREAD_PITCH_FOR_FILAMENT,
  getShapeProperties,
  clamp,
  type RangePropertyConfig,
  type ShapePropertyConfig,
  type ShapeInspectorUpdateOptions,
  type ShapeInspectorUpdate,
  type TextPropertyConfig,
  type SelectPropertyConfig,
} from "@/components/workplane/shapeProperties";
export type { RangePropertyConfig, ShapeInspectorUpdate, ShapeInspectorUpdateOptions, ShapePropertyConfig } from "@/components/workplane/shapeProperties";
export { TYPED_DIMENSION_MAX_MM, getShapeProperties } from "@/components/workplane/shapeProperties";


const GRID_SIZES: GridSize[] = ["Off", "0.1 mm", "0.25 mm", "0.5 mm", "1.0 mm", "2.0 mm", "5.0 mm"];
const SOLID_COLORS = [
  "#d41721",
  "#ff4b4b",
  "#ff7a1a",
  "#d97813",
  "#f6a21a",
  "#f2cf10",
  "#f7e65a",
  "#a8d642",
  "#33983d",
  "#1fb66d",
  "#18b99a",
  "#0098c7",
  "#49c7ef",
  "#3b82f6",
  "#294c93",
  "#5b5ce2",
  "#6e2786",
  "#9b3bd2",
  "#c9009a",
  "#f062b6",
  "#8a5a2b",
  "#b98254",
  "#f2caa0",
  "#ffffff",
  "#cfd8df",
  "#8a98a6",
  "#4b5563",
  "#111111",
];

/** The Smooth card: settings, and Edit points while it is on. */
export type SmoothInspectorControls = {
  editing: boolean;
  preparing: boolean;
  selectedCount: number;
  /** Middle of the selected points, world mm. */
  selectionCenter: [number, number, number] | null;
  /** Size of the blocks inside, before smoothing. */
  blocks: { width: number; depth: number; height: number };
  hasFlatBottom: boolean;
  /** A click on the part picks a face to keep flat. */
  pickingFace: boolean;
  /** Drags pull straight in and out of the surface, rather than moving freely. */
  dragInOut: boolean;
  onDragInOutChange: (inOut: boolean) => void;
  /** Faces kept exactly flat. */
  keptFaces: number;
  /** Some edges between the selected points are smooth, or sharp. */
  canMakeSharp: boolean;
  canMakeSmooth: boolean;
  onChange: (patch: Partial<SmoothSpec>) => void;
  onToggleEdit: () => void;
  onMoveSelection: (axis: 0 | 1 | 2, valueMm: number) => void;
  onPickFace: () => void;
  onMakeSharp: () => void;
  onMakeSmooth: () => void;
  onResetPoints: () => void;
};

const SMOOTH_MIRROR_LABELS = { off: "Off", x: "Left to right", z: "Front to back" } as const;


/** First row of a part's step list: what the steps were applied to. */
function partStepsStartLabel(shape: WorkplaneShape) {
  if (shape.groupedShapes?.length) return "Combined parts";
  const base = shape.featureBase ?? shape;
  // Name what the part started as. Sketches, lofts and generated shapes carry a mesh too,
  // so only a mesh with no other origin is an imported part.
  let kind: string;
  if (base.sketchProfile || base.sketchDoc || base.sketchId) kind = base.sketchRevolveAxis ? "Sketch revolve" : "Sketch extrude";
  else if (base.loftBuilt) kind = "Loft";
  else if (base.generated) kind = base.generated.form.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  else if (base.kind === "mesh" && base.importedMesh) kind = "Imported part";
  else kind = base.kind;
  return kind.charAt(0).toUpperCase() + kind.slice(1);
}

/**
 * A typed value is kept when you click anywhere else, not only on Enter. Clicking the 3D view
 * does not take focus from the field, and the click may deselect the shape and close this panel
 * before the field ever loses focus, so the field lets go of focus as soon as the press starts.
 */
function useBlurOnOutsidePress(inputRef: RefObject<HTMLInputElement | HTMLTextAreaElement | null>) {
  useEffect(() => {
    const onPress = (event: PointerEvent) => {
      const input = inputRef.current;
      if (!input || document.activeElement !== input) return;
      if (event.target instanceof Node && input.contains(event.target)) return;
      input.blur();
    };
    document.addEventListener("pointerdown", onPress, true);
    return () => document.removeEventListener("pointerdown", onPress, true);
  }, [inputRef]);
}

// Length / Width / Height may be typed past the slider range for large prints,
// but a stray "1e9" must not build a kilometre-scale mesh that freezes the tab.

function formatPropertyNumber(value: number, accuracy: MeasurementAccuracy, step: number) {
  if (step >= 1) return String(Math.round(value));
  return formatMeasurementNumber(value, accuracy, step);
}

function isFootprintSize(property: ShapePropertyConfig): property is RangePropertyConfig {
  return !("type" in property) && (property.label === "Length" || property.label === "Width" || property.label === "Height");
}

function propertyUsesLengthUnit(label: string) {
  return drivenLabelIsLength(label);
}

function propertyUsesDegreeUnit(label: string) {
  return label === "Left Angle" || label === "Right Angle" || label === "Pressure angle" || label === "Helix angle" || label === "Twist";
}


const LASER_JOBS: readonly LaserJob[] = ["cut", "score", "engrave"];

const LASER_JOB_HINT: Record<LaserJob, string> = {
  cut: "The laser cuts all the way round it, through the sheet.",
  score: "The laser draws its outline without cutting through, for a fold or a line.",
  engrave: "The laser fills its shape, marking the surface. Good for text and logos.",
};

export function ShapeInspector({
  shape,
  workspace,
  onUpdate,
  onClose,
  onEditSketch,
  onEditSketchDimension,
  onApplyValues,
  onPreviewValues,
  valueRebuildProblems,
  canSeparateParts = false,
  onSeparateParts,
  onMakeMatchingThread,
  canSplitForPrintBed = false,
  onSplitForPrintBed,
  onReduceTriangles,
  onInteractionActiveChange,
  activeFeatureId = null,
  onSelectFeature,
  modelTreeLocked = false,
  onUpdateFeature,
  sceneShapes,
  onEditPattern,
  onDissolvePattern,
  onEditEdgeTreatment,
  onRemoveEdgeTreatment,
  onEditPartStep,
  onOpenPartStep,
  onTogglePartStep,
  onRemovePartStep,
  onRemovePartStepsFrom,
  laserSource = null,
  smoothControls,
}: {
  shape: WorkplaneShape;
  workspace: WorkplaneWorkspaceSettings;
  onUpdate: ShapeInspectorUpdate;
  onClose: () => void;
  onEditSketch?: () => void;
  onEditSketchDimension?: (dimensionId: string, value: number) => void;
  /** Mintr Pro: the top-level part, changed in its values or in what follows them. */
  onApplyValues?: (nextBody: WorkplaneShape, message: string) => void;
  /** Mintr Pro: show the part with a value changed while its slider is dragged, without an undo step. */
  onPreviewValues?: (nextBody: WorkplaneShape) => void;
  /** Mintr Pro: what the last value change on this part could not do. */
  valueRebuildProblems?: readonly string[];
  canSeparateParts?: boolean;
  onSeparateParts?: () => void;
  /** Add the tapped hole of the same thread size, on the same axis. */
  onMakeMatchingThread?: () => void;
  /** Gridfinity baseplate larger than the printer bed. */
  canSplitForPrintBed?: boolean;
  onSplitForPrintBed?: () => void;
  onReduceTriangles?: (keepFraction: number) => void;
  onInteractionActiveChange?: (active: boolean) => void;
  /** The part picked inside a group (from the Parts tree or Alt-click), at any depth. */
  activeFeatureId?: string | null;
  onSelectFeature?: (featureId: string | null) => void;
  /** Fillet/chamfer is open, so the steps must not rebuild the part. */
  modelTreeLocked?: boolean;
  /** Patch a part picked inside a group (rebuilds the group). */
  onUpdateFeature?: (featureId: string, patch: Partial<WorkplaneShape>, options?: ShapeInspectorUpdateOptions) => void;
  /** Whole scene, so the export badge can account for loose cutters that will reach this body. */
  sceneShapes?: readonly WorkplaneShape[];
  /**
   * The part as it was before a Fillet, Chamfer or Push Pull preview. The preview is a quick mesh,
   * but Apply rebuilds the exact solid, so the badge keeps what the part was rather than saying Mesh.
   */
  badgeShape?: WorkplaneShape | null;
  onEditPattern?: () => void;
  onDissolvePattern?: () => void;
  /** Open the fillet or chamfer tool on this feature of the selected shape. */
  onEditEdgeTreatment?: (index: number) => void;
  /** Change a recorded step's size (fillet amount, wall thickness, push distance), in mm. */
  onEditPartStep?: (featureId: string, valueMm: number) => void;
  /** Open a step in its tool, with the values it was made with; later steps are put back after. */
  onOpenPartStep?: (featureId: string) => void;
  onTogglePartStep?: (featureId: string) => void;
  onRemovePartStep?: (featureId: string) => void;
  /** Remove a step and every step after it. */
  onRemovePartStepsFrom?: (featureId: string) => void;
  /** In a laser design, the 3D design this part was sent from, with Update from model. */
  laserSource?: { designName: string; missing: boolean; changed: boolean; busy: boolean; onUpdate: () => void } | null;
  /** Restore the shape to before this feature. Newer features on top of it go with it. */
  onRemoveEdgeTreatment?: (index: number) => void;
  /** Present on a Smooth body. */
  smoothControls?: SmoothInspectorControls | null;
}) {
  const feature =
    activeFeatureId && shape.groupedShapes?.length
      ? findShapeInTree(shape.groupedShapes, activeFeatureId)
      : null;
  const inspectTarget = feature ?? shape;
  const solidColor = inspectTarget.hole ? fallbackSolidColor(inspectTarget) : inspectTarget.color;
  const locked = Boolean(inspectTarget.locked);
  const [keepProportions, setKeepProportions] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem("mintr.keepProportions") === "1";
    } catch {
      return false;
    }
  });
  const [scalePercent, setScalePercent] = useState("100");
  const coupledKind = inspectTarget.kind === "cone"
    || inspectTarget.kind === "torus"
    || inspectTarget.kind === "tube"
    || inspectTarget.kind === "ring"
    || inspectTarget.kind === "roof"
    || inspectTarget.kind === "thread"
    || inspectTarget.kind === "text"
    || inspectTarget.kind === "gear"
    || inspectTarget.kind === "gridfinityBin"
    || inspectTarget.kind === "gridfinityBaseplate";
  // A toolbox label's size comes from its letters and padding, not a stretch.
  const canScale = !inspectTarget.toolboxLabel
    && !inspectTarget.pictureKeychain
    && inspectTarget.kind !== "thread"
    && inspectTarget.kind !== "text"
    && inspectTarget.kind !== "gear"
    && inspectTarget.kind !== "gridfinityBin"
    && inspectTarget.kind !== "gridfinityBaseplate";
  const coupledNote = inspectTarget.kind === "cone"
    ? "The radii set the width. Scale % changes length, width, and height together."
    : inspectTarget.kind === "torus"
      ? "Height follows the tube radius."
      : inspectTarget.kind === "tube" || inspectTarget.kind === "ring"
        ? "Thickness is the wall. Scale % changes the overall size and the wall together."
        : inspectTarget.kind === "roof"
          ? "The roof angles stay put. Scale % changes length, width, and height together."
          : null;
  const updateInspectTarget: ShapeInspectorUpdate = (patch, options) => {
    if (feature && onUpdateFeature) {
      onUpdateFeature(feature.id, patch, options);
      return;
    }
    onUpdate(patch, options);
  };
  // The name is typed in the header, so it is not repeated as a row.
  const properties = (getShapeProperties(inspectTarget, updateInspectTarget, sceneShapes ?? [], workspace.printerKind));
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const commitName = () => {
    if (nameDraft === null) return;
    const name = nameDraft.replace(/\s+/g, " ").trim().slice(0, MAX_SHAPE_NAME_LENGTH);
    setNameDraft(null);
    // An empty name goes back to what it was.
    if (name && name !== inspectTarget.name) updateInspectTarget({ name });
  };
  // Mintr Pro values: the part's own, and the ones a part inside a group can use.
  const unitMm = lengthDisplayUnit(workspace).millimetersPerUnit;
  // A part inside nested groups can use the values of every group around it.
  const targetScope = onApplyValues ? valueScopeForPart(shape, inspectTarget.id, unitMm) : new Map<string, number>();
  /** The top-level part with the inspected part (itself, or a part inside it) changed. */
  const applyToTarget = (change: (target: WorkplaneShape) => WorkplaneShape, message: string) => {
    if (!onApplyValues) return;
    // The inspected part may sit inside a nested group, at any depth.
    onApplyValues(withChangedPart(shape, inspectTarget.id, change), message);
  };
  // Mintr Pro only: a pattern's copies and spacing, and a part's place in its group. These are
  // never built with Pro off, and they rebuild the whole part, so they go through its values.
  const partContext: PartContext = { siblings: feature ? groupHoldingPart(shape, inspectTarget.id)?.groupedShapes : undefined };
  const proRows = onApplyValues
    ? proRangeProperties(
        inspectTarget,
        (patch) => applyToTarget((target) => canonicalizeShape({ ...target, ...cleanShapePatch(patch) }), `Edited ${inspectTarget.name || inspectTarget.kind}`),
        partContext,
      )
    : [];
  const patternRows = proRows.filter((row) => !(OFFSET_LABELS as readonly string[]).includes(row.label));
  const placeRows = proRows.filter((row) => (OFFSET_LABELS as readonly string[]).includes(row.label));
  const drivableLabels = new Set([...properties, ...proRows].filter((property): property is RangePropertyConfig => !("type" in property) || property.type === "range").map((property) => property.label));
  const followSum = (label: string, text: string) => {
    applyToTarget((target) => ({ ...target, drivenBy: { ...target.drivenBy, [label]: text } }), `${label} = ${text}`);
  };
  const stopFollowingSum = (label: string, value: number) => {
    applyToTarget((target) => withTypedSetting(target, label, value, partContext), `${label} set to a number`);
  };
  const makeValue = (label: string) => {
    if (!onApplyValues) return;
    const made = makeValueFromSetting(shape, inspectTarget.id, label, unitMm);
    if (made) onApplyValues(made.body, `${label} is now the value ${made.name}`);
  };
  /**
   * Without Mintr Pro a size that follows a sum is shown as its number. Setting a number for it
   * lets the sum go, so the number stays when Pro is turned on again. A part made without Pro
   * has no sums, so this changes nothing for it.
   */
  const releasingUpdate = (labels: readonly string[]): ShapeInspectorUpdate => (patch, options) =>
    updateInspectTarget({ ...patch, ...releaseDrivenPatch(inspectTarget, labels) }, options);
  const SIZE_LABELS = ["Length", "Width", "Height"] as const;
  const sizeProperties = properties.filter(isFootprintSize);
  const detailProperties = properties.filter((property) => !isFootprintSize(property));
  const sketchFeature = resolveEditableSketchShape(
    feature ?? shape,
    { preferredId: activeFeatureId, preferFaceFeatures: !activeFeatureId },
  );
  const sketchDimensions = sketchFeature?.sketchDoc?.dimensions;
  const pattern = shape.patternFeature;
  const holeSpec = shape.holeSpec ?? inspectTarget.holeSpec;
  const partSteps = onEditPartStep ? shape.features ?? [] : [];
  const showShallowFeatures = Boolean(pattern || (shape.edgeTreatments?.length ?? 0) > 0 || partSteps.length > 0 || holeSpec || shape.construction);
  const sourceTriangleCount = inspectTarget.groupedShapes?.length
    ? inspectTarget.groupedShapes.reduce((total, child) => total + (child.importedMesh?.triangleCount ?? 0), 0) || (inspectTarget.importedMesh?.triangleCount ?? 0)
    : (inspectTarget.importedMesh?.triangleCount ?? 0);
  const [propertiesOpen, setPropertiesOpen] = useState(true);
  // Reshape stays folded on a plain part, so a beginner's card stays short; a reshaped part opens it.
  const [reshapeOpen, setReshapeOpen] = useState(Boolean(inspectTarget.reshape));
  // A part picked next opens the card if it is reshaped.
  useEffect(() => {
    setReshapeOpen(Boolean(inspectTarget.reshape));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inspectTarget.id]);
  const reshapeRows = canReshape(inspectTarget) && !isLaserDesign(workspace) ? reshapeProperties(inspectTarget, updateInspectTarget) : [];
  const [colorOpen, setColorOpen] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(true);
  const [stepDraft, setStepDraft] = useState<{ id: string; value: string } | null>(null);
  const [dimensionDialog, setDimensionDialog] = useState<{ id: string; value: number; expression?: string; angle?: boolean } | null>(null);
  const [reduceOpen, setReduceOpen] = useState(false);
  const [keepPercent, setKeepPercent] = useState(50);
  const [reducing, setReducing] = useState(false);
  const [draftColor, setDraftColor] = useState(solidColor);
  const [measure, setMeasure] = useState<ShapeMeasure | null>(null);
  const colorPickingRef = useRef(false);

  // Do not call onInteractionActiveChange(false) on unmount — switching selection
  // while a viewport drag is starting would cancel the drag and rehydrate the project.

  useEffect(() => {
    if (!colorPickingRef.current) {
      setDraftColor(solidColor);
    }
  }, [solidColor]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void measureWorkplaneShape(inspectTarget).then((value) => {
        if (!cancelled) setMeasure(value);
      });
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    inspectTarget.id,
    inspectTarget.kind,
    inspectTarget.width,
    inspectTarget.depth,
    inspectTarget.height,
    inspectTarget.sides,
    inspectTarget.radius,
    inspectTarget.bevel,
    inspectTarget.baseRadius,
    inspectTarget.topRadius,
    inspectTarget.importedMesh?.positions,
    inspectTarget.importedMesh?.brepStep,
    inspectTarget.cadBrep,
    inspectTarget.reshape,
  ]);

  const renderProperty = (property: ShapePropertyConfig) => {
    if (property.type === "heading") {
      return <h4 key={`heading-${property.label}`} className="property-section-heading">{property.label}</h4>;
    }
    if (property.type === "text") {
      return <TextProperty key={property.label} {...property} disabled={locked} />;
    }
    if (property.type === "select") {
      return <SelectProperty key={property.label} {...property} disabled={locked} />;
    }
    const sizeLabel = property.label === "Length" || property.label === "Width" || property.label === "Height";
    const { onChange: plainOnChange, ...propertyRest } = property;
    const sumWithoutPro = !onApplyValues && inspectTarget.drivenBy?.[property.label] !== undefined;
    const propertyOnChange = sumWithoutPro
      ? (next: number) => {
          const releasing = getShapeProperties(inspectTarget, releasingUpdate([property.label]), sceneShapes ?? [], workspace.printerKind)
            .find((entry): entry is RangePropertyConfig => entry.label === property.label && (!("type" in entry) || entry.type === "range"));
          (releasing?.onChange ?? plainOnChange)(next);
        }
      : plainOnChange;
    const onChange = keepProportions && !coupledKind && sizeLabel
      ? (next: number) => {
          const current = property.label === "Length"
            ? shapeDepth(inspectTarget)
            : property.label === "Width"
              ? shapeWidth(inspectTarget)
              : inspectTarget.height;
          if (!(current > 1e-6)) return;
          const patch = uniformScalePatch(inspectTarget, next / current);
          if (!patch) return;
          const axis = property.label === "Length" ? "depth" : property.label === "Width" ? "width" : "height";
          (onApplyValues ? updateInspectTarget : releasingUpdate(SIZE_LABELS))(patch, { resizeAxis: axis });
        }
      : propertyOnChange;
    const drivable = Boolean(onApplyValues) && drivableLabels.has(property.label);
    const expression = drivable ? inspectTarget.drivenBy?.[property.label] : undefined;
    const evaluated = expression ? evaluateValueExpression(expression, targetScope, unitMm) : null;
    return (
      <RangeProperty
        key={property.label}
        {...propertyRest}
        onChange={onChange}
        workspace={workspace}
        disabled={locked}
        onInteractionActiveChange={onInteractionActiveChange}
        expression={expression}
        expressionProblem={evaluated && !evaluated.ok ? evaluated.error : null}
        onExpression={drivable ? (text) => followSum(property.label, text) : undefined}
        onReleaseExpression={drivable ? (value) => stopFollowingSum(property.label, value) : undefined}
        onMakeValue={drivable && !expression && !locked ? () => makeValue(property.label) : undefined}
      />
    );
  };

  return (
    <aside className="shape-inspector" aria-label={`${inspectTarget.name} shape settings`} onPointerDown={(event) => event.stopPropagation()}>
      <div className="shape-inspector-header">
        <PeakTipButton className="inspector-header-icon" label="Close shape settings" onClick={onClose}>
          <X size={22} strokeWidth={2.6} />
        </PeakTipButton>
        <div className="shape-inspector-title">
        {feature ? (
          <strong>{`${shape.name} · ${inspectTarget.name}`}</strong>
        ) : (
          <input
            className="shape-inspector-name"
            aria-label="Part name"
            title="Click to rename this part"
            value={nameDraft ?? inspectTarget.name}
            maxLength={MAX_SHAPE_NAME_LENGTH}
            disabled={locked}
            spellCheck={false}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setNameDraft(event.target.value)}
            onBlur={commitName}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") {
                setNameDraft(null);
                event.currentTarget.blur();
              }
            }}
          />
        )}
        </div>
        <div className="inspector-header-actions">
          <PeakTipButton
            className={locked ? "inspector-header-icon active" : "inspector-header-icon"}
            label={locked ? "Unlock shape" : "Lock shape"}
            onClick={() => updateInspectTarget({ locked: !locked })}
          >
            {locked ? <ToolbarLockShapeIcon /> : <ToolbarUnlockShapeIcon />}
          </PeakTipButton>
          <PeakTipButton
            className={inspectTarget.hidden ? "inspector-header-icon active" : "inspector-header-icon"}
            label={inspectTarget.hidden ? "Show shape" : "Hide shape"}
            onClick={() => updateInspectTarget({ hidden: !inspectTarget.hidden })}
          >
            <ToolbarHideSelectedIcon />
          </PeakTipButton>
        </div>
      </div>

      {/* The part's steps, oldest first, right under its name. The parts inside a group live in the Parts tree. */}
      {showShallowFeatures ? (
        <div className="property-card csg-feature-tree steps-card" aria-label="Steps">
          <button
            className="property-card-header"
            type="button"
            aria-expanded={stepsOpen}
            aria-controls={`steps-${shape.id}`}
            onClick={() => setStepsOpen((open) => !open)}
          >
            <span>Steps</span>
            <ChevronUp className={stepsOpen ? "" : "collapsed"} size={25} strokeWidth={2.8} />
          </button>
          {stepsOpen ? (
            <div className="csg-feature-list" id={`steps-${shape.id}`}>
              <div className="csg-feature-row csg-step-row csg-step-start">
                <span className="csg-step-glyph" aria-hidden="true"><PartKindGlyph shape={shape} op={designTreeOp(shape)} /></span>
                <span className="csg-feature-name">{isConstructionShape(shape) ? "Construction plane" : partSteps.length > 0 ? partStepsStartLabel(shape) : inspectTarget.kind}</span>
              </div>
              {partSteps.length > 0 ? partSteps.map((step) => {
                const blocked = locked || modelTreeLocked;
                const size = partStepSize(step);
                const unit = lengthDisplayUnit(workspace).label;
                const editing = stepDraft?.id === step.id;
                const commitDraft = () => {
                  const text = (stepDraft?.value ?? "").trim();
                  setStepDraft(null);
                  // Mintr Pro: a sum makes the step's size follow the part's values.
                  if (onApplyValues && isValueExpression(text)) {
                    if (text !== step.sizeFollows) {
                      onApplyValues(
                        { ...shape, features: (shape.features ?? []).map((entry) => (entry.id === step.id ? { ...entry, sizeFollows: text } : entry)) },
                        `${partFeatureShortLabel(step)} = ${text}`,
                      );
                    }
                    return;
                  }
                  if (text === "" || text === step.sizeFollows) return;
                  const typed = Number(text);
                  if (!Number.isFinite(typed)) return;
                  const mm = displayToMillimeters(typed, workspace);
                  if (Math.abs(mm - size) > 1e-6 || step.sizeFollows) onEditPartStep?.(step.id, mm);
                };
                const followsNote = onApplyValues && step.sizeFollows
                  ? <span className="range-value-driven" data-sage-key="sum" title={`Follows ${step.sizeFollows}`} aria-label={`Follows ${step.sizeFollows}`}> ƒ</span>
                  : null;
                const label = partFeatureLabel(step, (mm) => `${formatMeasurementNumber(millimetersToDisplay(mm, workspace), workspace.accuracy)} ${unit}`);
                return (
                  <div
                    key={step.id}
                    className={`csg-feature-row csg-step-row${step.suppressed ? " suppressed" : ""}${step.failed ? " failed" : ""}`}
                    title={step.failed ? `Skipped: ${step.failed}` : undefined}
                  >
                    <span className="csg-step-glyph" aria-hidden="true"><StepKindGlyph step={step} /></span>
                    {editing ? (
                      <input
                        className="csg-feature-input"
                        type={onApplyValues ? "text" : "number"}
                        step={onApplyValues ? undefined : "any"}
                        spellCheck={false}
                        autoFocus
                        aria-label={onApplyValues ? `New size or sum for ${label}` : `New size for ${label}`}
                        value={stepDraft.value}
                        onChange={(event) => setStepDraft({ id: step.id, value: event.target.value })}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") commitDraft();
                          if (event.key === "Escape") setStepDraft(null);
                        }}
                        onBlur={commitDraft}
                      />
                    ) : onOpenPartStep && !blocked ? (
                      <button
                        type="button"
                        className="csg-feature-name csg-step-open"
                        title="Open this step in its tool, with the values it was made with"
                        onClick={() => onOpenPartStep(step.id)}
                      >
                        {label}
                        {followsNote}
                        {step.failed ? <span className="csg-feature-note"> · skipped</span> : null}
                      </button>
                    ) : (
                      <span className="csg-feature-name">
                        {label}
                        {followsNote}
                        {step.failed ? <span className="csg-feature-note"> · skipped</span> : null}
                      </span>
                    )}
                    <div className="csg-feature-actions">
                      <button
                        type="button"
                        disabled={blocked || editing}
                        title={onApplyValues ? "Change the size of this step, or type a sum for it to follow" : "Change the size of this step"}
                        onClick={() => setStepDraft({ id: step.id, value: (onApplyValues && step.sizeFollows) || formatMeasurementNumber(millimetersToDisplay(size, workspace), workspace.accuracy) })}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={blocked || !onTogglePartStep}
                        title={step.suppressed ? "Put this step back" : "Leave this step out for now"}
                        onClick={() => onTogglePartStep?.(step.id)}
                      >
                        {step.suppressed ? "On" : "Off"}
                      </button>
                      <button
                        type="button"
                        disabled={blocked || !onRemovePartStep}
                        title={onRemovePartStepsFrom ? "Remove only this step; the steps after it stay. Right-click the step in the Parts tree to remove it and the later steps together." : "Remove only this step; the steps after it stay"}
                        onClick={() => onRemovePartStep?.(step.id)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                );
              }) : null}
              {partSteps.length > 0 ? null : (shape.edgeTreatments ?? []).map((feature, index) => {
                const entry = shape.edgeTreatmentHistory?.[index];
                const canChange = Boolean(entry && entry.feature.kind === feature.kind);
                const newer = Math.max(0, (shape.edgeTreatments?.length ?? 0) - index - 1);
                const newerNote = newer > 0
                  ? `Also removes ${newer} newer edge feature${newer === 1 ? "" : "s"}`
                  : undefined;
                const blocked = locked || modelTreeLocked || !canChange;
                const name = feature.kind === "fillet"
                  ? (feature.filletProfile === "cove" ? "Concave fillet" : "Fillet")
                  : "Chamfer";
                return (
                  <div key={`edge-${index}`} className="csg-feature-row csg-step-row">
                    <span className="csg-step-glyph" aria-hidden="true">{feature.kind === "chamfer" ? <ToolbarChamferIcon /> : <ToolbarFilletIcon />}</span>
                    <span className="csg-feature-name">
                      {name} {feature.amount} mm
                      {feature.edgeCount ? ` · ${feature.edgeCount} edges` : ""}
                    </span>
                    <div className="csg-feature-actions">
                      <button
                        type="button"
                        disabled={blocked || !onEditEdgeTreatment}
                        title={canChange ? (newerNote ?? `Edit this ${name.toLowerCase()}`) : "This edge feature has no stored edit history"}
                        onClick={() => onEditEdgeTreatment?.(index)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={blocked || !onRemoveEdgeTreatment}
                        title={canChange ? (newerNote ?? `Remove this ${name.toLowerCase()}`) : "This edge feature has no stored edit history"}
                        onClick={() => onRemoveEdgeTreatment?.(index)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                );
              })}
              {holeSpec ? (
                <div className="csg-feature-row csg-step-row">
                  <span className="csg-step-glyph" aria-hidden="true"><ToolbarHoleIcon /></span>
                  <span className="csg-feature-name">
                    Hole ⌀{holeSpec.diameter}
                    {holeSpec.depthMode === "through" ? " through" : ` × ${holeSpec.depth}`}
                    {holeSpec.style === "counterbore" ? " · C’bore" : holeSpec.style === "countersink" ? " · C’sink" : ""}
                  </span>
                </div>
              ) : null}
              {pattern ? (
                <div className="csg-feature-row csg-step-row active">
                  <span className="csg-step-glyph" aria-hidden="true">{pattern.kind === "linear" ? <ToolbarLinearPatternIcon /> : <ToolbarCircularPatternIcon />}</span>
                  <span className="csg-feature-name">{patternFeatureLabel(pattern)}</span>
                  <div className="csg-feature-actions">
                    {onEditPattern ? (
                      <button type="button" disabled={locked} onClick={onEditPattern}>
                        Edit
                      </button>
                    ) : null}
                    {onDissolvePattern ? (
                      <button type="button" disabled={locked} onClick={onDissolvePattern}>
                        Dissolve
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* A thread's Kind decides solid or hole. Older files that made a screw a hole can still turn it back. */}
      {inspectTarget.kind !== "thread" || (inspectTarget.hole && !threadCanBeHole(inspectTarget)) ? (
      <div className="shape-state-card" role="group" aria-label="Shape mode">
        <button
          className={!inspectTarget.hole ? "active solid-choice" : "solid-choice"}
          onClick={() => {
            const wasHole = Boolean(inspectTarget.hole);
            updateInspectTarget(wasHole ? { hole: false } : { hole: false, color: solidColor });
            setColorOpen((open) => (wasHole ? false : !open));
          }}
          disabled={locked}
          aria-pressed={!inspectTarget.hole}
          aria-expanded={colorOpen}
        >
          <ShapeModeMark kind={inspectTarget.kind} color={solidColor} sides={inspectTarget.sides} />
          <span>Solid</span>
        </button>
        <button
          data-lesson-target="hole"
          className={inspectTarget.hole ? "active hole-choice" : "hole-choice"}
          onClick={() => {
            updateInspectTarget({ hole: true });
            setColorOpen(false);
          }}
          disabled={locked}
          aria-pressed={inspectTarget.hole}
        >
          <ShapeModeMark kind={inspectTarget.kind} hole sides={inspectTarget.sides} />
          <span>Hole</span>
        </button>
      </div>
      ) : null}

      {measure ? (
        <p className="shape-measure-line" aria-label="Solid volume and area">
          <span>{formatVolumeWithMilliliters(measure.volume, workspace.accuracy)}</span>
          {" · "}
          <span>Area {formatMeasurementNumber(measure.area, workspace.accuracy)} mm²</span>
        </p>
      ) : null}


      {isLaserDesign(workspace) && !inspectTarget.hole ? (
        <div className="laser-job-card">
          <div className="laser-job-choices" role="radiogroup" aria-label="What the laser does">
            {LASER_JOBS.map((job) => {
              const active = (inspectTarget.laserJob ?? "cut") === job;
              return (
                <button
                  key={job}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`laser-job-${job}${active ? " active" : ""}`}
                  data-sage-key="laser-job"
                  disabled={locked}
                  onClick={() => updateInspectTarget({ laserJob: job === "cut" ? undefined : job })}
                >
                  <span className="laser-job-swatch" aria-hidden="true" />
                  {LASER_JOB_LABEL[job]}
                </button>
              );
            })}
          </div>
          <p>{LASER_JOB_HINT[inspectTarget.laserJob ?? "cut"]}</p>
          {laserSource ? (
            <div className={`laser-source-row${laserSource.changed ? " changed" : ""}`}>
              <span>
                {laserSource.missing
                  ? <>From <strong>{laserSource.designName}</strong>, which is no longer here.</>
                  : laserSource.changed
                    ? <><strong>{laserSource.designName}</strong> has changed since these parts were made.</>
                    : <>Made from <strong>{laserSource.designName}</strong>.</>}
              </span>
              {laserSource.missing ? null : (
                <button type="button" onClick={laserSource.onUpdate} disabled={laserSource.busy || locked} aria-busy={laserSource.busy}>
                  {laserSource.busy ? "Updating…" : "Update from model"}
                </button>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {colorOpen ? (
        <div className="color-card" aria-label="Shape color">
          <div className="color-card-header">
            <span>Color</span>
            <span className="color-value">{draftColor.toUpperCase()}</span>
          </div>
          <div className="color-grid">
            {SOLID_COLORS.map((color) => (
              <PeakTipButton
                key={color}
                className={solidColor.toLowerCase() === color.toLowerCase() && !inspectTarget.hole ? "selected" : ""}
                label={color.toUpperCase()}
                aria-label={`Set color ${color}`}
                style={{ "--shape-swatch": color } as CSSProperties}
                disabled={locked}
                onClick={() => {
                  updateInspectTarget({ color, hole: false });
                  setColorOpen(false);
                }}
              />
            ))}
            <PeakTipLabel className={locked ? "custom-color disabled" : "custom-color"} label="Custom color">
              <input
                type="color"
                value={draftColor}
                disabled={locked}
                onFocus={() => {
                  colorPickingRef.current = true;
                  onInteractionActiveChange?.(true);
                }}
                onBlur={() => {
                  colorPickingRef.current = false;
                  onInteractionActiveChange?.(false);
                }}
                onInput={(event) => {
                  const next = event.currentTarget.value;
                  setDraftColor(next);
                  updateInspectTarget({ color: next, hole: false });
                }}
                onChange={(event) => {
                  // Commit on change, but keep the color card mounted so the native
                  // picker is not torn down while dragging through the spectrum.
                  const next = event.currentTarget.value;
                  setDraftColor(next);
                  updateInspectTarget({ color: next, hole: false });
                }}
              />
              <span>Custom</span>
            </PeakTipLabel>
          </div>
        </div>
      ) : null}

      {sizeProperties.length > 0 || canScale ? (
        <div className="property-card shape-size-card" aria-label="Size">
          <div className="property-list">
            {sizeProperties.map(renderProperty)}
            {(() => {
              // Turned parts keep their own Length / Width / Height above; this is the room they take up now.
              const yaw = ((inspectTarget.rotation ?? 0) % 180 + 180) % 180;
              const tilted = Math.abs(inspectTarget.rotationX ?? 0) % 360 > 1e-6 || Math.abs(inspectTarget.rotationZ ?? 0) % 360 > 1e-6;
              if (sizeProperties.length === 0 || (!tilted && yaw < 1e-6)) return null;
              const box = meshAabb(inspectTarget);
              const unit = lengthDisplayUnit(workspace).label;
              const show = (mm: number) => formatMeasurementNumber(millimetersToDisplay(mm, workspace), workspace.accuracy);
              return (
                <p className="shape-size-world" title="Length × Width × Height of the space the turned part takes up on the workplane">
                  Turned, it takes up {show(box.maxZ - box.minZ)} × {show(box.maxX - box.minX)} × {show(box.maxY - box.minY)} {unit}
                </p>
              );
            })()}
            {canScale ? (
              <div className="proportion-row">
                {coupledKind ? null : (
                  <button
                    type="button"
                    className={keepProportions ? "active" : ""}
                    aria-pressed={keepProportions}
                    disabled={locked}
                    onClick={() => {
                      setKeepProportions((on) => {
                        const next = !on;
                        try {
                          window.localStorage.setItem("mintr.keepProportions", next ? "1" : "0");
                        } catch {
                          // The lock still applies for this visit.
                        }
                        return next;
                      });
                    }}
                  >
                    Keep proportions
                  </button>
                )}
                <label>
                  Scale
                  <input
                    type="number"
                    inputMode="decimal"
                    min={1}
                    max={1000}
                    step={1}
                    value={scalePercent}
                    disabled={locked}
                    aria-label="Scale by percent"
                    onChange={(event) => setScalePercent(event.currentTarget.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.currentTarget.blur();
                    }}
                  />
                  %
                </label>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => {
                    const ratio = Number(scalePercent) / 100;
                    const patch = uniformScalePatch(inspectTarget, ratio);
                    if (!patch) return;
                    updateInspectTarget(patch, { resizeAxis: "height" });
                  }}
                >
                  Apply
                </button>
              </div>
            ) : null}
            {coupledNote ? <p className="proportion-note">{coupledNote}</p> : null}
          </div>
        </div>
      ) : null}

      {onApplyValues ? (
        <ValuesCard
          unitMm={unitMm}
          values={shape.values ?? []}
          locked={Boolean(shape.locked)}
          problems={[...new Set([...valueProblems(shape, unitMm), ...(valueRebuildProblems ?? [])])]}
          onSlide={onPreviewValues && valuesChangeIsInstant(shape) ? (next) => onPreviewValues({ ...shape, values: next }) : undefined}
          onChange={(next, message, renamed) => {
            const withList = { ...shape, values: next.length ? next : undefined };
            onApplyValues(renamed ? renameValueInShape(withList, renamed.from, renamed.to) : withList, message);
          }}
        />
      ) : shapeCarriesProValues(shape) ? (
        <p className="values-card-pro-note">{PRO_VALUES_NOTE}</p>
      ) : null}

      {smoothControls && shape.smooth && !feature ? (
        <SmoothCard spec={shape.smooth} controls={smoothControls} locked={locked} workspace={workspace} renderProperty={renderProperty} />
      ) : null}

      {onEditSketch ? (
        <button className="edit-sketch-button" type="button" disabled={locked} onClick={onEditSketch}>
          Edit sketch
        </button>
      ) : null}

      {sketchDimensions?.length && onEditSketchDimension ? (
        <div className="sketch-inspector-dimensions" aria-label="Sketch dimensions">
          <strong>Sketch dimensions</strong>
          {sketchDimensions.map((dimension) => (
            <button
              key={dimension.id}
              type="button"
              disabled={locked || !dimension.driving || !onEditSketchDimension}
              onClick={() => {
                if (!onEditSketchDimension || !dimension.driving) return;
                setDimensionDialog({ id: dimension.id, value: Math.abs(dimension.value), expression: dimension.expression, angle: dimension.kind === "angular" });
              }}
            >
              {sketchDimensionText(dimension)}
              {dimension.expression && isValueExpression(dimension.expression) ? <span className="sketch-dimension-sum"> = {dimension.expression}</span> : null}
            </button>
          ))}
        </div>
      ) : null}

      {inspectTarget.importedMesh && inspectTarget.kind !== "loft" && !feature && onReduceTriangles ? (
        <div className="mesh-reduce">
          <p className="mesh-reduce-count">
            Triangles: {(inspectTarget.importedMesh.triangleCount || sourceTriangleCount).toLocaleString()}
            <span className="mesh-reduce-size"> · about {Math.max(0.1, Number(stlMegabytes(inspectTarget.importedMesh.triangleCount || sourceTriangleCount).toFixed(1)))} MB as an STL</span>
          </p>
          {reduceOpen ? (
            <>
              <label className="mesh-reduce-slider">
                <span>Keep {keepPercent}% detail</span>
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={keepPercent}
                  disabled={locked || reducing}
                  onChange={(event) => setKeepPercent(Number(event.currentTarget.value))}
                />
              </label>
              <p className="mesh-reduce-note">
                Target {Math.max(12, Math.round(sourceTriangleCount * keepPercent / 100)).toLocaleString()} triangles. Large faces become large triangles so the file shrinks. Small parts and sharp edges stay so the engraving still reads as the movement.
                {inspectTarget.importedMesh.brepStep ? " Exact STEP export still uses the saved solid." : ""}
              </p>
              <button
                className="inspector-action-button"
                type="button"
                disabled={locked || reducing || keepPercent >= 100}
                onClick={() => {
                  setReducing(true);
                  void Promise.resolve(onReduceTriangles(keepPercent / 100)).finally(() => {
                    setReducing(false);
                    setReduceOpen(false);
                  });
                }}
              >
                <span>{reducing ? "Reducing…" : "Apply"}</span>
              </button>
              <button className="inspector-action-button" type="button" disabled={reducing} onClick={() => setReduceOpen(false)}>
                <span>Cancel</span>
              </button>
            </>
          ) : (
            <>
            <PeakTipButton
              className="inspector-action-button"
              label="Reduce File Size"
              description={TOOL_DESCRIPTIONS.reduceFileSize}
              disabled={locked}
              onClick={() => setReduceOpen(true)}
            >
              <span>Reduce File Size</span>
            </PeakTipButton>
              <p className="mesh-reduce-scope">(For STL exports only)</p>
            </>
          )}
        </div>
      ) : null}

      {canSeparateParts && onSeparateParts ? (
        <button className="inspector-action-button" type="button" disabled={locked} onClick={onSeparateParts}>
          <Split size={17} strokeWidth={2.5} />
          <span>Separate Parts</span>
        </button>
      ) : null}

      {onMakeMatchingThread && canMakeMatchingTappedHole(shape) ? (
        <button className="inspector-action-button" type="button" onClick={onMakeMatchingThread}>
          <Copy size={17} strokeWidth={2.5} />
          <span>Make matching hole</span>
        </button>
      ) : null}

      {canSplitForPrintBed && onSplitForPrintBed && shape.kind === "gridfinityBaseplate" ? (
        <PeakTipButton
          className="inspector-action-button"
          type="button"
          label="Split for print bed"
          description={TOOL_DESCRIPTIONS.gridfinitySplit}
          disabled={locked}
          onClick={onSplitForPrintBed}
        >
          <Split size={17} strokeWidth={2.5} />
          <span>Split for Print Bed</span>
        </PeakTipButton>
      ) : null}

      {detailProperties.length + patternRows.length + placeRows.length > 0 ? (
      <div className="property-card">
        <button
          className="property-card-header"
          type="button"
          aria-expanded={propertiesOpen}
          aria-controls={`properties-${shape.id}`}
          onClick={() => setPropertiesOpen((open) => !open)}
        >
          <span>Properties</span>
          <ChevronUp className={propertiesOpen ? "" : "collapsed"} size={25} strokeWidth={2.8} />
        </button>
        {propertiesOpen ? (
          <div className="property-list" id={`properties-${shape.id}`}>
            {detailProperties.map(renderProperty)}
            {patternRows.length > 0 ? <h4 className="property-section-heading">Pattern</h4> : null}
            {patternRows.map(renderProperty)}
            {placeRows.length > 0 ? <h4 className="property-section-heading">Place in group</h4> : null}
            {placeRows.map(renderProperty)}
          </div>
        ) : null}
      </div>
      ) : null}

      {reshapeRows.length > 0 ? (
        <div className={`property-card reshape-card${inspectTarget.reshape ? " reshape-card--active" : ""}`}>
          <button
            className="property-card-header"
            type="button"
            aria-expanded={reshapeOpen}
            aria-controls={`reshape-${inspectTarget.id}`}
            data-sage-key="reshape"
            onClick={() => setReshapeOpen((open) => !open)}
          >
            <span className="reshape-card-title">
              <Spline size={18} strokeWidth={2.4} aria-hidden="true" />
              Reshape
              {inspectTarget.reshape ? <span className="reshape-card-badge">On</span> : null}
            </span>
            <ChevronUp className={reshapeOpen ? "" : "collapsed"} size={25} strokeWidth={2.8} />
          </button>
          {reshapeOpen ? (
            <div className="property-list" id={`reshape-${inspectTarget.id}`}>
              {reshapeRows.map(renderProperty)}
              {inspectTarget.reshape ? (
                <button
                  className="inspector-action-button reshape-plain-button"
                  type="button"
                  disabled={locked}
                  onClick={() => updateInspectTarget({ reshape: undefined })}
                >
                  Back to plain
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {dimensionDialog ? (
        <InlineValueDialog
          title="Edit sketch dimension"
          fields={[{
            key: "value",
            label: onApplyValues ? "Dimension value or sum" : "Dimension value",
            value: dimensionDialog.expression ?? String(dimensionDialog.value),
            unit: dimensionDialog.angle ? "°" : "mm",
            min: 0,
            inputMode: onApplyValues ? "text" : "decimal",
          }]}
          confirmLabel="Apply"
          onCancel={() => setDimensionDialog(null)}
          onConfirm={(values) => {
            const text = (values.value ?? "").trim();
            const { id, expression } = dimensionDialog;
            setDimensionDialog(null);
            // Mintr Pro: a sum (or a number over a sum) is kept with the sketch, and values drive it.
            const ownerId = sketchFeature?.id;
            const sketchOwner = ownerId === shape.id ? shape : shape.groupedShapes?.find((child) => child.id === ownerId);
            if (onApplyValues && sketchOwner?.sketchDoc && text && (isValueExpression(text) || expression)) {
              const withSum = (owner: WorkplaneShape): WorkplaneShape => ({
                ...owner,
                sketchDoc: owner.sketchDoc
                  ? { ...owner.sketchDoc, dimensions: owner.sketchDoc.dimensions.map((dimension) => (dimension.id === id ? { ...dimension, expression: text } : dimension)) }
                  : owner.sketchDoc,
              });
              const nextBody = sketchOwner.id === shape.id
                ? withSum(shape)
                : { ...shape, groupedShapes: (shape.groupedShapes ?? []).map((child) => (child.id === sketchOwner.id ? withSum(child) : child)) };
              onApplyValues(nextBody, `Sketch size = ${text}`);
              return;
            }
            const value = parseDimensionEntry(text, dimensionDialog.value);
            if (value !== null && Number.isFinite(value) && value > 0) onEditSketchDimension?.(id, value);
          }}
        />
      ) : null}
    </aside>
  );
}

export function SnapGridControl({
  snap,
  snapOpen,
  onSnapChange,
  onSnapOpenChange,
}: {
  snap: GridSize;
  snapOpen: boolean;
  onSnapChange: Dispatch<SetStateAction<GridSize>>;
  onSnapOpenChange: Dispatch<SetStateAction<boolean>>;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const menuPresence = useChromePresence(snapOpen);

  useEffect(() => {
    if (!snapOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      onSnapOpenChange(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onSnapOpenChange(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [onSnapOpenChange, snapOpen]);

  return (
    <div className="snap-row" ref={rootRef}>
      <span>Snap Grid</span>
      <button
        type="button"
        className="snap-select"
        aria-haspopup="listbox"
        aria-expanded={snapOpen}
        onClick={() => onSnapOpenChange((value) => !value)}
      >
        {snap}
        <ChevronDown size={12} fill="currentColor" />
      </button>
      {menuPresence.mounted ? (
        <div className={`snap-menu${menuPresence.closing ? " is-closing" : ""}`} role="listbox" aria-label="Snap grid size">
          {GRID_SIZES.map((size) => (
            <button
              key={size}
              type="button"
              role="option"
              aria-selected={size === snap}
              className={size === snap ? "selected" : ""}
              onClick={() => {
                onSnapChange(size);
                onSnapOpenChange(false);
              }}
            >
              {size}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function RangeProperty({
  label,
  value,
  min,
  max,
  typedMax,
  step = 0.01,
  hint,
  centerDetent,
  workspace,
  disabled,
  onChange,
  onInteractionActiveChange,
  expression,
  expressionProblem,
  onExpression,
  onReleaseExpression,
  onMakeValue,
}: RangePropertyConfig & {
  workspace: WorkplaneWorkspaceSettings;
  disabled?: boolean;
  onInteractionActiveChange?: (active: boolean) => void;
  /** Mintr Pro: the sum this setting follows, and why it cannot follow it. */
  expression?: string;
  expressionProblem?: string | null;
  /** Mintr Pro: typed text with value names in it makes the setting follow that sum. */
  onExpression?: (text: string) => void;
  /** A plain number typed over a sum: the setting stops following it. */
  onReleaseExpression?: (value: number) => void;
  /** Mintr Pro: turn this setting's number into a named value it follows. */
  onMakeValue?: () => void;
}) {
  const allowsAboveSliderMax = label === "Length" || label === "Width" || label === "Height";
  const typedCeiling = typedMax ?? (allowsAboveSliderMax ? TYPED_DIMENSION_MAX_MM : max);
  const isLength = propertyUsesLengthUnit(label);
  const isAngle = propertyUsesDegreeUnit(label);
  const accuracy = workspace.accuracy;
  const actualValue = Math.max(min, Number.isFinite(value) ? value : min);
  const controlValue = isLength ? millimetersToDisplay(actualValue, workspace) : actualValue;
  const controlMin = isLength ? millimetersToDisplay(min, workspace) : min;
  const controlMax = isLength ? millimetersToDisplay(max, workspace) : max;
  const controlStep = isLength ? displayStepFromMillimeters(step, workspace) : step;
  const sliderValue = clamp(controlValue, controlMin, controlMax);
  const position = ((sliderValue - controlMin) / Math.max(Number.EPSILON, controlMax - controlMin)) * 100;
  const [editing, setEditing] = useState(false);
  const displayText = formatPropertyNumber(controlValue, accuracy, controlStep);
  const [draft, setDraft] = useState(displayText);
  // Text shown when the field took focus. Tabbing through must not commit the
  // rounded display value (0.79 in → 20.066 mm) or push a history entry.
  const focusTextRef = useRef(displayText);
  const cancelCommitRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useBlurOnOutsidePress(inputRef);
  const unit = isLength ? lengthDisplayUnit(workspace).label : isAngle ? "°" : null;
  useEffect(() => {
    if (!editing) {
      setDraft(displayText);
    }
  }, [displayText, editing]);
  const toModelValue = (nextValue: number) => isLength ? displayToMillimeters(nextValue, workspace) : nextValue;
  const boundTyped = (nextValue: number) => clamp(nextValue, min, typedCeiling);
  const withCenterDetent = (nextValue: number) => {
    const bounded = clamp(nextValue, min, max);
    return centerDetent && Math.abs(bounded) <= 3 ? 0 : bounded;
  };
  const commitDraft = () => {
    setEditing(false);
    if (cancelCommitRef.current) {
      cancelCommitRef.current = false;
      return;
    }
    const text = draft.trim();
    // Blank or unparsable text (cleared field, "10 mm", "12,5") reverts instead
    // of collapsing the shape to the minimum; unchanged text is not a change.
    if (text === "" || text === focusTextRef.current) return;
    // A size with its own unit ("50mm", "2in") is millimeters already, whatever this box shows.
    const typed = parseDimensionEntryWithUnit(text, controlValue);
    if (onExpression && !typed && isValueExpression(text)) {
      onExpression(text);
      return;
    }
    if (!typed || !Number.isFinite(typed.value)) return;
    const modelValue = typed.unitGiven ? typed.value : toModelValue(typed.value);
    // A size cannot be zero or negative: "-5" used to make a 0.01 mm sliver. Revert instead,
    // as the size label in the 3D view does.
    if (min > 0 && modelValue <= 0) return;
    if (expression && onReleaseExpression) {
      onReleaseExpression(boundTyped(modelValue));
      return;
    }
    onChange(boundTyped(modelValue));
  };
  const handleSliderChange = (nextValue: number) => {
    const next = clamp(Number.isFinite(nextValue) ? nextValue : controlMin, controlMin, controlMax);
    const modelValue = withCenterDetent(toModelValue(next));
    onChange(modelValue);
    setDraft(formatPropertyNumber(isLength ? millimetersToDisplay(modelValue, workspace) : modelValue, accuracy, controlStep));
  };
  return (
    <label
      className="range-property"
      data-lesson-target={label === "Width" || label === "Length" ? "size" : undefined}
      style={{ "--slider-pos": `${position}%` } as CSSProperties}
    >
      <span className="range-property-header">
        <span className="range-property-name">{label}</span>
        <span className="range-value-control">
          <input
            ref={inputRef}
            type="text"
            inputMode={numberInputMode(Boolean(onExpression))}
            value={editing ? draft : formatPropertyNumber(controlValue, accuracy, controlStep)}
            disabled={disabled}
            title={expression ? `= ${expression}` : undefined}
            onFocus={() => {
              // A setting that follows a sum shows the sum while it is being changed.
              const startText = expression ?? displayText;
              focusTextRef.current = startText;
              cancelCommitRef.current = false;
              setDraft(startText);
              setEditing(true);
            }}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onBlur={commitDraft}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.currentTarget.blur();
              } else if (event.key === "Escape") {
                cancelCommitRef.current = true;
                setDraft(displayText);
                event.currentTarget.blur();
              }
            }}
          />
          {unit ? <span className="range-value-unit">{unit}</span> : null}
          {expression ? (
            <span className="range-value-driven" data-sage-key="sum" title={`Follows ${expression}`} aria-label={`Follows ${expression}`}>ƒ</span>
          ) : onMakeValue ? (
            <button
              type="button"
              className="range-value-make"
              data-sage-key="make this a value"
              title="Make this a value"
              aria-label={`Make ${label} a value`}
              disabled={disabled}
              onClick={(event) => {
                event.preventDefault();
                onMakeValue();
              }}
            >
              ƒ
            </button>
          ) : null}
        </span>
      </span>
      <div className={`range-control${centerDetent ? " has-center-index" : ""}`}>
        <ThumbRangeInput
          min={controlMin}
          max={controlMax}
          step={isAngle ? "any" : controlStep}
          value={sliderValue}
          disabled={disabled || Boolean(expression)}
          onDragActiveChange={onInteractionActiveChange}
          onValueChange={handleSliderChange}
        />
      </div>
      {expression && expressionProblem ? <span className="range-property-hint range-property-problem">{expressionProblem}</span> : null}
      {hint ? <span className="range-property-hint">{hint}</span> : null}
    </label>
  );
}

function SmoothCard({
  spec,
  controls,
  locked,
  workspace,
  renderProperty,
}: {
  spec: SmoothSpec;
  controls: SmoothInspectorControls;
  locked: boolean;
  workspace: WorkplaneWorkspaceSettings;
  renderProperty: (property: ShapePropertyConfig) => ReactNode;
}) {
  const unit = lengthDisplayUnit(workspace);
  const touchCopy = useTouchText();
  const size = (mm: number) => formatMeasurementNumber(millimetersToDisplay(mm, workspace), workspace.accuracy);
  const settings: ShapePropertyConfig[] = [
    {
      type: "select",
      label: "Smoothness",
      // Each step up is finer and has more points to pull; the pulls already made stay.
      value: String(Math.max(0, Math.min(2, spec.detail ?? 0)) + 1),
      options: ["1", "2", "3"],
      onChange: (value) => controls.onChange({ detail: Number(value) - 1, level: 3 }),
    },
    {
      type: "select",
      label: "Start from",
      // The exact shape keeps its edges sharp, so nothing moves until a point is pulled.
      value: spec.keepEdges ? "Exact shape" : "Rounded",
      options: ["Exact shape", "Rounded"],
      onChange: (value) => controls.onChange({ keepEdges: value === "Exact shape" }),
    },
    ...(controls.hasFlatBottom && !spec.keepEdges
      ? [{
        type: "select" as const,
        label: "Bottom",
        value: spec.keepBottomFlat === false ? "Rounded" : "Flat on the bed",
        options: ["Flat on the bed", "Rounded"],
        onChange: (value: string) => controls.onChange({ keepBottomFlat: value !== "Rounded" }),
      }]
      : []),
    {
      label: "Soft radius",
      value: spec.softRadius ?? 0,
      min: 0,
      max: 60,
      step: 0.5,
      hint: "Pulling a point also pulls the points this close to it, fading out. 0 moves only the points you picked.",
      onChange: (softRadius) => controls.onChange({ softRadius }),
    },
    {
      type: "select",
      label: "Mirror",
      value: SMOOTH_MIRROR_LABELS[spec.mirror ?? "off"],
      options: Object.values(SMOOTH_MIRROR_LABELS),
      onChange: (value) => controls.onChange({ mirror: value === SMOOTH_MIRROR_LABELS.x ? "x" : value === SMOOTH_MIRROR_LABELS.z ? "z" : undefined }),
    },
  ];
  const center = controls.selectionCenter;
  const axisNames = ["X", "Y", "Z"] as const;
  return (
    <div className="property-card smooth-card" aria-label="Smooth">
      {settings.map(renderProperty)}
      <p className="smooth-card-hint">
        Smoothed. The blocks inside are {size(controls.blocks.width)} × {size(controls.blocks.depth)} × {size(controls.blocks.height)} {unit.label}.
      </p>
      <button className="inspector-action-button" type="button" disabled={locked || controls.preparing} onClick={controls.onToggleEdit}>
        {controls.preparing ? "Preparing points…" : controls.editing ? "Done editing points" : "Edit points"}
      </button>
      {controls.editing ? (
        <>
          <p className="smooth-card-hint">
            {controls.pickingFace
              ? touchCopy("Click a flat face of the part to keep it exactly as it is, or a kept face to free it. Esc cancels.")
              : controls.selectedCount === 0
                ? touchCopy(
                  "Click a point, Shift-click several, or Alt-drag a box around them, then drag. Hold Shift while dragging to keep to one direction.",
                  "Tap points to pick them, then drag. Tap empty space to start again.",
                )
                : `${controls.selectedCount} ${controls.selectedCount === 1 ? "point" : "points"} selected. Drag to pull, or type where ${controls.selectedCount === 1 ? "it goes" : "their middle goes"}.`}
          </p>
          {renderProperty({
            type: "select",
            label: "Drag",
            value: controls.dragInOut ? "In and out" : "Free",
            options: ["Free", "In and out"],
            hint: controls.dragInOut
              ? "Points move straight out of the surface or push in."
              : touchCopy("Points move freely. Hold Ctrl while dragging to pull straight in and out.", "Points move freely."),
            onChange: (value) => controls.onDragInOutChange(value === "In and out"),
          })}
          {center
            ? axisNames.map((name, axis) => renderProperty({
              type: "text",
              label: `Point ${name}`,
              value: formatMeasurementNumber(millimetersToDisplay(center[axis], workspace), workspace.accuracy),
              maxLength: 12,
              onChange: (value) => {
                const typed = Number(value);
                if (Number.isFinite(typed)) controls.onMoveSelection(axis as 0 | 1 | 2, displayToMillimeters(typed, workspace));
              },
            }))
            : null}
          {controls.canMakeSharp || controls.canMakeSmooth ? (
            <div className="smooth-card-row">
              <button className="inspector-action-button" type="button" disabled={locked || !controls.canMakeSharp} onClick={controls.onMakeSharp}>
                Make edge sharp
              </button>
              <button className="inspector-action-button" type="button" disabled={locked || !controls.canMakeSmooth} onClick={controls.onMakeSmooth}>
                Make edge smooth
              </button>
            </div>
          ) : null}
          <button className="inspector-action-button" type="button" disabled={locked} aria-pressed={controls.pickingFace} onClick={controls.onPickFace}>
            {controls.pickingFace ? "Cancel" : controls.keptFaces > 0 ? `Keep a face flat (${controls.keptFaces} kept)` : "Keep a face flat"}
          </button>
          {(spec.tugs?.length ?? 0) > 0 || (spec.creases?.length ?? 0) > 0 ? (
            <button className="inspector-action-button" type="button" disabled={locked} onClick={controls.onResetPoints}>
              Reset points
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function TextProperty({
  label,
  value,
  maxLength = 24,
  multiline = false,
  hint,
  disabled,
  onChange,
}: TextPropertyConfig & { disabled?: boolean }) {
  const [draft, setDraft] = useState(value);
  const cancelRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  useBlurOnOutsidePress(multiline ? areaRef : inputRef);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  // Commit once per edit, not per keystroke: typing "Bracket" used to record
  // seven undo steps and seven autosaves.
  const commit = () => {
    if (cancelRef.current) {
      cancelRef.current = false;
      setDraft(value);
      return;
    }
    const committed = multiline
      ? draft.split(/\r?\n/).map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n")
      : draft.replace(/\s+/g, " ").trim();
    if (!committed) {
      const fallback = value.trim() || (label === "Name" ? "Shape" : draft);
      setDraft(fallback);
      if (fallback !== value) {
        onChange(fallback);
      }
      return;
    }
    if (committed !== draft) {
      setDraft(committed);
    }
    if (committed !== value) {
      onChange(committed);
    }
  };

  if (multiline) {
    const lines = Math.min(10, Math.max(3, draft.split("\n").length + 1));
    return (
      <label className="text-property">
        <span>{label}</span>
        <textarea
          ref={areaRef}
          value={draft}
          rows={lines}
          disabled={disabled}
          maxLength={maxLength}
          spellCheck={false}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              event.currentTarget.blur();
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              cancelRef.current = true;
              event.currentTarget.blur();
            }
          }}
          onChange={(event) => {
            setDraft(event.currentTarget.value.slice(0, maxLength));
          }}
        />
        {hint ? <span className="range-property-hint">{hint}</span> : null}
      </label>
    );
  }

  return (
    <label className="text-property">
      <span>{label}</span>
      <input
        ref={inputRef}
        type="text"
        value={draft}
        disabled={disabled}
        maxLength={maxLength}
        spellCheck={false}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            cancelRef.current = true;
            event.currentTarget.blur();
          }
        }}
        onChange={(event) => {
          setDraft(event.currentTarget.value.slice(0, maxLength));
        }}
      />
    </label>
  );
}

function SelectProperty({ label, value, options, hint, disabled, onChange }: SelectPropertyConfig & { disabled?: boolean }) {
  return (
    <label className="select-property">
      <span>{label}</span>
      <select value={value} disabled={disabled} onChange={(event) => onChange(event.currentTarget.value)}>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      {hint ? <span className="range-property-hint">{hint}</span> : null}
    </label>
  );
}
