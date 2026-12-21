"use client";

import { Download, LoaderCircle, X } from "lucide-react";
import type { ManifoldToplevel } from "manifold-3d";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { ADDITION, Brush, Evaluator, HOLLOW_INTERSECTION, INTERSECTION, SUBTRACTION, type CSGOperation } from "three-bvh-csg";
import * as THREE from "three";
import { TextGeometry } from "three/examples/jsm/geometries/TextGeometry.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clearManifoldRuntimeCache, getManifoldRuntime, manifoldRuntimeIfReady } from "@/lib/manifoldRuntime";
import { buildToolboxLabelSetReport, toolboxLabelSetNotice } from "@/lib/toolboxLabel";
import { buildPictureKeychain, defaultPictureKeychainSpec, encodeDrawing, pictureKeychainNotice } from "@/lib/pictureKeychain";
import { simplifiedImportedShapePatch } from "@/lib/meshSimplify";
import {
  curveSidesForShape,
  curvedDisplayTessellation,
  modifierPreviewQualityForDisplay,
  resolveHollowCylinderSegments,
  resolveIcosahedronDetail,
  resolveShapeSides,
  resolveShapeSteps,
  setActiveDisplayQuality,
  withDisplayQuality,
} from "@/lib/displayTessellation";
import { roofAnglesFromProfile } from "@/lib/roofGeometry";
import { sphereTessellation } from "@/lib/sphereTessellation";
import { addCustomFont, DEFAULT_TEXT_FONT, resolveTextFont, textFontCurveSegments } from "@/lib/textFonts";
import {
  ToolbarExportIcon,
  ToolbarImportIcon,
} from "./icons";
import { SKETCH_EXTRUDE_PREVIEW_ID, WorkplaneViewport } from "./WorkplaneViewport";
import {
  canTextureShape,
  holdSurfaceTextures,
  printMeshForShape,
  setSurfaceTextureScene,
  surfaceTexturesReady,
  withHeldTextures,
  type HeldTextures,
  textureFaceOf,
  centredStamp,
  pointOnStamp,
} from "@/lib/texture/texturedShape";
import {
  defaultSurfaceTexture,
  MAX_TEXTURE_FACE_PICKS,
  normalizeSurfaceTexture,
  SURFACE_TEXTURE_LIMITS,
  type SurfaceTexture,
} from "@/lib/texture/surfaceTexture";
import { facePickFromWorld } from "@/lib/texture/textureFrame";
import { SketchWorkspace, type SketchMeasurement, type SketchSelection, type SketchTool } from "./SketchWorkspace";
import { HistoryPanel } from "./workplane/HistoryPanel";
import { ToolbarFlow } from "./workplane/ToolbarFlow";
import { ShapeModeMark } from "./workplane/ShapeModeMark";
import { classifySketchExtrude } from "@/lib/sketchExtrudeSwatch";
import { EdgeModifierPanel } from "./workplane/EdgeModifierPanel";
import { PushPullPanel } from "./workplane/PushPullPanel";
import { ShellPanel } from "./workplane/ShellPanel";
import { FacePanel } from "./workplane/FacePanel";
import { SplitPanel } from "./workplane/SplitPanel";
import { TextureExportNote, TexturePanel } from "./workplane/TexturePanel";
import { CircularPatternPanel } from "./workplane/CircularPatternPanel";
import { LinearPatternPanel } from "./workplane/LinearPatternPanel";
import { PlacementRulerPanel } from "./workplane/PlacementRulerPanel";
import { ExportSuccessOverlay, type ExportSuccessPayload } from "./workplane/ExportSuccessOverlay";
import { InlineValueDialog } from "./workplane/InlineValueDialog";
import { ActiveToolChip } from "./workplane/ActiveToolChip";
import { useTouchText } from "@/lib/touchText";
import {
  canonicalizeShape,
  cleanNearZero,
  cleanRotationDegrees,
  fallbackSolidColor,
  mirroredAxisCount,
  mirrorSign,
  normalizeDegrees,
  preservesEdgeTreatmentSize,
  resizedImportedMeshPositions,
  serializeShapesForSync,
  coneUnitBaseScale,
  coneUnitTopScale,
  shapeDepth,
  shapeWidth,
  threadedHoleSpec,
  withHoleMode,
  workplaneShapesEqual,
} from "@/lib/workplaneShapes";
import {
  cloneShapesForPaste,
  pasteOffsetSteps,
  readShapeClipboard,
  readSharedClipboard,
  SHARED_CLIPBOARD_STORAGE_KEY,
  duplicateShapeWithFreshIds,
  writeShapeClipboard,
} from "@/lib/shapeClipboard";
import { TinkercadBookmark } from "@/components/workplane/TinkercadBookmark";
import { readTinkercadClipboard, readTinkercadSystemClipboard, tinkercadSkippedNotice, tinkercadToShapes, type TinkercadPayload } from "@/lib/tinkercadImport";
import {
  type BooleanCleanupOptions,
  bumpCsgVersion,
  cleanupBooleanPositions,
  csgTreeContainsId,
  faceHoleCutDepthMm,
  faceSketchHoleCutterMm,
  findCsgBodyOwningLeaf,
  findShapeInTree,
  inferCsgOp,
  markCsgClean,
  migrateShapesCsg,
  replaceLeafInCsgTree,
  setCsgChildSuppressed,
  expandBooleanOperands,
  filterCoplanarDisplayEdges,
  pickGroupToUngroup,
  withCsgMeta,
} from "@/lib/csgTree";
import type { CsgOp, PartFeature } from "@/types/sketchforge";
import { bakeCadMetadataForShapeTransform, cadBrepTransformForShape, cadModifierPrimitiveForAnalyticBox, cadModifierPrimitiveForAnalyticCone, cadModifierPrimitiveForAnalyticCylinder, cadModifierPrimitiveForAnalyticPolygon, cadModifierPrimitiveForBakedShape, cadModifierPrimitiveForExactKind, exactModifierBrep } from "@/lib/cadBakeMetadata";
import { hasOneToOneCadComponentMapping } from "@/lib/cadModifierGroups";
import {
  CAD_MODIFIER_MAX_SHARP_ANGLE,
  cadModifierRequestTimeoutMs,
  cadModifierTimeoutMessage,
  cadModifierWorkerFailureMessage,
  type CadModifierRequestPhase,
} from "@/lib/cadModifierRuntime";
import { cadFailureCopy } from "@/lib/cadFailureCopy";
import { prefersReducedMotion } from "@/lib/chromePresence";
import { PUSH_PULL_APPLY_EPSILON, PUSH_PULL_COMMIT_MS, pushPullHistoryLabel } from "@/lib/pushPullGeometry";
import { createCadPreviewQueue } from "@/lib/cadPreviewQueue";
import { hardwareProfile } from "@/lib/desktopHardware";
import {
  bakeImportedBrepStepsForSave,
  importedBrepStepsAwaitingSave,
  withBakedImportedBrepSteps,
} from "@/lib/importedBrepSource";
import { meshDataToTransfer, runManifoldBooleanInWorker, warmManifoldBooleanWorker } from "@/lib/manifoldBooleanClient";
import { cloneWorkplaneShapeSnapshot, compactEdgeTreatmentHistory, edgeTreatmentAppliedFrame, lastEditableEdgeTreatment, restoreShapeBeforeEdgeTreatment } from "@/lib/edgeTreatmentHistory";
import { appendEditorHistorySnapshot, designKindAtHistoryIndex, designKindHistoryEntry, editorHistoryEntry, expandHistoryShapes, groupingMotionForSceneChange, historyShapeMissingTessellation, historyShapeNeedsRemesh, historyStepLabel, hydrateEditorHistoryState, projectShapesFingerprint, type EditorHistoryEntry, type EditorHistoryState } from "@/lib/editorHistory";
import { faceSampleForSide, faceToFaceMate, layFaceOnWorkplane } from "@/lib/objectSnap";
import { modelActionLabel, modelActionNeedsConsent, modelGrantKey, readModelsEnabled, writeModelsEnabled } from "@/lib/modelBridge";
import { createLocalId } from "@/lib/localIds";
import {
  CIRCULAR_PATTERN_DEFAULT_COUNT,
  circularPatternCopyId,
  circularPatternInstances,
  circularPatternSuggestedRadius,
  circularPatternWouldClamp,
  clampCircularPatternCount,
  clampCircularPatternRadius,
  clampCircularPatternRotation,
  clampCircularPatternTurn,
  defaultCircularPatternCenter,
  resolveCircularPatternSourceId,
  type CircularPatternCenter,
  type CircularPatternRotationStep,
} from "@/lib/circularPattern";
import {
  LINEAR_PATTERN_DEFAULT_COUNT_X,
  LINEAR_PATTERN_DEFAULT_COUNT_Y,
  LINEAR_PATTERN_DEFAULT_COUNT_Z,
  boundLinearPatternCounts,
  clampLinearPatternCount,
  clampLinearPatternSpacing,
  clampLinearPatternTurn,
  linearPatternInstances,
  linearPatternSuggestedSpacing,
  linearPatternWouldClamp,
  resolveLinearPatternSourceId,
} from "@/lib/linearPattern";
import { edgeTreatmentSourceParts } from "@/lib/edgeTreatmentSources";
import { SHELL_SIDES, shellMaxThickness, type ShellSide } from "@/lib/shellLimits";
import { clampCutClearance, cutShapeToFitBest, type CutJoint } from "@/lib/cutToFit";
import { splitPlaneFrame, splitShapeWithPlane, type SplitAxis } from "@/lib/splitShape";
import {
  dissolvePatternFeature,
  removePatternFeature,
  findPatternSource,
  patternFeatureId,
  patternMemberIds,
  replacePatternFeature,
  withAppliedPattern,
  syncLinkedPatternShapes,
  tagCircularPatternInstances,
  tagLinearPatternInstances,
} from "@/lib/patternFeature";
import {
  isConstructionShape,
} from "@/lib/holeFeature";
import { dropPatchOntoFrame, dropSurfaceY } from "@/lib/placementFrame";
import { aabbsOverlap, shapeYawDegrees, worldAabb } from "@/lib/shapeBounds";
import {
  applyPlacementOffsetsToSelection,
  placementOffsetsFromBaseline,
  placementPoseOf,
  recapturePlacementBaseline,
  type PlacementBaseline,
  type PlacementOffsets,
} from "@/lib/placementRuler";
import {
  cloneSketchPlane,
  defaultSketchPlane,
  isDefaultSketchPlane,
  isFaceHostedSketch,
  mergeSketchPlanes,
  resolveSketchPlane,
  sketchBasisMatrix,
} from "@/lib/sketchPlane";
import {
  prepareFaceSketchReference,
  worldTrianglesFromMeshData,
} from "@/lib/sketchFaceReference";
import { barrelFaceLoop, classifySketchFaceHit, discCapFaceLoop } from "@/lib/sketchFaceClassify";
import {
  barrelHoleCutDepthMm,
  barrelThroughDepthMm,
  isCylinderSketchPlane,
  wrapCircleRadialCylinder,
  wrapUvLoopRadialPrism,
} from "@/lib/sketchCylinder";
import { HOTKEYS_CHANGED_EVENT, isHotkeyRecordingActive, loadHotkeyBindings, matchHotkeyAction } from "@/lib/hotkeys";
import { parseDimensionEntry } from "@/lib/dimensionEntry";
import { noticeIsActionable, noticeIsFailure } from "@/lib/noticePolicy";
import { nextRedoStep, nextUndoStep } from "@/lib/sketchUndoBridge";
import {
  arcSketchGeometry,
  composeSketchProfile,
  DEFAULT_SKETCH_POLYGON_SIDES,
  geometryForSketchPart,
  ellipseSketchGeometry,
  MAX_SKETCH_POLYGON_SIDES,
  MIN_SKETCH_POLYGON_SIDES,
  offsetTargetForCommand,
  offsetTargetForPointIds,
  offsetTargetForSegments,
  offsetTargetHit,
  sameOffsetTarget,
  sketchOffsetAt,
  type OffsetTarget,
  rectangleSketchGeometry,
  regularPolygonSketchGeometry,
  roundedRectangleSketchGeometry,
  slotSketchGeometry,
  squareSketchGeometry,
  starSketchGeometry,
} from "@/lib/sketchDrawShapes";
import { resolveSketchRevolveAxis, shapeFromSketchRevolve, type SketchRevolveAxis, sketchRevolveIssue } from "@/lib/sketchRevolve";
import { shapeFromSketchSweep } from "@/lib/sketchSweep";
import { splitPiecesCutSideDown } from "@/lib/splitLayFlat";
import { keepPartAfterSketchFinish, rebuildSketchedShape } from "@/lib/sketchRebuild";
import { PRO_SKETCH_RULES_NOTE, sketchRulesMovedDrawing } from "@/lib/proContent";
import { editorRebuildEngine, replayStepsOnPart } from "@/lib/parametricRebuild";
import { largestUpFace, parseEdgeQuery, resolveEdgeQuery } from "@/lib/edgeQuery";
import { draftFaces, renderDraft } from "@/lib/renderDraft";
import { createModelDrafts } from "@/lib/modelDrafts";
import { createValuesController, delegatingValuesHost, type ValuesHost } from "@/lib/valuesController";
import { buildGeneratedShape } from "@/lib/generatedShapes";
import { withExactGeneratedShape } from "@/lib/generatedExact";
import { withTypedStepSize } from "@/components/workplane/valueDrivenPatches";
import { planSketchSweep, resolveSketchSweep, sweepChainHit, sweepSpec, type SweepChain } from "@/lib/sketch/sweepPlan";
import {
  buildStepExportPreflight,
  occtMeshFallbackNotice,
  selectionSupportsOcctCsg,
  shapeExportQualityLabel,
  type StepPreflightRow,
} from "@/lib/stepQuality";
import { fingerprintsForEdgeIds, matchRecipeEdgeIds } from "@/lib/edgeTreatmentRematch";
import { bakedPartSize, edgeTreatmentsForSteps, failedEdgeTreatmentFeatures, hasPartSteps, hollowPartFeature, rebuildsOnResize, resizedFeatureBase, stepsReplaceSnapshots, partFeatureLabel, partFeatureShortLabel, pushPullPartFeature, stepsCanReplay, withoutEdgeTreatmentFeatures, withPartFeature, withPartStepSize } from "@/lib/partFeatures";
import { edgesForStep, faceForStep, placeReplayedShape, replayPartFeatures, type ReplayEngine } from "@/lib/featureReplay";
import { partExtraStepLabel, partStepsBefore, removePartFromTree, reorderPartSteps, splitPieces, splitSourceFor, type PartExtraStep, type TreeDrop } from "@/lib/designTree";
import { densifyClosedPathUv } from "@/lib/sketchBrep";
import { withExactSketchExtrusionSolid } from "@/lib/sketchExtrusionSolid";
import { buildFaceBody, faceDraftsToBuild, joinedFaceDrafts, rememberFaceDraft, type FaceDraft } from "@/lib/faceBody";
import { faceCornerRadiusLimit, faceInsetLimit } from "@/lib/faceOutline";

import {
  axisAlignedRectFromClosedPath,
  circleFromClosedPath,
  cloneSketchProfile,
  emptySketchProfile,
  orderedSketchPaths,
  pasteSketchClipboardIntoProfile,
  shapeFromSketchProfile,
  settleBezierSegment,
  sketchClipboardFromSelection,
  sketchProfilesEqual,
  splitSketchSegmentAt,
  withSketchPointMode,
  withSmoothSketchHandles,
  type SketchClipboard,
} from "@/lib/sketchProfileShape";
import { makeBlockPerfScene, makeHouseScene } from "@/lib/devAutomationScenes";
import { booleanAutomationDynamicScene, booleanAutomationScene } from "@/lib/devBooleanAutomationScenes";
import {
  cadDisplayEdgesAfterTreatment,
  cadDisplayEdgesForShape,
  cadModifierComponentPreviews,
  edgeTreatmentFeatureCount,
  edgeTreatmentHistoryOptions,
  edgeTreatmentLabel,
  groupedShapeWithComponentEdgeTreatment,
  restoreOwnLastEdgeTreatment,
  reversibleEdgeTreatmentCount,
  selectableCadModifierEdge,
  shapeWithEdgeTreatmentRecord,
  tangentCadEdgeChain,
  bakedEdgeTreatmentPreview,
  recutIgnoredThreadsAfterEdgeTreatment,
  shapeFromCadMesh,
} from "@/lib/editorEdgeTreatments";
import { cloneAsGroupChild, groupedShape } from "@/lib/editorGroup";
import { useSmoothEdit } from "@/components/workplane/useSmoothEdit";
import { toStlForShapes } from "@/lib/stlExport";
import {
  type Cuboid,
  type MeshData,
  type Vec3,
  appendMeshData,
  boundsForCuboids,
  boundsForShapes,
  meshAabb,
  meshForShape,
  shapeAabb,
  withMatchedTextFootprint,
} from "@/lib/editorShapeMesh";
import { MIN_SHAPE_DIMENSION, cleanModelDimension } from "@/lib/modelDimension";
import {
  changeUnlockedShapes,
  clampShapeSizePatch,
  groupableShapes,
  placeGroupedShape,
  planShapeDelete,
  planShapeVisibility,
} from "@/lib/mcpShapeOps";
import {
  alignedShapesForSelection,
  alignmentLabel,
  alignmentStatuses,
  buildGroupedShapeFromSelection,
  manifoldBooleanMeshShape,
  buildIntersectionShapeFromSelection,
  shrinkWrapMeshShape,
  smoothMeshShape,
  canIntersectShapes,
  cleanShapePatch,
  effectiveAlignmentAnchorId,
  findOverlappingHostForHole,
  remeshCsgGroup,
  remeshCsgGroupFromWorldChildren,
  restoreGroupedChildren,
  rewriteSketchHostIds,
  separablePartCount,
  separateShapeParts,
  shapeThicknessInwardFromFace,
  updateCsgLeafAndRemesh,
} from "@/lib/editorBoolean";
import { mirrorCopyLabel, mirroredCopiesForSelection, parseMirrorSide, type MirrorSide } from "@/lib/mirrorCopy";
export type { Cuboid, MeshData, Vec3 };

import { promoteWorkplaneSketchToPrimitive } from "@/lib/sketchPrimitivePromote";
import {
  addConstraints,
  addLinearDimension,
  addRadiusDimension,
  beginEditSketchSession,
  boxEdgesForProjection,
  cloneSketchDoc,
  closeOpenPathGaps,
  closedProfilesFromLegacy,
  closedShapeSelection,
  shapeMovePointIds,
  createEmptySketchDoc,
  ensureSketchDocOnShape,
  constructionGuideLines,
  filletCorners,
  chamferCorners,
  filletChamferTargets,
  mirrorEntities,
  mergeProfileIntoDoc,
  profileWithConstructionGuides,
  projectEdgesOntoSketch,
  rectangularPattern,
  circularPatternSketch,
  clampSketchPatternCount,
  SKETCH_PATTERN_MAX_TOTAL,
  patternSelectionCenter,
  removeConstraint,
  resizeSegmentLength,
  resolveEditableSketchShape,
  setCornerAngle,
  setDrivingDimensionValue,
  addAngularDimension,
  angleBetweenSketchLines,
  shapeHasEditableSketch,
  omitCurveStandIns,
  curveStandInOwner,
  setSketchLineweight,
  clampSketchLineweight,
  SKETCH_LINEWEIGHT_DEFAULT,
  sketchDocToProfile,
  sketchProfileToDoc,
  solveSketchDoc,
  resolveSketchCircle,
  trimClickedSpan,
  type SketchDefinitionStatus,
  type SketchDoc,
  type SketchEntity,
  type SketchFocusMode,
  type SketchSnapResult,
} from "@/lib/sketch";
import { SketchPalette } from "@/components/workplane/SketchPalette";
import { WorkspaceSettingsModal } from "@/components/workplane/WorkspaceSettingsModal";
import {
  applyRepeatActionToDuplicate,
  computeShapeRepeatDelta,
  DEFAULT_SHAPE_REPEAT_DELTA,
  hasShapeRepeatDelta,
  snapshotShapesForRepeat,
  type ShapeRepeatAction,
  type ShapeRepeatDelta,
} from "@/lib/shapeRepeat";
import { DEFAULT_VIEW_NUDGE_AXES, viewNudgeDelta, type ViewNudgeAxes } from "@/lib/viewNudge";
import { downloadBlobFile, downloadTextFile, DOWNLOAD_FOLDER_STORAGE_KEY, type DownloadResult } from "@/lib/downloadFile";
import { canPickFilesOnIpad, pickFilesOnIpad } from "@/lib/ipadFiles";
import { macShortcutText } from "@/lib/macShell";
import { useTabletLayout } from "@/lib/useTabletLayout";
import { insideIpadApp } from "@/lib/tabletLayout";
import { useInsideApp } from "@/lib/useInsideApp";
import { launchInstalledSlicer } from "@/lib/slicerHandoff";
import { useSlicerChoice } from "@/components/workplane/useSlicerChoice";
import { projectExportFileName } from "@/lib/exportNames";
import { makeShapeFromAsset, sceneShape, toolbarShapeAssets } from "@/lib/shapeCatalog";
import { gridfinityBuildPending, gridfinityFootprint, gridfinityShapeKey, gridfinitySplitForBed, isGridfinityKind } from "@/lib/gridfinity";
import { applyGridfinityKernelMesh, buildGridfinityShape, createGridfinityShape } from "@/lib/gridfinityShape";
import { buildReshapeBrep, reshapeBrepFrame, reshapeBrepIsCurrent, reshapeBuildKey, reshapeBuildPending } from "@/lib/reshapeSolid";
import { reshapeFor, shapeIsPlainUpright } from "@/lib/shapeReshape";
import { applyLoftKernelMesh, buildLoftShape, canLoftShape, createSketchLoft, loftBuildPending, loftShapeKey, loftSources } from "@/lib/loftShape";
import { normalizePrinterBed } from "@/lib/printerBed";
import { BlueprintExportModal } from "@/components/workplane/BlueprintExportModal";
import { EditorTopBar, SketchFocusTabs } from "@/components/workplane/EditorTopBar";
import { SageProvider } from "@/components/workplane/Sage";
import type { BlueprintExportFormat } from "@/lib/blueprintExport";
import { EditorModeStrip, EditorViewportToolbar } from "@/components/workplane/EditorViewportToolbar";
import {
  hasLessonCoachBeenDismissed,
  isLessonProjectId,
  lessonExportNote,
  lessonExportOk,
  lessonPrompt,
  lessonStlKeepsHole,
  markLessonCoachDismissed,
  markLessonCompleted,
  markTutorialCompleted,
  sceneHasThroughHole,
  type LessonExportReport,
} from "@/lib/introProject";
import { guideMinutes, guidePrompt, guideStartIndex, proposeGuideSteps, type GuideSession, type MintrGuide } from "@/lib/mintrGuide";
import { applyGuideDraft, readGuideAuthor, readGuideDraft, shrinkPicture, writeGuideAuthor, writeGuideDraft } from "@/lib/guideAuthoring";
import { buildPeakcadDocument, packMintrGuideText, serializeMintrGuide } from "@/lib/peakcadDocument";
import { designFontLibrary } from "@/lib/customFontStore";
import { crystalReach, CUT_FILE_STYLES, isCrystalDesign, isLaserDesign, laserMachineName, loadMachineChoice, machineHasLaser, materialById, materialLabel, sheetThickness, type DesignKind } from "@/lib/laserMachine";
import { buildCutLayout, closedGapNotice, cutLayoutDxf, cutLayoutSvg, footprintOutline, lengthLabel } from "@/lib/laser/cutFile";
import { nestOutlines, overlappingGroups, placePoint } from "@/lib/laser/shapeNest";
import { fitTestKerfs, fitTestLayout } from "@/lib/laser/fitTest";
import { detectLaserApps, laserAppFor, openInLaserApp, type LaserApp } from "@/lib/laser/laserAppHandoff";
import { boxPanels, layOutPanels, placedOutline, type BoxSpec } from "@/lib/laser/boxMaker";
import { BoxMakerDialog } from "@/components/workplane/BoxMakerDialog";
import { FlatPartsDialog, type FlatPartsChoice } from "@/components/workplane/FlatPartsDialog";
import { TraceLogoDialog, type TracedLogo } from "@/components/workplane/TraceLogoDialog";
import { TracePhotoDialog, type TracedPhoto } from "@/components/workplane/TracePhotoDialog";
import { tracedLoopToSketch } from "@/lib/photoTrace/toSketch";
import { crystalSizeNote } from "@/lib/laser/crystalFile";
import { crystalSizeLabel, fitInsideCrystal } from "@/lib/laser/crystal";
import { uniformScalePatch } from "@/lib/uniformScale";
import { flatParts } from "@/lib/laser/flatParts";
import { centreShapesAt, laserBatches, makeLaserParts, pendingLaserShapes, sendableShapes, sheetPartFromLoops, shapesCentre, sourcesForUpdate } from "@/lib/laser/sendToLaser";
import { SendToLaserDialog, type SendToLaserChoice } from "@/components/workplane/SendToLaserDialog";
import type { SettingsSectionId } from "@/lib/settingGuides";
import { designHasLostParts, fillLostParts } from "@/lib/projectMeshBlobs";
import { EMPTY_GUIDE_LOG, compactGuideForFile, syncGuideLog, type GuideLog } from "@/lib/guideLog";
import { loadGuideLog, saveGuideLogSoon } from "@/lib/guideLogStore";
import { revealPeakcadFile, saveGuideTextAs } from "@/lib/peakcadFile";
import { IntroCoach } from "@/components/workplane/IntroCoach";
import { GuideCoach } from "@/components/workplane/GuideCoach";
import { GuideConfetti } from "@/components/workplane/GuideConfetti";
import { GuideBuilderPanel, type GuideBuilderDraft } from "@/components/workplane/GuideBuilderPanel";
import { isPeakcadProSketchTool, SketchCoach, SketchFinishToolbar, SketchRibbon, sketchCoach, type SketchCoachKey } from "@/components/workplane/SketchToolSidebar";
import { ShapeSidebar, type ExtraStepAction, type ShownStep } from "@/components/workplane/ShapeSidebar";
import { importedShapeFromStl, importExtensionSupported } from "@/lib/stlImport";
import type { MeshSeatMode } from "@/lib/meshSeatOrientation";
import { displayToMillimeters, formatMeasurementNumber, lengthDisplayUnit, millimetersToDisplay } from "@/lib/measurementUnits";
import { importedShapeFrom3mf } from "@/lib/threeMfImport";
import { to3mfForShapes } from "@/lib/threeMfExport";
import { importedShapeFromSvg, invalidSvgMeshReason } from "@/lib/svgImport";
import { DEFAULT_SNAP_GRID, normalizeSnapGrid, normalizeWorkspaceSettings, saveGlobalWorkspaceDefaults } from "@/lib/workplaneSettings";
import {
  SKETCHFORGE_MCP_POLL_MS,
  SKETCHFORGE_MCP_POLL_WAIT_MS,
  SKETCHFORGE_MCP_ROUTE,
  type SketchForgeMcpCommand,
  type SketchForgeMcpSceneSummary,
  type SketchForgeMcpShapeSummary,
  type SketchForgeMcpViewFace,
} from "@/lib/sketchforgeMcpProtocol";
import type { CadModifierComponentMesh, CadModifierDisplayEdge, CadModifierEdge, CadModifierKind, CadModifierMeshPart, CadModifierPrimitivePart, CadModifierQuality, CadModifierWorkerRequest, CadModifierWorkerResponse, CadPlanarFace, FilletProfile } from "@/lib/cadModifierTypes";
import { normalizeFilletProfile } from "@/lib/cadModifierTypes";
import { takePreloadedCadModifierWorker } from "@/lib/cadModifierPreload";
import {
  mapNativeCadModifierReply,
  nativeCadModifierCanHandle,
  requestNativeCadModifier,
} from "@/lib/nativeCadModifier";
import { nativeOcctKernelIsReady, warmNativeOcctKernel } from "@/lib/nativeKernelProtocol";
import { nearestMetricThreadForDiameter, type MetricThreadDesignation } from "@/lib/metricThreads";
import { canSeparateThreadScrew, containsHelicalThreadSolid, createThreadShape, DEFAULT_THREAD_DESIGNATION, matchingThreadPart, separateThreadScrewParts, threadCanBeHole } from "@/lib/threadShape";
import type { AlignAxis, AlignHandleStatus, AlignTarget, GridSize, ShapeAsset, SketchImage, SketchPlane, SketchPoint, SketchProfile, SketchSegment, WorkplaneShape, WorkplaneWorkspaceSettings } from "@/types/sketchforge";

export { importedShapeFromStl, importedShapeFromSvg, importedShapeFrom3mf };

export type ProjectSaveSnapshot = {
  projectId: string;
  shapes: WorkplaneShape[];
  history: EditorHistoryEntry[];
  historyIndex: number;
};
/** Resolves `false` when the save was cancelled (Save As picker closed) or failed. */
export type ProjectSaveHandler = (snapshot: ProjectSaveSnapshot) => Promise<boolean> | void;
/** Lets the page ask the open editor before leaving it, and route menu Save through the editor. */
export type EditorLeaveGuard = {
  confirmLeave: () => Promise<boolean>;
  save: (mode: "save" | "save-as") => Promise<boolean>;
  /** Push any debounced scene snapshot to the project store right now. */
  flush?: () => void;
  command?: (action: "import" | "export") => void;
};
export type TopPanel = "import" | "export" | "tips" | null;
export type ExportFormat = "stl" | "obj" | "3mf";
export type ToolbarMode = "geometry" | "sketch";
export type ValueDialogState =
  | { kind: "sketch-fillet" | "sketch-chamfer"; pointIds: string[] }
  | { kind: "sketch-pattern" | "sketch-circular-pattern"; entityIds: string[] }
  | { kind: "sketch-stroke"; entityIds: string[] }
  | null;

function sketchStrokeDraft(doc: SketchDoc, entityIds: readonly string[]): string {
  const found = new Set<string>();
  for (const id of entityIds) {
    const owner = curveStandInOwner(id) ?? id;
    const entity = doc.entities.find((entry) => entry.id === owner);
    if (!entity || entity.kind === "point") continue;
    found.add(String(entity.weight ?? SKETCH_LINEWEIGHT_DEFAULT));
  }
  if (found.size === 1) {
    const only = [...found][0];
    return only;
  }
  return String(SKETCH_LINEWEIGHT_DEFAULT);
}

const SKETCH_POINT_CHAIN_TOOLS = new Set<SketchTool>(["line", "bezier"]);
const SKETCH_MULTI_POINT_TOOLS = new Set<SketchTool>([
  "dimension",
  "fillet",
  "chamfer",
  "constrain-h",
  "constrain-v",
  "constrain-coincident",
  "constrain-symmetry",
  "constrain-concentric",
  "constrain-tangent",
  "constrain-midpoint",
]);
const SKETCH_MULTI_SEGMENT_TOOLS = new Set<SketchTool>([
  "dimension-angle",
  "constrain-equal",
  "constrain-parallel",
  "constrain-perp",
  "constrain-symmetry",
  "constrain-tangent",
  "constrain-concentric",
  "mirror",
  "pattern",
  "circular-pattern",
]);

/** Click-to-pick for constraint and modify tools. One click replaces; a second click adds. */
function accumulateSketchPick(
  current: SketchSelection,
  tool: SketchTool,
  pick: { pointId?: string; segmentId?: string },
): SketchSelection {
  const chain = SKETCH_MULTI_POINT_TOOLS.has(tool) || SKETCH_MULTI_SEGMENT_TOOLS.has(tool);
  if (!chain) {
    if (pick.pointId) return { kind: "point", id: pick.pointId };
    if (pick.segmentId) return { kind: "segment", id: pick.segmentId };
    return current;
  }
  const pointIds = current?.kind === "multiple" ? [...current.pointIds] : current?.kind === "point" ? [current.id] : [];
  const segmentIds = current?.kind === "multiple" ? [...current.segmentIds] : current?.kind === "segment" ? [current.id] : [];
  if (pick.pointId && !pointIds.includes(pick.pointId)) pointIds.push(pick.pointId);
  if (pick.segmentId && !segmentIds.includes(pick.segmentId)) segmentIds.push(pick.segmentId);
  if (!pointIds.length && segmentIds.length === 1) return { kind: "segment", id: segmentIds[0] };
  if (!segmentIds.length && pointIds.length === 1) return { kind: "point", id: pointIds[0] };
  return { kind: "multiple", pointIds, segmentIds, imageIds: [] };
}

/** Resolves once the browser has painted, so an overlay is on screen before synchronous work blocks the main thread. */
function afterNextPaint(): Promise<void> {
  return new Promise((resolve) => {
    // requestAnimationFrame never fires in a hidden window; don't stall the import on it.
    const fallback = window.setTimeout(resolve, 250);
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        window.clearTimeout(fallback);
        resolve();
      }, 0);
    });
  });
}

/** Routine coaching/status text that shouldn't demand full toast attention. */
function isQuietNotice(message: string): boolean {
  if (!message) return false;
  if (message.startsWith("Tip:")) return true;
  const quietExact = new Set(["Sketch undo", "Sketch redo", "Ready"]);
  if (quietExact.has(message)) return true;
  const quietPrefixes = [
    "Polygon: click the center",
    "Click a face to sketch",
    "Select highlighted edges",
    "Edge treatment preview ready",
    "Sketch selection cleared",
    "Selected ",
    "Sketch image selected",
    "Feature selected",
  ];
  return quietPrefixes.some((prefix) => message.startsWith(prefix));
}
export type ShapeUpdatePatch = Partial<WorkplaneShape> & { bakeTransform?: boolean; repeatDeltaBefore?: WorkplaneShape };
export type WithoutRequestId<T> = T extends unknown ? Omit<T, "requestId"> : never;
export type CadModifierWorkerPayload = WithoutRequestId<CadModifierWorkerRequest>;
export type EdgeModifierSession = {
  kind: CadModifierKind;
  edges: CadModifierEdge[];
  selectedEdgeIds: number[];
  amount: number;
  sharpAngle: number;
  chamferAngle: number;
  /** Fillet only: convex round or concave cove. */
  filletProfile: FilletProfile;
  quality: CadModifierQuality;
  tangentChain: boolean;
  preserveEdgeSize: boolean;
  busy: boolean;
  prepared: boolean;
  error: string | null;
  preview: WorkplaneShape | null;
  componentPreviews: EdgeModifierComponentPreview[];
  /** Recipe being edited so prepare can reselect the original edges. */
  editRecipe?: NonNullable<WorkplaneShape["edgeTreatments"]>[number];
  /** The recorded step being edited: its edges are found again the way a rebuild finds them. */
  editStep?: Extract<PartFeature, { kind: "fillet" | "chamfer" }>;
};

function edgeWipePointsFromSession(session: EdgeModifierSession): { polylines: number[][] } | undefined {
  const selected = new Set(session.selectedEdgeIds);
  const polylines: number[][] = [];
  for (const edge of session.edges) {
    if (!selected.has(edge.id) || edge.points.length < 6) continue;
    polylines.push(edge.points);
  }
  return polylines.length > 0 ? { polylines } : undefined;
}

export type EdgeModifierComponentPreview = {
  owner: number;
  shape: WorkplaneShape;
};
export type CircularPatternSession = {
  sourceIds: string[];
  pivotId: string | null;
  center: CircularPatternCenter | null;
  radius: number;
  count: number;
  rotation: CircularPatternRotationStep;
  /** Degrees the whole pattern turns around its center, the original included. */
  turn?: number;
  preview: WorkplaneShape[] | null;
  featureId?: string;
  editing?: boolean;
};
export type LinearPatternSession = {
  sourceIds: string[];
  countX: number;
  countZ: number;
  countY: number;
  spacingX: number;
  spacingZ: number;
  spacingY: number;
  /** Degrees the rows and columns turn around the original. */
  turn?: number;
  preview: WorkplaneShape[] | null;
  featureId?: string;
  editing?: boolean;
};
export type PlacementRulerSession = {
  baseline: PlacementBaseline | null;
  baselineId: string | null;
};
export type EdgeFeatureRevertOption = {
  id: string;
  entryId: string;
  path: number[];
  label: string;
  targetName: string;
  createdAt: number;
  removesNewerCount: number;
};
const SCREW_STAYS_SOLID_NOTICE = "Screws stay solid. Use Make matching hole to cut its thread into a part.";

export type ManifoldSolid = ReturnType<ManifoldToplevel["Manifold"]["cube"]>;
export type GroupBuildResult = {
  group: WorkplaneShape | null;
  booleanSelection: WorkplaneShape[];
  hasSolid: boolean;
  hasHole: boolean;
  hasImportedMesh: boolean;
  consumed: boolean;
  failureNotice: string;
  /** Mesh bodies left on the workplane so they do not poison an exact CAD Group. */
  leftOutShapes?: WorkplaneShape[];
  /** Shown when exact OCCT boolean was eligible but mesh fallback was used. */
  qualityNotice?: string;
};
export type IntersectionAttempt =
  | { status: "success"; group: WorkplaneShape }
  | { status: "empty" }
  | { status: "unsupported" };
export type IntersectionBuildResult = {
  group: WorkplaneShape | null;
  empty: boolean;
  failureNotice: string;
};
export type BooleanAutomationMode = "before" | "after" | "ungroup";
export type BooleanAutomationResult = {
  ok: boolean;
  caseId: string;
  label: string;
  mode: BooleanAutomationMode;
  notice: string;
  shapeCount: number;
  selectedCount: number;
  triangleCount?: number;
  groupedCount?: number;
  groupId?: string;
  error?: string;
};
declare global {
  interface Window {
    __sketchforgeBooleanTest?: BooleanAutomationResult;
    __sketchforgeBooleanTestImage?: string;
    sketchforgeCaptureCanvas?: (options?: { hideOverlays?: boolean }) => string;
    sketchforgeCaptureView?: (face?: SketchForgeMcpViewFace) => Promise<string> | string;
    sketchforgeCaptureProjectThumbnails?: (options?: { hideOverlays?: boolean }) => { light: string; dark: string } | null;
  }
}

/** Face-hole cutters overshoot along the cut normal only (not XY grow). */
const MAX_SKETCH_HISTORY_ENTRIES = hardwareProfile().sketchHistoryEntries;
const MIN_EDGE_MODIFIER_AMOUNT = 0.001;
/** Tallest sketch extrusion we will ask the kernel for; a stray "100000" is a typo, not a part. */
const SKETCH_EXTRUDE_MAX_MM = 10000;
/** How long the sketch tools take to fade out after a finish, before the geometry view takes over. */
const SKETCH_LEAVE_MS = 260;




function meshDataToCadTransfer(mesh: MeshData) {
  const positions = new Float32Array(mesh.vertices.length * 3);
  mesh.vertices.forEach((vertex, index) => positions.set(vertex, index * 3));
  const indices = new Uint32Array(mesh.faces.length * 3);
  mesh.faces.forEach((face, index) => indices.set(face, index * 3));
  return { positions, indices };
}

type ModifierPartInput = {
  shape: WorkplaneShape;
  mesh?: MeshData;
  brep?: string;
  brepStep?: string;
  brepTransform?: number[];
  primitive?: CadModifierPrimitivePart;
};

/** A reshaped part (lib/shapeReshape.ts) is not the plain kind its settings name. */
function shapeIsReshaped(shape: WorkplaneShape) {
  return shapeIsPlainUpright(shape) && reshapeFor(shape) !== null;
}

/** Prefer the exact solid. The display mesh is only the fallback when no solid was stored. */
function modifierPartInput(shape: WorkplaneShape): ModifierPartInput {
  if (shapeIsReshaped(shape)) {
    // The engine's exact body, built centred on the part's base, moved to where the part is.
    if (reshapeBrepIsCurrent(shape) && shape.reshapeBrep) {
      return { shape, brep: shape.reshapeBrep, brepTransform: cadBrepTransformForShape({ ...shape, cadBrepFrame: reshapeBrepFrame(shape) }) };
    }
    return { shape, mesh: meshForShape(shape) };
  }
  const primitive = cadModifierPrimitiveForShape(shape);
  if (primitive) return { shape, primitive };
  const exact = exactModifierBrep(shape);
  if (exact) return { shape, ...exact };
  return { shape, mesh: meshForShape(shape) };
}

function cadModifierPartFromInput(part: ModifierPartInput): CadModifierMeshPart {
  const hole = Boolean(part.shape.hole);
  if (part.brep) return { brep: part.brep, brepTransform: part.brepTransform, hole };
  if (part.brepStep) return { brepStep: part.brepStep, brepTransform: part.brepTransform, hole };
  if (part.primitive) return { primitive: part.primitive, hole };
  return { ...meshDataToCadTransfer(part.mesh as MeshData), hole };
}

function modifierInputsLackSurface(parts: ModifierPartInput[]) {
  const triangleCount = parts.reduce((total, part) => total + (part.mesh?.faces.length ?? 0), 0);
  return triangleCount === 0 && parts.every((part) => !part.brep && !part.brepStep && !part.primitive);
}



async function restoreEdgeTreatmentInShape(shape: WorkplaneShape, path: number[], entryId: string): Promise<{ shape: WorkplaneShape; label: string } | null> {
  if (path.length === 0) {
    const entry = (shape.edgeTreatmentHistory ?? []).find((candidate) => candidate.id === entryId);
    return entry ? { shape: restoreOwnLastEdgeTreatment(shape, entry), label: edgeTreatmentLabel(entry.feature) } : null;
  }

  if (!shape.groupedShapes?.length) {
    return null;
  }

  const [childIndex, ...restPath] = path;
  const restoredChildren = restoreGroupedChildren(shape);
  const child = restoredChildren[childIndex];
  if (!child) {
    return null;
  }
  const restoredChild = await restoreEdgeTreatmentInShape(child, restPath, entryId);
  if (!restoredChild) {
    return null;
  }

  restoredChildren[childIndex] = restoredChild.shape;
  const rebuilt = await buildGroupedShapeFromSelection(restoredChildren);
  if (!rebuilt.group) {
    return null;
  }

  return {
    shape: canonicalizeShape({
      ...rebuilt.group,
      id: shape.id,
      name: shape.name,
      color: shape.color,
      hole: shape.hole || rebuilt.group.hole,
      locked: shape.locked,
      hidden: shape.hidden,
      edgeResizeMode: shape.edgeResizeMode,
      edgeTreatments: shape.edgeTreatments,
      features: shape.features,
      edgeTreatmentHistory: shape.edgeTreatmentHistory?.length ? compactEdgeTreatmentHistory(shape.edgeTreatmentHistory) : undefined,
    }),
    label: restoredChild.label,
  };
}


function shapeHasTransformToBake(shape: WorkplaneShape) {
  return (
    Math.abs(cleanRotationDegrees(shape.rotation ?? 0, 3)) > 0 ||
    Math.abs(cleanRotationDegrees(shape.rotationX ?? 0, 3)) > 0 ||
    Math.abs(cleanRotationDegrees(shape.rotationZ ?? 0, 3)) > 0 ||
    Boolean(shape.mirrorX || shape.mirrorY || shape.mirrorZ)
  );
}

function cadModifierPrimitiveForShape(shape: WorkplaneShape): CadModifierPrimitivePart | null {
  if (shapeIsReshaped(shape)) return null;
  return cadModifierPrimitiveForBakedShape(shape)
    ?? cadModifierPrimitiveForAnalyticCylinder(shape)
    ?? cadModifierPrimitiveForAnalyticCone(shape)
    ?? cadModifierPrimitiveForAnalyticPolygon(shape)
    ?? cadModifierPrimitiveForExactKind(shape)
    ?? (shapeHasTransformToBake(shape) ? cadModifierPrimitiveForAnalyticBox(shape) : null)
    ?? cadModifierPrimitiveForAnalyticBox(shape);
}

/** True when the stored B-Rep only needs a rigid move (plus uniform scale) to match the shape. */
function cadBrepScaleIsUniform(shape: WorkplaneShape) {
  const frame = shape.cadBrepFrame;
  if (!frame) return false;
  const sx = shapeWidth(shape) / Math.max(0.001, frame.width);
  const sy = shape.height / Math.max(0.001, frame.height);
  const sz = shapeDepth(shape) / Math.max(0.001, frame.depth);
  const tolerance = 1e-4 * Math.max(1, sx);
  return Math.abs(sx - sy) <= tolerance && Math.abs(sx - sz) <= tolerance;
}

/**
 * Parts to prepare for Push Pull. A Group's own B-Rep is what is on screen, so
 * use it whenever the kernel can restore it with a rigid transform; rebuilding
 * from the children is the fallback for a missing or stretched B-Rep.
 */
function pushPullSourceParts(shape: WorkplaneShape): WorkplaneShape[] {
  const parts = edgeTreatmentSourceParts(shape);
  if (!shape.groupedShapes?.length) return parts;
  const brepUsable = parts.length > 0 && parts.every((part) => (
    cadModifierPrimitiveForShape(part) || (part.cadBrep && cadBrepScaleIsUniform(part))
  ));
  if (brepUsable) return parts;
  const children = restoreGroupedChildren(shape).flatMap((child) => edgeTreatmentSourceParts(child));
  const rebuildable = children.filter((child) => cadModifierPrimitiveForShape(child) || child.cadBrep);
  return rebuildable.length >= 2 ? children : parts;
}

function shapeKeepsLiveParameters(shape: WorkplaneShape) {
  if (shape.kind === "mesh") return false;
  // Gridfinity parts are rebuilt from their spec; a turn stays a pose, not a baked mesh.
  if (isGridfinityKind(shape.kind) || shape.kind === "loft") return true;
  if (shape.cadBrep || shape.edgeTreatments?.length) return false;
  if ((shape.importedMesh?.positions.length ?? 0) >= 9) return false;
  return true;
}

function bakeShapeTransformIntoMesh(shape: WorkplaneShape): WorkplaneShape {
  if (!shapeHasTransformToBake(shape)) {
    return shape;
  }
  // A turned group has to keep its children. Baking the angle into one mesh
  // deleted them, so Ungroup had nothing left to open.
  if (shape.groupedShapes?.length) {
    return shape;
  }
  // Pyramids, text, cylinders, and the other live tools store their settings on
  // the shape. Baking a turn into a mesh dropped those controls.
  if (shapeKeepsLiveParameters(shape)) {
    return shape;
  }

  const mesh = meshForShape(shape);
  if (mesh.vertices.length < 3 || mesh.faces.length < 1) {
    return shape;
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  mesh.vertices.forEach(([x, y, z]) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
    maxZ = Math.max(maxZ, z);
  });

  if (![minX, minY, minZ, maxX, maxY, maxZ].every(Number.isFinite)) {
    return shape;
  }

  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const rawWidth = Math.max(MIN_SHAPE_DIMENSION, maxX - minX);
  const rawHeight = Math.max(MIN_SHAPE_DIMENSION, maxY - minY);
  const rawDepth = Math.max(MIN_SHAPE_DIMENSION, maxZ - minZ);
  const width = cleanModelDimension(rawWidth);
  const height = cleanModelDimension(rawHeight);
  const depth = cleanModelDimension(rawDepth);
  const positions: number[] = [];
  const bakedCadMetadata = bakeCadMetadataForShapeTransform(shape, { centerX, minY, centerZ, width, depth, height, yawDegrees: shapeYawDegrees(shape) });

  mesh.faces.forEach(([ai, bi, ci]) => {
    [mesh.vertices[ai], mesh.vertices[bi], mesh.vertices[ci]].forEach(([x, y, z]) => {
      positions.push(x - centerX, y - minY, z - centerZ);
    });
  });

  return {
    ...shape,
    kind: "mesh",
    x: cleanNearZero(centerX, 0.0005),
    z: cleanNearZero(centerZ, 0.0005),
    elevation: cleanNearZero(minY, 0.0005),
    width,
    depth,
    height,
    size: Math.max(width, depth),
    rotation: 0,
    rotationX: 0,
    rotationZ: 0,
    mirrorX: undefined,
    mirrorY: undefined,
    mirrorZ: undefined,
    importedMesh: {
      positions,
      baseWidth: rawWidth,
      baseDepth: rawDepth,
      baseHeight: rawHeight,
      triangleCount: mesh.faces.length,
      sourceFormat: "json",
    },
    ...bakedCadMetadata,
    imagePlate: undefined,
    groupedShapes: undefined,
    groupedBaseWidth: undefined,
    groupedBaseDepth: undefined,
    groupedBaseHeight: undefined,
  };
}

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Image could not be read"));
      }
    });
    reader.addEventListener("error", () => reject(new Error("Image could not be read")));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(dataUrl: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.addEventListener("load", () => resolve(image));
    image.addEventListener("error", () => reject(new Error("Image could not be decoded")));
    image.src = dataUrl;
  });
}

async function prepareImportedImage(file: File) {
  const sourceUrl = await readFileAsDataUrl(file);
  const image = await loadImageElement(sourceUrl);
  const pixelWidth = image.naturalWidth || image.width;
  const pixelHeight = image.naturalHeight || image.height;

  if (!pixelWidth || !pixelHeight) {
    throw new Error("Image has no readable dimensions");
  }

  const maxTextureSide = hardwareProfile().maxTextureSide;
  const textureScale = Math.min(1, maxTextureSide / Math.max(pixelWidth, pixelHeight));
  if (textureScale >= 1) {
    return {
      dataUrl: sourceUrl,
      mimeType: file.type || "image/png",
      pixelWidth,
      pixelHeight,
    };
  }

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(pixelWidth * textureScale));
  canvas.height = Math.max(1, Math.round(pixelHeight * textureScale));
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Image could not be prepared");
  }
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const mimeType = file.type === "image/jpeg" || file.type === "image/webp" ? file.type : "image/png";
  return {
    dataUrl: canvas.toDataURL(mimeType, 0.92),
    mimeType,
    pixelWidth,
    pixelHeight,
  };
}

function imagePlateDimensions(pixelWidth: number, pixelHeight: number) {
  const aspect = pixelWidth / Math.max(1, pixelHeight);
  const targetMax = 72;
  const minVisibleSide = 14;
  const maxAllowedSide = 110;
  let width = aspect >= 1 ? targetMax : targetMax * aspect;
  let depth = aspect >= 1 ? targetMax / aspect : targetMax;
  const minSide = Math.min(width, depth);

  if (minSide < minVisibleSide) {
    const boost = minVisibleSide / Math.max(0.001, minSide);
    width *= boost;
    depth *= boost;
  }

  const maxSide = Math.max(width, depth);
  if (maxSide > maxAllowedSide) {
    const shrink = maxAllowedSide / maxSide;
    width *= shrink;
    depth *= shrink;
  }

  return {
    width: Number(width.toFixed(2)),
    depth: Number(depth.toFixed(2)),
    height: 1.6,
  };
}

async function importedShapeFromImage(file: File): Promise<WorkplaneShape> {
  const imagePlate = await prepareImportedImage(file);
  const dimensions = imagePlateDimensions(imagePlate.pixelWidth, imagePlate.pixelHeight);
  return {
    id: createLocalId("uploaded-image"),
    name: file.name.replace(/\.[^.]+$/, "") || "Imported Image",
    kind: "box",
    color: "#f4f7f9",
    x: 10,
    z: -10,
    size: Math.max(dimensions.width, dimensions.depth),
    width: dimensions.width,
    depth: dimensions.depth,
    height: dimensions.height,
    elevation: 0,
    rotation: 0,
    rotationX: 0,
    rotationZ: 0,
    radius: 0,
    steps: 1,
    imagePlate,
    locked: false,
    hidden: false,
  };
}

function toObj(meshes: MeshData[]) {
  const lines = ["# PeakCAD OBJ export"];
  let offset = 1;
  meshes.forEach((mesh) => {
    lines.push(`o ${mesh.name}`);
    mesh.vertices.forEach(([x, y, z]) => lines.push(`v ${x} ${y} ${z}`));
    mesh.faces.forEach(([a, b, c]) => lines.push(`f ${a + offset} ${b + offset} ${c + offset}`));
    offset += mesh.vertices.length;
  });
  return lines.join("\n");
}



/** A step whose stored mesh is gone, made whole from the design or another step. Null unless it is exactly the step that was recorded. */
function wholeHistoryShapes(entry: EditorHistoryEntry, shapes: WorkplaneShape[], live: WorkplaneShape[], history: readonly EditorHistoryEntry[]) {
  const recorded = entry.fingerprint.replace(/#kind:.*$/, "");
  let filled = shapes;
  for (const good of [live, ...history.filter((step) => step !== entry).map((step) => expandHistoryShapes(step.shapes, step.meshVault))]) {
    const next = fillLostParts(shapes, good);
    if (!designHasLostParts(next) && projectShapesFingerprint(next.map(canonicalizeShape)) === recorded) return next;
    filled = fillLostParts(filled, good);
    if (!designHasLostParts(filled)) break;
  }
  return !designHasLostParts(filled) && projectShapesFingerprint(filled.map(canonicalizeShape)) === recorded ? filled : null;
}

/** Restore mesh caches stripped from compact history snapshots. */
async function remeshDirtyHistoryShapes(shapes: WorkplaneShape[]): Promise<{ shapes: WorkplaneShape[]; failedNames: string[] }> {
  if (!shapes.some(historyShapeNeedsRemesh)) {
    return { shapes, failedNames: [] };
  }
  const next = [...shapes];
  const failedNames: string[] = [];
  for (let index = 0; index < next.length; index += 1) {
    const shape = next[index];
    if (!historyShapeNeedsRemesh(shape)) continue;
    if (shape.cadBrep || shape.importedMesh?.brepStep) {
      failedNames.push(shape.name || shape.id);
      continue;
    }
    const hadEdgeFeatures = hasPartSteps(shape);
    const remeshed = await remeshCsgGroup(shape);
    if (remeshed) {
      let restored = remeshed;
      // Keep recipes; drop only baked BREP/display edges (IDs are invalid until re-apply).
      if (hadEdgeFeatures) {
        restored = {
          ...restored,
          edgeTreatments: shape.edgeTreatments ?? restored.edgeTreatments,
          features: shape.features ?? restored.features,
          edgeTreatmentHistory: shape.edgeTreatmentHistory ?? restored.edgeTreatmentHistory,
          edgeResizeMode: shape.edgeResizeMode ?? restored.edgeResizeMode,
          cadBrep: undefined,
          cadBrepFrame: undefined,
          cadDisplayEdges: undefined,
          cadDisplayEdgesVersion: undefined,
        };
      }
      next[index] = restored;
    } else {
      failedNames.push(shape.name || shape.id);
      // Refuse silent stale mesh: mark dirty so UI/export can warn.
      next[index] = {
        ...shape,
        csg: shape.csg
          ? { ...shape.csg, dirty: true }
          : { op: inferCsgOp(shape) ?? "union", version: 1, dirty: true },
      };
    }
  }
  return { shapes: next, failedNames };
}

/** A texture that would not build is never left out quietly: the part would print plain. */
function textureFailureNotice(names: readonly string[]) {
  return `Could not build the texture on ${names.slice(0, 3).join(", ")}${names.length > 3 ? " and others" : ""}, so nothing was exported. Try again, or take the texture off to export it plain.`;
}

function faceApplyNotice(separate: boolean, drafts: readonly FaceDraft[]) {
  const many = drafts.length > 1;
  const inward = drafts.every((draft) => draft.direction === "in");
  if (separate) {
    if (many) return "Faces created beside the body";
    return inward ? "Pocket created beside the body" : "Face created beside the body";
  }
  if (many) return inward ? "Pockets grouped into the body" : "Faces grouped into the body";
  return inward ? "Pocket grouped into the body" : "Face grouped into the body";
}

/** Keep host body id when a cut/union result replaces an existing CSG host. */
function asPreservedCsgBody(host: WorkplaneShape, group: WorkplaneShape): WorkplaneShape {
  // Always preserve the host id so face-sketch links, selection, and Features stay stable
  // when the first cut/join wraps a bare box/cylinder/import into a CSG body.
  const bodyId = host.id;
  const body = bodyId === group.id
    ? { ...group, name: host.name || group.name, color: host.color || group.color }
    : { ...group, id: bodyId, name: host.name, color: host.color };
  return rewriteSketchHostIds(body, host.id, bodyId);
}

/** World triangles for face-sketch outlines — prefer evaluated mesh caches (CSG/import). */
function worldTrianglesForHostShape(host: WorkplaneShape) {
  const mesh = meshForShape(host);
  return worldTrianglesFromMeshData(mesh.vertices, mesh.faces);
}

function debugShapeSummary(shape: WorkplaneShape): Record<string, unknown> {
  return {
    id: shape.id,
    name: shape.name,
    kind: shape.kind,
    hole: Boolean(shape.hole),
    x: Number(shape.x.toFixed(3)),
    z: Number(shape.z.toFixed(3)),
    elevation: Number((shape.elevation ?? 0).toFixed(3)),
    width: Number(shapeWidth(shape).toFixed(3)),
    depth: Number(shapeDepth(shape).toFixed(3)),
    height: Number(shape.height.toFixed(3)),
    rotation: Number(shape.rotation.toFixed(3)),
    rotationX: Number((shape.rotationX ?? 0).toFixed(3)),
    rotationZ: Number((shape.rotationZ ?? 0).toFixed(3)),
    mirrorX: Boolean(shape.mirrorX),
    mirrorY: Boolean(shape.mirrorY),
    mirrorZ: Boolean(shape.mirrorZ),
    importedTriangles: shape.importedMesh?.triangleCount ?? 0,
    imagePlate: shape.imagePlate ? `${shape.imagePlate.pixelWidth}x${shape.imagePlate.pixelHeight}` : null,
    edgeTreatments: shape.edgeTreatments ?? [],
    cadDisplayEdgeCount: shape.cadDisplayEdges?.length ?? null,
    cadDisplayEdgesVersion: shape.cadDisplayEdgesVersion ?? null,
    edgeResizeMode: shape.edgeResizeMode ?? "scale",
    cadBrepLength: shape.cadBrep?.length ?? 0,
    cadPrimitiveKind: shape.cadPrimitiveFrame?.kind ?? null,
    groupedCount: shape.groupedShapes?.length ?? 0,
    children: shape.groupedShapes?.map(debugShapeSummary) ?? [],
  };
}

function compactShapeSummary(shape: WorkplaneShape, index: number) {
  const childSummary = shape.groupedShapes
    ?.map((child) => `${child.kind}${child.hole ? "H" : "S"}${child.importedMesh ? "I" : ""}`)
    .join("+");
  return [
    `${index}:${shape.kind}${shape.hole ? "H" : "S"}${shape.importedMesh ? "I" : ""}${shape.imagePlate ? "P" : ""}`,
    `g${shape.groupedShapes?.length ?? 0}`,
    `tri${shape.importedMesh?.triangleCount ?? 0}`,
    `edge${shape.edgeTreatments?.map((feature) => `${feature.kind}:${feature.amount}:${feature.edgeCount}:${feature.chamferAngle ?? ""}:${feature.filletProfile ?? ""}`).join("|") ?? ""}`,
    `viewEdges${shape.cadDisplayEdges?.length ?? "auto"}v${shape.cadDisplayEdgesVersion ?? 0}`,
    `edgeResize${shape.edgeResizeMode ?? "scale"}`,
    `brep${shape.cadBrep?.length ?? 0}`,
    `prim${shape.cadPrimitiveFrame ? `${shape.cadPrimitiveFrame.kind}:${shape.cadPrimitiveFrame.width}:${shape.cadPrimitiveFrame.depth}:${shape.cadPrimitiveFrame.height}` : ""}`,
    `p${Number(shape.x.toFixed(2))},${Number(shape.z.toFixed(2))},${Number((shape.elevation ?? 0).toFixed(2))}`,
    `d${Number(shapeWidth(shape).toFixed(2))}x${Number(shapeDepth(shape).toFixed(2))}x${Number(shape.height.toFixed(2))}`,
    `r${Number((shape.rotationX ?? 0).toFixed(1))},${Number(shape.rotation.toFixed(1))},${Number((shape.rotationZ ?? 0).toFixed(1))}`,
    `m${shape.mirrorX ? "x" : ""}${shape.mirrorY ? "y" : ""}${shape.mirrorZ ? "z" : ""}`,
    childSummary ? `c[${childSummary}]` : "c[]",
  ].join(",");
}

function mcpShapeSummary(shape: WorkplaneShape): SketchForgeMcpShapeSummary {
  return {
    id: shape.id,
    name: shape.name,
    kind: shape.kind,
    color: shape.color,
    hole: Boolean(shape.hole),
    locked: Boolean(shape.locked),
    hidden: Boolean(shape.hidden),
    position: {
      x: shape.x,
      z: shape.z,
      elevation: shape.elevation ?? 0,
    },
    dimensions: {
      width: shapeWidth(shape),
      depth: shapeDepth(shape),
      height: shape.height,
      size: shape.size,
    },
    rotation: {
      x: shape.rotationX ?? 0,
      y: shape.rotation,
      z: shape.rotationZ ?? 0,
    },
    mirror: {
      x: Boolean(shape.mirrorX),
      y: Boolean(shape.mirrorY),
      z: Boolean(shape.mirrorZ),
    },
    edgeTreatments: shape.edgeTreatments ?? [],
    groupedCount: shape.groupedShapes?.length ?? 0,
    importedTriangles: shape.importedMesh?.triangleCount ?? 0,
    cadDisplayEdgeCount: shape.cadDisplayEdges?.length ?? null,
    sketchPointCount: shape.sketchProfile?.points.length ?? 0,
    sketchSegmentCount: shape.sketchProfile?.segments.length ?? 0,
    children: shape.groupedShapes?.map(mcpShapeSummary),
  };
}

function withOwnRegion<T extends { segments: Array<{ regionId?: string }> }>(geometry: T | null): T | null {
  if (!geometry) return null;
  const regionId = createLocalId("sketch-region");
  return {
    ...geometry,
    segments: geometry.segments.map((segment) => ({ ...segment, regionId })),
  };
}

/** Box maker panels start a plywood colour, so they read as wood on the bed. */
const BOX_PANEL_COLOR = "#c79a62";

function defaultMcpSketchProfile(width: number, depth: number): SketchProfile {
  const halfWidth = Math.max(0.01, width) / 2;
  const halfDepth = Math.max(0.01, depth) / 2;
  const pointIds = ["mcp-sketch-a", "mcp-sketch-b", "mcp-sketch-c", "mcp-sketch-d"].map((prefix) => createLocalId(prefix));
  return {
    points: [
      { id: pointIds[0], x: -halfWidth, z: -halfDepth, mode: "corner" },
      { id: pointIds[1], x: halfWidth, z: -halfDepth, mode: "corner" },
      { id: pointIds[2], x: halfWidth, z: halfDepth, mode: "corner" },
      { id: pointIds[3], x: -halfWidth, z: halfDepth, mode: "corner" },
    ],
    segments: [
      { id: createLocalId("mcp-sketch-segment"), startId: pointIds[0], endId: pointIds[1], kind: "line" },
      { id: createLocalId("mcp-sketch-segment"), startId: pointIds[1], endId: pointIds[2], kind: "line" },
      { id: createLocalId("mcp-sketch-segment"), startId: pointIds[2], endId: pointIds[3], kind: "line" },
      { id: createLocalId("mcp-sketch-segment"), startId: pointIds[3], endId: pointIds[0], kind: "line" },
    ],
    images: [],
  };
}

function mcpNumber(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function mcpString(value: unknown, fallback: string) {
  return typeof value === "string" && value.trim() ? value : fallback;
}

function mcpStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0);
  }
  return typeof value === "string" && value.length > 0 ? [value] : [];
}

function mcpNumberArray(value: unknown): number[] {
  return Array.isArray(value) ? value.filter((entry): entry is number => typeof entry === "number" && Number.isInteger(entry)) : [];
}

function mcpFiniteNumberArray(value: unknown): number[] {
  return Array.isArray(value) ? value.filter((entry): entry is number => typeof entry === "number" && Number.isFinite(entry)) : [];
}

function readMcpEditorIdentity() {
  const storageKey = "sketchforge.mcp.editorIdentity";
  try {
    const existing = JSON.parse(window.sessionStorage.getItem(storageKey) ?? "null") as { editorId?: unknown; editorNumber?: unknown } | null;
    if (typeof existing?.editorId === "string" && typeof existing.editorNumber === "number") {
      return { editorId: existing.editorId, editorNumber: existing.editorNumber };
    }
  } catch {
    // Session identity is best-effort; fall through and create a new one.
  }

  const randomValues = new Uint32Array(1);
  window.crypto?.getRandomValues?.(randomValues);
  const editorNumber = 10000 + ((randomValues[0] || Math.floor(Math.random() * 90000)) % 90000);
  const editorId = window.crypto?.randomUUID?.() ?? `sketchforge-editor-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const identity = { editorId, editorNumber };
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify(identity));
  } catch {
    // Private browsing can block sessionStorage; the in-memory identity is enough for this tab.
  }
  return identity;
}

/** Triangles in a part's stored mesh, so a Push Pull can mesh its result about as densely. Undefined for a part the viewport builds itself. */
function storedTriangleCount(shape: WorkplaneShape | null | undefined): number | undefined {
  const mesh = shape?.importedMesh;
  if (!mesh?.positions?.length) return undefined;
  return mesh.indices?.length ? Math.floor(mesh.indices.length / 3) : Math.floor(mesh.positions.length / 9);
}

export function SketchForgeEditor({
  initialShapes = [],
  initialHistory,
  initialHistoryIndex,
  initialSnap,
  initialWorkspace,
  openingNotice,
  onHome,
  onProjectShapesChange,
  onProjectSnapshot,
  onProjectWorkspaceChange,
  onProjectNameChange,
  onSaveProject,
  onSaveProjectAs,
  onRegisterLeaveGuard,
  hasMatchingSavedFile = false,
  projectId,
  projectName = "Mintr design",
  projectRevision = 0,
  onViewportReady,
  hostNotice = null,
  guidePlayback = null,
  onGuidePublished,
  onGuideCompleted,
  laserDesigns = [],
  onSendToLaser,
  onLoadDesignForLaser,
  designRevision,
}: {
  initialShapes?: WorkplaneShape[];
  initialHistory?: EditorHistoryEntry[];
  initialHistoryIndex?: number;
  initialSnap?: GridSize;
  initialWorkspace?: WorkplaneWorkspaceSettings;
  /** Said once when the design first opens, in place of the usual "Project synced". */
  openingNotice?: string | null;
  onHome?: () => void;
  onProjectShapesChange?: (snapshot: {
    projectId: string;
    shapes: WorkplaneShape[];
    history: EditorHistoryEntry[];
    historyIndex: number;
  }) => void;
  onProjectSnapshot?: (snapshot: { image: string; imageDark?: string; projectId: string; shapes: number }) => void;
  onProjectWorkspaceChange?: (snapshot: { projectId: string; workspace: WorkplaneWorkspaceSettings; snap: GridSize }) => void;
  onProjectNameChange?: (name: string) => void;
  onSaveProject?: ProjectSaveHandler;
  onSaveProjectAs?: ProjectSaveHandler;
  onRegisterLeaveGuard?: (guard: EditorLeaveGuard | null) => void;
  hasMatchingSavedFile?: boolean;
  projectId?: string | null;
  projectName?: string;
  projectRevision?: number;
  onViewportReady?: () => void;
  /** A message from the host (e.g. a background autosave failure) to show as a toast. `seq` changes per message. */
  hostNotice?: { seq: number; message: string } | null;
  /** Author history for a .mintrguide. The learner's undo stack stays separate. */
  guidePlayback?: GuideSession | null;
  /** `savedKind` is what the design is when the guide is saved: 3D print or Laser cut. */
  onGuidePublished?: (session: GuideSession, path: string | null, savedKind: DesignKind) => void;
  onGuideCompleted?: (id: string) => void;
  /** Laser designs to offer in Send to laser. */
  laserDesigns?: readonly { id: string; name: string; crystal?: boolean }[];
  /** Send to laser: hands the parts, marked pending, to a new laser design ("new") or an existing one. */
  onSendToLaser?: (target: string, sourceName: string, shapes: WorkplaneShape[]) => void | Promise<void>;
  /** Update from model: the 3D design's current parts. */
  onLoadDesignForLaser?: (designId: string) => Promise<{ name: string; shapes: WorkplaneShape[]; revision: number } | null>;
  /** A design's latest revision, to say when the model behind laser parts has changed. */
  designRevision?: (designId: string) => number | null;
} = {}) {
  const initialSceneRef = useRef<WorkplaneShape[] | null>(null);
  if (initialSceneRef.current === null) {
    initialSceneRef.current = initialShapes.map(canonicalizeShape);
  }
  const initialHistoryStateRef = useRef<EditorHistoryState | null>(null);
  if (initialHistoryStateRef.current === null) {
    initialHistoryStateRef.current = hydrateEditorHistoryState(initialSceneRef.current, initialHistory, initialHistoryIndex);
  }
  const [shapes, setShapes] = useState<WorkplaneShape[]>(() => initialSceneRef.current as WorkplaneShape[]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [clipboard, setClipboard] = useState<WorkplaneShape[]>([]);
  const [systemClipboardSupported, setSystemClipboardSupported] = useState(false);
  const [history, setHistory] = useState<EditorHistoryEntry[]>(() => (initialHistoryStateRef.current as EditorHistoryState).entries);
  const [historyIndex, setHistoryIndex] = useState(() => (initialHistoryStateRef.current as EditorHistoryState).index);
  // Every step of this design as a slim recipe, longer than the undo history, for "Make a guide".
  const guideLogRef = useRef<GuideLog>(EMPTY_GUIDE_LOG);
  const guideLogLoadedRef = useRef(false);
  // The step the guide maker is showing: from the undo history when it still has it, else the log.
  const [guidePreview, setGuidePreview] = useState<{ index: number; entry: EditorHistoryEntry } | null>(null);
  const [historyBrowse, setHistoryBrowse] = useState<number | null>(null);
  const historyBrowseRef = useRef<number | null>(null);
  historyBrowseRef.current = historyBrowse;
  useEffect(() => {
    if (historyBrowse === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setHistoryBrowse(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [historyBrowse]);
  const [importAsHole, setImportAsHole] = useState(false);
  const [stlSeatPrompt, setStlSeatPrompt] = useState<{ name: string; buffer: ArrayBuffer } | null>(null);
  const [modelLoadingName, setModelLoadingName] = useState<string | null>(null);
  const modelLoadingTokenRef = useRef(0);
  const [exactStepSaveProgress, setExactStepSaveProgress] = useState<{ done: number; total: number } | null>(null);
  const [unsavedPrompt, setUnsavedPrompt] = useState<{ saving: boolean } | null>(null);
  const unsavedPromptResolveRef = useRef<((leave: boolean) => void) | null>(null);
  const explicitSaveInFlightRef = useRef(false);
  /** Scene fingerprint at the last explicit save (or at project open); autosave does not move it. */
  const explicitSaveFingerprintRef = useRef<string | null>(null);
  const [placementRuler, setPlacementRuler] = useState<PlacementRulerSession | null>(null);
  const [workspaceSettings, setWorkspaceSettings] = useState<WorkplaneWorkspaceSettings>(() => {
    const normalized = normalizeWorkspaceSettings(initialWorkspace);
    setActiveDisplayQuality(normalized.displayQuality);
    return normalized;
  });
  const [snapGrid, setSnapGrid] = useState<GridSize>(() => normalizeSnapGrid(initialSnap, DEFAULT_SNAP_GRID));
  const [menuOpen, setMenuOpen] = useState(false);
  const [topPanel, setTopPanel] = useState<TopPanel>(null);
  const [renderedTopPanel, setRenderedTopPanel] = useState<TopPanel>(null);
  const [topPanelClosing, setTopPanelClosing] = useState(false);
  useEffect(() => {
    if (topPanel) {
      setRenderedTopPanel(topPanel);
      setTopPanelClosing(false);
      return;
    }
    setTopPanelClosing(true);
    const timer = window.setTimeout(() => {
      setRenderedTopPanel(null);
      setTopPanelClosing(false);
    }, 140);
    return () => window.clearTimeout(timer);
  }, [topPanel]);
  const [stepExporting, setStepExporting] = useState(false);
  const slicer = useSlicerChoice();
  const [exportSuccess, setExportSuccess] = useState<ExportSuccessPayload | null>(null);
  const exportSuccessSeqRef = useRef(0);
  const celebrateExport = useCallback((format: string, detail?: string) => {
    exportSuccessSeqRef.current += 1;
    setExportSuccess({ id: exportSuccessSeqRef.current, format, detail });
  }, []);
  const [blueprintExporting, setBlueprintExporting] = useState(false);
  const [blueprintExportOpen, setBlueprintExportOpen] = useState(false);
  const [alignMode, setAlignMode] = useState(false);
  const [faceSnap, setFaceSnap] = useState<{ source: { shapeId: string; point: [number, number, number]; normal: [number, number, number] } | null } | null>(null);
  const [modelPrompt, setModelPrompt] = useState<{ clientName: string; label: string; draftOnly: boolean; applying?:unknown } | null>(null);
  const [modelConnected, setModelConnected] = useState(false);
  const [modelAction, setModelAction] = useState("");
  const modelConsentSettleRef = useRef<((choice: "once" | "project" | "deny") => void) | null>(null);
  const [layFlat, setLayFlat] = useState(false);
  const [dropSurface, setDropSurface] = useState(false);
  const faceSnapMotionRef = useRef<((
    shapeId: string,
    pose: { x: number; z: number; elevation: number; rotationX: number; rotation: number; rotationZ: number },
    done: () => void,
    motion?: { durationMs?: number; liftMm?: number },
  ) => void) | null>(null);
  const [alignAnchorId, setAlignAnchorId] = useState<string | null>(null);
  const [alignPreview, setAlignPreview] = useState<{ axis: AlignAxis; target: AlignTarget } | null>(null);
  const [mirrorMode, setMirrorMode] = useState(false);
  const [mirrorPreviewAxis, setMirrorPreviewAxis] = useState<MirrorSide | null>(null);
  const [activeMode, setActiveMode] = useState("3D Design");
  const [notice, setNoticeState] = useState("Ready");
  // Messages say "click" and "Esc"; on the iPad they read "tap" and drop key-only hints (lib/touchText).
  const touchCopy = useTouchText();
  const openingNoticeRef = useRef(openingNotice ?? null);
  const [noticeVisible, setNoticeVisible] = useState(false);
  const [noticeSeq, setNoticeSeq] = useState(0);
  const [noticeQuiet, setNoticeQuiet] = useState(false);
  const failureNoticesOnlyRef = useRef(workspaceSettings.failureNoticesOnly);
  const setNotice = useCallback((message: string) => {
    const show = failureNoticesOnlyRef.current ? noticeIsFailure(message) : noticeIsActionable(message);
    if (!show) {
      setNoticeVisible(false);
      return;
    }
    setNoticeState(message);
    setNoticeQuiet(isQuietNotice(message));
    // Bump even when the text is unchanged so a dismissed toast reappears.
    setNoticeSeq((value) => value + 1);
  }, []);
  const hostNoticeSeqRef = useRef<number | null>(null);
  useEffect(() => {
    if (!hostNotice || hostNoticeSeqRef.current === hostNotice.seq) return;
    hostNoticeSeqRef.current = hostNotice.seq;
    if (hostNotice.message) setNotice(hostNotice.message);
  }, [hostNotice, setNotice]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sketchImageInputRef = useRef<HTMLInputElement | null>(null);
  const booleanAutomationRunRef = useRef<string | null>(null);
  const projectHydratingRef = useRef(false);
  const projectInteractionActiveRef = useRef(false);
  const pendingProjectShapesRef = useRef<WorkplaneShape[] | null>(null);
  const projectSyncTimerRef = useRef<number | null>(null);
  const lastProjectShapesSyncRef = useRef("");
  const lastProjectShapesEchoRef = useRef<string | null>(null);
  const lastProjectIdRef = useRef<string | null>(null);
  const lastProjectFrameRef = useRef<string | null>(null);
  const shapesRef = useRef(shapes);
  const selectedIdsRef = useRef(selectedIds);
  const workspaceSettingsRef = useRef(workspaceSettings);
  const noticeRef = useRef(notice);
  const projectInfoRef = useRef({ projectId: projectId ?? null, projectName });
  const historyIndexRef = useRef(historyIndex);
  const historyRef = useRef(history);
  /**
   * Depth of nested "apply this without recording a step" sections.
   *
   * Re-applying fillets after an undo runs through the ordinary commit path, and appending to the
   * history truncates everything above the cursor — so undoing a filleted boolean body threw the
   * redo stack away and stacked the re-application on top as undo steps of its own.
   */
  const historyWriteSuspendedRef = useRef(0);
  const interactionHistoryStartRef = useRef("");
  const interactionHistoryChangedRef = useRef(false);
  const interactionHistoryTimerRef = useRef<number | null>(null);
  const interactionStartShapesRef = useRef<Record<string, WorkplaneShape> | null>(null);
  const lastShapeActionRef = useRef<Record<string, ShapeRepeatAction>>({});
  const duplicateRepeatDeltasRef = useRef<Map<string, ShapeRepeatDelta>>(new Map());
  const viewNudgeAxesRef = useRef<ViewNudgeAxes>(DEFAULT_VIEW_NUDGE_AXES);
  const rotationEditApiRef = useRef<{ dismiss: () => void } | null>(null);
  const [projectInteractionActive, setProjectInteractionActive] = useState(false);
  const [toolbarMode, setToolbarMode] = useState<ToolbarMode>("geometry");
  const tablet = useTabletLayout();
  const [shapeRailPinned, setShapeRailPinned] = useState(false);
  const [shapeRailHidden, setShapeRailHidden] = useState(false);
  /** The rail shows the Parts tree instead of the shape catalog; it then stays open while something is selected. */
  const [partsTreeOpen, setPartsTreeOpen] = useState(false);
  // On iPad the part panel and the Shapes bar share one edge tab: hiding the part panel
  // hides the Shapes bar (or the Parts tree) too, so the tab never just swaps one for the other.
  useEffect(() => {
    if (!tablet) return;
    const hideBoth = () => {
      setShapeRailPinned(false);
      setPartsTreeOpen(false);
    };
    window.addEventListener("mintr:hide-side-panels", hideBoth);
    return () => window.removeEventListener("mintr:hide-side-panels", hideBoth);
  }, [tablet]);
  const [sketchActive, setSketchActive] = useState(false);
  const beginBlankSketchRef = useRef<() => void>(() => {});
  const beginSketchFacePickRef = useRef<() => void>(() => {});
  const abandonSketchSessionRef = useRef<(nextMode: ToolbarMode) => void>(() => {});
  const [sketchFacePickMode, setSketchFacePickMode] = useState(false);
  const [sketchEditOffer, setSketchEditOffer] = useState<{ shapeId: string; name: string; plane: SketchPlane } | null>(null);
  const [lessonExport, setLessonExport] = useState<LessonExportReport | null>(null);
  const [lessonCoachDismissed, setLessonCoachDismissed] = useState(hasLessonCoachBeenDismissed);
  const [guideCoachDismissed, setGuideCoachDismissed] = useState(false);
  const [guideConfetti, setGuideConfetti] = useState(false);
  // "Make a guide": the open storyboard. `guideId` stays the same when a guide is saved again, so its card updates.
  const [guideDraft, setGuideDraft] = useState<(GuideBuilderDraft & { guideId: string; editingExisting: boolean }) | null>(null);
  const guideCompletedRef = useRef(false);
  const guideConfettiArmed = useRef(false);
  const [sketchTool, setSketchTool] = useState<SketchTool>("line");
  const [eraseWhole, setEraseWhole] = useState(false);
  const [offsetRing, setOffsetRing] = useState<OffsetTarget | null>(null);
  const [offsetText, setOffsetText] = useState("");
  const [offsetOutward, setOffsetOutward] = useState(true);
  const offsetInputRef = useRef<HTMLInputElement | null>(null);
  const [sketchHoverTool, setSketchHoverTool] = useState<SketchCoachKey | null>(null);
  const sketchPickAtRef = useRef<{ x: number; z: number } | null>(null);
  const [sketchPolygonSides, setSketchPolygonSides] = useState(DEFAULT_SKETCH_POLYGON_SIDES);
  const [polygonSidesPrompt, setPolygonSidesPrompt] = useState<number | null>(null);
  const [extrudeHeightPrompt, setExtrudeHeightPrompt] = useState<number | null>(null);
  const [extrudeAsHole, setExtrudeAsHole] = useState(false);
  /** Set while an extrude is previewed in View in 3D: the view to go back to. */
  const [extrudeLook, setExtrudeLook] = useState<SketchFocusMode | null>(null);
  /** The preview waits for the camera to swing round, then rises out of the sketch. */
  const [extrudePreviewReady, setExtrudePreviewReady] = useState(false);
  /** Finishing from the preview: the preview stays up until the real part replaces it. */
  const [extrudeBuilding, setExtrudeBuilding] = useState(false);
  /** True for the moment the sketch tools fade out after a finish. */
  const [sketchLeaving, setSketchLeaving] = useState(false);
  const extrudeLookRef = useRef(extrudeLook);
  /** True while a tutorial is on its extrude step; set where the guide prompt is worked out. */
  const guideExtrudeStepRef = useRef(false);
  extrudeLookRef.current = extrudeLook;
  useEffect(() => {
    if (extrudeLook === null) {
      setExtrudePreviewReady(false);
      return;
    }
    const timer = window.setTimeout(() => setExtrudePreviewReady(true), prefersReducedMotion() ? 0 : 420);
    return () => window.clearTimeout(timer);
  }, [extrudeLook]);
  const [revolvePrompt, setRevolvePrompt] = useState<null | { phase: "pick" } | { phase: "confirm"; axis: SketchRevolveAxis }>(null);
  const [sweepPrompt, setSweepPrompt] = useState<
    null
    | { phase: "pick-outline" }
    | { phase: "pick-path"; outlineId: string }
    | { phase: "confirm"; spec: NonNullable<WorkplaneShape["sketchSweep"]> }
  >(null);
  const [sweepPreview, setSweepPreview] = useState<WorkplaneShape | null>(null);
  const [sweepBuildError, setSweepBuildError] = useState<string | null>(null);
  const [sketchProfile, setSketchProfile] = useState<SketchProfile>(() => emptySketchProfile());
  const [sketchDoc, setSketchDoc] = useState<SketchDoc>(() => createEmptySketchDoc(defaultSketchPlane()));
  const [sketchFocusMode, setSketchFocusMode] = useState<SketchFocusMode>("2d");
  const [sketchFrameRequest, setSketchFrameRequest] = useState(0);
  const [sketchSolveStatus, setSketchSolveStatus] = useState<SketchDefinitionStatus>("empty");
  const [sketchDof, setSketchDof] = useState(0);
  const [sketchConflicts, setSketchConflicts] = useState<string[]>([]);
  /** The sketch whose Mintr Pro rules resisted a drag while Pro is off: it gets one quiet line saying so. */
  const [sketchProNoteFor, setSketchProNoteFor] = useState<string | null>(null);
  /** Mintr Pro: what the last value change could not do, for the Values card of that part. */
  const [valuesReport, setValuesReport] = useState<{ bodyId: string; problems: string[] } | null>(null);
  const [sketchHistory, setSketchHistory] = useState<SketchProfile[]>([emptySketchProfile()]);
  const [sketchHistoryIndex, setSketchHistoryIndex] = useState(0);
  const sketchHistoryRef = useRef(sketchHistory);
  const sketchHistoryIndexRef = useRef(sketchHistoryIndex);
  const [sketchActivePointId, setSketchActivePointId] = useState<string | null>(null);
  const [sketchSelection, setSketchSelection] = useState<SketchSelection>(null);
  const [sketchMeasureStart, setSketchMeasureStart] = useState<SketchPoint | null>(null);
  const [sketchMeasurement, setSketchMeasurement] = useState<SketchMeasurement>(null);
  const [sketchClipboard, setSketchClipboard] = useState<SketchClipboard | null>(null);
  const [editingSketchShapeId, setEditingSketchShapeId] = useState<string | null>(null);
  const [activeFeatureId, setActiveFeatureId] = useState<string | null>(null);
  const [lastSketchSnap, setLastSketchSnap] = useState<SketchSnapResult | null>(null);
  const [edgeModifier, setEdgeModifier] = useState<EdgeModifierSession | null>(null);
  const [shellSession, setShellSession] = useState<{
    thickness: number;
    corners: "sharp" | "round";
    cornerRadius: number;
    openings: Array<"top" | "bottom" | "front" | "back" | "left" | "right">;
    busy: boolean;
    prepared: boolean;
    error: string | null;
    preview: WorkplaneShape | null;
  } | null>(null);
  const shellSessionRef = useRef(shellSession);
  useEffect(() => {
    shellSessionRef.current = shellSession;
  }, [shellSession]);
  const [faceSession, setFaceSession] = useState<{
    shapeId: string;
    faces: CadPlanarFace[];
    hoverFaceId: number | null;
    selectedFaceId: number | null;
    kept: FaceDraft[];
    direction: "out" | "in";
    inset: number;
    cornerRadius: number;
    depth: number;
    smooth: boolean;
    separate: boolean;
    joinThrough: boolean;
    busy: boolean;
    prepared: boolean;
    error: string | null;
  } | null>(null);
  const faceSessionRef = useRef(faceSession);
  useEffect(() => {
    faceSessionRef.current = faceSession;
  }, [faceSession]);
  const [faceCutPreview, setFaceCutPreview] = useState<WorkplaneShape | null>(null);
  const [pushPullSession, setPushPullSession] = useState<{
    faces: CadPlanarFace[];
    selectedFaceId: number | null;
    hoverFaceId: number | null;
    distance: number;
    dragging: boolean;
    settling: boolean;
    ghostOpacity: number;
    busy: boolean;
    prepared: boolean;
    error: string | null;
    preview: WorkplaneShape | null;
    /** Apply was pressed before the preview finished; apply this distance once it lands. */
    applyQueued?: number;
  } | null>(null);
  const pushPullSessionRef = useRef(pushPullSession);
  useEffect(() => {
    pushPullSessionRef.current = pushPullSession;
  }, [pushPullSession]);
  const [splitSession, setSplitSession] = useState<{
    shapeId: string;
    axis: SplitAxis;
    offset: number;
    joint: CutJoint;
    clearance: number;
    /** A plain split turns each piece cut face down on the workplane. */
    layFlat: boolean;
  } | null>(null);
  /** The last Lay pieces cut-side down choice, so the next Split starts with it. */
  const splitLayFlatRef = useRef(false);
  /** The texture being tried on one part. It shows at once; nothing is saved until Apply. */
  const [textureSession, setTextureSession] = useState<{
    shapeId: string;
    draft: SurfaceTexture;
    hadTexture: boolean;
  } | null>(null);
  const [texturePicking, setTexturePicking] = useState(false);
  const edgeModifierRef = useRef<EdgeModifierSession | null>(null);
  const [circularPattern, setCircularPattern] = useState<CircularPatternSession | null>(null);
  const circularPatternRef = useRef<CircularPatternSession | null>(null);
  /** A pattern panel slider is being dragged: the original's handles hide meanwhile. */
  const [patternSliderDragging, setPatternSliderDragging] = useState(false);
  const [linearPattern, setLinearPattern] = useState<LinearPatternSession | null>(null);
  const linearPatternRef = useRef<LinearPatternSession | null>(null);
  const [valueDialog, setValueDialog] = useState<ValueDialogState>(null);
  const [sketchLineweightDraft, setSketchLineweightDraft] = useState<string | null>(null);
  const [modeTransitioning, setModeTransitioning] = useState(false);
  const [hotkeys, setHotkeys] = useState(() => loadHotkeyBindings());
  const cadModifierWorkerRef = useRef<Worker | null>(null);
  const cadModifierPendingRef = useRef(new Map<number, {
    resolve: (message: CadModifierWorkerResponse) => void;
    reject: (error: Error) => void;
    timer: number;
    mesh?: Extract<CadModifierWorkerResponse, { type: "preview" }>;
  }>());
  const cadModifierRequestRef = useRef(0);
  const cadModifierPrepareRef = useRef(0);
  const cadModifierLatestPreviewRef = useRef(0);
  const cadPreviewSendRef = useRef<(payload: {
    type: "preview";
    kind: CadModifierKind;
    edgeIds: number[];
    amount: number;
    quality: CadModifierQuality;
    chamferAngle: number;
    filletProfile: FilletProfile;
  }) => number | null>(() => null);
  const cadPreviewQueueRef = useRef(createCadPreviewQueue((payload: {
    type: "preview";
    kind: CadModifierKind;
    edgeIds: number[];
    amount: number;
    quality: CadModifierQuality;
    chamferAngle: number;
    filletProfile: FilletProfile;
  }) => cadPreviewSendRef.current(payload)));
  const cadModifierBaseShapeRef = useRef<WorkplaneShape | null>(null);
  const reapplyEdgeTreatmentsRef = useRef<(shape: WorkplaneShape) => Promise<void>>(async () => {});
  /**
   * `resized`: the part was resized and is rebuilt at its new size; the rebuild replaces the
   * resize's own undo entry instead of adding one.
   */
  /**
   * The part rebuilt from its first `count` steps only: the part as it was right after step
   * `count - 1`, or before its first step for 0. Editing a step opens its tool on the part
   * with the steps before it; "Show up to here" shows the part with the steps up to it.
   */
  const partWithStepsRef = useRef<(shape: WorkplaneShape, count: number) => Promise<WorkplaneShape | null>>(async () => null);
  /**
   * `requireAllSteps`: commit only when every step still fits; otherwise keep the part as it is
   * and say which step did not (used to check a new step order).
   */
  const replayPartStepsRef = useRef<(shapeId: string, features: PartFeature[], label: string, base?: WorkplaneShape, options?: { resized?: boolean; requireAllSteps?: boolean }) => Promise<boolean>>(async () => false);
  const cadModifierBaseFingerprintRef = useRef("");
  const cadModifierSourcePartsRef = useRef<WorkplaneShape[]>([]);
  const cadModifierEditBeforeRef = useRef<WorkplaneShape | null>(null);
  /** Editing a step in the middle of a part: the steps after it, put back once the edit is applied. */
  const cadModifierLaterStepsRef = useRef<PartFeature[] | null>(null);
  /** A push or pull step being edited: its face is picked again once the part's faces are ready. */
  const pushPullEditStepRef = useRef<Extract<PartFeature, { kind: "pushPull" }> | null>(null);
  /** Pro "Show up to here": the part as it was after one of its steps, shown in place of the live part. */
  const [stepPreview, setStepPreview] = useState<{ bodyId: string; stepId: string; shape: WorkplaneShape; fingerprint: string } | null>(null);
  const edgePreviewShapeRef = useRef<WorkplaneShape | null>(null);
  const edgePreviewSmoothRef = useRef(false);
  const edgeRefineRequestRef = useRef<number | null>(null);
  const cadModifierWatchdogRef = useRef<{ requestId: number; phase: CadModifierRequestPhase; timer: number } | null>(null);
  const cadModifierWorkerRestartRef = useRef<() => Worker | null>(() => null);
  const cadModifierNativeLiveRef = useRef(false);
  const cadModifierDispatchRef = useRef<(message: CadModifierWorkerResponse) => void>(() => {});
  /** Monotonic remesh generation — stale async remesh results are ignored. */
  const remeshGenerationRef = useRef(0);
  const sketchExtrudeBusyRef = useRef(false);
  /** One modifier Apply (fillet/chamfer/push-pull/split) in flight at a time. */
  const cadApplyBusyRef = useRef(false);
  /** Debounced CSG remesh while dragging feature property sliders. */
  const featureRemeshTimerRef = useRef<number | null>(null);
  const pendingFeatureRemeshRef = useRef<{ bodyId: string; message: string } | null>(null);
  /** True after a Manifold-only (skipOcct) remesh — flush exact CAD on pointer-up. */
  const featureRemeshNeedsExactRef = useRef(false);
  const lastMcpErrorRef = useRef<string | null>(null);
  const executeMcpCommandRef = useRef<((command: SketchForgeMcpCommand) => Promise<unknown>) | null>(null);

  const clearCadModifierWatchdog = useCallback((requestId?: number) => {
    const active = cadModifierWatchdogRef.current;
    if (!active || (requestId !== undefined && active.requestId !== requestId)) return;
    window.clearTimeout(active.timer);
    cadModifierWatchdogRef.current = null;
  }, []);

  const armCadModifierWatchdog = useCallback((requestId: number, phase: CadModifierRequestPhase) => {
    clearCadModifierWatchdog();
    const timer = window.setTimeout(() => {
      const active = cadModifierWatchdogRef.current;
      if (!active || active.requestId !== requestId) return;
      cadModifierWatchdogRef.current = null;
      cadModifierWorkerRef.current?.terminate();
      cadModifierWorkerRef.current = null;
      cadModifierNativeLiveRef.current = false;
      cadModifierRequestRef.current += 1;
      cadModifierPrepareRef.current = cadModifierRequestRef.current;
      cadModifierWorkerRestartRef.current();
      const message = faceSessionRef.current
        ? "Face timed out loading faces. Close it and try again."
        : pushPullSessionRef.current
        ? "Push Pull timed out loading faces. Close it and try again."
        : shellSessionRef.current
          ? "Hollow timed out in the CAD kernel. Try a thicker wall or fewer openings, or close Hollow and try again."
          : cadModifierTimeoutMessage(phase);
      setEdgeModifier((current) => current ? {
        ...current,
        busy: false,
        prepared: false,
        preview: null,
        error: message,
      } : current);
      setPushPullSession((current) => current ? {
        ...current,
        busy: false,
        prepared: false,
        preview: null,
        error: message,
      } : current);
      // Hollow used to keep its spinner forever after a kernel timeout.
      setShellSession((current) => current ? {
        ...current,
        busy: false,
        prepared: false,
        preview: null,
        error: message,
      } : current);
      setFaceSession((current) => current ? {
        ...current,
        busy: false,
        prepared: false,
        error: message,
      } : current);
      setNotice(message);
    }, hardwareProfile().modifierTimeoutMs || cadModifierRequestTimeoutMs());
    cadModifierWatchdogRef.current = { requestId, phase, timer };
  }, [clearCadModifierWatchdog]);

  useEffect(() => {
    let disposed = false;
    const rejectPendingRequests = (message: string) => {
      cadModifierPendingRef.current.forEach((pending) => {
        window.clearTimeout(pending.timer);
        pending.reject(new Error(message));
      });
      cadModifierPendingRef.current.clear();
    };
    const reportWorkerFailure = (worker: Worker | null, detail?: string) => {
      if (worker && cadModifierWorkerRef.current !== worker) return;
      clearCadModifierWatchdog();
      worker?.terminate();
      cadModifierWorkerRef.current = null;
      rejectPendingRequests(cadModifierWorkerFailureMessage());
      const requestId = cadModifierRequestRef.current + 1;
      cadModifierRequestRef.current = requestId;
      cadModifierPrepareRef.current = requestId;
      cadModifierLatestPreviewRef.current = requestId;
      cadPreviewQueueRef.current.reset();
      if (detail) {
        console.error("[PeakCAD] CAD worker failed to start:", detail);
      }
      if (cadModifierBaseShapeRef.current) {
        // Surfaced by the edge modifier panel's own error state — skip the redundant toast.
        const message = cadModifierWorkerFailureMessage();
        setEdgeModifier((current) => current ? { ...current, busy: false, prepared: false, preview: null, error: message } : current);
      }
    };
    const spareWorkersRef = { current: [] as Worker[] };
    const bindPrimaryWorker = (worker: Worker) => {
      worker.onmessage = handleWorkerMessage;
      worker.onerror = (event) => {
        event.preventDefault();
        const detail = [event.message, event.filename, event.lineno].filter(Boolean).join(" @ ");
        reportWorkerFailure(worker, detail || "worker error event");
      };
      worker.onmessageerror = () => reportWorkerFailure(worker, "worker messageerror");
      return worker;
    };
    const createWorker = () => {
      if (disposed) return null;
      cadModifierWorkerRef.current?.terminate();
      spareWorkersRef.current.forEach((spare) => spare.terminate());
      spareWorkersRef.current = [];
      try {
        // Single primary worker only — a warm spare doubled startup failures and memory
        // without helping the common fillet/chamfer path (OCCT loads lazily on prepare).
        const adopted = takePreloadedCadModifierWorker();
        const worker = bindPrimaryWorker(adopted ?? new Worker(new URL("../workers/cadModifier.worker.ts", import.meta.url), { type: "module" }));
        cadModifierWorkerRef.current = worker;
        return worker;
      } catch (error) {
        reportWorkerFailure(null, error instanceof Error ? error.message : String(error));
        return null;
      }
    };
    function handleWorkerMessage(event: MessageEvent<CadModifierWorkerResponse>) {
      const message = event.data;
      clearCadModifierWatchdog(message.requestId);
      const pending = cadModifierPendingRef.current.get(message.requestId);
      if (pending) {
        window.clearTimeout(pending.timer);
        cadModifierPendingRef.current.delete(message.requestId);
        if (message.type === "error") {
          pending.reject(new Error(message.message));
        } else {
          pending.resolve(message);
        }
        return;
      }
      if (message.type === "ready") {
        if (message.requestId !== cadModifierPrepareRef.current) return;
        if (faceSessionRef.current) {
          const faces = message.planarFaces ?? [];
          setFaceSession((current) => current ? {
            ...current,
            faces,
            prepared: true,
            busy: false,
            error: faces.length > 0 ? null : "Pad/Pocket needs a flat face.",
          } : current);
          setNotice(faces.length > 0 ? "Click a flat face" : "Pad/Pocket needs a flat face.");
          return;
        }
        if (pushPullSessionRef.current) {
          const faces = message.planarFaces ?? [];
          // A push or pull step being edited picks its face again, as a rebuild would.
          const editStep = pushPullEditStepRef.current;
          pushPullEditStepRef.current = null;
          const editFace = editStep ? faceForStep(editStep, faces) : null;
          if (editStep && !editFace) setNotice("The face this step was made on could not be found. Drag a face to make it again.");
          setPushPullSession((current) => current ? {
            ...current,
            faces,
            prepared: true,
            busy: false,
            ...(editFace && editStep ? { selectedFaceId: editFace.id, distance: editStep.distance } : {}),
            error: faces.length > 0 ? null : "Push Pull needs a flat face.",
          } : current);
          return;
        }
        if (shellSessionRef.current) {
          setShellSession((current) => current ? { ...current, prepared: true, busy: true, error: null } : current);
          return;
        }
        setEdgeModifier((current) => {
          if (!current) return current;
          // A recorded step finds its edges the way a rebuild does; an older recipe matches by fingerprint.
          const fromStep = current.editStep ? edgesForStep(current.editStep, { edges: message.edges, planarFaces: message.planarFaces ?? [] }) : null;
          const rematched = fromStep
            ?? (current.editRecipe
              ? matchRecipeEdgeIds(current.editRecipe, message.edges, current.sharpAngle)
              : []);
          const selectedEdgeIds = rematched.length > 0 ? rematched : [];
          const hasEdges = selectedEdgeIds.length > 0 || message.selectableEdgeIds.length > 0;
          return {
            ...current,
            edges: message.edges,
            selectedEdgeIds,
            busy: selectedEdgeIds.length > 0,
            prepared: true,
            preview: null,
            componentPreviews: [],
            error: hasEdges
              ? null
              : "No sharp manifold edges were found at this threshold",
          };
        });
        return;
      }
      if (message.type === "preview") {
        const isLatest = message.requestId === cadModifierLatestPreviewRef.current;
        const settled = message.smooth
          ? { status: "idle" as const, requestId: null }
          : cadPreviewQueueRef.current.settle(message.requestId);
        if (!isLatest) return;
        if (pushPullSessionRef.current) {
          const base = cadModifierBaseShapeRef.current;
          const rawPreview = base ? shapeFromCadMesh(base, message.positions, message.normals, message.indices, message.brep, message.step) : null;
          const preview = rawPreview ? {
            ...rawPreview,
            cadDisplayEdges: (message.displayEdges?.length ?? 0) > 0
              ? cadDisplayEdgesForShape(rawPreview, message.displayEdges)
              : (pushPullSessionRef.current.preview?.cadDisplayEdges ?? cadDisplayEdgesForShape(rawPreview, message.displayEdges ?? [])),
            cadDisplayEdgesVersion: 2 as const,
          } : null;
          setPushPullSession((current) => current ? {
            ...current,
            preview,
            busy: false,
            error: preview ? null : cadFailureCopy("That push went through the part. Try a smaller distance.", "pushPull"),
          } : current);
          return;
        }
        if (shellSessionRef.current) {
          const base = cadModifierBaseShapeRef.current;
          const rawPreview = base ? shapeFromCadMesh(base, message.positions, message.normals, message.indices, message.brep, message.step) : null;
          const preview = rawPreview ? {
            ...rawPreview,
            cadDisplayEdges: (message.displayEdges?.length ?? 0) > 0
              ? cadDisplayEdgesForShape(rawPreview, message.displayEdges)
              : (shellSessionRef.current.preview?.cadDisplayEdges ?? cadDisplayEdgesForShape(rawPreview, message.displayEdges ?? [])),
            cadDisplayEdgesVersion: 2 as const,
          } : null;
          setShellSession((current) => current ? {
            ...current,
            preview,
            busy: false,
            error: preview ? null : cadFailureCopy("The CAD kernel returned an empty body", "fillet"),
          } : current);
          if (rawPreview) setNotice("Hollow preview ready");
          return;
        }
        const base = cadModifierBaseShapeRef.current;
        const sourceParts = cadModifierSourcePartsRef.current.length ? cadModifierSourcePartsRef.current : (base ? [base] : []);
        const rawPreview = base ? shapeFromCadMesh(base, message.positions, message.normals, message.indices, message.brep, message.step) : null;
        const preview = rawPreview ? {
          ...rawPreview,
          cadDisplayEdges: message.displayEdges.length
            ? cadDisplayEdgesForShape(rawPreview, message.displayEdges)
            : (edgePreviewShapeRef.current?.cadDisplayEdges ?? cadDisplayEdgesForShape(rawPreview, message.displayEdges)),
          cadDisplayEdgesVersion: 2 as const,
        } : null;
        edgePreviewShapeRef.current = preview;
        edgePreviewSmoothRef.current = Boolean(message.smooth && preview);
        if (message.smooth) edgeRefineRequestRef.current = null;
        const componentPreviews = message.components
          ? cadModifierComponentPreviews(sourceParts, message.components)
          : null;
        setEdgeModifier((current) => current ? {
          ...current,
          preview,
          componentPreviews: componentPreviews ?? current.componentPreviews,
          busy: settled.status === "sent",
          error: preview ? null : "The CAD kernel returned an empty edge treatment",
        } : current);
        if (preview && !message.smooth) {
          const skipped = message.skippedEdgeCount ?? 0;
          const requested = edgeModifierRef.current?.selectedEdgeIds.length ?? 0;
          setNotice(
            skipped > 0 && requested > 0
              ? `${requested - skipped} of ${requested} edges previewed — ${skipped} could not be ${edgeModifierRef.current?.kind === "chamfer" ? "chamfered" : "rounded"} at this size`
              : "Edge treatment preview ready",
          );
        }
        if (!message.smooth && settled.status === "idle" && preview && base) {
          const amount = edgeModifierRef.current?.amount ?? 1;
          const tolerances = curvedDisplayTessellation(amount, curveSidesForShape(base));
          const refineId = postCadModifierRequest({ type: "refine", ...tolerances });
          if (refineId !== null && cadModifierLatestPreviewRef.current === message.requestId) {
            edgeRefineRequestRef.current = refineId;
            cadModifierLatestPreviewRef.current = refineId;
          }
        }
        return;
      }
      if (message.type === "previewBrep") {
        if (message.requestId !== cadModifierLatestPreviewRef.current) return;
        setEdgeModifier((current) => {
          if (!current?.preview) return current;
          const componentPreviews = current.componentPreviews.map((component, index) => {
            const brep = message.componentBreps?.[index];
            if (!brep) return component;
            return { ...component, shape: { ...component.shape, cadBrep: brep } };
          });
          return {
            ...current,
            preview: { ...current.preview, cadBrep: message.brep },
            componentPreviews,
          };
        });
        return;
      }
      if (message.type === "error") {
        if (pushPullSessionRef.current) {
          // The panel shows friendly copy; keep the kernel's own words in the console for triage.
          console.warn("[push-pull] kernel error:", message.message);
        }
        if (!message.resetSession && message.requestId === edgeRefineRequestRef.current) {
          edgeRefineRequestRef.current = null;
          setEdgeModifier((current) => current ? { ...current, busy: false } : current);
          return;
        }
        const settled = cadPreviewQueueRef.current.settle(message.requestId);
        if (message.requestId < cadModifierLatestPreviewRef.current) return;
        if (message.resetSession) {
          const requestId = cadModifierRequestRef.current + 1;
          cadModifierRequestRef.current = requestId;
          cadModifierLatestPreviewRef.current = requestId;
          cadPreviewQueueRef.current.reset();
          cadModifierPrepareRef.current = requestId;
          cadModifierBaseShapeRef.current = null;
          cadModifierBaseFingerprintRef.current = "";
          cadModifierSourcePartsRef.current = [];
          cadModifierEditBeforeRef.current = null;
          edgePreviewShapeRef.current = null;
          edgePreviewSmoothRef.current = false;
          edgeRefineRequestRef.current = null;
          setEdgeModifier(null);
          setShellSession(null);
          setPushPullSession(null);
          setFaceSession(null);
          setFaceCutPreview(null);
          setNotice(cadFailureCopy(message.message, pushPullSessionRef.current ? "pushPull" : "fillet"));
          return;
        }
        if (faceSessionRef.current) {
          const text = message.message?.trim();
          setFaceSession((current) => current ? {
            ...current,
            busy: false,
            error: text && text.length < 180 ? text : "Face could not read that solid.",
          } : current);
          return;
        }
        if (pushPullSessionRef.current) {
          setPushPullSession((current) => current ? { ...current, busy: false, preview: null, error: cadFailureCopy(message.message, "pushPull") } : current);
          return;
        }
        if (shellSessionRef.current) {
          setShellSession((current) => current ? { ...current, busy: false, error: cadFailureCopy(message.message, "fillet") } : current);
          return;
        }
        // The edge modifier panel already renders message.message as its error state.
        if (settled.status === "sent") return;
        setEdgeModifier((current) => current ? { ...current, busy: false, error: cadFailureCopy(message.message, current.kind === "chamfer" ? "chamfer" : "fillet") } : current);
      }
    }
    cadModifierDispatchRef.current = (message) => {
      handleWorkerMessage({ data: message } as MessageEvent<CadModifierWorkerResponse>);
    };
    cadModifierWorkerRestartRef.current = createWorker;
    return () => {
      disposed = true;
      clearCadModifierWatchdog();
      cadModifierWorkerRestartRef.current = () => null;
      rejectPendingRequests("The CAD worker was closed");
      cadModifierWorkerRef.current?.terminate();
      cadModifierWorkerRef.current = null;
      spareWorkersRef.current.forEach((spare) => spare.terminate());
      spareWorkersRef.current = [];
    };
  }, [clearCadModifierWatchdog]);

  const invalidateCadModifierSession = useCallback(() => {
    const wasActive = cadModifierBaseShapeRef.current !== null;
    if (!wasActive) return false;
    clearCadModifierWatchdog();
    const requestId = cadModifierRequestRef.current + 1;
    cadModifierRequestRef.current = requestId;
    cadModifierLatestPreviewRef.current = requestId;
    cadPreviewQueueRef.current.reset();
    cadModifierPrepareRef.current = requestId;
    if (cadModifierNativeLiveRef.current) {
      cadModifierNativeLiveRef.current = false;
      void requestNativeCadModifier({ type: "dispose" }, requestId, 4000);
    }
    cadModifierWorkerRef.current?.terminate();
    cadModifierWorkerRef.current = null;
    cadModifierBaseShapeRef.current = null;
    cadModifierBaseFingerprintRef.current = "";
    cadModifierSourcePartsRef.current = [];
    cadModifierEditBeforeRef.current = null;
    cadModifierLaterStepsRef.current = null;
    pushPullEditStepRef.current = null;
    edgePreviewShapeRef.current = null;
    edgePreviewSmoothRef.current = false;
    edgeRefineRequestRef.current = null;
    setEdgeModifier(null);
    setShellSession(null);
    setPushPullSession(null);
    setFaceSession(null);
    setFaceCutPreview(null);
    return true;
  }, [clearCadModifierWatchdog]);

  const clearEditorToolSessions = useCallback((keep?: "placement" | "align" | "mirror" | "linear" | "circular" | "fillet") => {
    if (keep !== "align") {
      setAlignMode(false);
      setAlignAnchorId(null);
      setAlignPreview(null);
    }
    if (keep !== "mirror") {
      setMirrorMode(false);
      setMirrorPreviewAxis(null);
    }
    if (keep !== "circular") {
      circularPatternRef.current = null;
      setCircularPattern(null);
    }
    if (keep !== "linear") {
      linearPatternRef.current = null;
      setLinearPattern(null);
    }
    if (keep !== "placement") {
      setPlacementRuler(null);
    }
    if (keep !== "fillet") {
      invalidateCadModifierSession();
    }
    setFaceSnap(null);
    setLayFlat(false);
    setDropSurface(false);
    setTextureSession(null);
    setTexturePicking(false);
  }, [invalidateCadModifierSession]);

  useEffect(() => {
    const warmBooleanRuntime = () => {
      warmManifoldBooleanWorker();
      void getManifoldRuntime().catch(() => {
        // Allow a real grouping action to retry if an idle preload was interrupted.
        clearManifoldRuntimeCache();
      });
      void nativeOcctKernelIsReady().then((native) => {
        if (native) {
          warmNativeOcctKernel();
          return;
        }
        // Browser and kernel-less Electron still lazy-load occt-wasm on first exact job.
        void import("@/lib/brepKernel")
          .then(({ loadBrepWithOcct }) => loadBrepWithOcct())
          .catch(() => undefined);
      });
    };
    if ("requestIdleCallback" in window) {
      const idleId = window.requestIdleCallback(warmBooleanRuntime, { timeout: 1500 });
      return () => window.cancelIdleCallback(idleId);
    }
    const timer = globalThis.setTimeout(warmBooleanRuntime, 250);
    return () => globalThis.clearTimeout(timer);
  }, []);

  useEffect(() => {
    setSystemClipboardSupported(Boolean(navigator.clipboard));
    void readShapeClipboard().then((stored) => {
      setClipboard(stored.length > 0 ? stored : readSharedClipboard());
    });
    const onStorage = (event: StorageEvent) => {
      if (event.key === SHARED_CLIPBOARD_STORAGE_KEY) {
        void readShapeClipboard().then((stored) => {
          setClipboard(stored.length > 0 ? stored : readSharedClipboard());
        });
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    shapesRef.current = shapes;
  }, [shapes]);

  useEffect(() => {
    selectedIdsRef.current = selectedIds;
    const currentHistory = historyRef.current;
    const currentIndex = Math.min(historyIndexRef.current, Math.max(0, currentHistory.length - 1));
    const currentEntry = currentHistory[currentIndex];
    if (currentEntry && currentEntry.selectedIds.join("\0") !== selectedIds.join("\0")) {
      const updated = currentHistory.map((entry, index) => index === currentIndex ? { ...entry, selectedIds: [...selectedIds] } : entry);
      historyRef.current = updated;
      setHistory(updated);
    }
  }, [selectedIds]);

  useEffect(() => {
    workspaceSettingsRef.current = workspaceSettings;
    failureNoticesOnlyRef.current = workspaceSettings.failureNoticesOnly;
    setActiveDisplayQuality(workspaceSettings.displayQuality);
    if (workspaceSettings.failureNoticesOnly && !noticeIsFailure(noticeRef.current)) {
      setNoticeVisible(false);
    }
  }, [workspaceSettings]);

  useEffect(() => {
    noticeRef.current = notice;
  }, [notice]);

  useEffect(() => {
    if (!notice || notice === "Ready") {
      setNoticeVisible(false);
      return;
    }
    setNoticeVisible(true);
    const timer = window.setTimeout(() => {
      setNoticeVisible(false);
    }, noticeQuiet ? 2_500 : 10_000);
    return () => window.clearTimeout(timer);
  }, [notice, noticeQuiet, noticeSeq]);

  const dismissNotice = useCallback(() => {
    setNoticeVisible(false);
  }, []);

  useEffect(() => {
    projectInfoRef.current = { projectId: projectId ?? null, projectName };
  }, [projectId, projectName]);

  useEffect(() => {
    historyIndexRef.current = historyIndex;
  }, [historyIndex]);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  useEffect(() => {
    sketchHistoryRef.current = sketchHistory;
  }, [sketchHistory]);

  useEffect(() => {
    sketchHistoryIndexRef.current = sketchHistoryIndex;
  }, [sketchHistoryIndex]);

  type SketchPark = {
    profile: SketchProfile;
    doc: SketchDoc;
    history: SketchProfile[];
    historyIndex: number;
    tool: SketchTool;
    focus: SketchFocusMode;
    editingShapeId: string | null;
  };
  const sketchParkRef = useRef(new Map<number, SketchPark>());
  const [sketchCancelUndo, setSketchCancelUndo] = useState<SketchPark | null>(null);
  const [sketchCancelRedo, setSketchCancelRedo] = useState<SketchPark | null>(null);
  const sketchCancelUndoRef = useRef(sketchCancelUndo);
  const sketchCancelRedoRef = useRef(sketchCancelRedo);
  sketchCancelUndoRef.current = sketchCancelUndo;
  sketchCancelRedoRef.current = sketchCancelRedo;
  const sketchActiveRef = useRef(false);
  const editingSketchShapeIdRef = useRef<string | null>(null);
  sketchActiveRef.current = sketchActive;
  editingSketchShapeIdRef.current = editingSketchShapeId;
  const sketchProfileRef = useRef(sketchProfile);
  const sketchDocRef = useRef(sketchDoc);
  const sketchToolRef = useRef(sketchTool);
  const sketchFocusModeRef = useRef(sketchFocusMode);
  sketchProfileRef.current = sketchProfile;
  sketchDocRef.current = sketchDoc;
  sketchToolRef.current = sketchTool;
  sketchFocusModeRef.current = sketchFocusMode;

  const captureSketchPark = useCallback((): SketchPark => ({
    profile: cloneSketchProfile(sketchProfileRef.current),
    doc: cloneSketchDoc(sketchDocRef.current),
    history: sketchHistoryRef.current.map((entry) => cloneSketchProfile(entry)),
    historyIndex: sketchHistoryIndexRef.current,
    tool: sketchToolRef.current,
    focus: sketchFocusModeRef.current,
    editingShapeId: editingSketchShapeIdRef.current,
  }), []);

  const reopenSketchPark = useCallback((park: SketchPark) => {
    const history = park.history.map((entry) => cloneSketchProfile(entry));
    const profile = cloneSketchProfile(park.profile);
    const doc = cloneSketchDoc(park.doc);
    const solved = solveSketchDoc(doc);
    sketchHistoryRef.current = history;
    sketchHistoryIndexRef.current = park.historyIndex;
    setSketchHistory(history);
    setSketchHistoryIndex(park.historyIndex);
    setSketchProfile(profile);
    setSketchDoc(solved.doc);
    setSketchSolveStatus(solved.status);
    setSketchDof(solved.dof);
    setSketchConflicts(solved.conflicts);
    setSketchTool(park.tool);
    setSketchFocusMode(park.focus);
    setEditingSketchShapeId(park.editingShapeId);
    setSketchActivePointId(null);
    setSketchSelection(null);
    setSketchFacePickMode(false);
    setSketchEditOffer(null);
    setToolbarMode("sketch");
    setSketchActive(true);
  }, []);

  /**
   * The Sweep steps: 1, the profile on a sheet of its own; 2, the path; then the part is built and
   * placed. The sheet not on screen is parked whole (history included): the path while the profile
   * is drawn, the profile while the path is drawn. `start` is the sheet the user was on, so Cancel
   * always goes back there.
   */
  type SweepSteps = {
    step: "profile" | "path";
    start: SketchPark;
    pathPark: SketchPark | null;
    profilePark: SketchPark | null;
    profile: NonNullable<NonNullable<WorkplaneShape["sketchSweep"]>["section"]> | null;
    building: boolean;
  };
  const [sweepSteps, setSweepStepsState] = useState<SweepSteps | null>(null);
  const [sweepStepsIssue, setSweepStepsIssue] = useState<string | null>(null);
  const sweepStepsRef = useRef(sweepSteps);
  const setSweepSteps = useCallback((next: SweepSteps | null) => {
    sweepStepsRef.current = next;
    setSweepStepsState(next);
  }, []);

  /** Leave the Sweep steps for the sheet the user started on. False when not in them. */
  const cancelSweepSteps = useCallback(() => {
    const steps = sweepStepsRef.current;
    if (!steps) return false;
    setSweepSteps(null);
    setSweepStepsIssue(null);
    reopenSketchPark(steps.start);
    return true;
  }, [reopenSketchPark, setSweepSteps]);

  useEffect(() => {
    edgeModifierRef.current = edgeModifier;
  }, [edgeModifier]);

  useEffect(() => {
    circularPatternRef.current = circularPattern;
  }, [circularPattern]);

  useEffect(() => {
    linearPatternRef.current = linearPattern;
  }, [linearPattern]);

  useEffect(() => {
    if (!sketchActive) setSketchHoverTool(null);
  }, [sketchActive]);

  useEffect(() => {
    const refreshHotkeys = () => setHotkeys(loadHotkeyBindings());
    window.addEventListener(HOTKEYS_CHANGED_EVENT, refreshHotkeys);
    return () => window.removeEventListener(HOTKEYS_CHANGED_EVENT, refreshHotkeys);
  }, []);

  useEffect(() => {
    setWorkspaceSettings(() => {
      const normalized = normalizeWorkspaceSettings(initialWorkspace);
      setActiveDisplayQuality(normalized.displayQuality);
      return normalized;
    });
  }, [initialWorkspace]);

  useEffect(() => {
    setSnapGrid(normalizeSnapGrid(initialSnap, DEFAULT_SNAP_GRID));
  }, [initialSnap]);

  const selectedShapes = useMemo(() => shapes.filter((shape) => selectedIds.includes(shape.id)), [selectedIds, shapes]);
  const selectedShape = selectedShapes.at(-1) ?? null;
  const hasSelection = selectedShapes.length > 0;
  useEffect(() => {
    if (!hasSelection) {
      setShapeRailPinned(false);
    }
  }, [hasSelection]);
  // Held as a stable array: the viewport reuses its edge lines while this is the same list, and
  // rebuilding it inline made every pointer move dispose and re-upload one geometry per edge.
  const modifierSelectableEdges = useMemo(
    () => edgeModifier ? edgeModifier.edges.filter((edge) => selectableCadModifierEdge(edge, edgeModifier.sharpAngle)) : [],
    [edgeModifier?.edges, edgeModifier?.sharpAngle],
  );
  const modifierAvailableEdgeIds = useMemo(
    () => modifierSelectableEdges.map((edge) => edge.id),
    [modifierSelectableEdges],
  );
  const edgeModifierMaxAmount = useMemo(() => {
    const source = cadModifierBaseShapeRef.current ?? selectedShape;
    if (!source) return 10;
    const smallestDimension = Math.min(shapeWidth(source), shapeDepth(source), source.height);
    return Math.max(MIN_EDGE_MODIFIER_AMOUNT, smallestDimension * 0.99);
  }, [edgeModifier, selectedShape]);
  const selectedEdgeFeatureCount = useMemo(() => selectedShape ? edgeTreatmentFeatureCount(selectedShape) : 0, [selectedShape]);
  const selectedReversibleEdgeFeatureCount = useMemo(() => selectedShape ? reversibleEdgeTreatmentCount(selectedShape) : 0, [selectedShape]);
  const selectedEdgeHistoryOptions = useMemo(() => selectedShape ? edgeTreatmentHistoryOptions(selectedShape) : [], [selectedShape]);
  const canSeparateSelectedParts = useMemo(
    () => selectedShapes.length === 1 && Boolean(selectedShape && separablePartCount(selectedShape) > 1),
    [selectedShape, selectedShapes.length],
  );
  const canCircularPattern = useMemo(() => selectedShapes.some((shape) => !shape.locked), [selectedShapes]);
  const canLinearPattern = canCircularPattern;
  const circularPatternSources = useMemo(() => {
    if (!circularPattern) return [];
    const sourceIds = new Set(circularPattern.sourceIds);
    return shapes.filter((shape) => sourceIds.has(shape.id));
  }, [circularPattern, shapes]);
  const circularPatternRadius = circularPattern?.radius ?? 0;
  const toggleModifierEdge = useCallback((id: number, singleEdge = false) => {
    setEdgeModifier((current) => {
      // Only the edge list has to exist. Refusing while `busy` swallowed every click made during
      // the preview a previous click kicked off, so picking edges in quick succession dropped most
      // of them with nothing on screen changing. A newer selection just supersedes the request in
      // flight — the worker's reply is discarded unless its id is still the latest.
      if (!current || !current.prepared) return current;
      const allowed = new Set(current.edges.filter((edge) => selectableCadModifierEdge(edge, current.sharpAngle)).map((edge) => edge.id));
      if (!allowed.has(id)) return current;
      const ids = current.tangentChain && !singleEdge ? tangentCadEdgeChain(current.edges, id, allowed) : [id];
      const next = new Set(current.selectedEdgeIds);
      const remove = ids.every((edgeId) => next.has(edgeId));
      ids.forEach((edgeId) => remove ? next.delete(edgeId) : next.add(edgeId));
      // Keep the fillet that is already on screen. Clearing it made the previous
      // edge look erased while the next edge was calculated.
      return { ...current, selectedEdgeIds: [...next], preview: next.size > 0 ? current.preview : null, busy: next.size > 0, error: next.size ? null : "Select at least one highlighted edge" };
    });
  }, []);

  const exportableShapeCount = useMemo(() => (hasSelection ? selectedShapes : shapes).filter((shape) => !shape.hole && !isConstructionShape(shape)).length, [hasSelection, selectedShapes, shapes]);
  const exportScopeLabel = hasSelection ? "selected" : "total";
  const exportPreflight = useMemo(
    () => buildStepExportPreflight(hasSelection ? selectedShapes : shapes),
    [hasSelection, selectedShapes, shapes],
  );
  const effectiveAlignAnchorId = useMemo(
    () => effectiveAlignmentAnchorId(selectedShapes, alignAnchorId),
    [alignAnchorId, selectedShapes],
  );
  const alignHandleStatuses = useMemo(() => (alignMode ? alignmentStatuses(selectedShapes, effectiveAlignAnchorId) : []), [alignMode, effectiveAlignAnchorId, selectedShapes]);
  const activeToolChip = useMemo<{ label: string; hint: string } | null>(() => {
    if (faceSession) {
      return {
        label: "Pad/Pocket",
        hint: faceSession.selectedFaceId === null
          ? (faceSession.kept.length > 0 ? "Click the next flat face. It uses these same settings." : "Out grows a pad. In cuts a pocket.")
          : (faceSession.kept.length > 0 ? "Edits apply to every face you added" : "Adjust, then Create. Esc cancels"),
      };
    }
    if (pushPullSession) {
      return { label: "Push Pull", hint: "Drag, type, then Apply" };
    }
    if (edgeModifier) {
      return { label: edgeModifier.kind === "fillet" ? "Fillet" : "Chamfer", hint: "Esc to cancel" };
    }
    if (circularPattern) {
      return { label: "Circular pattern", hint: "Esc to cancel" };
    }
    if (linearPattern) {
      return { label: "Linear pattern", hint: "Esc to cancel" };
    }
    if (placementRuler) {
      return {
        label: "Placement ruler",
        hint: hasSelection ? "Enter X, Y, or Z to move" : "Please select a shape to begin",
      };
    }
    if (alignMode) {
      return { label: "Align", hint: "Esc to cancel" };
    }
    if (mirrorMode) {
      return { label: "Mirror", hint: "Esc to cancel" };
    }
    return null;
  }, [alignMode, circularPattern, edgeModifier, faceSession, hasSelection, linearPattern, mirrorMode, placementRuler, pushPullSession]);
  const sketchToolChip = useMemo<{ label: string; hint: string } | null>(() => {
    if (!sketchActive || !sketchHoverTool) return null;
    const coach = sketchCoach(
      sketchHoverTool,
      closedProfilesFromLegacy(sketchProfile).length,
      sketchDoc.settings.constructionMode,
      Boolean(sketchActivePointId),
      true,
    );
    return { label: coach.title, hint: coach.body };
  }, [sketchActive, sketchActivePointId, sketchDoc.settings.constructionMode, sketchHoverTool, sketchProfile]);
  const sweepMarkIds = useMemo(() => {
    if (!sweepPrompt) return [];
    // Same small-gap closing as Extrude, so an outline that extrudes also sweeps.
    const guided = closeOpenPathGaps(profileWithConstructionGuides(sketchProfile, sketchDoc));
    const idsOf = (chain: SweepChain) => [...chain.segmentIds, ...(chain.curveId ? [chain.curveId] : [])];
    if (sweepPrompt.phase === "confirm") {
      const resolved = resolveSketchSweep(guided, sketchDoc, sweepPrompt.spec);
      if (!resolved) return [...sweepPrompt.spec.outlineSegmentIds, ...sweepPrompt.spec.holeSegmentIds, ...sweepPrompt.spec.pathSegmentIds];
      return [
        ...idsOf(resolved.outline),
        ...resolved.outline.holes.flatMap(idsOf),
        ...idsOf(resolved.path),
      ];
    }
    if (sweepPrompt.phase === "pick-path") {
      const outline = planSketchSweep(guided, sketchDoc).outlines.find((candidate) => candidate.id === sweepPrompt.outlineId);
      return outline ? [...idsOf(outline), ...outline.holes.flatMap(idsOf)] : [];
    }
    return [];
  }, [sketchDoc, sketchProfile, sweepPrompt]);
  // The extrude as it will come out, shown in View in 3D before it is made. It follows the height
  // and Solid / Hole choice live; joining or cutting into a part happens only on finish.
  const extrudePreviewShape = useMemo(() => {
    if (extrudeLook === null || !extrudePreviewReady || sketchLeaving || extrudeHeightPrompt === null || !Number.isFinite(extrudeHeightPrompt)) return null;
    const plane = mergeSketchPlanes(sketchProfile.sketchPlane, sketchDoc.plane);
    const faceLoops = sketchProfile.faceReferenceLoops ?? sketchDoc.faceReferenceLoops;
    const faceSketch = isFaceHostedSketch(plane, faceLoops);
    const host = plane.hostShapeId
      ? shapes.find((shape) => shape.id === plane.hostShapeId && !shape.hole && !shape.hidden)
      : null;
    const throughDepth = isCylinderSketchPlane(plane)
      ? barrelThroughDepthMm(plane.surface)
      : host ? shapeThicknessInwardFromFace(host, plane.origin, plane.normal) : null;
    let height = Math.min(SKETCH_EXTRUDE_MAX_MM, Math.max(0.5, extrudeHeightPrompt));
    if (extrudeAsHole && faceSketch && throughDepth) height = faceSketchHoleCutterMm(height, throughDepth);
    const base = shapeFromSketchProfile(
      closeOpenPathGaps({ ...sketchProfile, sketchPlane: plane, faceReferenceLoops: faceLoops }),
      height,
      null,
      { cutIntoFace: Boolean(extrudeAsHole && faceSketch) },
    );
    if (!base) return null;
    const existing = editingSketchShapeId ? shapes.find((shape) => shape.id === editingSketchShapeId) ?? null : null;
    const shaped = extrudeAsHole ? withHoleMode(base, true) : withHoleMode(base, false, existing?.color ?? base.color);
    return { ...shaped, id: SKETCH_EXTRUDE_PREVIEW_ID, name: "Extrude preview" };
  }, [editingSketchShapeId, extrudeAsHole, extrudeHeightPrompt, extrudeLook, extrudePreviewReady, shapes, sketchLeaving, sketchDoc.faceReferenceLoops, sketchDoc.plane, sketchProfile]);

  const viewportShapes = useMemo(
    () => {
      if (guidePreview) return expandHistoryShapes(guidePreview.entry.shapes, guidePreview.entry.meshVault).map(canonicalizeShape);
      if (historyBrowse !== null && historyBrowse !== historyIndex) {
        const entry = history[historyBrowse];
        if (entry) return expandHistoryShapes(entry.shapes, entry.meshVault).map(canonicalizeShape);
      }
      const preview = edgeModifier?.preview ?? pushPullSession?.preview;
      if (preview && cadModifierBaseShapeRef.current) {
        return shapes.map((shape) => shape.id === cadModifierBaseShapeRef.current?.id ? preview : shape);
      }
      // "Show up to here": the part as it was after one of its steps stands in for the live part.
      if (stepPreview) {
        return shapes.map((shape) => (shape.id === stepPreview.bodyId ? stepPreview.shape : shape));
      }
      if (alignMode && alignPreview) {
        return alignedShapesForSelection(shapes, selectedIds, selectedShapes, effectiveAlignAnchorId, alignPreview.axis, alignPreview.target).nextShapes;
      }
      if (mirrorMode && mirrorPreviewAxis) {
        return mirroredCopiesForSelection(shapes, selectedShapes, mirrorPreviewAxis, (source) => `${source.id}-mirror-preview`).nextShapes;
      }
      // While a pattern is being edited, its old copies make way for the preview too, or copies
      // dropped by a lower count stay drawn until Update.
      if (circularPattern?.preview) {
        const sourceIds = new Set(circularPattern.sourceIds);
        const featureId = circularPattern.featureId;
        return shapes
          .filter((shape) => !sourceIds.has(shape.id) && !(featureId && shape.patternFeature?.id === featureId))
          .concat(circularPattern.preview);
      }
      if (linearPattern?.preview) {
        const sourceIds = new Set(linearPattern.sourceIds);
        const featureId = linearPattern.featureId;
        return shapes
          .filter((shape) => !sourceIds.has(shape.id) && !(featureId && shape.patternFeature?.id === featureId))
          .concat(linearPattern.preview);
      }
      if (sweepPreview) {
        return shapes.filter((shape) => shape.id !== sweepPreview.id).concat(sweepPreview);
      }
      if (extrudePreviewShape) {
        return shapes.filter((shape) => shape.id !== editingSketchShapeId).concat(extrudePreviewShape);
      }
      return shapes;
    },
    [alignMode, alignPreview, circularPattern, edgeModifier?.preview, editingSketchShapeId, effectiveAlignAnchorId, extrudePreviewShape, guidePreview, history, historyBrowse, historyIndex, linearPattern, mirrorMode, mirrorPreviewAxis, pushPullSession?.preview, selectedIds, selectedShapes, shapes, stepPreview, sweepPreview],
  );

  // The "Show up to here" view ends on its own once the part changes or is gone, so a preview
  // never stands in for a part that no longer matches it. It is only ever a view: no data changes.
  useEffect(() => {
    if (!stepPreview) return;
    const live = shapes.find((shape) => shape.id === stepPreview.bodyId);
    if (live && projectShapesFingerprint([live]) === stepPreview.fingerprint) return;
    setStepPreview(null);
  }, [shapes, stepPreview]);
  const faceOperationIds = useMemo(() => {
    if (!faceSession?.prepared) return [] as number[];
    const ids = faceSession.kept.map((entry) => entry.faceId);
    if (faceSession.selectedFaceId !== null && !ids.includes(faceSession.selectedFaceId)) ids.push(faceSession.selectedFaceId);
    return ids;
  }, [faceSession?.kept, faceSession?.prepared, faceSession?.selectedFaceId]);
  const faceCornerLimit = useMemo(() => {
    const session = faceSession;
    if (!session?.prepared || faceOperationIds.length === 0) return null;
    const limits = faceOperationIds.flatMap((faceId) => {
      const face = session.faces.find((entry) => entry.id === faceId);
      return face ? [faceCornerRadiusLimit(face.points, face.origin, face.normal, session.inset)] : [];
    });
    return limits.length > 0 ? Math.min(...limits) : null;
  }, [faceOperationIds, faceSession]);
  useEffect(() => {
    if (faceCornerLimit === null) return;
    setFaceSession((current) => {
      if (!current || current.cornerRadius <= faceCornerLimit + 0.001) return current;
      return { ...current, cornerRadius: faceCornerLimit };
    });
  }, [faceCornerLimit]);
  const faceDrafts = useMemo(() => {
    if (!faceSession?.prepared) return [];
    const current = faceSession.selectedFaceId === null
      ? null
      : {
        faceId: faceSession.selectedFaceId,
        direction: faceSession.direction,
        inset: faceSession.inset,
        cornerRadius: faceCornerLimit === null
          ? faceSession.cornerRadius
          : Math.min(faceSession.cornerRadius, faceCornerLimit),
        depth: faceSession.depth,
        smooth: faceSession.smooth,
      };
    return faceDraftsToBuild(faceSession.kept, current);
  }, [
    faceCornerLimit,
    faceSession?.cornerRadius,
    faceSession?.depth,
    faceSession?.direction,
    faceSession?.kept,
    faceSession?.prepared,
    faceSession?.selectedFaceId,
    faceSession?.inset,
    faceSession?.smooth,
  ]);
  const faceBuilds = useMemo(() => {
    const session = faceSession;
    if (!session?.prepared || faceDrafts.length === 0) return [];
    const host = shapes.find((shape) => shape.id === session.shapeId);
    if (!host) return [];
    const drafts = joinedFaceDrafts(host, session.faces, faceDrafts, session.joinThrough);
    return drafts.flatMap((draft) => {
      const face = session.faces.find((entry) => entry.id === draft.faceId);
      if (!face) return [];
      return [{ draft, face, built: buildFaceBody({ host, face, ...draft }) }];
    });
    // Hover only changes faceSession. Depending on the whole session restarted this
    // boolean on every pointer move, so Join through never replaced the shallow pockets.
  }, [faceDrafts, faceSession?.faces, faceSession?.joinThrough, faceSession?.prepared, faceSession?.shapeId, shapes]);
  const selectedFaceId = faceSession?.selectedFaceId ?? null;
  const faceBuild = selectedFaceId === null
    ? null
    : faceBuilds.find((entry) => entry.draft.faceId === selectedFaceId)?.built ?? null;
  const faceKeptIds = useMemo(
    () => faceSession?.kept.map((entry) => entry.faceId) ?? [],
    [faceSession?.kept],
  );
  const faceViewportShapes = useMemo(() => {
    const session = faceSession;
    if (!session?.prepared || faceBuilds.length === 0) return viewportShapes;
    const inward = faceBuilds.some((entry) => entry.draft.direction === "in" && entry.built.shape);
    let next = viewportShapes;
    if (inward && faceCutPreview) {
      next = viewportShapes.map((shape) => shape.id === session.shapeId
        ? { ...faceCutPreview, id: shape.id, name: shape.name, color: shape.color }
        : shape);
    }
    const pads = faceBuilds.flatMap((entry) => {
      if (entry.draft.direction !== "out" || !entry.built.shape) return [];
      const normal = entry.face.normal;
      const length = Math.hypot(normal.x, normal.y, normal.z) || 1;
      const lift = 0.05 / length;
      return [{
        ...entry.built.shape,
        id: `face-preview-${entry.draft.faceId}`,
        x: entry.built.shape.x + normal.x * lift,
        z: entry.built.shape.z + normal.z * lift,
        elevation: (entry.built.shape.elevation ?? 0) + normal.y * lift,
      }];
    });
    return pads.length > 0 ? next.concat(pads) : next;
  }, [faceBuilds, faceCutPreview, faceSession, viewportShapes]);
  // Tries the texture on in the view only; nothing is saved until Apply.
  const textureViewportShapes = useMemo(() => {
    if (!textureSession) return faceViewportShapes;
    return faceViewportShapes.map((shape) => shape.id === textureSession.shapeId
      ? { ...shape, surfaceTexture: textureSession.draft }
      : shape);
  }, [faceViewportShapes, textureSession]);
  // Before the viewport builds a texture, so a face pressed against another part is known to stay smooth.
  useMemo(() => setSurfaceTextureScene(textureViewportShapes), [textureViewportShapes]);
  const debugState = useMemo(
    () =>
      JSON.stringify({
        notice,
        selectedIds,
        shapeCount: shapes.length,
        shapes: shapes.map(debugShapeSummary),
      }),
    [notice, selectedIds, shapes],
  );
  const compactDebugState = useMemo(
    () => `notice=${notice};selected=${selectedIds.length};count=${shapes.length};${shapes.map(compactShapeSummary).join(";")}`,
    [notice, selectedIds, shapes],
  );

  const captureProjectPreviewFrame = useCallback(() => {
    if (typeof window === "undefined") {
      return lastProjectFrameRef.current;
    }
    try {
      const image = window.sketchforgeCaptureCanvas?.({ hideOverlays: false });
      if (image && image.length > 100) {
        lastProjectFrameRef.current = image;
        return image;
      }
    } catch {
      // Fall back to the last good geometry-mode frame below.
    }
    return lastProjectFrameRef.current;
  }, []);

  const captureProjectPreviewThemes = useCallback(() => {
    if (typeof window === "undefined") {
      const fallback = lastProjectFrameRef.current;
      return fallback ? { light: fallback, dark: fallback } : null;
    }
    try {
      const themed = window.sketchforgeCaptureProjectThumbnails?.({ hideOverlays: false });
      if (themed?.light && themed.light.length > 100) {
        lastProjectFrameRef.current = themed.light;
        return themed;
      }
    } catch {
      // Fall back to a single-frame capture below.
    }
    const image = captureProjectPreviewFrame();
    return image && image.length > 100 ? { light: image, dark: image } : null;
  }, [captureProjectPreviewFrame]);

  const publishProjectSnapshot = useCallback(() => {
    if (!projectId || !onProjectSnapshot) {
      return;
    }
    const themed = captureProjectPreviewThemes();
    if (themed?.light && themed.light.length > 100) {
      onProjectSnapshot({
        image: themed.light,
        imageDark: themed.dark && themed.dark.length > 100 ? themed.dark : undefined,
        projectId,
        shapes: shapesRef.current.length,
      });
    }
  }, [captureProjectPreviewThemes, onProjectSnapshot, projectId]);

  const changeToolbarMode = useCallback((mode: ToolbarMode) => {
    if (mode === "sketch" && !sketchActive) {
      // Geometry viewport unmounts in sketch mode — stash the current frame first.
      captureProjectPreviewFrame();
      setTopPanel(null);
      setMenuOpen(false);
      setSketchFacePickMode(false);
      setSketchEditOffer(null);
      // An empty workplane goes straight into a sketch; with parts on it, the next click
      // chooses where: a face of a part, or the workplane.
      if (shapesRef.current.some((shape) => !shape.hidden)) beginSketchFacePickRef.current();
      else beginBlankSketchRef.current();
      return;
    }
    if (mode === "geometry" && sketchActive) {
      setTopPanel(null);
      setMenuOpen(false);
      abandonSketchSessionRef.current("geometry");
      return;
    }
    setSketchFacePickMode(false);
    setSketchEditOffer(null);
    setToolbarMode((current) => {
      if (current !== mode) {
        setModeTransitioning(true);
        window.setTimeout(() => setModeTransitioning(false), 180);
      }
      return mode;
    });
    setTopPanel(null);
    setMenuOpen(false);
  }, [captureProjectPreviewFrame, sketchActive]);

  useEffect(() => {
    if (selectedShapes.length < 2) {
      setAlignMode(false);
      setAlignAnchorId(null);
      setAlignPreview(null);
    }
    if (alignAnchorId && !selectedIds.includes(alignAnchorId)) {
      setAlignAnchorId(null);
      setAlignPreview(null);
    }
    if (selectedShapes.length === 0) {
      setMirrorMode(false);
      setMirrorPreviewAxis(null);
    }
  }, [alignAnchorId, selectedIds, selectedShapes.length]);

  const syncProjectShapes = useCallback(
    (nextShapes: WorkplaneShape[]) => {
      if (!projectId || !onProjectShapesChange) {
        return;
      }
      if (projectInteractionActiveRef.current) {
        pendingProjectShapesRef.current = nextShapes.map(canonicalizeShape);
        if (projectSyncTimerRef.current !== null) {
          window.clearTimeout(projectSyncTimerRef.current);
          projectSyncTimerRef.current = null;
        }
        return;
      }
      const canonicalNext = nextShapes.map(canonicalizeShape);
      const serialized = projectShapesFingerprint(canonicalNext);
      // Whatever was waiting to be saved is out of date now, also when this puts things back as
      // they were last saved: an edit undone at once used to be saved after its undo.
      if (projectSyncTimerRef.current !== null) {
        window.clearTimeout(projectSyncTimerRef.current);
        projectSyncTimerRef.current = null;
      }
      if (lastProjectShapesSyncRef.current === serialized) {
        return;
      }
      projectSyncTimerRef.current = window.setTimeout(() => {
        lastProjectShapesSyncRef.current = serialized;
        lastProjectShapesEchoRef.current = serialized;
        onProjectShapesChange({
          projectId,
          shapes: canonicalNext,
          history: historyRef.current,
          historyIndex: historyIndexRef.current,
        });
        projectSyncTimerRef.current = null;
      }, 120);
    },
    [onProjectShapesChange, projectId],
  );

  const flushProjectShapesSync = useCallback(() => {
    if (!projectId || !onProjectShapesChange) {
      return;
    }
    if (projectSyncTimerRef.current !== null) {
      window.clearTimeout(projectSyncTimerRef.current);
      projectSyncTimerRef.current = null;
    }
    const canonicalNext = (pendingProjectShapesRef.current ?? shapesRef.current).map(canonicalizeShape);
    pendingProjectShapesRef.current = null;
    const serialized = projectShapesFingerprint(canonicalNext);
    if (lastProjectShapesSyncRef.current === serialized) {
      return;
    }
    lastProjectShapesSyncRef.current = serialized;
    lastProjectShapesEchoRef.current = serialized;
    onProjectShapesChange({
      projectId,
      shapes: canonicalNext,
      history: historyRef.current,
      historyIndex: historyIndexRef.current,
    });
  }, [onProjectShapesChange, projectId]);

  const appendHistorySnapshot = useCallback((nextShapes: WorkplaneShape[], nextSelection: string[], label?: string) => {
    // Report the change so the project still saves, but leave the timeline (and the redo stack) alone.
    if (historyWriteSuspendedRef.current > 0) return true;
    const entry = editorHistoryEntry(nextShapes, nextSelection, label);
    const result = appendEditorHistorySnapshot(historyRef.current, historyIndexRef.current, entry);
    if (result.entries !== historyRef.current) {
      historyRef.current = result.entries;
      setHistory(result.entries);
    }
    historyIndexRef.current = result.index;
    setHistoryIndex(result.index);
    if (result.changed) {
      for (const key of [...sketchParkRef.current.keys()]) {
        if (key > result.index) sketchParkRef.current.delete(key);
      }
      sketchCancelUndoRef.current = null;
      sketchCancelRedoRef.current = null;
      setSketchCancelUndo(null);
      setSketchCancelRedo(null);
    }
    return result.changed;
  }, []);

  const finalizeInteractionHistory = useCallback(() => {
    const startFingerprint = interactionHistoryStartRef.current;
    const hadChanges = interactionHistoryChangedRef.current;
    const interactionStartShapes = interactionStartShapesRef.current;
    interactionHistoryStartRef.current = "";
    interactionHistoryChangedRef.current = false;
    interactionStartShapesRef.current = null;
    if (!hadChanges) {
      return;
    }

    const canonicalNext = shapesRef.current.map(canonicalizeShape);
    const nextFingerprint = projectShapesFingerprint(canonicalNext);
    if (!startFingerprint || startFingerprint === nextFingerprint) {
      return;
    }

    if (interactionStartShapes) {
      canonicalNext.forEach((shape) => {
        const before = interactionStartShapes[shape.id];
        if (!before) {
          return;
        }
        const delta = computeShapeRepeatDelta(before, shape);
        if (hasShapeRepeatDelta(delta)) {
          lastShapeActionRef.current[shape.id] = { delta, before };
          duplicateRepeatDeltasRef.current = new Map();
        }
      });
    }

    appendHistorySnapshot(canonicalNext, selectedIdsRef.current, "Moved");
  }, [appendHistorySnapshot]);

  useEffect(() => {
    if (projectInteractionActive || !pendingProjectShapesRef.current) {
      return;
    }
    pendingProjectShapesRef.current = null;
    // The parts as they are by then: an Undo right after the drag must not be saved over.
    const timer = window.setTimeout(() => syncProjectShapes(shapesRef.current), 180);
    return () => window.clearTimeout(timer);
  }, [projectInteractionActive, syncProjectShapes]);

  const flushPendingFeatureRemeshRef = useRef<(options?: { skipOcct?: boolean; deferHistory?: boolean; draft?: boolean }) => Promise<void>>(
    async () => {},
  );

  const updateProjectInteractionActive = useCallback(
    (active: boolean) => {
      if (active) {
        if (interactionHistoryTimerRef.current !== null) {
          window.clearTimeout(interactionHistoryTimerRef.current);
          interactionHistoryTimerRef.current = null;
          finalizeInteractionHistory();
        }
        if (!projectInteractionActiveRef.current) {
          interactionHistoryStartRef.current = projectShapesFingerprint(shapesRef.current);
          interactionHistoryChangedRef.current = false;
          interactionStartShapesRef.current = snapshotShapesForRepeat(shapesRef.current);
        }
        projectInteractionActiveRef.current = true;
        setProjectInteractionActive((current) => (current ? current : true));
        return;
      }

      projectInteractionActiveRef.current = false;
      setProjectInteractionActive((current) => (current ? false : current));
      if (interactionHistoryTimerRef.current !== null) {
        window.clearTimeout(interactionHistoryTimerRef.current);
        interactionHistoryTimerRef.current = null;
      }
      const needsFeatureFlush =
        pendingFeatureRemeshRef.current !== null
        || featureRemeshTimerRef.current !== null
        || featureRemeshNeedsExactRef.current;
      if (needsFeatureFlush) {
        void (async () => {
          flushSync(() => {
            setNotice("Updating group…");
          });
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, 0);
          });
          await flushPendingFeatureRemeshRef.current({ skipOcct: false, deferHistory: true, draft: false });
          finalizeInteractionHistory();
        })();
        return;
      }
      finalizeInteractionHistory();
    },
    [finalizeInteractionHistory],
  );

  // The 3D view owns the workspace settings, so the editor asks it to switch the design's kind.
  // `designKindFromHistoryRef` names a kind that undo, redo or the History panel is putting back,
  // so that change is not recorded as a new switch.
  const designKindFromHistoryRef = useRef<DesignKind | null>(null);
  const [designKindRequest, setDesignKindRequest] = useState<{ kind: DesignKind; nonce: number } | null>(null);
  const updateProjectWorkspaceSettings = useCallback(
    (settings: { workspace: WorkplaneWorkspaceSettings; snap: GridSize }) => {
      const kindBefore = workspaceSettingsRef.current.designKind;
      const kindAfter = settings.workspace.designKind;
      workspaceSettingsRef.current = settings.workspace;
      setWorkspaceSettings(settings.workspace);
      setSnapGrid(normalizeSnapGrid(settings.snap, DEFAULT_SNAP_GRID));
      if (kindBefore !== kindAfter) {
        const fromHistory = designKindFromHistoryRef.current === kindAfter;
        designKindFromHistoryRef.current = null;
        // Switching between 3D print and Laser cut is a step of its own: undo takes it back, and
        // Save as guide turns it into a step the learner is asked to do.
        if (!fromHistory && historyWriteSuspendedRef.current === 0) {
          const entry = designKindHistoryEntry(shapesRef.current, selectedIdsRef.current, kindAfter);
          const result = appendEditorHistorySnapshot(historyRef.current, historyIndexRef.current, entry);
          historyRef.current = result.entries;
          historyIndexRef.current = result.index;
          setHistory(result.entries);
          setHistoryIndex(result.index);
        }
        // The parts are the same, so the save would otherwise think nothing changed.
        lastProjectShapesSyncRef.current = "";
        syncProjectShapes(shapesRef.current);
      }
      if (!projectId || !onProjectWorkspaceChange) {
        return;
      }
      onProjectWorkspaceChange({ projectId, ...settings });
    },
    [onProjectWorkspaceChange, projectId, syncProjectShapes],
  );
  const requestDesignKind = useCallback((kind: DesignKind, fromHistory: boolean) => {
    if (workspaceSettingsRef.current.designKind === kind) return;
    designKindFromHistoryRef.current = fromHistory ? kind : null;
    setDesignKindRequest((current) => ({ kind, nonce: (current?.nonce ?? 0) + 1 }));
  }, []);
  /** After undo, redo or a jump in History: the design is the kind it was at that step. */
  const syncDesignKindToHistory = useCallback((index: number) => {
    const kind = designKindAtHistoryIndex(historyRef.current, index);
    if (kind) requestDesignKind(kind, true);
  }, [requestDesignKind]);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId | undefined>(undefined);
  const [cadApplyFlash, setCadApplyFlash] = useState<{
    nonce: number;
    ids: string[];
    kind?: "apply" | "combine" | "separate";
    edgeWipe?: { polylines: number[][] };
  } | null>(null);
  const patchSketchGuideSettings = useCallback((patch: { showConstruction?: boolean; constructionMode?: boolean }) => {
    setSketchDoc((doc) => ({ ...doc, settings: { ...doc.settings, ...patch } }));
    if (patch.constructionMode !== undefined) {
      setNotice(patch.constructionMode ? "Drawing guides — these lines will not become a solid" : "Drawing the part");
    }
  }, []);
  const makeSketchWorkspaceDefault = useCallback(() => {
    const normalizedWorkspace = normalizeWorkspaceSettings(workspaceSettings);
    const normalizedSnap = normalizeSnapGrid(snapGrid, DEFAULT_SNAP_GRID);
    const key = projectId ?? "local-workplane";
    try {
      window.localStorage.setItem(
        `sketchForge.workspaceDefault.${key}`,
        JSON.stringify({ workspace: normalizedWorkspace, snap: normalizedSnap }),
      );
    } catch {
      // Project persistence below is still attempted if browser storage is unavailable.
    }
    saveGlobalWorkspaceDefaults(normalizedWorkspace, normalizedSnap);
    updateProjectWorkspaceSettings({ workspace: normalizedWorkspace, snap: normalizedSnap });
  }, [projectId, snapGrid, updateProjectWorkspaceSettings, workspaceSettings]);
  useEffect(() => {
    const open = (event: Event) => {
      const section = (event as CustomEvent<{ section?: SettingsSectionId } | undefined>).detail?.section;
      setSettingsSection(section);
      setSettingsOpen(true);
    };
    window.addEventListener("sketchforge:open-workspace-settings", open);
    return () => window.removeEventListener("sketchforge:open-workspace-settings", open);
  }, []);

  const commitShapes = useCallback(
    (next: WorkplaneShape[], nextSelection: string | string[] | null = selectedIds, message?: string) => {
      if (historyBrowseRef.current !== null) {
        historyBrowseRef.current = null;
        setHistoryBrowse(null);
      }
      const canonicalNext = migrateShapesCsg(syncLinkedPatternShapes(next).map(canonicalizeShape));
      const requestedSelection = Array.isArray(nextSelection) ? nextSelection : nextSelection ? [nextSelection] : [];
      const validSelection = requestedSelection.filter((id, index) => requestedSelection.indexOf(id) === index && canonicalNext.some((shape) => shape.id === id));
      shapesRef.current = canonicalNext;
      selectedIdsRef.current = validSelection;
      setShapes(canonicalNext);
      setSelectedIds(validSelection);
      const changed = appendHistorySnapshot(canonicalNext, validSelection, message);
      if (message) {
        setNotice(message);
      }
      if (changed) {
        syncProjectShapes(canonicalNext);
      }
    },
    [appendHistorySnapshot, selectedIds, syncProjectShapes],
  );

  const smoothEditing = useSmoothEdit({ selectedShape, shapesRef, setShapes, commitShapes, setNotice });

  const flashCadApply = useCallback((
    ids: string | string[] | null | undefined,
    edgeWipe?: { polylines: number[][] },
    kind: "apply" | "combine" | "separate" = "apply",
  ) => {
    const list = !ids ? [] : Array.isArray(ids) ? ids : [ids];
    if (list.length === 0) return;
    const polylines = edgeWipe?.polylines.filter((line) => line.length >= 6) ?? [];
    setCadApplyFlash({
      nonce: Date.now(),
      ids: list,
      kind,
      ...(polylines.length > 0 ? { edgeWipe: { polylines } } : {}),
    });
  }, []);

  const persistBakedImportedBrepSteps = useCallback(() => {
    if (historyWriteSuspendedRef.current > 0) return;
    const current = shapesRef.current;
    const baked = withBakedImportedBrepSteps(current);
    if (baked === current) return;
    // Attaching exact text is not a model edit: a scene that matched the last explicit save still does.
    if (explicitSaveFingerprintRef.current === projectShapesFingerprint(current)) {
      explicitSaveFingerprintRef.current = projectShapesFingerprint(baked);
    }
    shapesRef.current = baked;
    setShapes(baked);
    // Same model, now carrying its exact source: rewrite the cursor entry instead of adding an undo step.
    const entries = historyRef.current;
    const index = historyIndexRef.current;
    if (entries[index]) {
      const nextEntries = entries.slice();
      nextEntries[index] = editorHistoryEntry(baked, selectedIdsRef.current);
      historyRef.current = nextEntries;
      setHistory(nextEntries);
    }
    syncProjectShapes(baked);
  }, [syncProjectShapes]);

  // Gridfinity bodies come from the kernel asynchronously. Build whatever is pending
  // (latest spec only), then swap the body in without adding an undo step — the
  // spec edit already made its history entry.
  const gridfinityBuildCacheRef = useRef(new Map<string, { positions: number[]; normals?: number[]; indices: number[]; cadBrep: string }>());
  const gridfinityFailedKeysRef = useRef(new Set<string>());
  const gridfinityBuildingRef = useRef<string | null>(null);
  const [gridfinityBuildTick, setGridfinityBuildTick] = useState(0);
  const applyGridfinityBuilds = useCallback((built: Map<string, WorkplaneShape>) => {
    if (historyWriteSuspendedRef.current > 0 || built.size === 0) return;
    const current = shapesRef.current;
    let changed = false;
    const next = current.map((shape) => {
      const result = built.get(shape.id);
      if (result?.reshapeBuilt && result.reshapeBrep) {
        // A reshaped part's exact body: only the stored body changes, the part stays as it is.
        if (reshapeBuildKey(shape) !== result.reshapeBuilt) return shape;
        changed = true;
        return { ...shape, reshapeBrep: result.reshapeBrep, reshapeBuilt: result.reshapeBuilt };
      }
      if (result && shape.kind === "loft" && result.loftBuilt && loftShapeKey(shape) === result.loftBuilt) {
        changed = true;
        // The loft keeps its pose; the body, its size and its exact source come from the build.
        return canonicalizeShape({
          ...shape,
          width: result.width,
          depth: result.depth,
          height: result.height,
          size: result.size,
          loftSpec: result.loftSpec,
          importedMesh: result.importedMesh,
          cadBrep: result.cadBrep,
          cadBrepFrame: result.cadBrepFrame
            ? { ...result.cadBrepFrame, x: shape.x, z: shape.z, elevation: shape.elevation ?? 0 }
            : undefined,
          cadPrimitiveFrame: undefined,
          cadDisplayEdges: undefined,
          cadDisplayEdgesVersion: undefined,
          loftBuilt: result.loftBuilt,
        });
      }
      if (!result || !isGridfinityKind(shape.kind) || gridfinityShapeKey(shape) !== result.gridfinityBuilt) return shape;
      changed = true;
      // Keep the live pose; only the body and its exact source change. Fillets and
      // chamfers were cut into the previous body, so a spec change starts clean.
      return canonicalizeShape({
        ...shape,
        edgeTreatments: undefined,
        edgeTreatmentHistory: undefined,
        features: undefined,
        importedMesh: result.importedMesh,
        cadBrep: result.cadBrep,
        cadBrepFrame: result.cadBrepFrame
          ? { ...result.cadBrepFrame, x: shape.x, z: shape.z, elevation: shape.elevation ?? 0 }
          : undefined,
        cadPrimitiveFrame: undefined,
        cadDisplayEdges: undefined,
        cadDisplayEdgesVersion: undefined,
        gridfinityBuilt: result.gridfinityBuilt,
      });
    });
    if (!changed) return;
    if (explicitSaveFingerprintRef.current === projectShapesFingerprint(current)) {
      explicitSaveFingerprintRef.current = projectShapesFingerprint(next);
    }
    shapesRef.current = next;
    setShapes(next);
    const entries = historyRef.current;
    const index = historyIndexRef.current;
    if (entries[index]) {
      const nextEntries = entries.slice();
      nextEntries[index] = editorHistoryEntry(next, selectedIdsRef.current);
      historyRef.current = nextEntries;
      setHistory(nextEntries);
    }
    syncProjectShapes(next);
  }, [syncProjectShapes]);

  useEffect(() => {
    if (projectInteractionActive) return;
    // Lofts build the same way: a quick preview first, the exact body when it lands.
    const keyOf = (shape: WorkplaneShape) => (shape.kind === "loft" ? loftShapeKey(shape) : gridfinityShapeKey(shape));
    const pending = shapes.filter((shape) => gridfinityBuildPending(shape) || loftBuildPending(shape));
    if (pending.length === 0) return;
    // Undo/redo or a repeated spec: reuse the body built earlier for that key.
    const cached = new Map<string, WorkplaneShape>();
    const toBuild: WorkplaneShape[] = [];
    pending.forEach((shape) => {
      const key = keyOf(shape);
      if (!key || gridfinityFailedKeysRef.current.has(key)) return;
      const hit = gridfinityBuildCacheRef.current.get(key);
      const apply = shape.kind === "loft" ? applyLoftKernelMesh : applyGridfinityKernelMesh;
      const applied = hit ? apply(shape, hit.positions, hit.normals, hit.indices, hit.cadBrep, key) : null;
      if (applied) cached.set(shape.id, applied);
      else toBuild.push(shape);
    });
    if (cached.size > 0) {
      applyGridfinityBuilds(cached);
      return;
    }
    const target = toBuild[0];
    if (!target) return;
    const key = keyOf(target);
    if (!key || gridfinityBuildingRef.current === key) return;
    const loft = target.kind === "loft";
    let cancelled = false;
    const timer = window.setTimeout(() => {
      gridfinityBuildingRef.current = key;
      void (loft ? buildLoftShape(target) : buildGridfinityShape(target))
        .then((built) => {
          if (built?.importedMesh && built.cadBrep && (loft ? built.loftBuilt : built.gridfinityBuilt) === key) {
            const cache = gridfinityBuildCacheRef.current;
            cache.set(key, {
              positions: built.importedMesh.positions,
              normals: built.importedMesh.normals,
              indices: built.importedMesh.indices ?? [],
              cadBrep: built.cadBrep,
            });
            while (cache.size > 24) cache.delete(cache.keys().next().value as string);
            if (!cancelled) applyGridfinityBuilds(new Map([[target.id, built]]));
          } else {
            gridfinityFailedKeysRef.current.add(key);
            // Without the Mintr engine a loft keeps its preview as the body, quietly.
            if (!cancelled && !loft) setNotice(`${target.name} could not be built; try a thicker wall or fewer features`);
          }
        })
        .catch((error: unknown) => {
          gridfinityFailedKeysRef.current.add(key);
          if (cancelled) return;
          setNotice(loft
            ? `${error instanceof Error && error.message ? error.message : "This loft could not be built"}. The preview stays until you change it.`
            : `${target.name} could not be built; try a thicker wall or fewer features`);
        })
        .finally(() => {
          if (gridfinityBuildingRef.current === key) gridfinityBuildingRef.current = null;
          // Other pending parts (or a spec changed mid-build) get their turn.
          setGridfinityBuildTick((tick) => tick + 1);
        });
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [applyGridfinityBuilds, gridfinityBuildTick, projectInteractionActive, shapes]);

  // A reshaped part's exact body comes from the Mintr engine after the change. The part already
  // shows (and prints) its bent mesh; the body makes fillets and STEP exact. No undo step.
  const reshapeBuildCacheRef = useRef(new Map<string, string>());
  const reshapeFailedKeysRef = useRef(new Set<string>());
  const reshapeBuildingRef = useRef<string | null>(null);
  const [reshapeBuildTick, setReshapeBuildTick] = useState(0);
  useEffect(() => {
    if (projectInteractionActive) return;
    const pending = shapes.filter((shape) => reshapeBuildPending(shape));
    if (pending.length === 0) return;
    const cached = new Map<string, WorkplaneShape>();
    const toBuild: WorkplaneShape[] = [];
    pending.forEach((shape) => {
      const key = reshapeBuildKey(shape);
      if (!key || reshapeFailedKeysRef.current.has(key)) return;
      const hit = reshapeBuildCacheRef.current.get(key);
      if (hit) cached.set(shape.id, { ...shape, reshapeBrep: hit, reshapeBuilt: key });
      else toBuild.push(shape);
    });
    if (cached.size > 0) {
      applyGridfinityBuilds(cached);
      return;
    }
    const target = toBuild[0];
    const key = target ? reshapeBuildKey(target) : null;
    if (!target || !key || reshapeBuildingRef.current === key) return;
    let cancelled = false;
    // A slider dragged across many values builds once, for where it stops.
    const timer = window.setTimeout(() => {
      reshapeBuildingRef.current = key;
      void buildReshapeBrep(target)
        .then((built) => {
          if (built?.key === key) {
            const cache = reshapeBuildCacheRef.current;
            cache.set(key, built.cadBrep);
            while (cache.size > 24) cache.delete(cache.keys().next().value as string);
            if (!cancelled) applyGridfinityBuilds(new Map([[target.id, { ...target, reshapeBrep: built.cadBrep, reshapeBuilt: key }]]));
          } else {
            // No Mintr engine here: the bent mesh stays the body, quietly.
            reshapeFailedKeysRef.current.add(key);
          }
        })
        .catch((error: unknown) => {
          reshapeFailedKeysRef.current.add(key);
          if (cancelled) return;
          setNotice(`${error instanceof Error && error.message ? error.message : "This shape could not be made exactly"}. It still prints as it looks.`);
        })
        .finally(() => {
          if (reshapeBuildingRef.current === key) reshapeBuildingRef.current = null;
          setReshapeBuildTick((tick) => tick + 1);
        });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [applyGridfinityBuilds, reshapeBuildTick, projectInteractionActive, shapes]);

  const importedBrepBakeInFlightRef = useRef(false);
  const importedBrepBakePromiseRef = useRef<Promise<void> | null>(null);
  const bakeImportedBrepForAutosave = useCallback(async () => {
    if (historyWriteSuspendedRef.current > 0) return;
    if (importedBrepBakePromiseRef.current) return importedBrepBakePromiseRef.current;
    const current = pendingProjectShapesRef.current ?? shapesRef.current;
    if (importedBrepStepsAwaitingSave(current).length === 0) return;
    const run = (async () => {
      importedBrepBakeInFlightRef.current = true;
      try {
        await bakeImportedBrepStepsForSave(pendingProjectShapesRef.current ?? shapesRef.current);
        persistBakedImportedBrepSteps();
      } finally {
        importedBrepBakeInFlightRef.current = false;
        importedBrepBakePromiseRef.current = null;
      }
    })();
    importedBrepBakePromiseRef.current = run;
    return run;
  }, [persistBakedImportedBrepSteps]);

  const flushImportedBrepBake = useCallback(async () => {
    await importedBrepBakePromiseRef.current;
    await bakeImportedBrepForAutosave();
  }, [bakeImportedBrepForAutosave]);

  useEffect(() => {
    if (importedBrepStepsAwaitingSave(shapes).length === 0) return;
    const timer = window.setTimeout(() => {
      void bakeImportedBrepForAutosave();
    }, 400);
    return () => window.clearTimeout(timer);
  }, [bakeImportedBrepForAutosave, shapes]);

  /**
   * Leaving only asks when something would be lost. Autosave keeps every design (and writes its
   * .mintr file when it has one), but only an explicit Save stores the exact curves of imported
   * STEP parts; without it they come back, and export, as triangles.
   */
  const hasUnsavedProjectChanges = useCallback(() => {
    if (!projectId || !onSaveProject) return false;
    const current = pendingProjectShapesRef.current ?? shapesRef.current;
    return importedBrepBakeInFlightRef.current || importedBrepStepsAwaitingSave(current).length > 0;
  }, [onSaveProject, projectId]);

  /**
   * Explicit Save / Save As: bake exact STEP for imported bodies that still have a live kernel
   * solid, attach it to the live shapes, then hand those shapes to the ordinary project save.
   */
  const saveProjectExplicitly = useCallback(async (mode: "save" | "save-as"): Promise<boolean> => {
    const handler = mode === "save-as" ? onSaveProjectAs ?? onSaveProject : onSaveProject;
    if (!projectId || !handler || explicitSaveInFlightRef.current) return false;
    explicitSaveInFlightRef.current = true;
    try {
      await flushImportedBrepBake();
      let bake: { baked: number; failedNames: string[] } = { baked: 0, failedNames: [] };
      const awaiting = importedBrepStepsAwaitingSave(pendingProjectShapesRef.current ?? shapesRef.current);
      if (awaiting.length > 0) {
        flushSync(() => {
          setNotice(`Saving exact STEP for ${awaiting.length} imported ${awaiting.length === 1 ? "body" : "bodies"}…`);
          setExactStepSaveProgress({ done: 0, total: awaiting.length });
        });
        await afterNextPaint();
        let lastPaint = performance.now();
        bake = await bakeImportedBrepStepsForSave(
          pendingProjectShapesRef.current ?? shapesRef.current,
          async (done, total) => {
            setExactStepSaveProgress({ done, total });
            if (done < total && performance.now() - lastPaint > 80) {
              await afterNextPaint();
              lastPaint = performance.now();
            }
          },
        );
        persistBakedImportedBrepSteps();
      }
      const saved = withBakedImportedBrepSteps(pendingProjectShapesRef.current ?? shapesRef.current);
      const snapshot: ProjectSaveSnapshot = {
        projectId,
        shapes: saved.map(canonicalizeShape),
        history: historyRef.current,
        historyIndex: historyIndexRef.current,
      };
      flushProjectShapesSync();
      const ok = await handler(snapshot);
      if (ok === false) return false;
      explicitSaveFingerprintRef.current = projectShapesFingerprint(saved);
      if (bake.failedNames.length > 0) {
        const names = bake.failedNames.slice(0, 4).join(", ");
        const more = bake.failedNames.length > 4 ? ` +${bake.failedNames.length - 4} more` : "";
        setNotice(
          `Saved · ${bake.failedNames.length} imported ${bake.failedNames.length === 1 ? "body" : "bodies"} could not store exact STEP and will export faceted: ${names}${more}`,
        );
      } else if (bake.baked > 0) {
        setNotice(`Saved · exact STEP stored for ${bake.baked} imported ${bake.baked === 1 ? "body" : "bodies"}`);
      }
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save the project");
      return false;
    } finally {
      explicitSaveInFlightRef.current = false;
      setExactStepSaveProgress(null);
    }
  }, [flushImportedBrepBake, flushProjectShapesSync, onSaveProject, onSaveProjectAs, persistBakedImportedBrepSteps, projectId, setNotice]);

  const confirmLeaveProject = useCallback(async (): Promise<boolean> => {
    await flushImportedBrepBake();
    if (!hasUnsavedProjectChanges()) return true;
    unsavedPromptResolveRef.current?.(false);
    return new Promise<boolean>((resolve) => {
      unsavedPromptResolveRef.current = resolve;
      setUnsavedPrompt({ saving: false });
    });
  }, [flushImportedBrepBake, hasUnsavedProjectChanges]);

  const settleUnsavedPrompt = useCallback((leave: boolean) => {
    const resolve = unsavedPromptResolveRef.current;
    unsavedPromptResolveRef.current = null;
    setUnsavedPrompt(null);
    resolve?.(leave);
  }, []);

  const saveFromUnsavedPrompt = useCallback(async () => {
    setUnsavedPrompt({ saving: true });
    const ok = await saveProjectExplicitly("save");
    if (ok) {
      settleUnsavedPrompt(true);
      return;
    }
    // Save As picker closed or the write failed: stay in the prompt so Exit to Menu remains.
    setUnsavedPrompt((current) => (current ? { saving: false } : current));
  }, [saveProjectExplicitly, settleUnsavedPrompt]);

  const handleHome = useCallback(async () => {
    if (!(await confirmLeaveProject())) return;
    publishProjectSnapshot();
    onHome?.();
  }, [confirmLeaveProject, onHome, publishProjectSnapshot]);

  useEffect(() => {
    if (!onRegisterLeaveGuard) return;
    onRegisterLeaveGuard({
      confirmLeave: confirmLeaveProject,
      save: saveProjectExplicitly,
      flush: flushProjectShapesSync,
      command: (action) => {
        if (action === "import") setTopPanel("import");
        if (action === "export") setTopPanel("export");
      },
    });
    return () => onRegisterLeaveGuard(null);
  }, [confirmLeaveProject, flushProjectShapesSync, onRegisterLeaveGuard, saveProjectExplicitly]);

  useEffect(() => {
    // Browsers only show their generic prompt here; in-app exits ask to save the design.
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasUnsavedProjectChanges()) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasUnsavedProjectChanges]);

  useEffect(() => () => unsavedPromptResolveRef.current?.(false), []);

  const flushPendingFeatureRemesh = useCallback(async (options?: { skipOcct?: boolean; deferHistory?: boolean; draft?: boolean }) => {
    if (featureRemeshTimerRef.current !== null) {
      window.clearTimeout(featureRemeshTimerRef.current);
      featureRemeshTimerRef.current = null;
    }
    const pending = pendingFeatureRemeshRef.current;
    if (!pending) {
      featureRemeshNeedsExactRef.current = false;
      return;
    }
    const body = shapesRef.current.find((entry) => entry.id === pending.bodyId);
    if (!body?.groupedShapes?.length) {
      pendingFeatureRemeshRef.current = null;
      featureRemeshNeedsExactRef.current = false;
      return;
    }
    const skipOcct = Boolean(options?.skipOcct) || Boolean(options?.draft);
    const remeshGen = remeshGenerationRef.current + 1;
    remeshGenerationRef.current = remeshGen;
    let rebuildNotice: string | null = null;
    const remeshed = await remeshCsgGroup(body, { skipOcct, draft: Boolean(options?.draft), onNotice: (message) => { rebuildNotice = message; } });
    if (remeshGen !== remeshGenerationRef.current) return;
    if (rebuildNotice) setNotice(rebuildNotice);
    const next = remeshed ?? {
      ...body,
      importedMesh: body.importedMesh,
      csg: { ...(body.csg ?? { op: inferCsgOp(body) ?? "union", version: 1 }), dirty: true },
    };
    const liveOnly = projectInteractionActiveRef.current || Boolean(options?.deferHistory);
    if (liveOnly) {
      if (projectInteractionActiveRef.current) {
        featureRemeshNeedsExactRef.current = skipOcct || featureRemeshNeedsExactRef.current;
      } else {
        pendingFeatureRemeshRef.current = null;
        featureRemeshNeedsExactRef.current = false;
      }
      setShapes((current) => {
        const mapped = current.map((entry) => (entry.id === body.id ? next : entry));
        shapesRef.current = mapped;
        interactionHistoryChangedRef.current = true;
        return mapped;
      });
      if (!projectInteractionActiveRef.current && hasPartSteps(next)) {
        await reapplyEdgeTreatmentsRef.current(next);
      }
      return;
    }
    pendingFeatureRemeshRef.current = null;
    featureRemeshNeedsExactRef.current = false;
    commitShapes(
      shapesRef.current.map((entry) => (entry.id === body.id ? next : entry)),
      body.id,
      pending.message,
    );
    if (!remeshed && (body.csg?.op ?? inferCsgOp(body)) !== "assemble") {
      setNotice("Could not rebuild body after feature edit — last good mesh kept. Ungroup then Group to retry.");
    } else if (hasPartSteps(next)) {
      await reapplyEdgeTreatmentsRef.current(next);
    } else if (remeshed) {
      const activeChildren = (next.groupedShapes ?? []).filter((child) => (
        !child.suppressed && !child.csg?.suppressed && !child.locked
      ));
      const fallbackNotice = occtMeshFallbackNotice({
        skipOcct,
        occtEligible: selectionSupportsOcctCsg(activeChildren),
        resultHasExactBrep: Boolean(next.importedMesh?.brepStep || next.cadBrep),
        operands: activeChildren,
      });
      if (fallbackNotice) setNotice(fallbackNotice);
    }
  }, [commitShapes]);
  flushPendingFeatureRemeshRef.current = flushPendingFeatureRemesh;

  useEffect(() => {
    setLessonCoachDismissed(hasLessonCoachBeenDismissed());
    setLessonExport(null);
    setGuideCoachDismissed(false);
    setGuideConfetti(false);
    guideCompletedRef.current = false;
    guideConfettiArmed.current = false;
  }, [projectId]);

  const removeEdgeTreatment = useCallback(async (optionId: string) => {
    if (!selectedShape) {
      setNotice("Select a shape with an edge feature first");
      return;
    }
    if (selectedShape.locked) {
      setNotice("Unlock the shape before removing an edge feature");
      return;
    }
    const option = selectedEdgeHistoryOptions.find((candidate) => candidate.id === optionId);
    if (!option) {
      setNotice("Choose an edge feature to remove");
      return;
    }
    const sourceFingerprint = projectShapesFingerprint([selectedShape]);
    const sourceProjectId = projectInfoRef.current.projectId;
    const restored = await restoreEdgeTreatmentInShape(selectedShape, option.path, option.entryId);
    if (!restored) {
      setNotice(selectedEdgeFeatureCount > 0 ? "This edge feature has no stored undo history" : "No edge feature to remove");
      return;
    }
    const currentTarget = shapesRef.current.find((shape) => shape.id === selectedShape.id);
    if (projectInfoRef.current.projectId !== sourceProjectId || !currentTarget || projectShapesFingerprint([currentTarget]) !== sourceFingerprint) {
      setNotice("The object changed while removing the edge feature; try again");
      return;
    }
    invalidateCadModifierSession();
    commitShapes(
      shapesRef.current.map((shape) => shape.id === selectedShape.id ? restored.shape : shape),
      restored.shape.id,
      `Removed ${restored.label}`,
    );
    setNotice(`Removed ${restored.label}`);
  }, [commitShapes, invalidateCadModifierSession, selectedEdgeFeatureCount, selectedEdgeHistoryOptions, selectedShape]);

  const commitSketchProfile = useCallback(
    (next: SketchProfile, message?: string, docOverride?: SketchDoc | null, holdPointIds?: string[]) => {
      const snapshot = cloneSketchProfile(next);
      const current = sketchHistoryRef.current;
      const currentIndex = Math.min(sketchHistoryIndexRef.current, Math.max(0, current.length - 1));
      const trimmed = current.slice(0, currentIndex + 1);
      const latest = trimmed.at(-1);
      setSketchProfile(snapshot);
      // Fold the profile back into the live doc rather than rebuilding from it: the profile cannot
      // express construction or projected geometry or analytic curves, so rebuilding destroyed all
      // of it. Host face linkage, constraints and settings ride along on the doc.
      const baseDoc = docOverride ?? mergeProfileIntoDoc(sketchDoc, snapshot);
      // Points the user just put somewhere stay there; the rules move the rest.
      const solved = solveSketchDoc(baseDoc, undefined, { holdPointIds });
      if (!workspaceSettingsRef.current.peakcadPro && sketchRulesMovedDrawing(baseDoc, solved.doc)) setSketchProNoteFor(baseDoc.id);
      setSketchDoc(solved.doc);
      setSketchSolveStatus(solved.status);
      setSketchDof(solved.dof);
      setSketchConflicts(solved.conflicts);
      // If solver moved points, keep profile in sync
      const solvedProfile = sketchDocToProfile(solved.doc);
      if (JSON.stringify(solvedProfile.points) !== JSON.stringify(snapshot.points)) {
        setSketchProfile({ ...snapshot, points: solvedProfile.points, segments: solvedProfile.segments });
      }
      if (latest && sketchProfilesEqual(latest, snapshot)) {
        if (message) setNotice(message);
        return;
      }
      const nextHistory = [...trimmed, cloneSketchProfile(snapshot)].slice(-MAX_SKETCH_HISTORY_ENTRIES);
      sketchHistoryRef.current = nextHistory;
      sketchHistoryIndexRef.current = nextHistory.length - 1;
      setSketchHistory(nextHistory);
      setSketchHistoryIndex(sketchHistoryIndexRef.current);
      if (message) setNotice(message);
      if (sketchCancelRedoRef.current) {
        sketchCancelRedoRef.current = null;
        setSketchCancelRedo(null);
      }
    },
    // The whole doc is the merge base now, so a stale closure would silently revert entities.
    [sketchDoc],
  );

  const beginSketch = useCallback((profile?: SketchProfile, editingId: string | null = null, plane?: SketchPlane | null, existingDoc?: SketchDoc | null) => {
    captureProjectPreviewFrame();
    let resolvedPlane = resolveSketchPlane(
      plane
        ?? profile?.sketchPlane
        ?? existingDoc?.plane
        ?? (editingId ? shapesRef.current.find((shape) => shape.id === editingId)?.sketchPlane : null),
    );
    const initial = cloneSketchProfile(profile ?? emptySketchProfile());
    let faceLoops = initial.faceReferenceLoops ?? [];

    // Bind the sketch to the picked host face: recenter UV on that face and show its outline.
    if (resolvedPlane.hostShapeId && faceLoops.length === 0) {
      const host = shapesRef.current.find((shape) => shape.id === resolvedPlane.hostShapeId);
      if (host) {
        const classified = classifySketchFaceHit(host, resolvedPlane.origin, resolvedPlane.normal);
        if (classified.kind === "planar" && classified.analytic?.type === "disc-cap") {
          resolvedPlane = classified.plane ?? resolvedPlane;
          faceLoops = [discCapFaceLoop(classified.analytic.radius)];
        } else if (
          (classified.kind === "cylindrical" || resolvedPlane.surface?.kind === "cylinder")
          && (classified.analytic?.type === "barrel" || resolvedPlane.surface)
        ) {
          const surface = classified.analytic?.type === "barrel"
            ? classified.analytic.surface
            : resolvedPlane.surface!;
          resolvedPlane = classified.plane
            ? cloneSketchPlane(classified.plane)
            : { ...resolvedPlane, surface };
          faceLoops = [barrelFaceLoop(surface.radius, surface.height)];
        } else {
          try {
            const prepared = prepareFaceSketchReference(
              resolvedPlane,
              worldTrianglesForHostShape(host),
            );
            resolvedPlane = prepared.plane;
            faceLoops = prepared.loops;
          } catch {
            // Keep the raw hit plane if mesh projection fails.
          }
        }
      }
    }

    initial.sketchPlane = cloneSketchPlane(resolvedPlane);
    initial.faceReferenceLoops = faceLoops.map((loop) => loop.map((point) => ({ ...point })));
    const shape = editingId ? shapesRef.current.find((entry) => entry.id === editingId) : null;
    const doc = existingDoc
      ? cloneSketchDoc(existingDoc)
      : ensureSketchDocOnShape({
          sketchDoc: shape?.sketchDoc,
          sketchProfile: initial,
          sketchPlane: resolvedPlane,
          sketchId: shape?.sketchId,
        }) ?? sketchProfileToDoc(initial, shape?.sketchId);
    doc.plane = cloneSketchPlane(resolvedPlane);
    doc.faceReferenceLoops = initial.faceReferenceLoops;
    const solved = solveSketchDoc(doc);
    setSketchFacePickMode(false);
    setSketchEditOffer(null);
    setToolbarMode("sketch");
    setSketchActive(true);
    setSketchFocusMode("2d");
    setRevolvePrompt(null);
    setPolygonSidesPrompt(null);
    setExtrudeHeightPrompt(null);
    setSketchTool(profile?.segments.length || solved.doc.entities.length ? "select" : "line");
    const guided = profileWithConstructionGuides(initial, solved.doc);
    setSketchProfile(guided);
    setSketchDoc(solved.doc);
    setSketchSolveStatus(solved.status);
    setSketchDof(solved.dof);
    setSketchConflicts(solved.conflicts);
    const initialHistory = [cloneSketchProfile(guided)];
    sketchHistoryRef.current = initialHistory;
    sketchHistoryIndexRef.current = 0;
    setSketchHistory(initialHistory);
    setSketchHistoryIndex(0);
    setSketchActivePointId(null);
    setSketchSelection(null);
    setSketchMeasureStart(null);
    setSketchMeasurement(null);
    setEditingSketchShapeId(editingId);
    const hostName = resolvedPlane.hostShapeId
      ? shapesRef.current.find((shapeEntry) => shapeEntry.id === resolvedPlane.hostShapeId)?.name
      : null;
    const barrel = resolvedPlane.surface?.kind === "cylinder";
    setNotice(
      editingId
        ? `Editing sketch — ${solved.status.replace("-", " ")}${solved.dof ? ` (${solved.dof} DOF)` : ""}`
        : hostName
          ? barrel
            ? `Unwrapped ${hostName}: up/down = height, left/right = around — Hole cuts through, Solid joins outward`
            : `Sketching on ${hostName} — type a length and press Enter. Extrude uses the depth you type`
          : "Sketch started: place the first point",
    );
  }, [captureProjectPreviewFrame]);
  beginBlankSketchRef.current = () => beginSketch();

  const openSketchForEdit = useCallback((shape: WorkplaneShape) => {
    const session = beginEditSketchSession(shape, "3d");
    if (!session?.doc) {
      setNotice("That shape has no editable sketch");
      return;
    }
    const profile = shape.sketchProfile ?? sketchDocToProfile(session.doc);
    setSketchEditOffer(null);
    beginSketch(profile, shape.id, shape.sketchPlane ?? session.doc.plane, session.doc);
  }, [beginSketch]);

  const beginEditSelectedSketch = useCallback(() => {
    const selected = selectedShape;
    const feature = activeFeatureId && selected?.groupedShapes
      ? selected.groupedShapes.find((child) => child.id === activeFeatureId) ?? null
      : null;
    const shape = resolveEditableSketchShape(feature ?? selected, {
      preferredId: activeFeatureId,
      preferFaceFeatures: !activeFeatureId,
    });
    if (!shape || !shapeHasEditableSketch(shape)) {
      setNotice("Select a body with a sketch feature, or Alt-click a feature then Edit sketch");
      return;
    }
    openSketchForEdit(shape);
  }, [activeFeatureId, openSketchForEdit, selectedShape]);

  /** Edit a driving sketch dimension from the inspector without entering sketch mode (Fusion-like). */
  const editSelectedSketchDimension = useCallback((dimensionId: string, value: number) => {
    void (async () => {
      const selected = selectedShape;
      const feature = activeFeatureId && selected?.groupedShapes
        ? selected.groupedShapes.find((child) => child.id === activeFeatureId) ?? null
        : null;
      const shape = resolveEditableSketchShape(feature ?? selected);
      if (!shape?.sketchDoc || !shape.sketchProfile) {
        setNotice("Select a sketched solid with dimensions");
        return;
      }
      const solved = setDrivingDimensionValue(shape.sketchDoc, dimensionId, value);
      flushSync(() => {
        setNotice("Building sketch…");
      });
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, 0);
      });
      const rebuild = await rebuildSketchedShape(shape, solved.doc, { exact: true });
      if (!rebuild.ok) {
        setNotice(rebuild.message);
        return;
      }
      const exact = rebuild.shape;
      const owner = findCsgBodyOwningLeaf(shapesRef.current, exact.id);
      if (owner) {
        const sourceFingerprint = projectShapesFingerprint(shapesRef.current);
        const sourceProjectId = projectInfoRef.current.projectId;
        const remeshGen = remeshGenerationRef.current + 1;
        remeshGenerationRef.current = remeshGen;
        const { body, remeshed } = await updateCsgLeafAndRemesh(owner, shape.id, exact);
        if (remeshGen !== remeshGenerationRef.current) return;
        if (projectInfoRef.current.projectId !== sourceProjectId || projectShapesFingerprint(shapesRef.current) !== sourceFingerprint) {
          setNotice("The scene changed while remeshing; try the dimension edit again");
          return;
        }
        commitShapes(
          shapesRef.current.map((entry) => (entry.id === owner.id ? body : entry)),
          body.id,
          `Sketch dimension → ${value.toFixed(2)} mm`,
        );
        if (remeshed && hasPartSteps(body)) {
          await reapplyEdgeTreatmentsRef.current(body);
        }
        if (!remeshed) {
          setNotice("Could not remesh after dimension change — last good mesh kept. Ungroup then Group to retry.");
        }
        return;
      }
      commitShapes(
        shapesRef.current.map((entry) => (entry.id === shape.id ? exact : entry)),
        exact.id,
        `Sketch dimension → ${value.toFixed(2)} mm`,
      );
    })();
  }, [activeFeatureId, commitShapes, selectedShape]);

  /**
   * Build a group without one of its parts, or with it again (the Parts tree's Off). The part
   * can sit at any depth. The group's own steps (fillets, walls, pulls) are replayed on the
   * rebuilt pieces, the same path `changePartSteps` takes, so they survive. Only a fillet from
   * before steps were recorded, which cannot replay, falls back to being cleared.
   */
  const suppressFeatureInBody = useCallback((bodyId: string, featureId: string, suppressed: boolean) => {
    if (edgeModifier) {
      setNotice("Cancel the fillet or chamfer before turning a part off.");
      return;
    }
    void (async () => {
      try {
        const body = shapesRef.current.find((entry) => entry.id === bodyId);
        if (!body?.groupedShapes?.length) return;
        const child = findShapeInTree(body.groupedShapes, featureId);
        if (!child) return;
        const childName = child.name || child.kind;
        const dirty = body.groupedShapes.some((entry) => entry.id === featureId)
          ? setCsgChildSuppressed(body, featureId, suppressed)
          : replaceLeafInCsgTree(body, featureId, {
              ...child,
              suppressed: suppressed || undefined,
              ...(child.csg ? { csg: { ...child.csg, suppressed: suppressed || undefined } } : {}),
            });
        const label = suppressed ? `Turned off ${childName}` : `Turned on ${childName}`;
        const replayable = Boolean(body.features?.length && stepsCanReplay(body.features));
        if (replayable && body.features) {
          const base = await remeshCsgGroup({ ...dirty, features: undefined, edgeTreatments: undefined, edgeTreatmentHistory: undefined });
          if (base && await replayPartStepsRef.current(bodyId, body.features, label, base)) return;
        }
        const hadEdgeTreatment = Boolean(dirty.edgeTreatments?.length);
        const remeshGen = remeshGenerationRef.current + 1;
        remeshGenerationRef.current = remeshGen;
        const remeshed = await remeshCsgGroup(dirty);
        if (remeshGen !== remeshGenerationRef.current) return;
        const next = remeshed ?? {
          ...dirty,
          importedMesh: body.importedMesh,
          csg: { ...(dirty.csg ?? { op: inferCsgOp(dirty) ?? "union", version: 1 }), dirty: true },
        };
        // A fillet made before steps were recorded belongs to the solid that existed then. The
        // solid has changed and the fillet cannot be replayed, so it is cleared rather than run
        // again on edges that may no longer exist.
        const committed = remeshed && hadEdgeTreatment
          ? {
              ...next,
              edgeTreatments: undefined,
              edgeTreatmentHistory: undefined,
              features: undefined,
              cadBrep: undefined,
              cadBrepFrame: undefined,
              cadDisplayEdges: undefined,
              cadDisplayEdgesVersion: undefined,
            }
          : next;
        const state = suppressed ? "Part off" : "Part on";
        commitShapes(
          shapesRef.current.map((entry) => (entry.id === body.id ? committed : entry)),
          body.id,
          !remeshed
            ? "Could not rebuild the group after turning that part off — last good shape kept. Ungroup then Group to retry."
            : hadEdgeTreatment
              ? replayable
                ? `${state}. The fillet on this group could not be rebuilt on the new shape, so it was cleared — add it again.`
                : `${state}. The fillet on this group was made before Mintr recorded steps, so it could not be rebuilt and was cleared — add it again.`
              : `${state} — group rebuilt`,
        );
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "Could not turn that part off.");
      }
    })();
  }, [commitShapes, edgeModifier]);

  const updateSelectedFeature = useCallback((featureId: string, patch: ShapeUpdatePatch) => {
    const body = shapesRef.current.find((entry) => entry.id === selectedShape?.id) ?? selectedShape;
    if (!body?.groupedShapes?.length) return;
    // The part may sit inside a nested group: the Parts tree reaches any depth.
    const child = findShapeInTree(body.groupedShapes, featureId);
    if (!child) return;
    if (child.locked && !("locked" in patch)) {
      setNotice(`“${child.name}” is locked`);
      return;
    }
    const cleanedPatch = cleanShapePatch(patch);
    const nextChild = canonicalizeShape(
      "hole" in cleanedPatch
        ? withHoleMode(
          { ...child, ...cleanedPatch, color: child.color, solidColor: child.solidColor },
          Boolean(cleanedPatch.hole),
          cleanedPatch.hole ? undefined : cleanedPatch.color,
        )
        : { ...child, ...cleanedPatch },
    );
    const dirty = replaceLeafInCsgTree(body, featureId, nextChild);
    const message = `Edited ${nextChild.name || nextChild.kind}`;
    const op = dirty.csg?.op ?? inferCsgOp(dirty);

    // Apply child params immediately so inspector + assemble previews stay in sync with the slider.
    const applyDirty = (current: WorkplaneShape[]) =>
      current.map((entry) => (entry.id === body.id ? dirty : entry));
    if (projectInteractionActiveRef.current) {
      setShapes((current) => {
        const next = applyDirty(current);
        shapesRef.current = next;
        interactionHistoryChangedRef.current = true;
        return next;
      });
    } else {
      const next = applyDirty(shapesRef.current);
      shapesRef.current = next;
      setShapes(next);
    }

    if (op === "assemble") {
      // Viewport already draws live children for assemble — no boolean remesh.
      const next = markCsgClean({
        ...dirty,
        importedMesh: undefined,
        csg: {
          op: "assemble",
          version: (dirty.csg?.version ?? 0) + 1,
          suppressed: dirty.csg?.suppressed,
        },
      });
      if (projectInteractionActiveRef.current) {
        setShapes((current) => {
          const mapped = current.map((entry) => (entry.id === body.id ? next : entry));
          shapesRef.current = mapped;
          interactionHistoryChangedRef.current = true;
          return mapped;
        });
      } else {
        commitShapes(
          shapesRef.current.map((entry) => (entry.id === body.id ? next : entry)),
          body.id,
          message,
        );
      }
      return;
    }

    pendingFeatureRemeshRef.current = { bodyId: body.id, message };
    if (featureRemeshTimerRef.current !== null) {
      window.clearTimeout(featureRemeshTimerRef.current);
    }
    const dragging = projectInteractionActiveRef.current;
    const delay = dragging ? 200 : 0;
    featureRemeshTimerRef.current = window.setTimeout(() => {
      featureRemeshTimerRef.current = null;
      void flushPendingFeatureRemesh({ skipOcct: true, draft: dragging });
    }, delay);
  }, [commitShapes, flushPendingFeatureRemesh, selectedShape]);

  // Clear in-body feature focus when the top-level selection changes, unless the part picked
  // inside a group still sits in the one selected part (the Parts tree and Alt-click set both).
  useEffect(() => {
    setActiveFeatureId((current) => {
      if (!current) return current;
      const owner = selectedIds.length === 1 ? shapesRef.current.find((shape) => shape.id === selectedIds[0]) : null;
      return owner && owner.id !== current && csgTreeContainsId(owner, current) ? current : null;
    });
  }, [selectedIds.join("|")]);

  const beginSketchFacePick = useCallback(() => {
    clearEditorToolSessions();
    setSketchEditOffer(null);
    setSketchFacePickMode(true);
    setToolbarMode("sketch");
    setSketchActive(false);
    setEditingSketchShapeId(null);
    setNotice("Click the workplane to start, or click a face");
  }, [clearEditorToolSessions]);
  beginSketchFacePickRef.current = beginSketchFacePick;

  const acceptSketchPlane = useCallback((plane: SketchPlane) => {
    const host = plane.hostShapeId
      ? shapesRef.current.find((shape) => shape.id === plane.hostShapeId) ?? null
      : null;
    if (host && shapeHasEditableSketch(host)) {
      setSketchEditOffer({ shapeId: host.id, name: host.name, plane });
      return;
    }
    setSketchEditOffer(null);
    beginSketch(undefined, null, plane);
  }, [beginSketch]);

  const cancelSketchFacePick = useCallback(() => {
    if (sketchEditOffer) {
      setSketchEditOffer(null);
      return;
    }
    // Nothing to sketch on yet, so cancelling leaves Sketch altogether.
    changeToolbarMode("geometry");
    setNotice("Sketch cancelled");
  }, [changeToolbarMode, sketchEditOffer]);

  const abandonSketchSession = useCallback((nextMode: ToolbarMode) => {
    setSketchActive(false);
    setSketchEditOffer(null);
    setSketchFacePickMode(nextMode === "sketch");
    setToolbarMode(nextMode);
    setSketchActivePointId(null);
    setSketchSelection(null);
    setSketchMeasureStart(null);
    setSketchMeasurement(null);
    setEditingSketchShapeId(null);
    setRevolvePrompt(null);
    setSweepPrompt(null);
    setSweepPreview(null);
    setSweepBuildError(null);
    setPolygonSidesPrompt(null);
    setExtrudeHeightPrompt(null);
    setNotice(nextMode === "geometry" ? "Sketch closed" : "Sketch cancelled");
  }, []);
  abandonSketchSessionRef.current = abandonSketchSession;

  const cancelSketch = useCallback(() => {
    // Cancelling the Sweep steps goes back to the sheet they started from, not out of the sketch.
    if (cancelSweepSteps()) return;
    if (sketchHistoryIndexRef.current > 0) {
      const park = captureSketchPark();
      sketchCancelUndoRef.current = park;
      sketchCancelRedoRef.current = null;
      setSketchCancelUndo(park);
      setSketchCancelRedo(null);
    }
    // Cancelling an edit of a part's sketch goes back to the part. A new sketch goes back to
    // choosing where to sketch.
    abandonSketchSession(editingSketchShapeIdRef.current ? "geometry" : "sketch");
  }, [abandonSketchSession, cancelSweepSteps, captureSketchPark]);

  const sketchUndo = useCallback(() => {
    const currentHistory = sketchHistoryRef.current;
    const currentIndex = sketchHistoryIndexRef.current;
    if (currentIndex <= 0) {
      setNotice("Nothing to undo in this sketch");
      return;
    }
    const nextIndex = currentIndex - 1;
    sketchHistoryIndexRef.current = nextIndex;
    setSketchHistoryIndex(nextIndex);
    const restored = cloneSketchProfile(currentHistory[nextIndex] ?? emptySketchProfile());
    // History entries may omit plane — keep the active host link.
    if (!restored.sketchPlane?.hostShapeId && sketchDoc.plane.hostShapeId) {
      restored.sketchPlane = mergeSketchPlanes(restored.sketchPlane, sketchDoc.plane);
    }
    if (!restored.faceReferenceLoops?.length && sketchDoc.faceReferenceLoops?.length) {
      restored.faceReferenceLoops = sketchDoc.faceReferenceLoops.map((loop) => loop.map((point) => ({ ...point })));
    }
    setSketchProfile(restored);
    // Merge rather than rebuild: sketch history stores profiles, which carry no construction or
    // projected geometry and no analytic curves, so rebuilding would drop them on every undo.
    // Re-solve so the DOF / conflict readout describes the restored sketch, not the one just undone.
    const solved = solveSketchDoc(mergeProfileIntoDoc(sketchDoc, restored));
    setSketchDoc(solved.doc);
    setSketchSolveStatus(solved.status);
    setSketchDof(solved.dof);
    setSketchConflicts(solved.conflicts);
    const solvedProfile = sketchDocToProfile(solved.doc);
    if (JSON.stringify(solvedProfile.points) !== JSON.stringify(restored.points)) {
      setSketchProfile({ ...restored, points: solvedProfile.points, segments: solvedProfile.segments });
    }
    setSketchActivePointId(null);
    setSketchSelection(null);
    setNotice("Sketch undo");
  }, [sketchDoc]);

  const sketchRedo = useCallback(() => {
    const currentHistory = sketchHistoryRef.current;
    const currentIndex = sketchHistoryIndexRef.current;
    if (currentIndex >= currentHistory.length - 1) {
      setNotice("Nothing to redo in this sketch");
      return;
    }
    const nextIndex = currentIndex + 1;
    sketchHistoryIndexRef.current = nextIndex;
    setSketchHistoryIndex(nextIndex);
    const restored = cloneSketchProfile(currentHistory[nextIndex] ?? emptySketchProfile());
    if (!restored.sketchPlane?.hostShapeId && sketchDoc.plane.hostShapeId) {
      restored.sketchPlane = mergeSketchPlanes(restored.sketchPlane, sketchDoc.plane);
    }
    if (!restored.faceReferenceLoops?.length && sketchDoc.faceReferenceLoops?.length) {
      restored.faceReferenceLoops = sketchDoc.faceReferenceLoops.map((loop) => loop.map((point) => ({ ...point })));
    }
    setSketchProfile(restored);
    const solved = solveSketchDoc(mergeProfileIntoDoc(sketchDoc, restored));
    setSketchDoc(solved.doc);
    setSketchSolveStatus(solved.status);
    setSketchDof(solved.dof);
    setSketchConflicts(solved.conflicts);
    const solvedProfile = sketchDocToProfile(solved.doc);
    if (JSON.stringify(solvedProfile.points) !== JSON.stringify(restored.points)) {
      setSketchProfile({ ...restored, points: solvedProfile.points, segments: solvedProfile.segments });
    }
    setSketchActivePointId(null);
    setSketchSelection(null);
    setNotice("Sketch redo");
  }, [sketchDoc]);

  const setActiveSketchTool = useCallback((tool: SketchTool) => {
    if (!workspaceSettingsRef.current.peakcadPro && isPeakcadProSketchTool(tool)) {
      setNotice("Turn on Mintr Pro in Settings to use sketch constraints.");
      return;
    }
    if (tool === "offset") {
      const selectedLists = sketchDoc.selectedProfileIds
        .map((id) => closedProfilesFromLegacy(sketchProfile).find((entry) => entry.id === id)?.pointIds)
        .filter((ids): ids is string[] => Boolean(ids?.length));
      const segmentIds = sketchSelection?.kind === "segment"
        ? [sketchSelection.id]
        : sketchSelection?.kind === "multiple"
          ? sketchSelection.segmentIds
          : [];
      const ring = offsetTargetForCommand(sketchProfile, selectedLists, segmentIds);
      setOffsetRing(ring);
      setOffsetText("");
      setOffsetOutward(true);
    } else {
      setOffsetRing(null);
    }
    setSketchTool(tool);
    setSketchActivePointId(null);
    if (tool === "fillet" || tool === "chamfer") {
      const pickedPoints = sketchSelection?.kind === "point"
        ? [sketchSelection.id]
        : sketchSelection?.kind === "multiple"
          ? sketchSelection.pointIds
          : [];
      const pickedSegments = sketchSelection?.kind === "segment"
        ? [sketchSelection.id]
        : sketchSelection?.kind === "multiple"
          ? sketchSelection.segmentIds
          : [];
      const profilePoints = sketchDoc.selectedProfileIds.flatMap((id) =>
        closedProfilesFromLegacy(sketchProfile).find((entry) => entry.id === id)?.pointIds ?? [],
      );
      const corners = filletChamferTargets(sketchProfile, [...pickedPoints, ...profilePoints], pickedSegments);
      setSketchMeasureStart(null);
      setPolygonSidesPrompt(null);
      if (corners.length === 1) setSketchSelection({ kind: "point", id: corners[0] });
      else if (corners.length > 1) setSketchSelection({ kind: "multiple", pointIds: corners, segmentIds: [], imageIds: [] });
      else setSketchSelection(null);
      if (corners.length) {
        setValueDialog({ kind: tool === "fillet" ? "sketch-fillet" : "sketch-chamfer", pointIds: corners });
      } else {
        setValueDialog(null);
        setNotice(tool === "fillet" ? "Select a corner to fillet" : "Select a corner to chamfer");
      }
      return;
    }
    if (tool === "mirror") {
      setSketchMeasureStart(null);
      setPolygonSidesPrompt(null);
      setSketchSelection(null);
      setNotice("Select a straight line to mirror the sketch");
      return;
    }
    if (tool === "stroke") {
      const pickedSegments = sketchSelection?.kind === "segment"
        ? [sketchSelection.id]
        : sketchSelection?.kind === "multiple"
          ? sketchSelection.segmentIds
          : [];
      setSketchMeasureStart(null);
      setPolygonSidesPrompt(null);
      if (pickedSegments.length) setValueDialog({ kind: "sketch-stroke", entityIds: pickedSegments });
      else {
        setValueDialog(null);
        setNotice("Lineweight: click a line, or click inside a shape");
      }
      return;
    }
    setSketchSelection(null);
    if (tool !== "measure") setSketchMeasureStart(null);
    setPolygonSidesPrompt(null);
    const messages: Record<SketchTool, string> = {
      line: "Line: click points, type 50<30, or hold Shift for 15° steps",
      bezier: "Bézier: click and drag points to pull curve handles",
      smooth: "Smooth: click each point you want to curve",
      circle: "Circle: click the center, then drag to set the radius",
      ellipse: "Ellipse: click a corner, then drag the opposite corner",
      square: "Square: click a corner, then drag to size",
      rectangle: "Rectangle: click a corner, then drag the opposite corner",
      roundRect: "Rounded rectangle: click a corner, then drag to size",
      slot: "Slot: click a corner, then drag to size the capsule",
      triangle: "Triangle: click the center, then drag to a vertex",
      polygon: "Polygon: choose how many sides, then click the center and drag",
      star: "Star: click the center, then drag to a tip",
      arc: "Arc: click start, end, then a point the arc should pass through",
      offset: "Offset: type a distance for the selected outline, or drag an edge",
      select: "Select: edit sketch geometry, pick blue profiles, or edit dimensions",
      refine: "Refine: click a segment to add a point, or a point to remove it",
      erase: "Erase: drag over points and lines to remove them",
      measure: "Measure: choose two points",
      dimension: "Dimension: click a line, a circle, or two points",
      "dimension-angle": "Angle: click two lines",
      trim: "Trim: click the piece to remove. It cuts at the nearest intersection",
      fillet: "Select a corner to fillet",
      chamfer: "Select a corner to chamfer",
      stroke: "Lineweight: click a line, or click inside a shape",
      mirror: "Select a straight line to mirror the sketch",
      pattern: "Linear pattern: click a line, or click inside a shape",
      "circular-pattern": "Circular pattern: click a line, or click inside a shape",
      "constrain-h": "Horizontal: select a line",
      "constrain-v": "Vertical: select a line",
      "constrain-equal": "Equal: select two lines",
      "constrain-parallel": "Parallel: select two lines",
      "constrain-perp": "Perpendicular: select two lines",
      "constrain-tangent": "Tangent: click a line, then a circle",
      "constrain-symmetry": "Symmetry: click two points or lines, then the axis line",
      "constrain-coincident": "Coincident: click two points to join them",
      "constrain-midpoint": "Midpoint: click a point, then the line it should sit on",
      "constrain-fix": "Fix: click a point or line to lock it",
      "constrain-concentric": "Concentric: click two circles",
    };
    setNotice(messages[tool]);
  }, [sketchDoc.selectedProfileIds, sketchProfile, sketchSelection]);

  const chooseErase = useCallback((whole: boolean) => {
    setEraseWhole(whole);
    setActiveSketchTool("erase");
    if (whole) setNotice("Erase: click a shape or a line to remove it");
  }, [setActiveSketchTool]);

  useEffect(() => {
    if (sketchTool !== "erase") setEraseWhole(false);
  }, [sketchTool]);

  useEffect(() => {
    if (workspaceSettings.peakcadPro || !isPeakcadProSketchTool(sketchTool)) return;
    setSketchTool("select");
    setSketchSelection(null);
  }, [sketchTool, workspaceSettings.peakcadPro]);

  // Apply Fusion-like constraint / modify / dimension tools when the user picks entities.
  useEffect(() => {
    if (!sketchActive || !sketchSelection) return;
    if (!workspaceSettings.peakcadPro && isPeakcadProSketchTool(sketchTool)) return;
    const segmentIds =
      sketchSelection.kind === "segment"
        ? [sketchSelection.id]
        : sketchSelection.kind === "multiple"
          ? sketchSelection.segmentIds
          : [];
    const pointIds =
      sketchSelection.kind === "point"
        ? [sketchSelection.id]
        : sketchSelection.kind === "multiple"
          ? sketchSelection.pointIds
          : [];

    if (sketchTool === "stroke") {
      if (!segmentIds.length) return;
      setValueDialog((current) => (
        current?.kind === "sketch-stroke"
        && current.entityIds.length === segmentIds.length
        && current.entityIds.every((id, index) => id === segmentIds[index])
          ? current
          : { kind: "sketch-stroke", entityIds: segmentIds }
      ));
      return;
    }

    if (sketchTool === "dimension") {
      const circle = resolveSketchCircle(sketchDoc, segmentIds[0], pointIds[0]);
      if (circle) {
        const solved = addRadiusDimension(sketchDoc, circle.id, circle.radius * 2, true);
        setSketchDoc(solved.doc);
        setSketchSolveStatus(solved.status);
        setSketchDof(solved.dof);
        setSketchConflicts(solved.conflicts);
        commitSketchProfile(sketchDocToProfile(solved.doc), `Driving diameter ${ (circle.radius * 2).toFixed(2) } mm`, solved.doc);
        setSketchTool("select");
        setSketchSelection(null);
        return;
      }
      if (pointIds.length >= 2) {
        const a = sketchProfile.points.find((point) => point.id === pointIds[0]);
        const b = sketchProfile.points.find((point) => point.id === pointIds[1]);
        if (!a || !b) return;
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        const solved = addLinearDimension(sketchDoc, { pointIds: [a.id, b.id], value: length, driving: true });
        setSketchDoc(solved.doc);
        setSketchSolveStatus(solved.status);
        setSketchDof(solved.dof);
        setSketchConflicts(solved.conflicts);
        commitSketchProfile(sketchDocToProfile(solved.doc), `Driving dimension ${length.toFixed(2)} mm`, solved.doc);
        setSketchTool("select");
        setSketchSelection(null);
        return;
      }
      if (segmentIds[0]) {
        const segment = sketchProfile.segments.find((entry) => entry.id === segmentIds[0]);
        const a = sketchProfile.points.find((point) => point.id === segment?.startId);
        const b = sketchProfile.points.find((point) => point.id === segment?.endId);
        if (!segment || !a || !b) return;
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        const solved = addLinearDimension(sketchDoc, { entityId: segment.id, value: length, driving: true });
        setSketchDoc(solved.doc);
        setSketchSolveStatus(solved.status);
        setSketchDof(solved.dof);
        setSketchConflicts(solved.conflicts);
        commitSketchProfile(sketchDocToProfile(solved.doc), `Driving dimension ${length.toFixed(2)} mm`, solved.doc);
        setSketchTool("select");
        setSketchSelection(null);
      }
      return;
    }

    if (sketchTool === "dimension-angle") {
      if (segmentIds.length < 2) return;
      const angle = angleBetweenSketchLines(sketchDoc, segmentIds[0], segmentIds[1]);
      if (angle === null) {
        setNotice("Angle: click two straight lines");
        setSketchSelection(null);
        return;
      }
      const solved = addAngularDimension(sketchDoc, segmentIds[0], segmentIds[1], angle);
      setSketchDoc(solved.doc);
      setSketchSolveStatus(solved.status);
      setSketchDof(solved.dof);
      setSketchConflicts(solved.conflicts);
      commitSketchProfile(sketchDocToProfile(solved.doc), `Driving angle ${angle.toFixed(1)}°`, solved.doc);
      setSketchTool("select");
      setSketchSelection(null);
      return;
    }

    if (sketchTool === "trim" && segmentIds[0]) {
      const at = sketchPickAtRef.current ?? { x: 0, z: 0 };
      const nextDoc = trimClickedSpan(sketchDoc, segmentIds[0], at);
      const solved = solveSketchDoc(nextDoc);
      setSketchDoc(solved.doc);
      commitSketchProfile(sketchDocToProfile(solved.doc), "Trimmed", solved.doc);
      setSketchTool("select");
      setSketchSelection(null);
      return;
    }

    if (sketchTool === "fillet" || sketchTool === "chamfer") {
      const corners = filletChamferTargets(sketchProfile, pointIds, segmentIds);
      if (corners.length) {
        const kind = sketchTool === "fillet" ? "sketch-fillet" as const : "sketch-chamfer" as const;
        setValueDialog((current) => (
          current?.kind === kind && current.pointIds.length === corners.length && current.pointIds.every((id, index) => id === corners[index])
            ? current
            : { kind, pointIds: corners }
        ));
      } else if (pointIds.length || segmentIds.length) {
        setNotice("Pick corners where exactly two lines meet");
      }
      return;
    }

    if (sketchTool === "constrain-h" && pointIds.length >= 2 && !segmentIds.length) {
      const solved = solveSketchDoc(addConstraints(sketchDoc, [{ kind: "horizontal", entityIds: [], pointIds: [pointIds[0], pointIds[1]] }]));
      setSketchDoc(solved.doc);
      setSketchSolveStatus(solved.status);
      setSketchDof(solved.dof);
      setSketchConflicts(solved.conflicts);
      commitSketchProfile(sketchDocToProfile(solved.doc), "Horizontal constraint", solved.doc);
      setSketchTool("select");
      setSketchSelection(null);
      return;
    }
    if (sketchTool === "constrain-v" && pointIds.length >= 2 && !segmentIds.length) {
      const solved = solveSketchDoc(addConstraints(sketchDoc, [{ kind: "vertical", entityIds: [], pointIds: [pointIds[0], pointIds[1]] }]));
      setSketchDoc(solved.doc);
      setSketchSolveStatus(solved.status);
      setSketchDof(solved.dof);
      setSketchConflicts(solved.conflicts);
      commitSketchProfile(sketchDocToProfile(solved.doc), "Vertical constraint", solved.doc);
      setSketchTool("select");
      setSketchSelection(null);
      return;
    }
    if (sketchTool === "constrain-coincident" && pointIds.length >= 2) {
      const solved = solveSketchDoc(addConstraints(sketchDoc, [{ kind: "coincident", entityIds: [], pointIds: [pointIds[0], pointIds[1]] }]));
      setSketchDoc(solved.doc);
      setSketchSolveStatus(solved.status);
      setSketchDof(solved.dof);
      setSketchConflicts(solved.conflicts);
      commitSketchProfile(sketchDocToProfile(solved.doc), "Coincident constraint", solved.doc);
      setSketchTool("select");
      setSketchSelection(null);
      return;
    }
    if (sketchTool === "constrain-midpoint" && pointIds[0] && segmentIds[0]) {
      const solved = solveSketchDoc(addConstraints(sketchDoc, [{ kind: "midpoint", entityIds: [segmentIds[0]], pointIds: [pointIds[0]] }]));
      setSketchDoc(solved.doc);
      setSketchSolveStatus(solved.status);
      setSketchDof(solved.dof);
      setSketchConflicts(solved.conflicts);
      commitSketchProfile(sketchDocToProfile(solved.doc), "Midpoint constraint", solved.doc);
      setSketchTool("select");
      setSketchSelection(null);
      return;
    }
    if (sketchTool === "constrain-fix" && (pointIds[0] || segmentIds[0])) {
      const target = pointIds[0] ?? segmentIds[0];
      const line = sketchDoc.entities.find((entity) => entity.id === target && entity.kind === "line");
      const fixedIds = line && line.kind === "line" ? [line.startId, line.endId] : [target];
      const solved = solveSketchDoc(addConstraints(sketchDoc, [{ kind: "fix", entityIds: fixedIds }]));
      setSketchDoc(solved.doc);
      setSketchSolveStatus(solved.status);
      setSketchDof(solved.dof);
      setSketchConflicts(solved.conflicts);
      commitSketchProfile(sketchDocToProfile(solved.doc), "Fixed", solved.doc);
      setSketchTool("select");
      setSketchSelection(null);
      return;
    }
    if (sketchTool === "constrain-concentric") {
      const first = resolveSketchCircle(sketchDoc, segmentIds[0], pointIds[0]);
      const second = resolveSketchCircle(sketchDoc, segmentIds[1], pointIds[1]);
      if (first && second && first.id !== second.id) {
        const solved = solveSketchDoc(addConstraints(sketchDoc, [{ kind: "concentric", entityIds: [first.id, second.id] }]));
        setSketchDoc(solved.doc);
        setSketchSolveStatus(solved.status);
        setSketchDof(solved.dof);
        setSketchConflicts(solved.conflicts);
        commitSketchProfile(sketchDocToProfile(solved.doc), "Concentric constraint", solved.doc);
        setSketchTool("select");
        setSketchSelection(null);
        return;
      }
    }
    if (sketchTool === "constrain-h" && segmentIds[0]) {
      const solved = solveSketchDoc(addConstraints(sketchDoc, [{ kind: "horizontal", entityIds: [segmentIds[0]] }]));
      setSketchDoc(solved.doc);
      setSketchSolveStatus(solved.status);
      setSketchDof(solved.dof);
      setSketchConflicts(solved.conflicts);
      commitSketchProfile(sketchDocToProfile(solved.doc), "Horizontal constraint", solved.doc);
      setSketchTool("select");
      setSketchSelection(null);
      return;
    }
    if (sketchTool === "constrain-v" && segmentIds[0]) {
      const solved = solveSketchDoc(addConstraints(sketchDoc, [{ kind: "vertical", entityIds: [segmentIds[0]] }]));
      setSketchDoc(solved.doc);
      setSketchSolveStatus(solved.status);
      setSketchDof(solved.dof);
      setSketchConflicts(solved.conflicts);
      commitSketchProfile(sketchDocToProfile(solved.doc), "Vertical constraint", solved.doc);
      setSketchTool("select");
      setSketchSelection(null);
      return;
    }
    if ((sketchTool === "constrain-equal" || sketchTool === "constrain-parallel" || sketchTool === "constrain-perp") && segmentIds.length >= 2) {
      const kind = sketchTool === "constrain-equal" ? "equal" : sketchTool === "constrain-parallel" ? "parallel" : "perpendicular";
      const solved = solveSketchDoc(addConstraints(sketchDoc, [{ kind, entityIds: [segmentIds[0], segmentIds[1]] }]));
      setSketchDoc(solved.doc);
      setSketchSolveStatus(solved.status);
      setSketchDof(solved.dof);
      setSketchConflicts(solved.conflicts);
      commitSketchProfile(sketchDocToProfile(solved.doc), `${kind} constraint`, solved.doc);
      setSketchTool("select");
      setSketchSelection(null);
      return;
    }

    if (sketchTool === "constrain-tangent" && (segmentIds.length || pointIds.length)) {
      const circle = resolveSketchCircle(sketchDoc, segmentIds[1], pointIds[0])
        ?? resolveSketchCircle(sketchDoc, segmentIds[0], pointIds[0]);
      const lineId = segmentIds.find((id) => sketchDoc.entities.some((entity) => entity.id === id && entity.kind === "line"));
      if (!circle || !lineId) return;
      const solved = solveSketchDoc(addConstraints(sketchDoc, [{ kind: "tangent", entityIds: [lineId, circle.id] }]));
      setSketchDoc(solved.doc);
      setSketchSolveStatus(solved.status);
      setSketchDof(solved.dof);
      setSketchConflicts(solved.conflicts);
      commitSketchProfile(sketchDocToProfile(solved.doc), "Tangent constraint", solved.doc);
      setSketchTool("select");
      setSketchSelection(null);
      return;
    }

    if (sketchTool === "constrain-symmetry" && sketchSelection.kind === "multiple" && segmentIds.length >= 1) {
      const axisId = segmentIds[segmentIds.length - 1];
      if (pointIds.length >= 2) {
        const solved = solveSketchDoc(addConstraints(sketchDoc, [{
          kind: "symmetry",
          entityIds: [pointIds[0], pointIds[1], axisId],
          pointIds: [pointIds[0], pointIds[1]],
        }]));
        setSketchDoc(solved.doc);
        setSketchSolveStatus(solved.status);
        setSketchDof(solved.dof);
        setSketchConflicts(solved.conflicts);
        commitSketchProfile(sketchDocToProfile(solved.doc), "Symmetry constraint", solved.doc);
        setSketchTool("select");
        setSketchSelection(null);
        return;
      }
      const pairSegments = segmentIds.filter((id) => id !== axisId);
      if (pairSegments.length >= 2) {
        const solved = solveSketchDoc(addConstraints(sketchDoc, [{
          kind: "symmetry",
          entityIds: [pairSegments[0], pairSegments[1], axisId],
        }]));
        setSketchDoc(solved.doc);
        setSketchSolveStatus(solved.status);
        setSketchDof(solved.dof);
        setSketchConflicts(solved.conflicts);
        commitSketchProfile(sketchDocToProfile(solved.doc), "Symmetry constraint", solved.doc);
        setSketchTool("select");
        setSketchSelection(null);
        return;
      }
    }

    if (sketchTool === "mirror") return;

    if ((sketchTool === "pattern" || sketchTool === "circular-pattern") && (segmentIds.length || pointIds.length)) {
      const entityIds = sketchSelection.kind === "multiple"
        ? [...sketchSelection.pointIds, ...sketchSelection.segmentIds]
        : sketchSelection.kind === "segment"
          ? [sketchSelection.id]
          : sketchSelection.kind === "point"
            ? [sketchSelection.id]
            : [];
      setValueDialog({ kind: sketchTool === "circular-pattern" ? "sketch-circular-pattern" : "sketch-pattern", entityIds });
    }
  }, [commitSketchProfile, sketchActive, sketchDoc, sketchProfile, sketchSelection, sketchTool, workspaceSettings.peakcadPro]);

  const confirmSketchFilletChamferDialog = useCallback((values: Record<string, string>) => {
    if (!valueDialog || (valueDialog.kind !== "sketch-fillet" && valueDialog.kind !== "sketch-chamfer")) return;
    const { kind: dialogKind, pointIds } = valueDialog;
    setValueDialog(null);
    const amount = Number.parseFloat(values.amount ?? "");
    if (!Number.isFinite(amount) || amount <= 0) return;
    const cut = dialogKind === "sketch-fillet"
      ? filletCorners(sketchProfile, pointIds, amount)
      : chamferCorners(sketchProfile, pointIds, amount);
    if (!cut) {
      setNotice("Pick corners where exactly two lines meet");
      setSketchTool("select");
      setSketchSelection(null);
      return;
    }
    const label = dialogKind === "sketch-fillet" ? "Filleted" : "Chamfered";
    commitSketchProfile(cut.profile, `${label} ${cut.applied} corner${cut.applied === 1 ? "" : "s"}`);
    setSketchTool("select");
    setSketchSelection(null);
  }, [commitSketchProfile, sketchProfile, valueDialog]);

  const confirmSketchStrokeDialog = useCallback((values: Record<string, string>) => {
    if (!valueDialog || valueDialog.kind !== "sketch-stroke") return;
    const { entityIds } = valueDialog;
    const width = Number.parseFloat(values.weight ?? "");
    if (!Number.isFinite(width) || width <= 0) {
      setNotice("Type a lineweight");
      return;
    }
    const next = setSketchLineweight(sketchDoc, entityIds, width);
    const applied = clampSketchLineweight(width) ?? SKETCH_LINEWEIGHT_DEFAULT;
    const label = applied.toFixed(2).replace(/\.?0+$/, "");
    setSketchLineweightDraft(label);
    setValueDialog(null);
    setSketchSelection(null);
    commitSketchProfile(sketchDocToProfile(next), `Lineweight ${label}. Click another line`, next);
  }, [commitSketchProfile, sketchDoc, valueDialog]);

  useEffect(() => {
    if (!sketchActive || (sketchTool !== "fillet" && sketchTool !== "chamfer")) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter") return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      const pointIds = sketchSelection?.kind === "point"
        ? [sketchSelection.id]
        : sketchSelection?.kind === "multiple"
          ? sketchSelection.pointIds
          : [];
      if (!pointIds.length) return;
      event.preventDefault();
      setValueDialog({ kind: sketchTool === "fillet" ? "sketch-fillet" : "sketch-chamfer", pointIds });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sketchActive, sketchSelection, sketchTool]);

  const editSketchSegmentLength = useCallback((segmentId: string, length: number, grow: "end" | "both") => {
    const next = resizeSegmentLength(sketchProfile, segmentId, length, grow);
    if (!next) {
      setNotice("Type a length on a line");
      return;
    }
    if (workspaceSettings.peakcadPro) {
      const merged = mergeProfileIntoDoc(sketchDoc, next);
      const existing = merged.dimensions.find((dimension) => dimension.kind === "linear" && dimension.driving && dimension.entityIds[0] === segmentId);
      const solved = existing
        ? setDrivingDimensionValue(merged, existing.id, length)
        : addLinearDimension(merged, { entityId: segmentId, value: length, driving: true });
      setSketchDoc(solved.doc);
      setSketchSolveStatus(solved.status);
      setSketchDof(solved.dof);
      setSketchConflicts(solved.conflicts);
      commitSketchProfile(sketchDocToProfile(solved.doc), `Length ${length.toFixed(2)} mm`, solved.doc);
      return;
    }
    commitSketchProfile(next, `Length ${length.toFixed(2)} mm`);
  }, [commitSketchProfile, sketchDoc, sketchProfile, workspaceSettings.peakcadPro]);

  const editSketchCornerAngle = useCallback((pointId: string, degrees: number, leg: 0 | 1) => {
    const next = setCornerAngle(sketchProfile, pointId, degrees, leg);
    if (!next) {
      setNotice("That corner needs two straight lines");
      return;
    }
    commitSketchProfile(next, `Corner ${degrees.toFixed(0)}°`);
  }, [commitSketchProfile, sketchProfile]);

  const confirmSketchPatternDialog = useCallback((values: Record<string, string>) => {
    if (!valueDialog || valueDialog.kind !== "sketch-pattern") return;
    const { entityIds } = valueDialog;
    setValueDialog(null);
    const countX = clampSketchPatternCount(Number.parseInt(values.countX ?? "3", 10), 3);
    const countZ = clampSketchPatternCount(Number.parseInt(values.countZ ?? "1", 10), 1);
    const spacingX = Number.parseFloat(values.spacingX ?? "10") || 10;
    const spacingZ = Number.parseFloat(values.spacingZ ?? "10") || 10;
    const nextDoc = rectangularPattern(sketchDoc, entityIds, countX, countZ, spacingX, spacingZ);
    const solved = solveSketchDoc(nextDoc);
    setSketchDoc(solved.doc);
    commitSketchProfile(sketchDocToProfile(solved.doc), "Linear pattern created", solved.doc);
    setSketchTool("select");
    setSketchSelection(null);
  }, [commitSketchProfile, sketchDoc, valueDialog]);

  const confirmSketchCircularPatternDialog = useCallback((values: Record<string, string>) => {
    if (!valueDialog || valueDialog.kind !== "sketch-circular-pattern") return;
    const { entityIds } = valueDialog;
    setValueDialog(null);
    const count = clampSketchPatternCount(Number.parseInt(values.count ?? "6", 10), 6, 2, SKETCH_PATTERN_MAX_TOTAL);
    const center = patternSelectionCenter(sketchDoc, entityIds);
    if (!center) {
      setNotice("Select a shape to copy");
      setSketchTool("select");
      setSketchSelection(null);
      return;
    }
    const nextDoc = circularPatternSketch(sketchDoc, entityIds, center, count);
    const solved = solveSketchDoc(nextDoc);
    setSketchDoc(solved.doc);
    commitSketchProfile(sketchDocToProfile(solved.doc), "Circular pattern created", solved.doc);
    setSketchTool("select");
    setSketchSelection(null);
  }, [commitSketchProfile, sketchDoc, valueDialog]);

  const cancelValueDialog = useCallback(() => {
    if (valueDialog?.kind === "sketch-fillet" || valueDialog?.kind === "sketch-chamfer") setSketchSelection(null);
    setValueDialog(null);
  }, [valueDialog]);

  const setSketchPolygonSideCount = useCallback((sides: number) => {
    const next = Math.max(MIN_SKETCH_POLYGON_SIDES, Math.min(MAX_SKETCH_POLYGON_SIDES, Math.round(sides)));
    setSketchPolygonSides(next);
    setPolygonSidesPrompt((current) => (current === null ? null : next));
    if (sketchTool === "polygon") {
      setNotice(`Polygon: click the center, then drag (${next} sides)`);
    }
  }, [sketchTool]);

  const confirmPolygonSidesPrompt = useCallback(() => {
    if (polygonSidesPrompt === null) return;
    const next = Math.max(MIN_SKETCH_POLYGON_SIDES, Math.min(MAX_SKETCH_POLYGON_SIDES, Math.round(polygonSidesPrompt)));
    setSketchPolygonSides(next);
    setPolygonSidesPrompt(null);
    setSketchTool("polygon");
    setNotice(`Polygon: click the center, then drag (${next} sides)`);
  }, [polygonSidesPrompt]);

  const cancelPolygonSidesPrompt = useCallback(() => {
    setPolygonSidesPrompt(null);
    if (sketchTool === "polygon") {
      setNotice(`Polygon: click the center, then drag (${sketchPolygonSides} sides)`);
    }
  }, [sketchPolygonSides, sketchTool]);

  const measureSketchPoint = useCallback(
    (point: SketchPoint) => {
      if (!sketchMeasureStart) {
        setSketchMeasureStart({ ...point });
        setSketchMeasurement(null);
        setNotice("Choose the second measurement point");
        return;
      }
      const measurement = { start: { ...sketchMeasureStart }, end: { ...point } };
      setSketchMeasurement(measurement);
      setSketchMeasureStart(null);
      setNotice(`Measured ${Number(Math.hypot(measurement.end.x - measurement.start.x, measurement.end.z - measurement.start.z).toFixed(2))} mm`);
    },
    [sketchMeasureStart],
  );

  const clearSketchMeasurement = useCallback(() => {
    setSketchMeasureStart(null);
    setSketchMeasurement(null);
    setNotice("Sketch measurement removed");
  }, []);

  const selectWholeClosedShape = useCallback((profile: SketchProfile, entities: readonly SketchEntity[], segmentId: string | undefined) => {
    const whole = segmentId ? closedShapeSelection(profile, entities, { segmentId }) : null;
    if (!whole) return false;
    setSketchDoc((doc) => ({ ...doc, selectedProfileIds: [whole.profileId] }));
    setSketchSelection({ kind: "multiple", pointIds: whole.pointIds, segmentIds: whole.segmentIds, imageIds: [] });
    return true;
  }, []);

  const connectSketchPoint = useCallback(
    (pointId: string, profile = sketchProfile, handles?: { handleIn: { x: number; z: number }; handleOut: { x: number; z: number } }) => {
      if (!["line", "bezier"].includes(sketchTool)) return profile;
      const curveKind = sketchTool as NonNullable<SketchSegment["kind"]>;
      if (sketchActivePointId === pointId) return profile;
      const duplicate = Boolean(sketchActivePointId) && profile.segments.some(
        (segment) =>
          (segment.startId === sketchActivePointId && segment.endId === pointId) ||
          (segment.startId === pointId && segment.endId === sketchActivePointId),
      );
      if (duplicate) return profile;
      const arriving = Boolean(sketchActivePointId);
      const shaped = handles && sketchTool === "bezier"
        ? {
            ...profile,
            points: profile.points.map((point) => {
              if (point.id !== pointId) return point;
              if (!arriving || !point.handleOut) {
                return { ...point, handleIn: handles.handleIn, handleOut: handles.handleOut, mode: point.mode === "corner" ? "smooth" as const : point.mode };
              }
              // The drag bends the segment that arrives here. A handle that already
              // leaves this point stays, so the earlier curve does not jump.
              return {
                ...point,
                handleIn: handles.handleIn,
                mode: point.mode === "smooth" || point.mode === "corner" ? "split" as const : point.mode,
              };
            }),
          }
        : profile;
      if (!sketchActivePointId) {
        setSketchActivePointId(pointId);
        setSketchSelection({ kind: "point", id: pointId });
        if (shaped !== profile) commitSketchProfile(shaped, "Curve handle set");
        return shaped;
      }
      const next = {
        ...shaped,
        segments: [...shaped.segments, { id: createLocalId("sketch-segment"), startId: sketchActivePointId, endId: pointId, kind: curveKind, ...(sketchDoc.settings.constructionMode ? { construction: true as const } : {}) }],
      };
      const smoothed = curveKind === "bezier"
        ? settleBezierSegment(next, sketchActivePointId, pointId)
        : next;
      const closed = orderedSketchPaths(smoothed).some((path) => path.closed && path.steps.some((step) => step.segment.startId === sketchActivePointId || step.segment.endId === sketchActivePointId));
      const newSegmentId = smoothed.segments.find((segment) => !shaped.segments.some((existing) => existing.id === segment.id))?.id;
      commitSketchProfile(smoothed, closed ? "Profile closed—edit the path or finish the sketch" : "Sketch segment added");
      setSketchActivePointId(closed ? null : pointId);
      if (closed) {
        if (!selectWholeClosedShape(smoothed, sketchDoc.entities, newSegmentId)) {
          setSketchSelection({ kind: "point", id: pointId });
        }
        setSketchTool("select");
      } else {
        setSketchSelection({ kind: "point", id: pointId });
      }
      return smoothed;
    },
    [commitSketchProfile, selectWholeClosedShape, sketchActivePointId, sketchDoc.entities, sketchDoc.settings.constructionMode, sketchProfile, sketchTool],
  );

  const sketchGuideLines = useMemo(() => constructionGuideLines(sketchDoc, sketchProfile), [sketchDoc, sketchProfile]);

  const appendSketchGeometry = useCallback(
    (geometry: Pick<SketchProfile, "points" | "segments"> | null, emptyMessage: string, successMessage: string, selectAfter = true) => {
      if (!geometry) {
        setNotice(emptyMessage);
        return;
      }
      const next: SketchProfile = {
        ...sketchProfile,
        points: [...sketchProfile.points, ...geometry.points],
        segments: [
          ...sketchProfile.segments,
          ...geometry.segments.map((segment) => sketchDoc.settings.constructionMode ? { ...segment, construction: true } : segment),
        ],
      };
      commitSketchProfile(next, successMessage);
      setSketchActivePointId(null);
      if (selectAfter) {
        if (!selectWholeClosedShape(next, sketchDoc.entities, geometry.segments[0]?.id)) setSketchSelection(null);
        setSketchTool("select");
      } else {
        setSketchSelection(null);
      }
      setNotice(successMessage);
    },
    [commitSketchProfile, selectWholeClosedShape, sketchDoc.entities, sketchDoc.settings.constructionMode, sketchProfile],
  );

  const addSketchCircle = useCallback(
    (center: { x: number; z: number }, radius: number) => {
      if (!(radius > 0.05)) {
        setNotice("Circle radius is too small");
        return;
      }
      const doc = cloneSketchDoc(sketchDoc);
      const centerId = createLocalId("sketch-point");
      const circleId = createLocalId("sketch-circle");
      doc.entities.push(
        { kind: "point", id: centerId, x: center.x, z: center.z, construction: sketchDoc.settings.constructionMode || undefined },
        { kind: "circle", id: circleId, centerId, radius, construction: sketchDoc.settings.constructionMode || undefined },
      );
      const expanded = sketchDocToProfile(doc);
      commitSketchProfile(
        {
          ...sketchProfile,
          points: expanded.points,
          segments: expanded.segments,
        },
        "Circle closed—edit the path or finish the sketch",
        doc,
      );
      setSketchActivePointId(null);
      const chordId = expanded.segments.find((segment) => segment.id.startsWith(`${circleId}-s`))?.id;
      if (!selectWholeClosedShape(
        { ...sketchProfile, points: expanded.points, segments: expanded.segments },
        doc.entities,
        chordId,
      )) setSketchSelection(null);
      setSketchTool("select");
    },
    [commitSketchProfile, selectWholeClosedShape, sketchDoc, sketchProfile],
  );

  const addSketchEllipse = useCallback(
    (origin: { x: number; z: number }, corner: { x: number; z: number }) => {
      appendSketchGeometry(ellipseSketchGeometry(origin, corner), "Ellipse is too small", "Ellipse closed—edit the path or finish the sketch");
    },
    [appendSketchGeometry],
  );

  const addSketchSquare = useCallback(
    (origin: { x: number; z: number }, corner: { x: number; z: number }) => {
      appendSketchGeometry(squareSketchGeometry(origin, corner), "Square is too small", "Square closed—edit the path or finish the sketch");
    },
    [appendSketchGeometry],
  );

  const addSketchRectangle = useCallback(
    (origin: { x: number; z: number }, corner: { x: number; z: number }) => {
      appendSketchGeometry(rectangleSketchGeometry(origin, corner), "Rectangle is too small", "Rectangle closed—edit the path or finish the sketch");
    },
    [appendSketchGeometry],
  );

  const addSketchRoundRect = useCallback(
    (origin: { x: number; z: number }, corner: { x: number; z: number }) => {
      appendSketchGeometry(roundedRectangleSketchGeometry(origin, corner), "Rounded rectangle is too small", "Rounded rectangle closed—edit the path or finish the sketch");
    },
    [appendSketchGeometry],
  );

  const addSketchSlot = useCallback(
    (origin: { x: number; z: number }, corner: { x: number; z: number }) => {
      appendSketchGeometry(slotSketchGeometry(origin, corner), "Slot is too small", "Slot closed—edit the path or finish the sketch");
    },
    [appendSketchGeometry],
  );

  const addSketchTriangle = useCallback(
    (center: { x: number; z: number }, vertex: { x: number; z: number }) => {
      appendSketchGeometry(regularPolygonSketchGeometry(center, vertex, 3), "Triangle is too small", "Triangle closed—edit the path or finish the sketch");
    },
    [appendSketchGeometry],
  );

  const addSketchPolygon = useCallback(
    (center: { x: number; z: number }, vertex: { x: number; z: number }) => {
      appendSketchGeometry(
        regularPolygonSketchGeometry(center, vertex, sketchPolygonSides),
        "Polygon is too small",
        `${sketchPolygonSides}-sided polygon closed—edit the path or finish the sketch`,
      );
    },
    [appendSketchGeometry, sketchPolygonSides],
  );

  const addSketchStar = useCallback(
    (center: { x: number; z: number }, tip: { x: number; z: number }) => {
      appendSketchGeometry(starSketchGeometry(center, tip), "Star is too small", "Star closed—edit the path or finish the sketch");
    },
    [appendSketchGeometry],
  );

  const addSketchArc = useCallback(
    (start: { x: number; z: number }, end: { x: number; z: number }, through: { x: number; z: number }) => {
      appendSketchGeometry(arcSketchGeometry(start, end, through), "Could not fit an arc through those points", "Arc added", false);
    },
    [appendSketchGeometry],
  );

  const addSketchOffsetLine = useCallback(
    (segmentId: string, toward: { x: number; z: number }) => {
      const segment = sketchProfile.segments.find((entry) => entry.id === segmentId);
      const start = segment ? sketchProfile.points.find((point) => point.id === segment.startId) : null;
      const end = segment ? sketchProfile.points.find((point) => point.id === segment.endId) : null;
      if (!segment || !start || !end) return;
      const offset = sketchOffsetAt(sketchProfile, segmentId, toward);
      if (offset === "curve") {
        setNotice("Select a closed outline first.");
        return;
      }
      if (offset?.closed) setOffsetRing(null);
      appendSketchGeometry(
        withOwnRegion(offset?.geometry ?? null),
        "That offset does not fit. Try a smaller distance",
        offset?.closed ? "Offset outline added" : "Offset line added",
        false,
      );
    },
    [appendSketchGeometry, sketchProfile],
  );

  const beginOffsetProfile = useCallback((profileId: string) => {
    const match = closedProfilesFromLegacy(sketchProfile).find((entry) => entry.id === profileId);
    const ring = match ? offsetTargetForPointIds(sketchProfile, match.pointIds) : null;
    if (!ring) {
      setNotice("Select a closed outline first.");
      return;
    }
    setSketchDoc((doc) => ({ ...doc, selectedProfileIds: [profileId] }));
    setOffsetRing((current) => sameOffsetTarget(current, ring) ? current : ring);
    if (!sameOffsetTarget(offsetRing, ring)) {
      setOffsetText("");
      setOffsetOutward(true);
    }
    setSketchTool("offset");
  }, [offsetRing, sketchProfile]);

  const beginOffsetSegment = useCallback((segmentId: string) => {
    const ring = offsetTargetForSegments(sketchProfile, [segmentId]);
    if (!ring) return;
    setOffsetRing((current) => sameOffsetTarget(current, ring) ? current : ring);
    if (!sameOffsetTarget(offsetRing, ring)) {
      setOffsetText("");
      setOffsetOutward(true);
    }
    setSketchTool("offset");
  }, [offsetRing, sketchProfile]);

  const commitOffsetDistance = useCallback(() => {
    if (!offsetRing) return;
    const magnitude = parseDimensionEntry(offsetText, 0);
    if (magnitude === null || Math.abs(magnitude) < 0.05) {
      setNotice("Offset distance is too small");
      return;
    }
    const signed = offsetOutward ? Math.abs(magnitude) : -Math.abs(magnitude);
    const offset = offsetTargetHit(sketchProfile, offsetRing, signed);
    setOffsetRing(null);
    setSketchTool("select");
    appendSketchGeometry(withOwnRegion(offset?.geometry ?? null), signed < 0 ? "There is no room for an offset that far. Try a smaller distance" : "That offset does not fit this outline. Try a smaller distance", "Offset outline added", false);
  }, [appendSketchGeometry, offsetOutward, offsetRing, offsetText, sketchProfile]);

  const offsetGhost = useMemo(() => {
    if (!offsetRing || sketchTool !== "offset") return null;
    const magnitude = parseDimensionEntry(offsetText, 0);
    if (magnitude === null || Math.abs(magnitude) < 0.05) return null;
    const signed = offsetOutward ? Math.abs(magnitude) : -Math.abs(magnitude);
    return offsetTargetHit(sketchProfile, offsetRing, signed)?.preview ?? null;
  }, [offsetOutward, offsetRing, offsetText, sketchProfile, sketchTool]);

  useEffect(() => {
    if (!offsetRing || sketchTool !== "offset") return;
    offsetInputRef.current?.focus();
  }, [offsetRing, sketchTool]);

  useEffect(() => {
    if (!offsetRing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOffsetRing(null);
      setSketchTool("select");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [offsetRing]);

  const addSketchPlanePoint = useCallback(
    (position: { x: number; z: number }, handles?: { handleIn: { x: number; z: number }; handleOut: { x: number; z: number } }) => {
      if (sketchTool === "measure") {
        measureSketchPoint({ id: "measure", ...position });
        return;
      }
      if (sketchTool === "smooth") {
        setNotice("Click a point to curve it");
        return;
      }
      if (!["line", "bezier"].includes(sketchTool)) return;
      const curveKind = sketchTool as NonNullable<SketchSegment["kind"]>;
      const existing = sketchProfile.points.find((point) => Math.hypot(point.x - position.x, point.z - position.z) < 0.0001);
      if (existing) {
        connectSketchPoint(existing.id);
        return;
      }
      const point: SketchPoint = {
        id: createLocalId("sketch-point"),
        ...position,
        ...(handles ?? {}),
        mode: sketchTool === "line" ? "corner" : handles ? "smooth" : "corner",
      };
      const segmentId = sketchActivePointId ? createLocalId("sketch-segment") : null;
      const next: SketchProfile = { ...sketchProfile, points: [...sketchProfile.points, point] };
      if (sketchActivePointId && segmentId) {
        next.segments = [...next.segments, { id: segmentId, startId: sketchActivePointId, endId: point.id, kind: curveKind, ...(sketchDoc.settings.constructionMode ? { construction: true as const } : {}) }];
      }
      const prepared = sketchTool === "bezier" && sketchActivePointId && segmentId
        ? settleBezierSegment(next, sketchActivePointId, point.id)
        : next;
      // Persist snap inferences as real constraints (H/V/coincident/midpoint).
      let docOverride: SketchDoc | null = null;
      const snap = lastSketchSnap;
      if (workspaceSettingsRef.current.peakcadPro && snap?.inferredConstraints?.length) {
        // Fold the new point into the live doc, as commitSketchProfile does.
        // Rebuilding from the profile here turned every circle and arc into a
        // polyline and left constraints pointing at entities that no longer existed.
        const migrated = mergeProfileIntoDoc(sketchDoc, prepared);
        const inferred: Array<{ kind: "coincident" | "horizontal" | "vertical" | "midpoint"; entityIds: string[]; pointIds?: string[] }> = [];
        for (const inf of snap.inferredConstraints) {
          if (inf.kind === "coincident" && inf.pointIds?.[0]) {
            inferred.push({ kind: "coincident", entityIds: [], pointIds: [inf.pointIds[0], point.id] });
          } else if ((inf.kind === "horizontal" || inf.kind === "vertical") && segmentId) {
            inferred.push({ kind: inf.kind, entityIds: [segmentId] });
          } else if (inf.kind === "midpoint" && inf.entityIds?.[0]) {
            inferred.push({ kind: "midpoint", entityIds: [inf.entityIds[0]], pointIds: [point.id] });
          }
        }
        if (inferred.length) docOverride = addConstraints(migrated, inferred);
      }
      commitSketchProfile(
        prepared,
        sketchActivePointId ? "Sketch point and segment added" : "Sketch point added",
        docOverride,
      );
      setSketchActivePointId(point.id);
      setSketchSelection({ kind: "point", id: point.id });
    },
    [commitSketchProfile, connectSketchPoint, lastSketchSnap, measureSketchPoint, sketchActivePointId, sketchDoc, sketchProfile, sketchTool],
  );

  const applySketchMirrorAxis = useCallback((axisId: string) => {
    const axis = sketchDoc.entities.find((entity) => entity.id === axisId);
    if (!axis || axis.kind !== "line") {
      setNotice("Select a straight line to mirror the sketch");
      return;
    }
    const entityIds = sketchDoc.entities
      .filter((entity) => entity.id !== axisId && entity.kind !== "point")
      .map((entity) => entity.id);
    if (!entityIds.length) {
      setNotice("Could not mirror — the sketch is only that line");
      return;
    }
    const nextDoc = mirrorEntities(sketchDoc, entityIds, axisId);
    if (nextDoc === sketchDoc) {
      setNotice("Could not mirror the sketch across that line");
      return;
    }
    const solved = solveSketchDoc(nextDoc);
    solved.doc.selectedProfileIds = [];
    setSketchDoc(solved.doc);
    commitSketchProfile(sketchDocToProfile(solved.doc), "Mirrored the sketch", solved.doc);
    setSketchSelection(null);
  }, [commitSketchProfile, sketchDoc]);

  const pressSketchPoint = useCallback(
    (id: string, handles?: { handleIn: { x: number; z: number }; handleOut: { x: number; z: number } }) => {
      const point = sketchProfile.points.find((entry) => entry.id === id);
      if (!point) return;
      if (sketchTool === "mirror") {
        setNotice("Select a straight line to mirror the sketch");
        return;
      }
      if (revolvePrompt) {
        setNotice("Select a straight line to revolve around");
        return;
      }
      if (sketchTool === "measure") {
        measureSketchPoint(point);
        setSketchSelection({ kind: "point", id });
        return;
      }
      if (sketchTool === "smooth") {
        commitSketchProfile(withSketchPointMode(sketchProfile, id, "smooth"), "Point curved");
        setSketchActivePointId(null);
        setSketchSelection({ kind: "point", id });
        return;
      }
      if (SKETCH_POINT_CHAIN_TOOLS.has(sketchTool)) {
        connectSketchPoint(id, sketchProfile, handles);
        return;
      }
      setSketchActivePointId(null);
      setSketchDoc((doc) => (doc.selectedProfileIds.length ? { ...doc, selectedProfileIds: [] } : doc));
      setSketchSelection((current) => accumulateSketchPick(current, sketchTool, { pointId: id }));
    },
    [commitSketchProfile, connectSketchPoint, measureSketchPoint, revolvePrompt, sketchProfile, sketchTool],
  );

  const editSketchCircleRadius = useCallback((circleId: string, radius: number) => {
    if (!(radius > 0.05)) return;
    const doc = cloneSketchDoc(sketchDoc);
    const circle = doc.entities.find((entity) => entity.id === circleId && entity.kind === "circle");
    if (!circle || circle.kind !== "circle") return;
    circle.radius = radius;
    const solved = solveSketchDoc(doc);
    commitSketchProfile(sketchDocToProfile(solved.doc), `Circle radius ${radius.toFixed(2)} mm`, solved.doc);
  }, [commitSketchProfile, sketchDoc]);

  const deleteSketchPoint = useCallback(
    (id: string) => {
      const circles = sketchDoc.entities.filter((entity) => entity.kind === "circle" && entity.centerId === id);
      const tiedToOtherGeometry = sketchProfile.segments.some((segment) => {
        if (segment.startId !== id && segment.endId !== id) return false;
        return !circles.some((circle) => segment.id.startsWith(`${circle.id}-s`));
      });
      if (circles.length && !tiedToOtherGeometry) {
        commitSketchProfile(omitCurveStandIns(sketchProfile, circles.map((circle) => circle.id), [id]), "Circle removed");
        if (sketchActivePointId === id) setSketchActivePointId(null);
        setSketchSelection(null);
        return;
      }
      const connected = sketchProfile.segments.filter((segment) => segment.startId === id || segment.endId === id);
      const neighboringIds = connected.map((segment) => segment.startId === id ? segment.endId : segment.startId);
      const remainingSegments = sketchProfile.segments.filter((segment) => segment.startId !== id && segment.endId !== id);
      if (neighboringIds.length === 2 && neighboringIds[0] !== neighboringIds[1]) {
        const duplicate = remainingSegments.some((segment) =>
          (segment.startId === neighboringIds[0] && segment.endId === neighboringIds[1]) ||
          (segment.startId === neighboringIds[1] && segment.endId === neighboringIds[0]),
        );
        if (!duplicate) {
          remainingSegments.push({
            id: createLocalId("sketch-segment"),
            startId: neighboringIds[0],
            endId: neighboringIds[1],
            kind: connected.every((segment) => segment.kind === "line") ? "line" : connected.some((segment) => segment.kind === "smooth") ? "smooth" : "bezier",
          });
        }
      }
      const next = {
        ...sketchProfile,
        points: sketchProfile.points.filter((point) => point.id !== id),
        segments: remainingSegments,
      };
      commitSketchProfile(next.segments.some((segment) => segment.kind === "smooth") ? withSmoothSketchHandles(next) : next, "Sketch point removed");
      if (sketchActivePointId === id) setSketchActivePointId(null);
      setSketchSelection(null);
    },
    [commitSketchProfile, sketchActivePointId, sketchDoc, sketchProfile],
  );

  const deleteSketchSegment = useCallback(
    (id: string) => {
      const circle = sketchDoc.entities.find((entity) => entity.id === id && entity.kind === "circle");
      if (circle && circle.kind === "circle") {
        const centerShared = sketchDoc.entities.some((entity) => entity.kind === "circle" && entity.id !== circle.id && entity.centerId === circle.centerId)
          || sketchProfile.segments.some((segment) => !segment.id.startsWith(`${circle.id}-`) && (segment.startId === circle.centerId || segment.endId === circle.centerId));
        commitSketchProfile(omitCurveStandIns(sketchProfile, [circle.id], centerShared ? [] : [circle.centerId]), "Circle removed");
        setSketchActivePointId(null);
        setSketchSelection(null);
        return;
      }
      commitSketchProfile({ ...sketchProfile, segments: sketchProfile.segments.filter((segment) => segment.id !== id) }, "Sketch line removed");
      setSketchActivePointId(null);
      setSketchSelection(null);
    },
    [commitSketchProfile, sketchDoc, sketchProfile],
  );

  const eraseSketchEntities = useCallback(
    (pointIds: string[], segmentIds: string[]) => {
      if (!pointIds.length && !segmentIds.length) return;
      const circleIds = segmentIds.filter((id) => sketchDoc.entities.some((entity) => entity.id === id && entity.kind === "circle"));
      const circleIdSet = new Set(circleIds);
      const centers = circleIds.flatMap((id) => {
        const circle = sketchDoc.entities.find((entity) => entity.id === id && entity.kind === "circle");
        if (!circle || circle.kind !== "circle") return [];
        const shared = sketchDoc.entities.some((entity) => entity.kind === "circle" && entity.id !== id && entity.centerId === circle.centerId && !circleIdSet.has(entity.id));
        return shared ? [] : [circle.centerId];
      });
      const base = omitCurveStandIns(sketchProfile, circleIds, centers);
      const removedPoints = new Set(pointIds);
      const removedSegments = new Set(segmentIds.filter((id) => !circleIdSet.has(id)));
      const nextSegments = base.segments.filter(
        (segment) =>
          !removedSegments.has(segment.id)
          && !removedPoints.has(segment.startId)
          && !removedPoints.has(segment.endId),
      );
      const connectedPointIds = new Set<string>();
      for (const segment of nextSegments) {
        connectedPointIds.add(segment.startId);
        connectedPointIds.add(segment.endId);
      }
      const nextPoints = base.points.filter((point) => {
        if (removedPoints.has(point.id)) return false;
        // Drop points that no longer belong to any remaining segment.
        if (!connectedPointIds.has(point.id) && base.segments.some((segment) => segment.startId === point.id || segment.endId === point.id)) {
          return false;
        }
        return true;
      });
      const next: SketchProfile = {
        ...base,
        points: nextPoints,
        segments: nextSegments,
      };
      const count = removedPoints.size + removedSegments.size + circleIds.length;
      commitSketchProfile(
        next.segments.some((segment) => segment.kind === "smooth") ? withSmoothSketchHandles(next) : next,
        count === 1 ? "Erased sketch geometry" : `Erased ${count} sketch items`,
      );
      if (sketchActivePointId && removedPoints.has(sketchActivePointId)) setSketchActivePointId(null);
      setSketchSelection(null);
    },
    [commitSketchProfile, sketchActivePointId, sketchDoc, sketchProfile],
  );

  const updateSketchImage = useCallback((id: string, patch: Partial<SketchImage>, message = "Sketch image updated") => {
    const image = (sketchProfile.images ?? []).find((entry) => entry.id === id);
    if (!image) return;
    commitSketchProfile({
      ...sketchProfile,
      images: (sketchProfile.images ?? []).map((entry) => entry.id === id ? { ...entry, ...patch } : entry),
    }, message);
    setSketchSelection({ kind: "image", id });
    setSketchActivePointId(null);
  }, [commitSketchProfile, sketchProfile]);

  const deleteSketchImage = useCallback((id: string) => {
    if (!(sketchProfile.images ?? []).some((image) => image.id === id)) return;
    commitSketchProfile({
      ...sketchProfile,
      images: (sketchProfile.images ?? []).filter((image) => image.id !== id),
    }, "Sketch image removed");
    setSketchSelection(null);
  }, [commitSketchProfile, sketchProfile]);

  const addSketchImageFile = useCallback(async (file: File) => {
    if (!sketchActive || sketchTool !== "select") {
      setNotice("Choose Select before adding a sketch image");
      return;
    }
    if (!file.type.startsWith("image/")) {
      setNotice("Choose a PNG, JPG, WebP, GIF, or other image file");
      return;
    }
    try {
      const prepared = await prepareImportedImage(file);
      const dimensions = imagePlateDimensions(prepared.pixelWidth, prepared.pixelHeight);
      const image: SketchImage = {
        id: createLocalId("sketch-image"),
        name: file.name.replace(/\.[^.]+$/, "") || "Sketch image",
        ...prepared,
        x: 0,
        z: 0,
        width: dimensions.width,
        depth: dimensions.depth,
        opacity: 0.55,
        lockAspect: true,
      };
      commitSketchProfile({ ...sketchProfile, images: [...(sketchProfile.images ?? []), image] }, `Added ${file.name} to the sketch`);
      setSketchSelection({ kind: "image", id: image.id });
      setSketchActivePointId(null);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The sketch image could not be added");
    }
  }, [commitSketchProfile, sketchActive, sketchProfile, sketchTool]);

  const deleteSelectedSketchEntity = useCallback(() => {
    if (!sketchSelection) {
      setNotice("Select a sketch point or segment to remove it");
      return;
    }
    if (sketchSelection.kind === "point") deleteSketchPoint(sketchSelection.id);
    else if (sketchSelection.kind === "segment") deleteSketchSegment(sketchSelection.id);
    else if (sketchSelection.kind === "image") deleteSketchImage(sketchSelection.id);
    else {
      const pointIds = new Set(sketchSelection.pointIds);
      const segmentIds = new Set(sketchSelection.segmentIds);
      const imageIds = new Set(sketchSelection.imageIds ?? []);
      const circleIds = sketchSelection.segmentIds.filter((id) => sketchDoc.entities.some((entity) => entity.id === id && entity.kind === "circle"));
      const base = omitCurveStandIns(sketchProfile, circleIds);
      commitSketchProfile({
        ...base,
        points: base.points.filter((point) => !pointIds.has(point.id)),
        segments: base.segments.filter((segment) => !segmentIds.has(segment.id) && !pointIds.has(segment.startId) && !pointIds.has(segment.endId)),
        images: (base.images ?? []).filter((image) => !imageIds.has(image.id)),
      }, "Selected sketch geometry removed");
      setSketchActivePointId(null);
      setSketchSelection(null);
    }
  }, [commitSketchProfile, deleteSketchImage, deleteSketchPoint, deleteSketchSegment, sketchDoc, sketchProfile, sketchSelection]);

  const copySelectedSketch = useCallback(() => {
    const clipped = sketchClipboardFromSelection(sketchProfile, sketchSelection);
    if (!clipped) {
      setNotice("Select sketch points, lines, or images to copy");
      return;
    }
    setSketchClipboard(clipped);
    const count = clipped.points.length + clipped.segments.length + clipped.images.length;
    setNotice(`Copied ${count} sketch item${count === 1 ? "" : "s"}`);
  }, [sketchProfile, sketchSelection]);

  const cutSelectedSketch = useCallback(() => {
    const clipped = sketchClipboardFromSelection(sketchProfile, sketchSelection);
    if (!clipped) {
      setNotice("Select sketch points, lines, or images to cut");
      return;
    }
    setSketchClipboard(clipped);
    deleteSelectedSketchEntity();
    const count = clipped.points.length + clipped.segments.length + clipped.images.length;
    setNotice(`Cut ${count} sketch item${count === 1 ? "" : "s"}`);
  }, [deleteSelectedSketchEntity, sketchProfile, sketchSelection]);

  const pasteSelectedSketch = useCallback(() => {
    if (!sketchClipboard) {
      setNotice("Sketch clipboard is empty");
      return;
    }
    const { profile, selection } = pasteSketchClipboardIntoProfile(sketchProfile, sketchClipboard);
    commitSketchProfile(profile, "Sketch pasted");
    setSketchSelection(selection);
    setSketchActivePointId(selection?.kind === "point" ? selection.id : null);
    setSketchTool("select");
  }, [commitSketchProfile, sketchClipboard, sketchProfile]);

  const moveSketchPoint = useCallback((id: string, position: { x: number; z: number }, alsoPointIds?: string[]) => {
    const current = sketchProfile.points.find((point) => point.id === id);
    if (!current) return;
    const deltaX = position.x - current.x;
    const deltaZ = position.z - current.z;
    const moving = new Set(alsoPointIds && alsoPointIds.length > 1 ? alsoPointIds : [id]);
    const next = {
      ...sketchProfile,
      points: sketchProfile.points.map((point) => {
        if (!moving.has(point.id)) return point;
        const x = point.id === id ? position.x : point.x + deltaX;
        const z = point.id === id ? position.z : point.z + deltaZ;
        return {
          ...point,
          x,
          z,
          handleIn: point.handleIn ? { x: point.handleIn.x + deltaX, z: point.handleIn.z + deltaZ } : undefined,
          handleOut: point.handleOut ? { x: point.handleOut.x + deltaX, z: point.handleOut.z + deltaZ } : undefined,
        };
      }),
    };
    commitSketchProfile(next, moving.size > 1 ? "Outline moved" : "Sketch point moved", null, [...moving]);
  }, [commitSketchProfile, sketchProfile]);

  const moveSketchHandle = useCallback((id: string, handle: "in" | "out", position: { x: number; z: number }) => {
    const next = cloneSketchProfile(sketchProfile);
    const point = next.points.find((entry) => entry.id === id);
    if (!point) return;
    if (handle === "in") point.handleIn = { ...position };
    else point.handleOut = { ...position };
    if (point.mode === "smooth") {
      const opposite = { x: point.x * 2 - position.x, z: point.z * 2 - position.z };
      if (handle === "in") point.handleOut = opposite;
      else point.handleIn = opposite;
    }
    commitSketchProfile(next, "Curve handle adjusted");
  }, [commitSketchProfile, sketchProfile]);

  const setSketchPointMode = useCallback((id: string, mode: "corner" | "smooth" | "split") => {
    if (!sketchProfile.points.some((entry) => entry.id === id)) return;
    commitSketchProfile(
      withSketchPointMode(sketchProfile, id, mode),
      mode === "corner" ? "Made corner" : mode === "smooth" ? "Point curved" : "Curve handles freed",
    );
  }, [commitSketchProfile, sketchProfile]);

  const insertSketchPoint = useCallback((segmentId: string, position: { x: number; z: number }) => {
    const inserted = splitSketchSegmentAt(sketchProfile, segmentId, position);
    if (!inserted) {
      setNotice("Click between the points");
      return;
    }
    commitSketchProfile(inserted.profile, "Point added to path");
    setSketchSelection({ kind: "point", id: inserted.pointId });
    setSketchTool("select");
  }, [commitSketchProfile, sketchProfile]);

  const exitSketchMode = useCallback(() => {
    setSketchActive(false);
    setEditingSketchShapeId(null);
    setRevolvePrompt(null);
    setSweepPrompt(null);
    setSweepPreview(null);
    setSweepBuildError(null);
    setPolygonSidesPrompt(null);
    setExtrudeHeightPrompt(null);
    setToolbarMode("geometry");
  }, []);

  /**
   * Finishing a sketch: the new part takes over at once, the sketch tools fade away together, and
   * only then does the geometry view take over, so the change reads as one movement.
   */
  const leaveSketchSoftly = useCallback(() => {
    if (prefersReducedMotion()) {
      exitSketchMode();
      setExtrudeAsHole(false);
      return;
    }
    setSketchLeaving(true);
    window.setTimeout(() => {
      exitSketchMode();
      setExtrudeAsHole(false);
      setSketchLeaving(false);
    }, SKETCH_LEAVE_MS);
  }, [exitSketchMode]);

  const noteSketchFinish = useCallback(() => {
    const before = historyIndexRef.current;
    const beforeLength = historyRef.current.length;
    const park = captureSketchPark();
    return () => {
      if (historyIndexRef.current !== before || historyRef.current.length !== beforeLength) {
        sketchParkRef.current.set(historyIndexRef.current, park);
      }
    };
  }, [captureSketchPark]);

  const commitFinishedSketch = useCallback((
    next: WorkplaneShape[],
    selection: string | null,
    message: string,
  ) => {
    const keep = noteSketchFinish();
    commitShapes(next, selection, message);
    keep();
    leaveSketchSoftly();
  }, [commitShapes, leaveSketchSoftly, noteSketchFinish]);

  const startSketchExtrude = useCallback(() => {
    if (sweepStepsRef.current) {
      setSweepStepsIssue("Finish the Sweep steps first, or Cancel them.");
      return;
    }
    setRevolvePrompt(null);
    setSweepPrompt(null);
    setSweepPreview(null);
    const closedCount = orderedSketchPaths(closeOpenPathGaps(sketchProfile)).filter((path) => path.closed).length;
    if (closedCount === 0) {
      setNotice("Close at least one profile before extruding");
      return;
    }
    const existing = editingSketchShapeId ? shapes.find((shape) => shape.id === editingSketchShapeId) ?? null : null;
    const plane = mergeSketchPlanes(sketchProfile.sketchPlane, sketchDoc.plane);
    const faceSketch = isFaceHostedSketch(plane, sketchProfile.faceReferenceLoops ?? sketchDoc.faceReferenceLoops);
    const barrel = isCylinderSketchPlane(plane);
    const host = plane.hostShapeId
      ? shapes.find((shape) => shape.id === plane.hostShapeId && !shape.hole && !shape.hidden)
      : null;
    // Face holes default to through-all so the cutter fully punches the 3D part.
    // Barrel holes punch through the diameter (radial), not along a single planar normal.
    const throughDepth = barrel
      ? barrelThroughDepthMm(plane.surface)
      : host
        ? shapeThicknessInwardFromFace(host, plane.origin, plane.normal)
        : null;
    // A laser design's parts are as thick as its sheet.
    const sheet = sheetThickness(workspaceSettingsRef.current);
    const defaultHeight = existing?.sketchFinish === "revolve"
      ? 10
      : existing?.height
        ?? throughDepth
        ?? sheet
        ?? 10;
    setExtrudeAsHole(faceSketch || Boolean(existing?.hole));
    // A guide writes the depth in the prompt. The field stays empty so that number is typed, not filled in.
    // Only while the tutorial is on an extrude step: a finished tutorial project extrudes like any other.
    if (guideExtrudeStepRef.current) {
      setExtrudeHeightPrompt(Number.NaN);
      setNotice("Type the height from the tutorial.");
      return;
    }
    setExtrudeHeightPrompt(Math.max(sheet !== null ? 0.1 : 0.5, Number(defaultHeight.toFixed(2))));
    setNotice(faceSketch
      ? (barrel && throughDepth
        ? `Barrel sketch on ${host?.name ?? "cylinder"} — ${throughDepth.toFixed(1)} mm goes through. A shorter number is a pocket that deep`
        : throughDepth
          ? `Face sketch on ${host?.name ?? "part"} — ${throughDepth.toFixed(1)} mm goes through. A shorter number is a pocket that deep`
          : "Face sketch — the number is how far the cut or the solid goes")
      : "Set extrude height, then create a solid or hole");
  }, [editingSketchShapeId, shapes, sketchDoc.faceReferenceLoops, sketchDoc.plane, sketchProfile]);

  const cancelExtrudeHeightPrompt = useCallback(() => {
    setExtrudeHeightPrompt(null);
    setExtrudeAsHole(false);
    setExtrudeLook((returnTo) => {
      if (returnTo !== null) setSketchFocusMode(returnTo);
      return null;
    });
    setNotice("Extrude cancelled");
  }, []);

  /** Step two of Extrude: look at the solid in View in 3D before it is made. */
  const previewSketchExtrude = useCallback(() => {
    if (typeof extrudeHeightPrompt === "number" && !Number.isFinite(extrudeHeightPrompt)) {
      setNotice(guideExtrudeStepRef.current ? "Type the height from the tutorial." : "Type an extrude height.");
      return;
    }
    setExtrudeLook(sketchFocusMode);
    setSketchFocusMode("3d");
    setNotice("Orbit to check it, then finish, or go back to change the sketch");
  }, [extrudeHeightPrompt, sketchFocusMode]);

  // Finishing, leaving the sketch, or anything else that closes the extrude ends the preview too.
  useEffect(() => {
    if (extrudeHeightPrompt === null && extrudeLook !== null) setExtrudeLook(null);
  }, [extrudeHeightPrompt, extrudeLook]);

  const backFromExtrudePreview = useCallback(() => {
    setExtrudeLook((returnTo) => {
      if (returnTo !== null) setSketchFocusMode(returnTo);
      return null;
    });
    setExtrudeHeightPrompt(null);
    setNotice("Back to the sketch");
  }, []);

  const finishSketchExtrudeInner = useCallback(async (heightMm: number | undefined, asHole: boolean) => {
    setRevolvePrompt(null);
    // From the preview, the solid stays on screen while the part builds; finishing closes the prompt.
    if (extrudeLookRef.current === null) setExtrudeHeightPrompt(null);
    const existing = editingSketchShapeId
      ? findShapeInTree(shapesRef.current, editingSketchShapeId)
      : null;
    const mergedPlane = mergeSketchPlanes(sketchProfile.sketchPlane, sketchDoc.plane);
    const faceLoops = sketchProfile.faceReferenceLoops ?? sketchDoc.faceReferenceLoops;
    const faceSketch = isFaceHostedSketch(mergedPlane, faceLoops);
    const barrel = isCylinderSketchPlane(mergedPlane);
    const hostForDepth = mergedPlane.hostShapeId
      ? shapesRef.current.find((shape) => shape.id === mergedPlane.hostShapeId && !shape.hole && !shape.hidden)
      : null;
    const throughDepth = barrel
      ? barrelThroughDepthMm(mergedPlane.surface)
      : hostForDepth
        ? shapeThicknessInwardFromFace(hostForDepth, mergedPlane.origin, mergedPlane.normal)
        : null;
    const fallbackHeight = existing?.sketchFinish === "revolve"
      ? 10
      : existing?.height
        ?? throughDepth
        ?? 10;
    // Face holes that match the solid size must go fully through — otherwise coplanar
    // side walls leave the cutter sitting on the surface.
    let height = Math.min(SKETCH_EXTRUDE_MAX_MM, Math.max(0.5, heightMm ?? fallbackHeight));
    // The number in the extrude field is the depth. Leaving the part thickness
    // (or typing at least that far) still punches through. A shorter number is
    // a blind pocket of that many millimetres.
    let punchThrough = false;
    if (asHole && faceSketch && throughDepth) {
      const typed = Math.min(SKETCH_EXTRUDE_MAX_MM, Math.max(0.5, heightMm ?? throughDepth));
      const throughCutter = barrel && mergedPlane.surface
        ? barrelHoleCutDepthMm(mergedPlane.surface)
        : faceHoleCutDepthMm(throughDepth);
      height = faceSketchHoleCutterMm(typed, throughDepth);
      punchThrough = height + 0.05 >= throughCutter;
    }
    const profileForExtrude = closeOpenPathGaps({
      ...sketchProfile,
      sketchPlane: mergedPlane,
      faceReferenceLoops: faceLoops,
    });
    const seedExisting = existing
      ? {
          ...existing,
          sketchDoc: cloneSketchDoc({ ...sketchDoc, plane: mergedPlane, faceReferenceLoops: faceLoops }),
          sketchId: sketchDoc.id,
          sketchProfileIds: sketchDoc.selectedProfileIds.length ? sketchDoc.selectedProfileIds : existing.sketchProfileIds,
        }
      : null;
    const base = shapeFromSketchProfile(profileForExtrude, height, seedExisting, {
      cutIntoFace: Boolean(asHole && faceSketch),
    });
    if (!base) {
      setNotice("Close at least one profile before extruding");
      return;
    }
    const linkedDoc = mergeProfileIntoDoc(
      cloneSketchDoc({ ...sketchDoc, plane: mergedPlane, faceReferenceLoops: faceLoops }),
      profileForExtrude,
    );
    base.sketchDoc = linkedDoc;
    base.sketchId = sketchDoc.id;
    base.sketchPlane = cloneSketchPlane(mergedPlane);
    if (sketchDoc.selectedProfileIds.length) base.sketchProfileIds = [...sketchDoc.selectedProfileIds];
    let extruded = asHole ? withHoleMode(base, true) : withHoleMode(base, false, existing?.color ?? base.color);

    // Resolve host for cut (hole) or join (solid on a face) — any solid, not only sketched ones.
    const preferredHostId = mergedPlane.hostShapeId ?? null;
    const selectedSolidId = selectedIdsRef.current.find((id) => {
      const shape = shapesRef.current.find((entry) => entry.id === id);
      return Boolean(shape && !shape.hole && !shape.locked && !shape.hidden && shape.id !== extruded.id && shape.id !== existing?.id);
    }) ?? null;
    const wantHost = Boolean(asHole || faceSketch);
    let host = wantHost
      ? findOverlappingHostForHole(extruded, shapesRef.current, preferredHostId ?? selectedSolidId)
      : null;

    // If host was found by selection/overlap after the first build, rebuild through-all
    // along the cut normal (exact profile size — no in-plane inflate).
    if (asHole && punchThrough && host && (!hostForDepth || host.id !== hostForDepth.id) && !barrel) {
      const hostThrough = faceHoleCutDepthMm(
        shapeThicknessInwardFromFace(host, mergedPlane.origin, mergedPlane.normal),
      );
      if (hostThrough > height + 0.05) {
        const rebuilt = shapeFromSketchProfile(profileForExtrude, hostThrough, seedExisting, {
          cutIntoFace: true,
        });
        if (rebuilt) {
          rebuilt.sketchDoc = linkedDoc;
          rebuilt.sketchId = sketchDoc.id;
          rebuilt.sketchPlane = cloneSketchPlane(mergedPlane);
          extruded = withHoleMode(rebuilt, true);
          height = hostThrough;
        }
      }
    }

    flushSync(() => {
      setNotice("Building sketch…");
    });
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 0);
    });
    extruded = await withExactSketchExtrusionSolid(extruded, height, {
      cutIntoFace: Boolean(asHole && (faceSketch || host)),
    });

    // Editing a sketch feature already under a CSG body: replace leaf + remesh (no re-nest).
    const existingOwner = existing ? findCsgBodyOwningLeaf(shapesRef.current, existing.id) : null;
    if (existing && existingOwner) {
      const sourceFingerprint = projectShapesFingerprint(shapesRef.current);
      const sourceProjectId = projectInfoRef.current.projectId;
      const remeshGen = remeshGenerationRef.current + 1;
      remeshGenerationRef.current = remeshGen;
      const { body, remeshed } = await updateCsgLeafAndRemesh(existingOwner, existing.id, extruded);
      if (remeshGen !== remeshGenerationRef.current) return;
      if (projectInfoRef.current.projectId === sourceProjectId && projectShapesFingerprint(shapesRef.current) === sourceFingerprint) {
        const keepSketch = noteSketchFinish();
        commitShapes(
          shapesRef.current.map((shape) => (shape.id === existingOwner.id ? body : shape)),
          body.id,
          asHole ? `Sketch hole updated in ${existingOwner.name}` : `Sketch feature updated in ${existingOwner.name}`,
        );
        keepSketch();
        if (remeshed && hasPartSteps(body)) {
          await reapplyEdgeTreatmentsRef.current(body);
        }
        if (!remeshed) {
          setNotice("Could not remesh CSG body after sketch edit — last good mesh kept. Ungroup then Group to retry.");
        }
        leaveSketchSoftly();
        return;
      }
    }

    // Face / selected-solid: cut (hole) or join (solid) immediately into the host body.
    if (host && (asHole || faceSketch)) {
      const operands = asHole
        ? [withHoleMode(host, false), extruded]
        : [withHoleMode(host, false), withHoleMode(extruded, false, extruded.color)];
      const sourceFingerprint = projectShapesFingerprint(shapesRef.current);
      const sourceProjectId = projectInfoRef.current.projectId;
      const result = await buildGroupedShapeFromSelection(operands);
      if (projectInfoRef.current.projectId === sourceProjectId && projectShapesFingerprint(shapesRef.current) === sourceFingerprint) {
        if (result.group) {
          const linkedGroup = asPreservedCsgBody(host, result.group);
          const remaining = shapesRef.current.filter((shape) => shape.id !== host.id && shape.id !== existing?.id);
          commitFinishedSketch(
            [...remaining, linkedGroup],
            linkedGroup.id,
            asHole ? `Sketch hole cut into ${host.name}` : `Sketch solid joined to ${host.name}`,
          );
          return;
        }
        if (result.consumed) {
          const remaining = shapesRef.current.filter((shape) => shape.id !== host.id && shape.id !== existing?.id);
          commitFinishedSketch(remaining, null, "Sketch cut used up the part");
          setNotice(macShortcutText("The cut covered the whole part, so nothing is left. Press Ctrl+Z to undo."));
          return;
        }
        setNotice(
          result.failureNotice
            || (asHole
              ? "Could not cut this sketch hole into the 3D part — try a deeper extrude or Group manually"
              : "Could not join this sketch solid to the 3D part — try Group manually"),
        );
      }
    }

    // An edited part keeps where it was moved and turned to, its lock, laser job and steps.
    if (existing) extruded = keepPartAfterSketchFinish(extruded, existing, { cutIntoFace: Boolean(asHole && faceSketch) });
    const nextShapes = existing
      ? shapesRef.current.map((shape) => (shape.id === existing.id ? extruded : shape))
      : [...shapesRef.current, extruded];
    const finished = extruded;
    commitFinishedSketch(
      nextShapes,
      extruded.id,
      asHole
        ? (host
          ? `Sketch hole ready — cut into ${host.name} failed; select the solid and Group to retry`
          : (existing ? "Sketch updated as hole — select a 3D solid and Group to cut" : `Sketch hole ready at ${height.toFixed(1)} mm — select a 3D solid and Group to cut`))
        : (faceSketch && host
          ? `Sketch solid ready — join to ${host.name} failed; select the solid and Group to retry`
          : (existing ? "Sketch updated in 3D" : `Sketch extruded at ${height.toFixed(1)} mm`)),
    );
    if (existing && hasPartSteps(finished)) await reapplyEdgeTreatmentsRef.current(finished);
  }, [commitFinishedSketch, commitShapes, editingSketchShapeId, leaveSketchSoftly, noteSketchFinish, sketchDoc, sketchProfile]);

  const finishSketchExtrude = useCallback(async (heightMm?: number, asHole = extrudeAsHole) => {
    // A second click on Create solid (or Enter twice) while the kernel is still
    // building the first would commit two bodies on top of each other, and a
    // kernel exception used to leave "Building sketch…" on screen forever.
    if (sketchExtrudeBusyRef.current) return;
    if (typeof heightMm === "number" && !Number.isFinite(heightMm)) {
      setNotice(guideExtrudeStepRef.current ? "Type the height from the tutorial." : "Type an extrude height.");
      return;
    }
    sketchExtrudeBusyRef.current = true;
    setExtrudeBuilding(true);
    try {
      await finishSketchExtrudeInner(heightMm, asHole);
    } catch (error) {
      setNotice(error instanceof Error && error.message ? error.message : "Could not build the sketch solid");
    } finally {
      sketchExtrudeBusyRef.current = false;
      setExtrudeBuilding(false);
    }
  }, [extrudeAsHole, finishSketchExtrudeInner, setNotice]);

  /** The Extrude button (and E) opens the extrude; pressed again while it is open, it finishes it. */
  const pressSketchExtrude = useCallback(() => {
    if (extrudeHeightPrompt !== null) {
      void finishSketchExtrude(extrudeHeightPrompt, extrudeAsHole);
      return;
    }
    startSketchExtrude();
  }, [extrudeAsHole, extrudeHeightPrompt, finishSketchExtrude, startSketchExtrude]);

  const completeSketchRevolve = useCallback((axis: SketchRevolveAxis) => {
    const existing = editingSketchShapeId ? shapes.find((shape) => shape.id === editingSketchShapeId) ?? null : null;
    const revolved = shapeFromSketchRevolve(sketchProfile, axis, existing);
    if (!revolved) {
      setRevolvePrompt({ phase: "pick" });
      setSketchTool("select");
      setNotice(sketchRevolveIssue(sketchProfile, axis) ?? "Revolve needs a closed profile that stays on one side of the axis. Pick another axis line.");
      return;
    }
    // Keep the live doc (construction lines, projected geometry, analytic
    // curves, constraints) the way extrude does; rebuilding it from the profile
    // lost all of that the next time the revolve was edited.
    revolved.sketchDoc = mergeProfileIntoDoc(cloneSketchDoc(sketchDoc), sketchProfile);
    revolved.sketchId = sketchDoc.id;
    const finished = existing ? keepPartAfterSketchFinish(revolved, existing) : revolved;
    const nextShapes = existing ? shapes.map((shape) => (shape.id === existing.id ? finished : shape)) : [...shapes, finished];
    commitFinishedSketch(nextShapes, finished.id, existing ? "Sketch revolved" : "Sketch revolved around axis");
    if (existing && hasPartSteps(finished)) void reapplyEdgeTreatmentsRef.current(finished);
  }, [commitFinishedSketch, editingSketchShapeId, shapes, sketchDoc, sketchProfile]);

  const applySketchRevolveAxis = useCallback((axisId: string) => {
    const axis = resolveSketchRevolveAxis(sketchProfile, { kind: "segment", id: axisId });
    if (!axis) {
      setNotice("Select a straight line to revolve around");
      return;
    }
    completeSketchRevolve(axis);
  }, [completeSketchRevolve, sketchProfile]);

  const startSketchRevolve = useCallback(() => {
    if (sweepStepsRef.current) {
      setSweepStepsIssue("Finish the Sweep steps first, or Cancel them.");
      return;
    }
    setSweepPrompt(null);
    setSweepPreview(null);
    if (!isDefaultSketchPlane(sketchProfile.sketchPlane)) {
      setNotice("Revolve is only available on workplane sketches");
      return;
    }
    // Construction lines are guides, never part of the outline that is revolved.
    const closedCount = orderedSketchPaths({ ...sketchProfile, segments: sketchProfile.segments.filter((segment) => !segment.construction) }).filter((path) => path.closed).length;
    if (closedCount === 0) {
      setNotice("Close a profile first, then click Revolve");
      return;
    }
    setSketchSelection(null);
    setSketchDoc((doc) => (doc.selectedProfileIds.length ? { ...doc, selectedProfileIds: [] } : doc));
    setSketchTool("select");
    setRevolvePrompt({ phase: "pick" });
  }, [sketchProfile]);

  const commitSweepShape = useCallback((shape: WorkplaneShape) => {
    const existing = editingSketchShapeId ? shapes.find((entry) => entry.id === editingSketchShapeId) ?? null : null;
    const finished = existing ? keepPartAfterSketchFinish(shape, existing) : shape;
    const nextShapes = existing
      ? shapes.map((entry) => (entry.id === existing.id ? finished : entry))
      : [...shapes, finished];
    commitFinishedSketch(nextShapes, finished.id, existing ? "Sketch swept" : "Sketch swept along the path");
    if (existing && hasPartSteps(finished)) void reapplyEdgeTreatmentsRef.current(finished);
    setSweepPrompt(null);
    setSweepPreview(null);
  }, [commitFinishedSketch, editingSketchShapeId, shapes]);

  /** The single closed outline on the sheet on screen, or why there is not one. */
  const sweepProfileOnSheet = useCallback((): { section: NonNullable<SweepSteps["profile"]> } | { issue: string } => {
    const profile = closeOpenPathGaps(profileWithConstructionGuides(sketchProfile, sketchDoc));
    const outlines = planSketchSweep(profile, sketchDoc).outlines;
    if (outlines.length === 0) return { issue: "Draw one closed shape for the profile, like a Circle or Rectangle, then click Next." };
    if (outlines.length > 1) return { issue: "Draw only one profile shape. A shape inside it becomes a hole." };
    if (outlines[0].holes.length > 1) return { issue: "Sweep can cut one hole in the profile." };
    return { section: { profile: cloneSketchProfile(profile), doc: cloneSketchDoc(sketchDoc) } };
  }, [sketchDoc, sketchProfile]);

  /** Step 1 done: keep the profile and show the path sheet, the parked one or a new blank one. */
  const sweepStepsNext = useCallback((from?: SweepSteps) => {
    const steps = from ?? sweepStepsRef.current;
    if (!steps) return;
    const picked = sweepProfileOnSheet();
    if ("issue" in picked) {
      setSweepSteps(steps);
      setSweepStepsIssue(picked.issue);
      return;
    }
    const profilePark = captureSketchPark();
    setSweepStepsIssue(null);
    if (steps.pathPark) {
      reopenSketchPark(steps.pathPark);
    } else {
      beginSketch(undefined, null, mergeSketchPlanes(sketchProfile.sketchPlane, sketchDoc.plane));
      setSketchTool("line");
    }
    setSweepSteps({ ...steps, step: "path", profile: picked.section, profilePark, pathPark: null });
  }, [beginSketch, captureSketchPark, reopenSketchPark, setSweepSteps, sketchDoc.plane, sketchProfile.sketchPlane, sweepProfileOnSheet]);

  /** From the path back to the profile; the path is kept for when Next is clicked again. */
  const sweepStepsBack = useCallback(() => {
    const steps = sweepStepsRef.current;
    if (!steps || steps.step !== "path" || !steps.profilePark || steps.building) return;
    const pathPark = captureSketchPark();
    setSweepStepsIssue(null);
    reopenSketchPark(steps.profilePark);
    setSweepSteps({ ...steps, step: "profile", pathPark, profilePark: null, profile: null });
  }, [captureSketchPark, reopenSketchPark, setSweepSteps]);

  /** Step 2 done: build the sweep from the kept profile and the path on screen, and place it. */
  const sweepStepsBuild = useCallback(() => {
    const steps = sweepStepsRef.current;
    if (!steps || steps.step !== "path" || !steps.profile || steps.building) return;
    const guided = closeOpenPathGaps(profileWithConstructionGuides(sketchProfile, sketchDoc));
    const plan = planSketchSweep(guided, sketchDoc);
    // A closed loop drawn on the path sheet is a path to go around, not a second profile.
    const paths = plan.paths.length ? plan.paths : plan.outlines;
    if (paths.length === 0) {
      setSweepStepsIssue("Draw the path: the line or curve the profile should follow, then click Sweep.");
      return;
    }
    if (paths.length > 1) {
      setSweepStepsIssue("Keep one path on this sheet. Erase the extra lines.");
      return;
    }
    const outline = planSketchSweep(steps.profile.profile, steps.profile.doc).outlines[0];
    if (!outline) {
      setSweepStepsIssue("The profile is not closed any more. Go back to the profile and close it.");
      return;
    }
    const spec = sweepSpec(outline, paths[0], steps.profile);
    const existing = editingSketchShapeId ? shapesRef.current.find((shape) => shape.id === editingSketchShapeId) ?? null : null;
    const building = { ...steps, building: true };
    setSweepStepsIssue(null);
    setSweepSteps(building);
    const stillHere = () => sweepStepsRef.current === building;
    const stop = (message: string) => {
      setSweepSteps(steps);
      setSweepStepsIssue(cadFailureCopy(message, "sweep"));
    };
    void shapeFromSketchSweep(guided, sketchDoc, spec, existing).then((result) => {
      if (!stillHere()) return;
      if (!result.ok) {
        stop(result.message);
        return;
      }
      setSweepSteps(null);
      commitSweepShape(result.shape);
    }).catch((error: unknown) => {
      if (stillHere()) stop(error instanceof Error && error.message ? error.message : "The sweep could not be built");
    });
  }, [commitSweepShape, editingSketchShapeId, setSweepSteps, sketchDoc, sketchProfile]);

  /**
   * Start the Sweep steps from what is on the sheet: nothing (draw the profile here), a profile
   * (go on to the path), or a path (keep it, draw the profile on a sheet of its own, come back).
   */
  const beginSweepSteps = useCallback((on: "empty" | "profile" | "path", existingProfile?: SweepSteps["profile"]) => {
    const start = captureSketchPark();
    setSweepPrompt(null);
    setSweepPreview(null);
    setSweepBuildError(null);
    setSweepStepsIssue(null);
    const fresh: SweepSteps = { step: "profile", start, pathPark: null, profilePark: null, profile: null, building: false };
    if (on === "empty") {
      setSweepSteps(fresh);
      setSketchTool("circle");
      return;
    }
    if (on === "profile") {
      sweepStepsNext(fresh);
      return;
    }
    setSweepSteps({ ...fresh, pathPark: start });
    beginSketch(existingProfile?.profile, null, mergeSketchPlanes(sketchProfile.sketchPlane, sketchDoc.plane), existingProfile?.doc ?? null);
    setSketchTool(existingProfile ? "select" : "circle");
  }, [beginSketch, captureSketchPark, setSweepSteps, sketchDoc.plane, sketchProfile.sketchPlane, sweepStepsNext]);

  const startSketchSweep = useCallback(() => {
    setRevolvePrompt(null);
    if (sweepStepsRef.current) {
      if (sweepStepsRef.current.step === "profile") sweepStepsNext();
      else sweepStepsBuild();
      return;
    }
    if (sweepPrompt?.phase === "confirm") {
      if (sweepPreview) commitSweepShape(sweepPreview);
      else setNotice(sweepBuildError ?? "Building sweep…");
      return;
    }
    if (sweepPrompt?.phase === "pick-outline") {
      setNotice("Click the closed outline.");
      return;
    }
    if (sweepPrompt?.phase === "pick-path") {
      setNotice("Click the path.");
      return;
    }
    // Same small-gap closing as Extrude, so an outline that extrudes also sweeps.
    const guided = closeOpenPathGaps(profileWithConstructionGuides(sketchProfile, sketchDoc));
    const existing = editingSketchShapeId ? shapes.find((shape) => shape.id === editingSketchShapeId) ?? null : null;
    // Editing a sweep made with the steps: this sheet is its path, so reopen its profile first.
    if (!sweepPrompt && existing?.sketchSweep?.section) {
      beginSweepSteps("path", existing.sketchSweep.section);
      return;
    }
    if (!sweepPrompt && existing?.sketchSweep && resolveSketchSweep(guided, sketchDoc, existing.sketchSweep)) {
      setSketchTool("select");
      setSweepPrompt({ phase: "confirm", spec: existing.sketchSweep });
      return;
    }
    const plan = planSketchSweep(guided, sketchDoc);
    // Anything missing is drawn in the steps: profile first, then path.
    if (plan.outlines.length === 0 && plan.paths.length === 0) {
      beginSweepSteps("empty");
      return;
    }
    if (plan.paths.length === 0) {
      beginSweepSteps("profile");
      return;
    }
    if (plan.outlines.length === 0) {
      beginSweepSteps("path");
      return;
    }
    const openPaths = plan.paths.filter((path) => !path.closed);
    if (plan.outlines.length === 1 && plan.paths.length === 1 && openPaths.length === 1) {
      if (plan.outlines[0].holes.length > 1) {
        setNotice("Sweep can cut one hole in the outline.");
        return;
      }
      setSketchTool("select");
      setSweepPrompt({ phase: "confirm", spec: sweepSpec(plan.outlines[0], openPaths[0]) });
      return;
    }
    setSketchTool("select");
    setSweepPrompt({ phase: "pick-outline" });
    setNotice("Click the outline, then the path.");
  }, [beginSweepSteps, commitSweepShape, editingSketchShapeId, shapes, sketchDoc, sketchProfile, sweepBuildError, sweepPreview, sweepPrompt, sweepStepsBuild, sweepStepsNext]);

  const pickSweepSegment = useCallback((segmentId: string) => {
    if (!sweepPrompt || sweepPrompt.phase === "confirm") return false;
    // Same small-gap closing as Extrude, so an outline that extrudes also sweeps.
    const guided = closeOpenPathGaps(profileWithConstructionGuides(sketchProfile, sketchDoc));
    const plan = planSketchSweep(guided, sketchDoc);
    const hit = (chain: SweepChain) => sweepChainHit(chain, segmentId);
    if (sweepPrompt.phase === "pick-outline") {
      const outline = plan.outlines.find(hit);
      if (!outline) {
        setNotice("Click the closed outline.");
        return true;
      }
      if (outline.holes.length > 1) {
        setNotice("Sweep can cut one hole in the outline.");
        return true;
      }
      setSweepPrompt({ phase: "pick-path", outlineId: outline.id });
      setNotice("Click the path.");
      return true;
    }
    const outline = plan.outlines.find((candidate) => candidate.id === sweepPrompt.outlineId);
    if (!outline) {
      setSweepPrompt({ phase: "pick-outline" });
      setNotice("Click the closed outline.");
      return true;
    }
    const path = [...plan.paths, ...plan.outlines.filter((candidate) => candidate.id !== outline.id)].find(hit);
    if (!path) {
      setNotice("Click the path.");
      return true;
    }
    setSweepPrompt({ phase: "confirm", spec: sweepSpec(outline, path) });
    return true;
  }, [sketchDoc, sketchProfile, sweepPrompt]);

  useEffect(() => {
    if (!sketchActive) {
      setSweepPrompt(null);
      setSweepPreview(null);
      setSweepBuildError(null);
      setSweepSteps(null);
      setSweepStepsIssue(null);
    }
  }, [setSweepSteps, sketchActive]);

  useEffect(() => {
    if (sweepPrompt?.phase !== "confirm") {
      setSweepPreview(null);
      setSweepBuildError(null);
      return;
    }
    const spec = sweepPrompt.spec;
    let cancelled = false;
    setSweepPreview(null);
    setSweepBuildError(null);
    setNotice("Building sweep…");
    // Same small-gap closing as Extrude, so an outline that extrudes also sweeps.
    const guided = closeOpenPathGaps(profileWithConstructionGuides(sketchProfile, sketchDoc));
    const existing = editingSketchShapeId ? shapesRef.current.find((shape) => shape.id === editingSketchShapeId) ?? null : null;
    void shapeFromSketchSweep(guided, sketchDoc, spec, existing).then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        setSweepPreview(null);
        setSweepBuildError(cadFailureCopy(result.message, "sweep"));
        setNotice(cadFailureCopy(result.message, "sweep"));
        return;
      }
      setSweepBuildError(null);
      setSweepPreview(result.shape);
      setSketchFocusMode("3d");
      setNotice("Sweep this outline along this path");
    }).catch((error: unknown) => {
      // A worker crash mid-sweep rejected here and left "Building sweep…" up for good.
      if (cancelled) return;
      const message = cadFailureCopy(error instanceof Error && error.message ? error.message : "The sweep could not be built", "sweep");
      setSweepPreview(null);
      setSweepBuildError(message);
      setNotice(message);
    });
    return () => {
      cancelled = true;
    };
  }, [editingSketchShapeId, sketchDoc, sketchProfile, sweepPrompt]);

  useEffect(() => {
    if (!projectId) {
      lastProjectIdRef.current = null;
      lastProjectShapesSyncRef.current = "";
      lastProjectShapesEchoRef.current = null;
      return;
    }
    if (projectInteractionActiveRef.current) {
      return;
    }
    const projectChanged = lastProjectIdRef.current !== projectId;
    if (projectChanged) {
      lastProjectIdRef.current = projectId;
      lastProjectShapesSyncRef.current = "";
      lastProjectShapesEchoRef.current = null;
    }
    const incoming = initialShapes.map(canonicalizeShape);
    const incomingSerialized = projectShapesFingerprint(incoming);
    // The parent echoes shapes after a local save; rehydrating that echo can reset active transform state.
    if (!projectChanged && lastProjectShapesEchoRef.current !== null && incomingSerialized === lastProjectShapesEchoRef.current) {
      lastProjectShapesSyncRef.current = incomingSerialized;
      return;
    }
    const localSerialized = projectShapesFingerprint(shapesRef.current);
    if (!projectChanged && incomingSerialized === localSerialized) {
      // Seed echo even when shapes already match — otherwise the first drag-end
      // rehydrates stale parent props and snaps the model back.
      lastProjectShapesSyncRef.current = incomingSerialized;
      lastProjectShapesEchoRef.current = incomingSerialized;
      return;
    }
    // Keep in-progress / unsaved local edits. Replacing them with a stale parent
    // snapshot remeshed boolean groups and snapped moved objects back.
    if (
      !projectChanged
      && shapesRef.current.length > 0
      && incomingSerialized !== localSerialized
      && (
        lastProjectShapesEchoRef.current === localSerialized
        || lastProjectShapesSyncRef.current === localSerialized
        || lastProjectShapesEchoRef.current === incomingSerialized
        || pendingProjectShapesRef.current !== null
        || projectSyncTimerRef.current !== null
      )
    ) {
      return;
    }
    if (projectSyncTimerRef.current !== null) {
      window.clearTimeout(projectSyncTimerRef.current);
      projectSyncTimerRef.current = null;
    }
    const hydratedHistory = hydrateEditorHistoryState(incoming, initialHistory, initialHistoryIndex);
    projectHydratingRef.current = true;
    const remeshGen = remeshGenerationRef.current + 1;
    remeshGenerationRef.current = remeshGen;
    void (async () => {
      // Heal CSG bodies that were saved with stripped history mesh caches.
      let migratedIncoming = migrateShapesCsg(incoming.map(canonicalizeShape));
      const needsHeal = migratedIncoming.some(historyShapeMissingTessellation);
      let remeshFailed: string[] = [];
      if (needsHeal) {
        const remeshResult = await remeshDirtyHistoryShapes(migratedIncoming);
        migratedIncoming = remeshResult.shapes;
        remeshFailed = remeshResult.failedNames;
      }
      if (remeshGen !== remeshGenerationRef.current) return;
      const localNow = projectShapesFingerprint(shapesRef.current);
      const incomingNow = projectShapesFingerprint(migratedIncoming);
      if (!projectChanged && localNow !== incomingSerialized && localNow !== incomingNow) {
        // User moved or edited while this heal was in flight.
        projectHydratingRef.current = false;
        return;
      }
      // Treat the hydrated snapshot as our own echo so interaction-end does not
      // wipe local edits with the pre-save parent copy.
      lastProjectShapesSyncRef.current = incomingNow;
      lastProjectShapesEchoRef.current = incomingNow;
      if (projectChanged || explicitSaveFingerprintRef.current === null) {
        explicitSaveFingerprintRef.current = incomingNow;
      }
      const keepSelection = selectedIdsRef.current.filter((id) => migratedIncoming.some((shape) => shape.id === id));
      shapesRef.current = migratedIncoming;
      selectedIdsRef.current = keepSelection;
      historyRef.current = hydratedHistory.entries;
      historyIndexRef.current = hydratedHistory.index;
      setShapes(migratedIncoming);
      setSelectedIds(keepSelection);
      setHistory(hydratedHistory.entries);
      setHistoryIndex(hydratedHistory.index);
      const healNotice = remeshFailed.length
        ? `Project synced · ${remeshFailed.length} group mesh${remeshFailed.length === 1 ? "" : "es"} could not rebuild`
        : needsHeal
          ? "Project synced · rebuilt group meshes"
          : "Project synced";
      const opening = openingNoticeRef.current;
      openingNoticeRef.current = null;
      setNotice(opening ?? (incoming.length ? healNotice : "Ready"));
      if (needsHeal && remeshFailed.length === 0) {
        // Persist healed tessellations so the next load is not empty again.
        syncProjectShapes(migratedIncoming);
      }
    })();
  }, [initialHistory, initialHistoryIndex, initialShapes, projectId, projectInteractionActive, projectRevision, syncProjectShapes]);

  useEffect(() => {
    if (!projectId || !onProjectShapesChange) {
      return;
    }
    if (projectHydratingRef.current) {
      projectHydratingRef.current = false;
      const hydrated = projectShapesFingerprint(shapes);
      lastProjectShapesSyncRef.current = hydrated;
      lastProjectShapesEchoRef.current = hydrated;
      return;
    }
    syncProjectShapes(shapes);
  }, [onProjectShapesChange, projectId, shapes, syncProjectShapes]);

  useEffect(() => {
    const handlePageHide = () => {
      flushProjectShapesSync();
    };
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      flushProjectShapesSync();
      if (projectSyncTimerRef.current !== null) {
        window.clearTimeout(projectSyncTimerRef.current);
      }
      if (interactionHistoryTimerRef.current !== null) {
        window.clearTimeout(interactionHistoryTimerRef.current);
      }
    };
  }, [flushProjectShapesSync]);

  /**
   * A generated part appears at once as a quick mesh; its exact solid swaps in when ready, as the
   * same undo step. Skipped if the part changed in the meantime: that change settles its own.
   */
  const settleGeneratedExact = useCallback(async (built: WorkplaneShape) => {
    const exact = await withExactGeneratedShape(built);
    if (exact === built || !exact.cadBrep) return;
    const current = shapesRef.current.find((shape) => shape.id === built.id);
    if (!current || current.importedMesh !== built.importedMesh || current.generated !== built.generated) return;
    const placed: WorkplaneShape = { ...exact, x: current.x, z: current.z, elevation: current.elevation, rotation: current.rotation, rotationX: current.rotationX, rotationZ: current.rotationZ, hole: current.hole, color: current.color, name: current.name };
    const next = shapesRef.current.map((shape) => (shape.id === built.id ? placed : shape));
    shapesRef.current = next;
    setShapes(next);
    const entries = historyRef.current;
    const index = historyIndexRef.current;
    if (entries[index]) {
      const nextEntries = entries.slice();
      nextEntries[index] = editorHistoryEntry(next, selectedIdsRef.current);
      historyRef.current = nextEntries;
    }
    syncProjectShapes(next);
  }, [syncProjectShapes]);

  /** Where a dropped Picture Keychain goes, while Trace a drawing is open for it. */
  const [traceDrawingAt, setTraceDrawingAt] = useState<{ x: number; z: number; elevation: number } | null>(null);

  const addShape = useCallback(
    (asset: ShapeAsset, point?: { x: number; z: number; elevation?: number }) => {
      const x = point?.x ?? 0;
      const z = point?.z ?? 0;
      const place = { x, z, elevation: point?.elevation ?? 0 };
      if (asset.pictureKeychain) {
        // The drawing comes first; the part is made when the trace is done.
        void getManifoldRuntime().catch(() => clearManifoldRuntimeCache());
        setTraceDrawingAt(place);
        return;
      }
      if (asset.kind === "thread") {
        try {
          const nextShape = createThreadShape({
            designation: DEFAULT_THREAD_DESIGNATION,
            point: place,
            base: {
              id: createLocalId("thread"),
              name: `Threads ${DEFAULT_THREAD_DESIGNATION}`,
              color: asset.color,
            },
          });
          commitShapes([...shapesRef.current, nextShape], nextShape.id, "Threads added");
        } catch (error) {
          setNotice(error instanceof Error ? error.message : "Could not build threads");
        }
        return;
      }
      const settings = workspaceSettingsRef.current;
      const nextShape = makeShapeFromAsset(asset, place, settings.displayQuality, sheetThickness(settings) ?? undefined);
      commitShapes([...shapesRef.current, nextShape], nextShape.id, `${asset.name} added`);
      if (nextShape.generated) void settleGeneratedExact(nextShape);
    },
    [commitShapes, settleGeneratedExact],
  );

  const recordShapeRepeatActions = useCallback((entries: Array<{ shapeId: string; delta: ShapeRepeatDelta; before?: WorkplaneShape }>) => {
    let recorded = false;
    entries.forEach(({ shapeId, delta, before }) => {
      if (!hasShapeRepeatDelta(delta)) {
        return;
      }
      const current = shapesRef.current.find((shape) => shape.id === shapeId);
      if (!current) {
        return;
      }
      lastShapeActionRef.current[shapeId] = {
        delta,
        before: before ?? current,
      };
      recorded = true;
    });
    if (recorded) {
      duplicateRepeatDeltasRef.current = new Map();
    }
  }, []);

  const updateShape = useCallback(
    (id: string, patch: ShapeUpdatePatch) => {
      if (historyBrowseRef.current !== null) {
        historyBrowseRef.current = null;
        setHistoryBrowse(null);
      }
      const bakeTransform = Boolean(patch.bakeTransform);
      const cleanedPatch = cleanShapePatch(patch);
      const previous = shapesRef.current.find((shape) => shape.id === id);
      if (previous && cleanedPatch.hole && !threadCanBeHole(previous, cleanedPatch.threadSpec?.role ?? previous.threadSpec?.role)) {
        delete cleanedPatch.hole;
        delete cleanedPatch.color;
        setNotice(SCREW_STAYS_SOLID_NOTICE);
        if (Object.keys(cleanedPatch).length === 0) return;
      }

      // Inspector Hole button: face-sketch cutters know their host — cut immediately.
      if (previous && !previous.locked && "hole" in cleanedPatch && cleanedPatch.hole && previous.sketchPlane?.hostShapeId) {
        void (async () => {
          const holeShape = withHoleMode(previous, true, cleanedPatch.color);
          const hostId = previous.sketchPlane?.hostShapeId;
          const host = hostId
            ? shapesRef.current.find((shape) => shape.id === hostId && !shape.hole && !shape.locked && !shape.hidden)
            : null;
          if (!host) {
            commitShapes(
              shapesRef.current.map((shape) => (shape.id === id ? holeShape : shape)),
              selectedIdsRef.current,
              "Changed selection to hole — select a solid and Group to cut",
            );
            return;
          }
          const sourceFingerprint = projectShapesFingerprint(shapesRef.current);
          const sourceProjectId = projectInfoRef.current.projectId;
          const result = await buildGroupedShapeFromSelection([withHoleMode(host, false), holeShape]);
          if (projectInfoRef.current.projectId !== sourceProjectId || projectShapesFingerprint(shapesRef.current) !== sourceFingerprint) {
            setNotice("The scene changed while cutting; try Hole again");
            return;
          }
          if (result.group) {
            const linkedGroup = asPreservedCsgBody(host, result.group);
            commitShapes(
              shapesRef.current.filter((shape) => shape.id !== host.id && shape.id !== id).concat(linkedGroup),
              linkedGroup.id,
              `Cut hole into ${host.name}`,
            );
            flashCadApply(linkedGroup.id, undefined, "combine");
            return;
          }
          if (result.consumed) {
            commitShapes(
              shapesRef.current.filter((shape) => shape.id !== host.id && shape.id !== id),
              null,
              "Hole used up the part",
            );
            setNotice(macShortcutText("The hole covered the whole part, so nothing is left. Press Ctrl+Z to undo."));
            return;
          }
          commitShapes(
            shapesRef.current.map((shape) => (shape.id === id ? holeShape : shape)),
            selectedIdsRef.current,
            result.failureNotice,
          );
        })();
        return;
      }

      // A picture keychain is rebuilt from its drawing and settings, in place.
      if (previous?.pictureKeychain && cleanedPatch.pictureKeychain) {
        const runtime = manifoldRuntimeIfReady();
        if (!runtime) {
          void getManifoldRuntime().catch(() => clearManifoldRuntimeCache());
          setNotice("Still getting ready. Try that again in a moment");
          return;
        }
        const { pictureKeychain: nextSpec, ...rest } = cleanedPatch;
        const report = buildPictureKeychain(runtime, nextSpec, { ...previous, ...rest });
        if (!report) {
          setNotice("Nothing left of the drawing at that size");
          return;
        }
        const built = report.shape;
        if (projectInteractionActiveRef.current) {
          // A live slider drag: no history entry per tick.
          setShapes((current) => {
            const next = current.map((shape) => (shape.id === id ? built : shape));
            interactionHistoryChangedRef.current = true;
            shapesRef.current = next;
            return next;
          });
          return;
        }
        commitShapes(shapesRef.current.map((shape) => (shape.id === id ? built : shape)), selectedIds, pictureKeychainNotice(report) ?? `${previous.name} updated`);
        return;
      }

      // A toolbox label is rebuilt from its settings, in place.
      if (previous?.toolboxLabel && cleanedPatch.toolboxLabel) {
        const runtime = manifoldRuntimeIfReady();
        if (!runtime) {
          void getManifoldRuntime().catch(() => clearManifoldRuntimeCache());
          setNotice("Still getting ready. Try that again in a moment");
          return;
        }
        const { toolboxLabel: nextLabel, ...rest } = cleanedPatch;
        const bed = normalizePrinterBed(workspaceSettingsRef.current);
        const report = buildToolboxLabelSetReport(runtime, nextLabel, { ...previous, ...rest }, bed);
        const built = report?.shape;
        if (!report || !built) {
          setNotice("That font has none of those letters. Try another font or other letters");
          return;
        }
        if (projectInteractionActiveRef.current) {
          // A live slider drag: no history entry per tick.
          setShapes((current) => {
            const next = current.map((shape) => (shape.id === id ? built : shape));
            interactionHistoryChangedRef.current = true;
            shapesRef.current = next;
            return next;
          });
          return;
        }
        // Say what to change when magnets were left out, a label is too big, or the set needs more plates.
        commitShapes(shapesRef.current.map((shape) => (shape.id === id ? built : shape)), selectedIds, toolboxLabelSetNotice(report, bed) ?? `${previous.name} updated`);
        return;
      }

      // A threaded screw hole is a Threads tapped hole: its thread and depth rebuild as threads do
      // (below). Only a change to its own settings, such as Hole, rebuilds it from those.
      const threadedGenerated = previous?.kind === "thread" && !cleanedPatch.generated;
      if (previous?.generated && !threadedGenerated) {
        const spec = cleanedPatch.generated ?? previous.generated;
        const sizeChanged = typeof cleanedPatch.width === "number" || typeof cleanedPatch.depth === "number" || typeof cleanedPatch.size === "number" || typeof cleanedPatch.height === "number";
        const meshOutOfSync = Boolean(previous.importedMesh && (
          Math.abs(previous.height - previous.importedMesh.baseHeight) > 1e-4
          || Math.abs(shapeWidth(previous) - previous.importedMesh.baseWidth) > 1e-4
          || Math.abs(shapeDepth(previous) - previous.importedMesh.baseDepth) > 1e-4
        ));
        if (cleanedPatch.generated || sizeChanged || (bakeTransform && meshOutOfSync)) {
          const merged = { ...previous, ...cleanedPatch };
          // A fillet can shrink a part: a filleted star is narrower than its outline. The outline grows by
          // as much as the finished part did, so the size typed is the size that comes out.
          const outline = previous.featureBase;
          const built = buildGeneratedShape(spec, {
            width: outline ? shapeWidth(outline) + shapeWidth(merged) - shapeWidth(previous) : shapeWidth(merged),
            depth: outline ? shapeDepth(outline) + shapeDepth(merged) - shapeDepth(previous) : shapeDepth(merged),
            height: outline ? outline.height + merged.height - previous.height : merged.height,
          }, merged);
          if (!built) {
            setNotice(spec.form === "qr" ? "That text is too long for a QR code" : "Could not rebuild that shape");
            return;
          }
          if (projectInteractionActiveRef.current) {
            // A live drag: no history entry per tick, and the exact solid waits for the drop.
            setShapes((current) => {
              const next = current.map((shape) => (shape.id === id ? built : shape));
              interactionHistoryChangedRef.current = true;
              shapesRef.current = next;
              return next;
            });
            return;
          }
          commitShapes(shapesRef.current.map((shape) => (shape.id === id ? built : shape)), selectedIds, `${previous.name} updated`);
          void (async () => {
            await settleGeneratedExact(built);
            const settled = shapesRef.current.find((shape) => shape.id === id);
            if (!settled || !hasPartSteps(settled)) return;
            if (settled.features?.length && stepsCanReplay(settled.features)) {
              // The part is already its new size, so its steps replay on it as part of the same undo step.
              const base: WorkplaneShape = { ...settled, features: undefined, featureBase: undefined, edgeTreatments: undefined, edgeTreatmentHistory: undefined };
              await replayPartStepsRef.current(id, settled.features, `${previous.name} updated`, base, { resized: true });
            } else {
              await reapplyEdgeTreatmentsRef.current(settled);
            }
          })();
          return;
        }
      }

      if (previous?.kind === "thread") {
        const designationFromPatch = cleanedPatch.threadSpec?.designation as MetricThreadDesignation | undefined;
        const threadSpecDriven = Boolean(cleanedPatch.threadSpec);
        const sizeDriven =
          typeof cleanedPatch.width === "number" ||
          typeof cleanedPatch.depth === "number" ||
          typeof cleanedPatch.size === "number";
        const heightDriven = typeof cleanedPatch.height === "number";
        const sidesDriven = typeof cleanedPatch.sides === "number";
        // Never scale a thread mesh — that squashes pitch. Always regenerate so
        // height changes add/remove turns at the metric pitch. Also regenerate on
        // bakeTransform after gizmo drags that only updated dimensions.
        const meshOutOfSync = Boolean(
          previous.importedMesh
          && (
            Math.abs(previous.height - previous.importedMesh.baseHeight) > 1e-4
            || Math.abs(shapeWidth(previous) - previous.importedMesh.baseWidth) > 1e-4
            || Math.abs(shapeDepth(previous) - previous.importedMesh.baseDepth) > 1e-4
          ),
        );
        const shouldRebuild =
          threadSpecDriven
          || sidesDriven
          || heightDriven
          || sizeDriven
          || (bakeTransform && meshOutOfSync);

        if (shouldRebuild) {
          let designation = (designationFromPatch ?? previous.threadSpec?.designation ?? DEFAULT_THREAD_DESIGNATION) as MetricThreadDesignation;
          if (sizeDriven && !designationFromPatch && (previous.threadSpec?.series ?? "metric") === "metric") {
            designation = nearestMetricThreadForDiameter(
              cleanedPatch.width ?? cleanedPatch.depth ?? cleanedPatch.size ?? shapeWidth(previous),
            ).designation;
          }
          const height = Math.max(0.5, cleanedPatch.height ?? previous.height);
          const previousLength = previous.threadSpec?.length ?? previous.height;
          const requestedLength = Math.max(
            0.5,
            cleanedPatch.threadSpec?.length
              ?? (heightDriven ? previousLength + (height - previous.height) : previousLength),
          );
          try {
            const built = createThreadShape({
              designation,
              height: requestedLength,
              base: {
                ...previous,
                ...cleanedPatch,
                id: previous.id,
                name: previous.name,
                color: cleanedPatch.color ?? previous.color,
                sides: cleanedPatch.sides ?? previous.sides,
                threadSpec: {
                  ...previous.threadSpec,
                  ...cleanedPatch.threadSpec,
                  designation,
                  majorDiameter: cleanedPatch.threadSpec?.majorDiameter ?? previous.threadSpec?.majorDiameter ?? 6,
                  pitch: cleanedPatch.threadSpec?.pitch ?? previous.threadSpec?.pitch ?? 1,
                  length: requestedLength,
                },
              },
            });
            const nextShape = canonicalizeShape({
              ...built,
              // A threaded screw hole stays a screw hole, so it can be switched back, and keeps its name.
              // Its stored size follows the thread, keeping the head it had.
              generated: (() => {
                const hole = built.threadSpec ? threadedHoleSpec(built.threadSpec) : undefined;
                return previous.generated?.form === "screwHole" && hole?.form === "screwHole"
                  ? { ...hole, head: previous.generated.head }
                  : previous.generated;
              })(),
              name: previous.generated ? previous.name : built.name,
              x: typeof cleanedPatch.x === "number" ? cleanedPatch.x : previous.x,
              z: typeof cleanedPatch.z === "number" ? cleanedPatch.z : previous.z,
              elevation: typeof cleanedPatch.elevation === "number" ? cleanedPatch.elevation : previous.elevation,
              rotation: typeof cleanedPatch.rotation === "number" ? cleanedPatch.rotation : previous.rotation,
              rotationX: typeof cleanedPatch.rotationX === "number" ? cleanedPatch.rotationX : previous.rotationX,
              rotationZ: typeof cleanedPatch.rotationZ === "number" ? cleanedPatch.rotationZ : previous.rotationZ,
              mirrorX: "mirrorX" in cleanedPatch ? cleanedPatch.mirrorX : previous.mirrorX,
              mirrorY: "mirrorY" in cleanedPatch ? cleanedPatch.mirrorY : previous.mirrorY,
              mirrorZ: "mirrorZ" in cleanedPatch ? cleanedPatch.mirrorZ : previous.mirrorZ,
              color: cleanedPatch.color ?? previous.color,
              hole: "hole" in cleanedPatch ? cleanedPatch.hole : previous.hole,
              locked: "locked" in cleanedPatch ? cleanedPatch.locked : previous.locked,
              hidden: "hidden" in cleanedPatch ? cleanedPatch.hidden : previous.hidden,
            });
            if (projectInteractionActiveRef.current) {
              // Live height/sides edits: update the mesh without a history entry per tick.
              setShapes((current) => {
                const next = current.map((shape) => (shape.id === id ? nextShape : shape));
                interactionHistoryChangedRef.current = true;
                shapesRef.current = next;
                return next;
              });
            } else {
              commitShapes(
                shapesRef.current.map((shape) => (shape.id === id ? nextShape : shape)),
                selectedIds,
                `${designation} threads updated`,
              );
            }
          } catch (error) {
            setNotice(error instanceof Error ? error.message : "Could not rebuild threads");
          }
          return;
        }

        // Rotations/mirrors on threads must not bake a scaled mesh into positions.
        if (bakeTransform) {
          const patched = canonicalizeShape({ ...previous, ...cleanedPatch });
          if (!workplaneShapesEqual(previous, patched)) {
            if (projectInteractionActiveRef.current) {
              setShapes((current) => {
                const next = current.map((shape) => (shape.id === id ? patched : shape));
                interactionHistoryChangedRef.current = true;
                shapesRef.current = next;
                return next;
              });
            } else {
              commitShapes(
                shapesRef.current.map((shape) => (shape.id === id ? patched : shape)),
                selectedIds,
              );
            }
          }
          return;
        }
      }

      const applyPatch = (current: WorkplaneShape[]) => {
        let changed = false;
        const next = current.map((shape) => {
          if (shape.id !== id) {
            return shape;
          }

          const patched = { ...shape, ...withMatchedTextFootprint(shape, cleanedPatch) };
          const canonicalBase = canonicalizeShape("hole" in cleanedPatch
            ? withHoleMode(
              { ...patched, color: shape.color, solidColor: shape.solidColor },
              Boolean(cleanedPatch.hole),
              cleanedPatch.hole ? undefined : cleanedPatch.color,
            )
            : patched);
          const canonical = bakeTransform ? canonicalizeShape(bakeShapeTransformIntoMesh(canonicalBase)) : canonicalBase;
          if (workplaneShapesEqual(shape, canonical)) {
            return shape;
          }
          changed = true;
          return canonical;
        });
        return { changed, next };
      };

      if (projectInteractionActiveRef.current) {
        setShapes((current) => {
          const { changed, next } = applyPatch(current);
          if (!changed) {
            return current;
          }
          interactionHistoryChangedRef.current = true;
          shapesRef.current = next;
          return next;
        });
        return;
      }

      const { changed, next } = applyPatch(shapesRef.current);
      if (changed) {
        // Record typed/post-drag rotation (and other numeric edits) for Duplicate & Repeat.
        // Bake-only patches keep whatever finalizeInteractionHistory already stored.
        if (previous) {
          const rotationPatched =
            typeof cleanedPatch.rotation === "number" ||
            typeof cleanedPatch.rotationX === "number" ||
            typeof cleanedPatch.rotationZ === "number";
          if (rotationPatched) {
            // Prefer the pre-drag shape when the degree box commits after a mouse rotate.
            const beforeForDelta = patch.repeatDeltaBefore ?? previous;
            const afterForDelta = canonicalizeShape({ ...previous, ...cleanedPatch });
            const delta = computeShapeRepeatDelta(beforeForDelta, afterForDelta);
            if (hasShapeRepeatDelta(delta)) {
              lastShapeActionRef.current[id] = { delta, before: beforeForDelta };
              duplicateRepeatDeltasRef.current = new Map();
            }
          }
        }
        const holeNotice =
          "hole" in cleanedPatch
            ? cleanedPatch.hole
              ? "Changed to hole — select a solid and Group to cut"
              : "Changed to solid"
            : undefined;
        commitShapes(next, selectedIds, holeNotice);
      }
    },
    [commitShapes, selectedIds],
  );

  /**
   * Mintr Pro: put back a top-level part whose values (or the settings that follow them) changed,
   * with every setting, sketch size and step the values now give, as one undo step. The work is
   * in lib/valuesController.ts and lib/parametricRebuild.ts.
   */
  const valuesHostRef = useRef<ValuesHost | null>(null);
  const valuesController = useMemo(() => createValuesController(delegatingValuesHost(valuesHostRef)), []);
  const applyValues = useCallback((nextBody: WorkplaneShape, message: string) => valuesController.apply(nextBody, message), [valuesController]);


  const deleteSelected = useCallback(() => {
    if (!hasSelection) {
      setNotice("Select a shape first");
      return;
    }
    const selected = new Set(selectedIds);
    for (const id of selectedIds) {
      const shape = shapes.find((entry) => entry.id === id);
      if (shape?.patternFeature) {
        patternMemberIds(shapes, shape.patternFeature.id).forEach((memberId) => selected.add(memberId));
      }
    }
    const lockedSelected = shapes.filter((shape) => selected.has(shape.id) && shape.locked);
    const removable = shapes.filter((shape) => selected.has(shape.id) && !shape.locked);
    if (removable.length === 0) {
      setNotice(lockedSelected.length ? "Unlock the shape before deleting it" : "Select a shape first");
      return;
    }
    const remaining = shapes.filter((shape) => !selected.has(shape.id) || shape.locked);
    commitShapes(
      remaining,
      [],
      lockedSelected.length
        ? `Deleted ${removable.length} shape${removable.length === 1 ? "" : "s"} (${lockedSelected.length} locked kept)`
        : `Deleted ${removable.length} selected shape${removable.length === 1 ? "" : "s"}`,
    );
  }, [commitShapes, hasSelection, selectedIds, shapes]);

  const duplicateSelected = useCallback(() => {
    // Bake/close any open degree box first so blur doesn't re-apply rotation.
    rotationEditApiRef.current?.dismiss();
    duplicateRepeatDeltasRef.current = new Map();
    if (!hasSelection) {
      setNotice("Select a shape first");
      return;
    }
    // Keep the copy in the same place as the original (TinkerCAD-style).
    const sourceShapes = shapesRef.current.filter((shape) => selectedIdsRef.current.includes(shape.id));
    const duplicates = sourceShapes.map((shape) => duplicateShapeWithFreshIds(shape, createLocalId(`${shape.id}-copy`)));
    commitShapes(
      [...shapesRef.current, ...duplicates],
      duplicates.map((shape) => shape.id),
      `Duplicated ${duplicates.length} shape${duplicates.length === 1 ? "" : "s"}`,
    );
  }, [commitShapes, hasSelection]);

  const duplicateAndRepeatSelected = useCallback(() => {
    // Bake/close any open degree box first so blur doesn't re-apply rotation.
    rotationEditApiRef.current?.dismiss();
    if (!hasSelection) {
      setNotice("Select a shape first");
      return;
    }

    // Workflow: duplicate in place, then apply the last transform (e.g. +10°) to the copy only.
    const sourceShapes = shapesRef.current.filter((shape) => selectedIdsRef.current.includes(shape.id));
    const nextRepeatDeltas = new Map<string, ShapeRepeatDelta>();
    const duplicates = sourceShapes.map((shape) => {
      const storedAction = lastShapeActionRef.current[shape.id];
      const delta =
        duplicateRepeatDeltasRef.current.get(shape.id) ?? storedAction?.delta ?? DEFAULT_SHAPE_REPEAT_DELTA;
      const duplicate = duplicateShapeWithFreshIds(shape, createLocalId(`${shape.id}-repeat`));
      const repeated = hasShapeRepeatDelta(delta)
        ? applyRepeatActionToDuplicate(duplicate, delta, { incremental: true })
        : duplicate;
      nextRepeatDeltas.set(repeated.id, delta);
      if (hasShapeRepeatDelta(delta)) {
        lastShapeActionRef.current[repeated.id] = {
          delta,
          before: shape,
        };
      }
      return repeated;
    });

    duplicateRepeatDeltasRef.current = nextRepeatDeltas;
    commitShapes(
      [...shapesRef.current, ...duplicates],
      duplicates.map((shape) => shape.id),
      `Duplicated and repeated ${duplicates.length} shape${duplicates.length === 1 ? "" : "s"}`,
    );
  }, [commitShapes, hasSelection]);

  const copySelected = useCallback(async () => {
    if (!hasSelection) {
      setNotice("Select a shape first");
      return;
    }
    setClipboard(selectedShapes);
    await writeShapeClipboard(selectedShapes);
    setNotice(`Copied ${selectedShapes.length} shape${selectedShapes.length === 1 ? "" : "s"}`);
  }, [hasSelection, selectedShapes]);

  /** A design the "Send to Mintr" bookmark copied from Tinkercad comes in where it was there. */
  const pasteTinkercad = useCallback(async (payload: TinkercadPayload) => {
    const sourceProjectId = projectInfoRef.current.projectId;
    const { shapes: imported, skipped } = tinkercadToShapes(payload);
    if (imported.length === 0) {
      setNotice(tinkercadSkippedNotice(skipped) ?? "That Tinkercad design has no shapes in it.");
      return;
    }
    setNotice("Bringing the Tinkercad design in…");
    const built = await remeshDirtyHistoryShapes(imported);
    if (projectInfoRef.current.projectId !== sourceProjectId) return;
    commitShapes([...shapesRef.current, ...built.shapes], built.shapes.map((shape) => shape.id), "Pasted from Tinkercad");
    setNotice(tinkercadSkippedNotice(skipped) ?? `Brought ${imported.length} shape${imported.length === 1 ? "" : "s"} over from Tinkercad`);
  }, [commitShapes]);

  const pasteShape = useCallback(async () => {
    const sourceProjectId = projectInfoRef.current.projectId;
    // The Paste button has no paste event to read, so it asks for the clipboard where it can.
    const tinkercad = await readTinkercadSystemClipboard();
    if (tinkercad) {
      await pasteTinkercad(tinkercad);
      return;
    }
    const storedClipboard = await readShapeClipboard();
    const sourceClipboard = storedClipboard.length > 0 ? storedClipboard : clipboard;
    if (sourceClipboard.length === 0) {
      setNotice("Mintr clipboard is empty");
      return;
    }
    if (projectInfoRef.current.projectId !== sourceProjectId) {
      setNotice("Paste cancelled because the project changed");
      return;
    }
    if (serializeShapesForSync(sourceClipboard) !== serializeShapesForSync(clipboard)) {
      setClipboard(sourceClipboard);
    }
    // Each paste steps 12 mm further from the copied shape, so pasting twice no longer stacks
    // two copies on one spot.
    const pasted = cloneShapesForPaste(sourceClipboard);
    const step = pasteOffsetSteps(pasted, shapesRef.current) * 12;
    for (const shape of pasted) {
      shape.x += step;
      shape.z += step;
    }
    commitShapes([...shapesRef.current, ...pasted], pasted.map((shape) => shape.id), `Pasted ${pasted.length} shape${pasted.length === 1 ? "" : "s"}`);
  }, [clipboard, commitShapes, pasteTinkercad]);

  // Ctrl+V lets the browser's own paste happen, which carries the clipboard's text with no
  // permission prompt: that is how a Tinkercad design copied by the bookmark arrives. Anything
  // else pastes Mintr's own copied shapes. If no paste event comes (nothing to paste into),
  // the shortcut pastes Mintr's shapes after a moment anyway.
  const keyboardPasteTimerRef = useRef<number | null>(null);
  const pasteFromKeyboard = useCallback(() => {
    if (keyboardPasteTimerRef.current !== null) window.clearTimeout(keyboardPasteTimerRef.current);
    keyboardPasteTimerRef.current = window.setTimeout(() => {
      keyboardPasteTimerRef.current = null;
      void pasteShape();
    }, 150);
  }, [pasteShape]);
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (keyboardPasteTimerRef.current === null) return;
      window.clearTimeout(keyboardPasteTimerRef.current);
      keyboardPasteTimerRef.current = null;
      event.preventDefault();
      const payload = readTinkercadClipboard(event.clipboardData?.getData("text/plain") ?? "");
      void (payload ? pasteTinkercad(payload) : pasteShape());
    };
    window.addEventListener("paste", onPaste, true);
    return () => {
      window.removeEventListener("paste", onPaste, true);
      if (keyboardPasteTimerRef.current !== null) window.clearTimeout(keyboardPasteTimerRef.current);
    };
  }, [pasteShape, pasteTinkercad]);

  const restoreHistoryEntry = useCallback(async (nextIndex: number, label: string, modifierCancelled: boolean) => {
    const entry = historyRef.current[nextIndex];
    let nextShapes = expandHistoryShapes(entry?.shapes ?? [], entry?.meshVault).map(canonicalizeShape);
    if (entry && designHasLostParts(nextShapes)) {
      const whole = wholeHistoryShapes(entry, nextShapes, shapesRef.current, historyRef.current);
      // Swapping a good design for one with a part missing would also save it that way.
      if (!whole && !designHasLostParts(shapesRef.current)) {
        setNotice("That step can’t be opened because part of it is missing on this computer. Your design is unchanged");
        return;
      }
      nextShapes = whole ?? nextShapes;
    }
    let remeshWarn = "";
    if (nextShapes.some(historyShapeNeedsRemesh)) {
      const remeshGen = remeshGenerationRef.current + 1;
      remeshGenerationRef.current = remeshGen;
      const remesh = await remeshDirtyHistoryShapes(nextShapes);
      if (remeshGen !== remeshGenerationRef.current) return;
      nextShapes = remesh.shapes;
      remeshWarn = remesh.failedNames.length
        ? ` · ${remesh.failedNames.length} mesh${remesh.failedNames.length === 1 ? "" : "es"} need rebuild`
        : "";
    }
    const nextSelection = (entry?.selectedIds ?? []).filter((id) => nextShapes.some((shape) => shape.id === id));
    const groupingMotion = groupingMotionForSceneChange(shapesRef.current, nextShapes);
    historyIndexRef.current = nextIndex;
    shapesRef.current = nextShapes;
    selectedIdsRef.current = nextSelection;
    setHistoryIndex(nextIndex);
    setShapes(nextShapes);
    setSelectedIds(nextSelection);
    syncDesignKindToHistory(nextIndex);
    if (groupingMotion) flashCadApply(groupingMotion.ids, undefined, groupingMotion.kind);
    setActiveFeatureId(null);
    setPlacementRuler((current) => {
      if (!current) return current;
      return recapturePlacementBaseline(nextShapes, nextSelection, current.baselineId);
    });
    syncProjectShapes(nextShapes);
    setNotice((modifierCancelled ? `Edge modifier cancelled · ${label}` : label) + remeshWarn);
    const needFillet = nextShapes.filter((shape) => hasPartSteps(shape) && !shape.cadBrep);
    if (!needFillet.length) return;
    // Restoring the fillets is part of arriving at this step, not a step of its own.
    historyWriteSuspendedRef.current += 1;
    try {
      for (const shape of needFillet) {
        await reapplyEdgeTreatmentsRef.current(shape);
      }
    } catch {
      setNotice(`${label} restored the step, but a fillet or chamfer on it could not be rebuilt`);
    } finally {
      historyWriteSuspendedRef.current -= 1;
    }
  }, [flashCadApply, syncDesignKindToHistory, syncProjectShapes]);

  const undo = useCallback(() => {
    void (async () => {
      if (projectInteractionActiveRef.current) {
        setNotice("Finish the current drag or transform before undoing");
        return;
      }
      const step = nextUndoStep({
        sketchActive: sketchActiveRef.current,
        sketchIndex: sketchHistoryIndexRef.current,
        modelIndex: historyIndexRef.current,
        editingExisting: Boolean(editingSketchShapeIdRef.current),
        hasCancelledSketch: Boolean(sketchCancelUndoRef.current),
      });
      if (step.kind === "sketch") {
        sketchUndo();
        return;
      }
      if (step.kind === "reopen-cancelled" && sketchCancelUndoRef.current) {
        const park = sketchCancelUndoRef.current;
        sketchCancelUndoRef.current = null;
        sketchCancelRedoRef.current = park;
        setSketchCancelUndo(null);
        setSketchCancelRedo(park);
        reopenSketchPark(park);
        return;
      }
      if (step.kind === "close-sketch" || step.kind === "close-sketch-then-model") {
        abandonSketchSession("geometry");
        if (step.kind === "close-sketch") return;
      }
      if (step.kind === "none") {
        setNotice("Nothing to undo");
        return;
      }
      let toolWasOpen = false;
      if (circularPatternRef.current) {
        circularPatternRef.current = null;
        setCircularPattern(null);
        toolWasOpen = true;
      }
      if (linearPatternRef.current) {
        linearPatternRef.current = null;
        setLinearPattern(null);
        toolWasOpen = true;
      }
      const faceWasActive = Boolean(faceSessionRef.current);
      const pushPullWasActive = Boolean(pushPullSessionRef.current);
      const modifierCancelled = invalidateCadModifierSession();
      const currentIndex = historyIndexRef.current;
      if (currentIndex <= 0) {
        setNotice(
          modifierCancelled
            ? (faceWasActive ? "Pad/Pocket cancelled" : pushPullWasActive ? "Push Pull cancelled" : "Edge modifier cancelled")
            : toolWasOpen
              ? "Pattern cancelled"
              : "Nothing to undo",
        );
        return;
      }
      setHistoryBrowse(null);
      const parked = sketchParkRef.current.get(currentIndex);
      await restoreHistoryEntry(currentIndex - 1, "Undo", modifierCancelled);
      if (parked && step.kind === "model") reopenSketchPark(parked);
    })();
  }, [abandonSketchSession, invalidateCadModifierSession, reopenSketchPark, restoreHistoryEntry, sketchUndo]);

  const redo = useCallback(() => {
    void (async () => {
      if (projectInteractionActiveRef.current) {
        setNotice("Finish the current drag or transform before redoing");
        return;
      }
      const step = nextRedoStep({
        sketchActive: sketchActiveRef.current,
        sketchIndex: sketchHistoryIndexRef.current,
        sketchLength: sketchHistoryRef.current.length,
        modelIndex: historyIndexRef.current,
        modelLength: historyRef.current.length,
        nextModelStepFinishesSketch: sketchParkRef.current.has(historyIndexRef.current + 1),
        hasCancelRedo: Boolean(sketchCancelRedoRef.current),
      });
      if (step.kind === "sketch") {
        sketchRedo();
        return;
      }
      if (step.kind === "recancel") {
        sketchCancelUndoRef.current = sketchCancelRedoRef.current;
        sketchCancelRedoRef.current = null;
        setSketchCancelUndo(sketchCancelUndoRef.current);
        setSketchCancelRedo(null);
        abandonSketchSession(editingSketchShapeIdRef.current ? "geometry" : "sketch");
        return;
      }
      if (step.kind === "reopen-finished") {
        const parked = sketchParkRef.current.get(historyIndexRef.current + 1);
        if (parked) {
          reopenSketchPark(parked);
          return;
        }
      }
      if (step.kind === "none") {
        setNotice("Nothing to redo");
        return;
      }
      if (circularPatternRef.current) {
        circularPatternRef.current = null;
        setCircularPattern(null);
      }
      if (linearPatternRef.current) {
        linearPatternRef.current = null;
        setLinearPattern(null);
      }
      const currentIndex = historyIndexRef.current;
      if (currentIndex >= historyRef.current.length - 1) {
        setNotice("Nothing to redo");
        return;
      }
      setHistoryBrowse(null);
      const modifierCancelled = invalidateCadModifierSession();
      if (sketchActiveRef.current) abandonSketchSession("geometry");
      await restoreHistoryEntry(currentIndex + 1, "Redo", modifierCancelled);
    })();
  }, [abandonSketchSession, invalidateCadModifierSession, reopenSketchPark, restoreHistoryEntry, sketchRedo]);

  const toggleAlignMode = useCallback(() => {
    if (selectedShapes.length < 2) {
      setNotice("Select at least two shapes to align");
      return;
    }
    setAlignMode((active) => {
      const next = !active;
      setAlignPreview(null);
      if (next) {
        clearEditorToolSessions("align");
      }
      setNotice(next ? "Align: choose a dot, or click a selected shape to anchor it" : "Align cancelled");
      return next;
    });
  }, [clearEditorToolSessions, selectedShapes.length]);

  const chooseAlignAnchor = useCallback(
    (id: string) => {
      if (!selectedIds.includes(id)) {
        return;
      }
      const shape = shapes.find((entry) => entry.id === id);
      const lockedAnchor = selectedShapes.find((entry) => entry.locked);
      if (lockedAnchor && lockedAnchor.id !== id) {
        setNotice(`Align anchor: ${lockedAnchor.name} (locked)`);
        return;
      }
      setAlignAnchorId(id);
      setAlignPreview(null);
      setNotice(shape ? `Align anchor: ${shape.name}` : "Align anchor set");
    },
    [selectedIds, selectedShapes, shapes],
  );

  const alignSelectionTo = useCallback(
    (axis: AlignAxis, target: AlignTarget) => {
      if (selectedShapes.length < 2) {
        setNotice("Select at least two shapes to align");
        return;
      }

      const { nextShapes, moved } = alignedShapesForSelection(shapes, selectedIds, selectedShapes, effectiveAlignAnchorId, axis, target);
      setAlignPreview(null);

      if (moved === 0) {
        setNotice("Already aligned");
        return;
      }

      commitShapes(nextShapes, selectedIds, `Aligned ${moved} shape${moved === 1 ? "" : "s"} ${alignmentLabel(axis, target)}`);
    },
    [commitShapes, effectiveAlignAnchorId, selectedIds, selectedShapes, shapes],
  );

  const previewAlignSelection = useCallback((axis: AlignAxis, target: AlignTarget) => {
    setAlignPreview({ axis, target });
  }, []);

  const clearAlignPreview = useCallback(() => {
    setAlignPreview(null);
  }, []);

  const toggleMirrorMode = useCallback(() => {
    if (!hasSelection) {
      setNotice("Select a shape first");
      return;
    }
    setMirrorMode((active) => {
      const next = !active;
      setMirrorPreviewAxis(null);
      if (next) {
        clearEditorToolSessions("mirror");
      }
      setNotice(next ? "Mirror: click an arrow. A mirrored copy appears on that side" : "Mirror cancelled");
      return next;
    });
  }, [clearEditorToolSessions, hasSelection]);

  const mirrorSelectionAcross = useCallback(
    (side: MirrorSide) => {
      if (!hasSelection) {
        setNotice("Select a shape first");
        return;
      }
      const { nextShapes, copies } = mirroredCopiesForSelection(shapes, selectedShapes, side);
      setMirrorPreviewAxis(null);
      if (copies.length === 0) {
        setNotice("Nothing to mirror");
        return;
      }
      // The copy is selected, so another click mirrors it again, the way a part is built up.
      commitShapes(nextShapes, copies.map((copy) => copy.id), mirrorCopyLabel(copies.length, side));
    },
    [commitShapes, hasSelection, selectedShapes, shapes],
  );

  const previewMirrorSelection = useCallback((side: MirrorSide) => {
    setMirrorPreviewAxis(side);
  }, []);

  const clearMirrorPreview = useCallback(() => {
    setMirrorPreviewAxis(null);
  }, []);

  const rebuildCircularPatternPreview = useCallback(
    (session: CircularPatternSession, sourceShapes: WorkplaneShape[]): WorkplaneShape[] | null => {
      const sourceIds = new Set(session.sourceIds);
      const sources = sourceShapes.filter((shape) => sourceIds.has(shape.id) && !shape.locked);
      if (!session.center || !sources.length || !(session.radius > 0)) return null;
      return circularPatternInstances(sources, session.center, session.count, {
        radius: session.radius,
        rotationOffset: session.rotation,
        turn: session.turn ?? 0,
        createId: circularPatternCopyId,
      });
    },
    [],
  );

  const cancelCircularPattern = useCallback(() => {
    circularPatternRef.current = null;
    setCircularPattern(null);
    setNotice("Circular pattern cancelled");
  }, []);

  const toggleCircularPattern = useCallback(() => {
    if (circularPattern) {
      cancelCircularPattern();
      return;
    }
    const patterned = selectedShapes.find((shape) => shape.patternFeature?.kind === "circular");
    if (patterned?.patternFeature?.circular) {
      const source = findPatternSource(shapesRef.current, patterned) ?? patterned;
      const circular = source.patternFeature?.circular;
      if (circular) {
        clearEditorToolSessions("circular");
        setCircularPattern({
          sourceIds: [source.id],
          pivotId: null,
          center: circular.center,
          radius: circular.radius,
          count: circular.count,
          rotation: clampCircularPatternRotation(circular.rotationOffset),
          preview: null,
          featureId: source.patternFeature?.id,
          editing: true,
        });
        setNotice("Edit circular pattern, then Update");
        return;
      }
    }
    const unlockedSelected = selectedShapes.filter((shape) => !shape.locked && !isConstructionShape(shape));
    if (!unlockedSelected.length) {
      setNotice("Select at least one unlocked shape to pattern");
      return;
    }
    const inOtherPattern = unlockedSelected.find((shape) => shape.patternFeature);
    if (inOtherPattern?.patternFeature) {
      setNotice(`"${inOtherPattern.name}" is already part of a ${inOtherPattern.patternFeature.kind} pattern. Dissolve that pattern first, then make the circular one.`);
      return;
    }
    clearEditorToolSessions("circular");
    const center = defaultCircularPatternCenter(unlockedSelected);
    const radius = circularPatternSuggestedRadius(unlockedSelected, center);
    const session: CircularPatternSession = {
      sourceIds: unlockedSelected.map((shape) => shape.id),
      pivotId: null,
      center,
      radius,
      count: CIRCULAR_PATTERN_DEFAULT_COUNT,
      rotation: 0,
      preview: null,
    };
    session.preview = rebuildCircularPatternPreview(session, shapesRef.current);
    setCircularPattern(session);
    setNotice("Circular pattern. Click the shape to turn around, or the workplane, to set the center.");
  }, [cancelCircularPattern, circularPattern, clearEditorToolSessions, rebuildCircularPatternPreview, selectedShapes]);

  const setCircularPatternCenter = useCallback(
    (center: CircularPatternCenter) => {
      setCircularPattern((current) => {
        if (!current) return current;
        // The radius stays as set: picking a center only moves the circle.
        const next: CircularPatternSession = {
          ...current,
          pivotId: null,
          center,
        };
        return { ...next, preview: rebuildCircularPatternPreview(next, shapesRef.current) };
      });
    },
    [rebuildCircularPatternPreview],
  );

  /**
   * A shape clicked during Round pattern becomes its centre: the copies turn around the middle
   * of that shape. Returns false when the click should fall through to the workplane.
   */
  const pickCircularPatternPivot = useCallback(
    (pickId: string) => {
      const current = circularPatternRef.current ?? circularPattern;
      if (!current) return false;
      if (resolveCircularPatternSourceId(pickId, current)) {
        setNotice("That is the shape being copied. Click another shape, or the workplane, to set the center");
        return true;
      }
      const pivot = shapesRef.current.find((shape) => shape.id === pickId && !shape.hidden);
      if (!pivot) return false;
      const center = { x: pivot.x, z: pivot.z };
      setCircularPattern((session) => {
        if (!session) return session;
        // The radius stays as set: picking a center only moves the circle.
        const next: CircularPatternSession = { ...session, pivotId: pivot.id, center };
        return { ...next, preview: rebuildCircularPatternPreview(next, shapesRef.current) };
      });
      setNotice(`Copies turn around the center of ${pivot.name}`);
      return true;
    },
    [circularPattern, rebuildCircularPatternPreview],
  );

  const patchCircularPatternCount = useCallback(
    (count: number) => {
      setCircularPattern((current) => {
        if (!current) return current;
        const next: CircularPatternSession = { ...current, count: clampCircularPatternCount(count) };
        return { ...next, preview: rebuildCircularPatternPreview(next, shapesRef.current) };
      });
    },
    [rebuildCircularPatternPreview],
  );

  const patchCircularPatternRadius = useCallback(
    (radius: number) => {
      setCircularPattern((current) => {
        if (!current) return current;
        const next: CircularPatternSession = { ...current, radius: clampCircularPatternRadius(radius) };
        return { ...next, preview: rebuildCircularPatternPreview(next, shapesRef.current) };
      });
    },
    [rebuildCircularPatternPreview],
  );

  const patchCircularPatternRotation = useCallback(
    (rotation: CircularPatternRotationStep) => {
      setCircularPattern((current) => {
        if (!current) return current;
        const next: CircularPatternSession = { ...current, rotation: clampCircularPatternRotation(rotation) };
        return { ...next, preview: rebuildCircularPatternPreview(next, shapesRef.current) };
      });
    },
    [rebuildCircularPatternPreview],
  );

  const patchCircularPatternTurn = useCallback(
    (turn: number) => {
      setCircularPattern((current) => {
        if (!current) return current;
        const next: CircularPatternSession = { ...current, turn: clampCircularPatternTurn(turn) };
        return { ...next, preview: rebuildCircularPatternPreview(next, shapesRef.current) };
      });
    },
    [rebuildCircularPatternPreview],
  );

  const applyCircularPattern = useCallback(() => {
    if (!circularPattern?.center || !circularPattern.preview?.length) return;
    const sourceIds = new Set(circularPattern.sourceIds);
    const sources = shapes.filter((shape) => sourceIds.has(shape.id));
    const params = {
      count: circularPattern.count,
      center: circularPattern.center,
      radius: circularPattern.radius,
      rotationOffset: circularPattern.rotation,
    };
    // Rebuild from the parts as they are now: a colour, size or turn changed while the panel was
    // open must not be undone by copies made before it.
    const fresh = rebuildCircularPatternPreview(circularPattern, shapes) ?? circularPattern.preview;
    let tagged: WorkplaneShape[] = [];
    for (const source of sources) {
      const featureId = circularPattern.featureId ?? patternFeatureId();
      const instances = fresh.filter((shape) => (
        shape.id === source.id || shape.id.startsWith(`${source.id}__circular_pattern__`)
      ));
      tagged = tagged.concat(tagCircularPatternInstances(instances.length ? instances : [source], source, params, featureId));
    }
    const nextShapes = circularPattern.editing && circularPattern.featureId
      ? replacePatternFeature(shapes, tagged, circularPattern.featureId)
      : withAppliedPattern(shapes, sourceIds, tagged, circularPattern.featureId);
    const wouldClamp = circularPatternWouldClamp(
      circularPattern.center,
      circularPattern.radius,
      circularPattern.count,
    );
    commitShapes(nextShapes, tagged.map((shape) => shape.id), circularPattern.editing ? `Circular pattern updated ×${circularPattern.count}` : `Circular pattern ×${circularPattern.count}`);
    setCircularPattern(null);
    if (wouldClamp) {
      setNotice("Circular pattern held some copies at the 10 m limit");
    }
  }, [circularPattern, commitShapes, rebuildCircularPatternPreview, shapes]);

  const rebuildLinearPatternPreview = useCallback((session: LinearPatternSession, sourceShapes: WorkplaneShape[]) => {
    const sourceIds = new Set(session.sourceIds);
    const sources = sourceShapes.filter((shape) => sourceIds.has(shape.id) && !shape.locked);
    if (!sources.length) return null;
    return linearPatternInstances(sources, session, session);
  }, []);

  const cancelLinearPattern = useCallback(() => {
    linearPatternRef.current = null;
    setLinearPattern(null);
    setNotice("Linear pattern cancelled");
  }, []);

  const toggleLinearPattern = useCallback(() => {
    if (linearPattern) {
      cancelLinearPattern();
      return;
    }
    const patterned = selectedShapes.find((shape) => shape.patternFeature?.kind === "linear");
    if (patterned?.patternFeature) {
      const source = findPatternSource(shapesRef.current, patterned) ?? patterned;
      const linear = source.patternFeature?.linear;
      if (linear) {
        clearEditorToolSessions("linear");
        const session: LinearPatternSession = {
          sourceIds: [source.id],
          countX: linear.countX,
          countZ: linear.countZ ?? 1,
          countY: linear.countY ?? 1,
          spacingX: linear.spacingX,
          spacingZ: linear.spacingZ,
          spacingY: linear.spacingY ?? linearPatternSuggestedSpacing([source], "y"),
          turn: linear.turn ?? 0,
          preview: null,
          featureId: source.patternFeature?.id,
          editing: true,
        };
        setLinearPattern({ ...session, preview: rebuildLinearPatternPreview(session, shapesRef.current) });
        setNotice("Edit linear pattern, then Update");
        return;
      }
    }
    const unlockedSelected = selectedShapes.filter((shape) => !shape.locked && !isConstructionShape(shape));
    if (!unlockedSelected.length) {
      setNotice("Select at least one unlocked shape for a linear pattern");
      return;
    }
    const inOtherPattern = unlockedSelected.find((shape) => shape.patternFeature);
    if (inOtherPattern?.patternFeature) {
      setNotice(`"${inOtherPattern.name}" is already part of a ${inOtherPattern.patternFeature.kind} pattern. Dissolve that pattern first, then make the linear one.`);
      return;
    }
    clearEditorToolSessions("linear");
    const session: LinearPatternSession = {
      sourceIds: unlockedSelected.map((shape) => shape.id),
      countX: LINEAR_PATTERN_DEFAULT_COUNT_X,
      countZ: LINEAR_PATTERN_DEFAULT_COUNT_Z,
      countY: LINEAR_PATTERN_DEFAULT_COUNT_Y,
      spacingX: linearPatternSuggestedSpacing(unlockedSelected, "x"),
      spacingZ: linearPatternSuggestedSpacing(unlockedSelected, "z"),
      spacingY: linearPatternSuggestedSpacing(unlockedSelected, "y"),
      preview: null,
    };
    setLinearPattern({ ...session, preview: rebuildLinearPatternPreview(session, shapesRef.current) });
    setNotice("Linear pattern: set counts and spacing, then Apply");
  }, [cancelLinearPattern, clearEditorToolSessions, linearPattern, rebuildLinearPatternPreview, selectedShapes]);

  const patchLinearPattern = useCallback((patch: Partial<LinearPatternSession>) => {
    setLinearPattern((current) => {
      if (!current) return current;
      const changedAxis = patch.countX !== undefined ? "countX" : patch.countZ !== undefined ? "countZ" : patch.countY !== undefined ? "countY" : null;
      const bounded = boundLinearPatternCounts(
        {
          countX: patch.countX ?? current.countX,
          countZ: patch.countZ ?? current.countZ,
          countY: patch.countY ?? current.countY,
        },
        changedAxis,
      );
      const next: LinearPatternSession = {
        ...current,
        ...patch,
        ...bounded,
        spacingX: patch.spacingX !== undefined ? clampLinearPatternSpacing(patch.spacingX) : current.spacingX,
        spacingZ: patch.spacingZ !== undefined ? clampLinearPatternSpacing(patch.spacingZ) : current.spacingZ,
        spacingY: patch.spacingY !== undefined ? clampLinearPatternSpacing(patch.spacingY) : current.spacingY,
        turn: patch.turn !== undefined ? clampLinearPatternTurn(patch.turn) : current.turn,
      };
      return { ...next, preview: rebuildLinearPatternPreview(next, shapesRef.current) };
    });
  }, [rebuildLinearPatternPreview]);

  const applyLinearPattern = useCallback(() => {
    if (!linearPattern?.preview?.length) return;
    const sourceIds = new Set(linearPattern.sourceIds);
    const sources = shapes.filter((shape) => sourceIds.has(shape.id));
    const params = {
      countX: linearPattern.countX,
      countZ: linearPattern.countZ,
      countY: linearPattern.countY,
      spacingX: linearPattern.spacingX,
      spacingZ: linearPattern.spacingZ,
      spacingY: linearPattern.spacingY,
      ...(linearPattern.turn ? { turn: linearPattern.turn } : {}),
    };
    const fresh = rebuildLinearPatternPreview(linearPattern, shapes) ?? linearPattern.preview;
    let tagged: WorkplaneShape[] = [];
    for (const source of sources) {
      const featureId = linearPattern.featureId ?? patternFeatureId();
      const instances = fresh.filter((shape) => (
        shape.id === source.id || shape.id.startsWith(`${source.id}__linear_pattern__`)
      ));
      tagged = tagged.concat(tagLinearPatternInstances(instances.length ? instances : [source], source, params, featureId));
    }
    const nextShapes = linearPattern.editing && linearPattern.featureId
      ? replacePatternFeature(shapes, tagged, linearPattern.featureId)
      : withAppliedPattern(shapes, sourceIds, tagged);
    const wouldClamp = linearPatternWouldClamp(sources, linearPattern, linearPattern);
    commitShapes(nextShapes, tagged.map((shape) => shape.id), linearPattern.editing ? `Linear pattern updated ×${tagged.length}` : `Linear pattern ×${tagged.length}`);
    setLinearPattern(null);
    if (wouldClamp) {
      setNotice("Linear pattern held some copies at the 10 m limit");
    }
  }, [commitShapes, linearPattern, rebuildLinearPatternPreview, shapes]);

  useEffect(() => {
    if (!linearPattern) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelLinearPattern();
      } else if (event.key === "Enter" && linearPattern.preview?.length) {
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (target?.closest("input, select, textarea, button, [contenteditable='true']")) return;
        event.preventDefault();
        applyLinearPattern();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [applyLinearPattern, cancelLinearPattern, linearPattern]);

  const linearPatternGeometryKey = useMemo(() => {
    if (!linearPattern) return "";
    return linearPattern.sourceIds
      .map((id) => {
        const shape = shapes.find((entry) => entry.id === id);
        if (!shape) return `${id}:gone`;
        return [
          id,
          shape.x,
          shape.z,
          shape.elevation ?? 0,
          shape.width ?? shape.size ?? 0,
          shape.depth ?? shape.size ?? 0,
          shape.height,
          shape.size ?? 0,
          shape.rotation ?? 0,
          shape.rotationX ?? 0,
          shape.rotationZ ?? 0,
        ].join(":");
      })
      .join("|");
  }, [linearPattern, shapes]);

  useEffect(() => {
    if (!linearPattern) return;
    const sourceIds = new Set(linearPattern.sourceIds);
    const sources = shapesRef.current.filter((shape) => sourceIds.has(shape.id));
    if (sources.length !== linearPattern.sourceIds.length || sources.some((shape) => shape.locked)) {
      setLinearPattern(null);
      setNotice("Linear pattern cancelled");
      return;
    }
    setLinearPattern((current) => {
      if (!current) return current;
      const preview = rebuildLinearPatternPreview(current, shapesRef.current);
      const samePreview =
        Boolean(current.preview && preview)
        && current.preview!.length === preview!.length
        && current.preview!.every((shape, index) => {
          const other = preview![index];
          return (
            shape.id === other.id
            && shape.x === other.x
            && shape.z === other.z
            && (shape.elevation ?? 0) === (other.elevation ?? 0)
          );
        });
      if (samePreview) return current;
      return { ...current, preview };
    });
  }, [
    linearPattern?.countX,
    linearPattern?.countY,
    linearPattern?.countZ,
    linearPattern?.sourceIds,
    linearPattern?.spacingX,
    linearPattern?.spacingY,
    linearPattern?.spacingZ,
    linearPatternGeometryKey,
    rebuildLinearPatternPreview,
  ]);

  const circularPatternGeometryKey = useMemo(() => {
    if (!circularPattern) return "";
    const ids = [...circularPattern.sourceIds];
    if (circularPattern.pivotId) ids.push(circularPattern.pivotId);
    return ids
      .map((id) => {
        const shape = shapes.find((entry) => entry.id === id);
        if (!shape) return `${id}:gone`;
        return [
          id,
          shape.x,
          shape.z,
          shape.elevation ?? 0,
          shape.width ?? shape.size ?? 0,
          shape.depth ?? shape.size ?? 0,
          shape.height,
          shape.size ?? 0,
          shape.radius ?? "",
          shape.rotation ?? 0,
          shape.rotationX ?? 0,
          shape.rotationZ ?? 0,
          shape.sides ?? "",
          shape.topRadius ?? "",
          shape.baseRadius ?? "",
        ].join(":");
      })
      .join("|");
  }, [circularPattern, shapes]);

  useEffect(() => {
    if (!circularPattern) return;
    const sourceIds = new Set(circularPattern.sourceIds);
    const sources = shapesRef.current.filter((shape) => sourceIds.has(shape.id));
    if (sources.length !== circularPattern.sourceIds.length || sources.some((shape) => shape.locked)) {
      setCircularPattern(null);
      setNotice("Circular pattern cancelled");
      return;
    }

    let center = circularPattern.center;
    if (!center) return;

    setCircularPattern((current) => {
      if (!current) return current;
      const next: CircularPatternSession = { ...current, center };
      const preview = rebuildCircularPatternPreview(next, shapesRef.current);
      const sameCenter =
        current.center
        && Math.abs(current.center.x - center!.x) < 1e-9
        && Math.abs(current.center.z - center!.z) < 1e-9;
      const samePreview =
        Boolean(current.preview && preview)
        && current.preview!.length === preview!.length
        && current.preview!.every((shape, index) => {
          const other = preview![index];
          return (
            shape.id === other.id
            && shape.x === other.x
            && shape.z === other.z
            && (shape.elevation ?? 0) === (other.elevation ?? 0)
            && (shape.width ?? shape.size) === (other.width ?? other.size)
            && (shape.depth ?? shape.size) === (other.depth ?? other.size)
            && shape.height === other.height
            && (shape.size ?? 0) === (other.size ?? 0)
            && (shape.radius ?? 0) === (other.radius ?? 0)
            && (shape.rotation ?? 0) === (other.rotation ?? 0)
            && (shape.rotationX ?? 0) === (other.rotationX ?? 0)
            && (shape.rotationZ ?? 0) === (other.rotationZ ?? 0)
            && (shape.sides ?? 0) === (other.sides ?? 0)
          );
        });
      if (sameCenter && samePreview) return current;
      // Keep center object identity when values are unchanged so viewport effects stay quiet.
      return {
        ...next,
        center: sameCenter ? current.center : center,
        preview,
      };
    });
  }, [
    circularPattern?.count,
    circularPattern?.radius,
    circularPattern?.rotation,
    circularPattern?.sourceIds,
    circularPatternGeometryKey,
    rebuildCircularPatternPreview,
  ]);

  useEffect(() => {
    if (!circularPattern) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelCircularPattern();
      } else if (event.key === "Enter" && circularPattern.center && circularPattern.preview?.length) {
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (target?.closest("input, select, textarea, button, [contenteditable='true']")) return;
        event.preventDefault();
        applyCircularPattern();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [applyCircularPattern, cancelCircularPattern, circularPattern]);

  useEffect(() => {
    if (!alignMode && !mirrorMode && !faceSnap && !layFlat && !dropSurface) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (alignMode) {
        setAlignMode(false);
        setAlignPreview(null);
        setNotice("Align cancelled");
      }
      if (mirrorMode) {
        setMirrorMode(false);
        setMirrorPreviewAxis(null);
        setNotice("Mirror cancelled");
      }
      if (faceSnap) {
        setFaceSnap(null);
        setNotice("Snap cancelled");
      }
      if (layFlat) {
        setLayFlat(false);
        setNotice("Lay flat cancelled");
      }
      if (dropSurface) {
        setDropSurface(false);
        setNotice("Drop cancelled");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [alignMode, dropSurface, faceSnap, layFlat, mirrorMode]);

  const postToCadModifierWorker = (request: CadModifierWorkerPayload, requestId: number, transfer: Transferable[] = []) => {
    const worker = cadModifierWorkerRef.current ?? cadModifierWorkerRestartRef.current();
    if (!worker) return false;
    try {
      worker.postMessage({ ...request, requestId } as CadModifierWorkerRequest, transfer);
      return true;
    } catch {
      // Do not retry with the same transfer list — ArrayBuffers are neutered after a failed postMessage.
      worker.terminate();
      if (cadModifierWorkerRef.current === worker) cadModifierWorkerRef.current = null;
      return false;
    }
  };

  const sendCadModifierRequest = (request: CadModifierWorkerPayload, requestId: number, transfer: Transferable[] = []) => {
    // Hollow stays on the browser kernel: on some parts (a plate with a hole through
    // the open face) the desktop build of OCCT refuses the offset the browser accepts.
    // enginesParity.test.ts compares the two; route Hollow here once they agree.
    const shellActive = Boolean(shellSessionRef.current);
    if (!shellActive && nativeCadModifierCanHandle(request, cadModifierNativeLiveRef.current)) {
      // The desktop engine could not answer. A prepare simply moves to the browser kernel.
      // Any later request belonged to the desktop session, which the browser kernel never
      // saw, so the tool is reset with a plain message instead of a confusing one.
      const nativeMissed = () => {
        cadModifierNativeLiveRef.current = false;
        if (request.type === "dispose") return;
        if (request.type !== "prepare") {
          cadModifierDispatchRef.current({
            type: "error",
            requestId,
            message: "Mintr's geometry engine stopped. Open the tool again to carry on.",
            resetSession: true,
          });
          return;
        }
        if (!postToCadModifierWorker(request, requestId, transfer)) {
          cadModifierDispatchRef.current({
            type: "error",
            requestId,
            message: cadModifierWorkerFailureMessage(),
            resetSession: true,
          });
        }
      };
      void requestNativeCadModifier(request, requestId, cadModifierRequestTimeoutMs()).then((reply) => {
        if (!reply || reply.fallback) {
          nativeMissed();
          return;
        }
        if (request.type === "prepare") {
          // A prepare reply that lands after the session was invalidated (and a
          // dispose already sent) must not mark the native session live again:
          // later fillet/pushPull calls would address a kernel scene that is gone.
          if (requestId !== cadModifierPrepareRef.current) {
            void requestNativeCadModifier({ type: "dispose" }, requestId, 4000);
            return;
          }
          cadModifierNativeLiveRef.current = true;
        }
        if (request.type === "dispose") cadModifierNativeLiveRef.current = false;
        cadModifierDispatchRef.current(mapNativeCadModifierReply(
          reply,
          requestId,
          request.type === "pushPull" ? "pushPull" : "fillet",
        ));
      }).catch(nativeMissed);
      return true;
    }
    return postToCadModifierWorker(request, requestId, transfer);
  };

  const postCadModifierRequest = useCallback((request: CadModifierWorkerPayload, transfer: Transferable[] = []) => {
    const requestId = cadModifierRequestRef.current + 1;
    cadModifierRequestRef.current = requestId;
    if (!sendCadModifierRequest(request, requestId, transfer)) return null;
    return requestId;
  }, []);

  const postCadModifierRequestAsync = useCallback((request: CadModifierWorkerPayload, transfer: Transferable[] = [], timeoutMs = 20000) => {
    const requestId = cadModifierRequestRef.current + 1;
    cadModifierRequestRef.current = requestId;
    // The engine drops a prepare reply that is not the current prepare (it belongs to a
    // closed tool), so a scripted prepare (MCP, re-applied fillets, step replay) must be it.
    if (request.type === "prepare") cadModifierPrepareRef.current = requestId;
    return new Promise<CadModifierWorkerResponse>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        if (!cadModifierPendingRef.current.has(requestId)) return;
        const pendingRequests = [...cadModifierPendingRef.current.values()];
        cadModifierPendingRef.current.clear();
        pendingRequests.forEach((pending) => window.clearTimeout(pending.timer));
        cadModifierWorkerRef.current?.terminate();
        cadModifierWorkerRef.current = null;
        cadModifierNativeLiveRef.current = false;
        const invalidationId = cadModifierRequestRef.current + 1;
        cadModifierRequestRef.current = invalidationId;
        cadModifierLatestPreviewRef.current = invalidationId;
        cadModifierPrepareRef.current = invalidationId;
        cadModifierBaseShapeRef.current = null;
        cadModifierBaseFingerprintRef.current = "";
        cadModifierSourcePartsRef.current = [];
        cadModifierEditBeforeRef.current = null;
        edgePreviewShapeRef.current = null;
        edgePreviewSmoothRef.current = false;
        edgeRefineRequestRef.current = null;
        setEdgeModifier(null);
        cadModifierWorkerRestartRef.current();
        pendingRequests.forEach((pending) => pending.reject(new Error("Timed out waiting for the CAD worker; the worker was restarted")));
      }, timeoutMs);
      cadModifierPendingRef.current.set(requestId, { resolve, reject, timer });
      if (!sendCadModifierRequest(request, requestId, transfer)) {
        window.clearTimeout(timer);
        cadModifierPendingRef.current.delete(requestId);
        reject(new Error("The CAD worker is not ready"));
      }
    });
  }, []);

  const cancelEdgeModifier = useCallback(() => {
    invalidateCadModifierSession();
    setNotice("Edge modifier cancelled");
  }, [invalidateCadModifierSession]);

  /**
   * `stepId` opens that recorded fillet or chamfer (from the Parts tree) on the part as it was
   * just before it; the steps after it are put back when the edit is applied. Without it the
   * newest step reopens when it is this tool's.
   */
  const startEdgeModifier = useCallback(async (kind: CadModifierKind, historyIndex?: number, stepId?: string) => {
    if (selectedShapes.length !== 1 || !selectedShape || selectedShape.locked || selectedShape.hole) {
      setNotice(`Select one unlocked solid to ${kind}`);
      return;
    }
    invalidateCadModifierSession();
    const history = selectedShape.edgeTreatmentHistory ?? [];
    const indexed = historyIndex === undefined ? null : history[historyIndex];
    if (historyIndex !== undefined && (!indexed || indexed.feature.kind !== kind)) {
      setNotice("This edge feature has no stored edit history");
      return;
    }
    // A part that rebuilds from its steps reopens its newest step when that is this tool's;
    // older parts reopen their newest fillet or chamfer from the copy kept before it.
    const fromSteps = stepsReplaceSnapshots(selectedShape);
    const editEntry = fromSteps ? null : indexed ?? lastEditableEdgeTreatment(selectedShape, kind);
    let workingShape = editEntry ? restoreShapeBeforeEdgeTreatment(selectedShape, editEntry) : selectedShape;
    let editRecipe = editEntry?.feature;
    let editStep: EdgeModifierSession["editStep"];
    let laterSteps: PartFeature[] | null = null;
    const steps = selectedShape.features ?? [];
    const stepIndex = stepId !== undefined
      ? steps.findIndex((step) => step.id === stepId)
      : historyIndex === undefined ? steps.length - 1 : -1;
    const step = fromSteps && stepIndex >= 0 ? steps[stepIndex] : undefined;
    if (step && step.kind === kind && (stepId !== undefined || (!step.suppressed && !step.failed))) {
      setNotice(stepIndex === steps.length - 1 ? `Opening the last ${kind}` : `Opening this ${kind}`);
      try {
        const before = await partWithStepsRef.current(selectedShape, stepIndex);
        if (before) {
          workingShape = before;
          editStep = step;
          editRecipe = edgeTreatmentsForSteps([{ ...step, suppressed: undefined, failed: undefined }], selectedShape)?.[0];
          laterSteps = steps.slice(stepIndex + 1);
        }
      } catch {
        // Opens as a new fillet or chamfer on the part as it is.
      }
      invalidateCadModifierSession();
      if (shapesRef.current.find((shape) => shape.id === selectedShape.id) !== selectedShape) return;
    }
    cadModifierEditBeforeRef.current = editRecipe ? workingShape : null;
    cadModifierLaterStepsRef.current = editRecipe && laterSteps?.length ? laterSteps : null;
    const appliedEdgeTreatmentCount = edgeTreatmentFeatureCount(workingShape);
    const hasAppliedEdgeTreatment = Boolean(workingShape.importedMesh && workingShape.edgeTreatments?.length);
    const sourceParts = edgeTreatmentSourceParts(workingShape, {
      keepResultMesh: hasAppliedEdgeTreatment,
      ignoreThreads: true,
    });
    const partInputs = sourceParts.map(modifierPartInput);
    const triangleCount = partInputs.reduce((total, part) => total + (part.mesh?.faces.length ?? 0), 0);
    if (modifierInputsLackSurface(partInputs)) {
      setNotice("The selected object has no printable surface");
      return;
    }
    if (triangleCount > 180_000) {
      setNotice("This mesh is too dense for interactive edge treatment. Simplify it below 180,000 triangles first.");
      return;
    }
    const defaultAmount = Math.max(MIN_EDGE_MODIFIER_AMOUNT, Math.min(1, shapeWidth(workingShape) / 6, shapeDepth(workingShape) / 6, workingShape.height / 6));
    cadModifierBaseShapeRef.current = selectedShape;
    cadModifierBaseFingerprintRef.current = projectShapesFingerprint([selectedShape]);
    cadModifierSourcePartsRef.current = sourceParts;
    clearEditorToolSessions("fillet");
    flushSync(() => {
      setEdgeModifier({
        kind,
        edges: [],
        selectedEdgeIds: [],
        amount: editRecipe?.amount ?? defaultAmount,
        sharpAngle: editRecipe?.sharpAngle ?? 12,
        chamferAngle: editRecipe?.chamferAngle ?? 45,
        filletProfile: normalizeFilletProfile(editRecipe?.filletProfile),
        quality: modifierPreviewQualityForDisplay(workspaceSettingsRef.current.displayQuality),
        tangentChain: true,
        preserveEdgeSize: (selectedShape.edgeResizeMode ?? "preserve") === "preserve",
        busy: true,
        prepared: false,
        error: null,
        preview: null,
        componentPreviews: [],
        editRecipe,
        editStep,
      });
      const newerCount = historyIndex === undefined ? 0 : Math.max(0, history.length - historyIndex - 1);
      setNotice(editRecipe
        ? (newerCount > 0
          ? `Editing this ${kind} also removes ${newerCount} newer edge feature${newerCount === 1 ? "" : "s"}`
          : `Editing existing ${kind}`)
        : containsHelicalThreadSolid(workingShape)
          ? `Preparing ${kind} without thread geometry`
          : `Preparing ${kind} edges in the CAD worker`);
    });
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 0);
    });
    const parts: CadModifierMeshPart[] = partInputs.map(cadModifierPartFromInput);
    const prepareRequestId = postCadModifierRequest({
      type: "prepare",
      parts,
      sharpAngle: 12,
      suppressTreatmentDetailEdges: appliedEdgeTreatmentCount > 0,
    }, parts.flatMap((part) => part.positions && part.indices ? [part.positions.buffer, part.indices.buffer] : []));
    if (prepareRequestId === null) {
      // The edge modifier panel renders this same error — skip the redundant toast.
      const message = cadModifierWorkerFailureMessage();
      setEdgeModifier((current) => current ? { ...current, busy: false, prepared: false, error: message } : current);
      return;
    }
    cadModifierPrepareRef.current = prepareRequestId;
    armCadModifierWatchdog(prepareRequestId, "prepare");
  }, [armCadModifierWatchdog, clearEditorToolSessions, invalidateCadModifierSession, postCadModifierRequest, selectedShape, selectedShapes.length]);

  /**
   * `options.step` reopens that recorded hollow (from the Parts tree) on the part as it was just
   * before it, with the wall and openings it was made with; the steps after it are put back
   * when the edit is applied.
   */
  const startShell = useCallback(async (options?: { step?: Extract<PartFeature, { kind: "hollow" }> }) => {
    if (selectedShapes.length !== 1 || !selectedShape || selectedShape.locked || selectedShape.hole) {
      setNotice("Select one unlocked solid to hollow");
      return;
    }
    invalidateCadModifierSession();
    const step = options?.step?.kind === "hollow" ? options.step : undefined;
    const steps = selectedShape.features ?? [];
    const stepIndex = step ? steps.findIndex((entry) => entry.id === step.id) : -1;
    let workingShape = selectedShape;
    let laterSteps: PartFeature[] | null = null;
    if (step && stepIndex >= 0 && stepsReplaceSnapshots(selectedShape)) {
      setNotice("Opening this hollow");
      try {
        const before = await partWithStepsRef.current(selectedShape, stepIndex);
        if (before) {
          workingShape = before;
          laterSteps = steps.slice(stepIndex + 1);
        }
      } catch {
        // Opens as a new hollow on the part as it is.
      }
      invalidateCadModifierSession();
      if (shapesRef.current.find((shape) => shape.id === selectedShape.id) !== selectedShape) return;
    }
    const editing = workingShape !== selectedShape;
    const sourceParts = edgeTreatmentSourceParts(workingShape);
    const partInputs = sourceParts.map(modifierPartInput);
    const triangleCount = partInputs.reduce((total, part) => total + (part.mesh?.faces.length ?? 0), 0);
    if (modifierInputsLackSurface(partInputs)) {
      setNotice("The selected object has no printable surface");
      return;
    }
    if (triangleCount > 180_000) {
      setNotice("This mesh is too dense to hollow. Simplify it below 180,000 triangles first.");
      return;
    }
    const maxWall = shellMaxThickness(
      { width: shapeWidth(workingShape), depth: shapeDepth(workingShape), height: workingShape.height },
      ["top"],
    );
    cadModifierBaseShapeRef.current = selectedShape;
    cadModifierBaseFingerprintRef.current = projectShapesFingerprint([selectedShape]);
    cadModifierSourcePartsRef.current = sourceParts;
    clearEditorToolSessions("fillet");
    cadModifierEditBeforeRef.current = editing ? workingShape : null;
    cadModifierLaterStepsRef.current = editing && laterSteps?.length ? laterSteps : null;
    const session = {
      thickness: editing && step ? step.thickness : Math.min(2, maxWall),
      corners: editing && step ? step.corners : "sharp" as const,
      cornerRadius: editing && step ? step.cornerRadius : Math.min(2, maxWall),
      openings: editing && step ? [...step.openings] : ["top"] as Array<"top" | "bottom" | "front" | "back" | "left" | "right">,
      busy: true,
      prepared: false,
      error: null,
      preview: null,
    };
    shellSessionRef.current = session;
    setShellSession(session);
    setNotice("Preparing hollow in the CAD worker");
    const parts: CadModifierMeshPart[] = partInputs.map(cadModifierPartFromInput);
    const prepareRequestId = postCadModifierRequest({
      type: "prepare",
      parts,
      sharpAngle: 12,
    }, parts.flatMap((part) => part.positions && part.indices ? [part.positions.buffer, part.indices.buffer] : []));
    if (prepareRequestId === null) {
      const message = cadModifierWorkerFailureMessage();
      setShellSession((current) => current ? { ...current, busy: false, prepared: false, error: message } : current);
      return;
    }
    cadModifierPrepareRef.current = prepareRequestId;
    armCadModifierWatchdog(prepareRequestId, "prepare");
  }, [armCadModifierWatchdog, clearEditorToolSessions, invalidateCadModifierSession, postCadModifierRequest, selectedShape, selectedShapes.length]);

  const startFace = useCallback(() => {
    if (selectedShapes.length !== 1 || !selectedShape || selectedShape.locked || selectedShape.hole) {
      setNotice("Select one unlocked solid to use Face");
      return;
    }
    invalidateCadModifierSession();
    const sourceParts = edgeTreatmentSourceParts(selectedShape);
    const partInputs = sourceParts.map(modifierPartInput);
    const triangleCount = partInputs.reduce((total, part) => total + (part.mesh?.faces.length ?? 0), 0);
    if (modifierInputsLackSurface(partInputs)) {
      setNotice("The selected object has no printable surface");
      return;
    }
    if (triangleCount > 180_000) {
      setNotice("This mesh is too dense for Face. Simplify it below 180,000 triangles first.");
      return;
    }
    cadModifierBaseShapeRef.current = selectedShape;
    cadModifierBaseFingerprintRef.current = projectShapesFingerprint([selectedShape]);
    cadModifierSourcePartsRef.current = sourceParts;
    clearEditorToolSessions("fillet");
    const session = {
      shapeId: selectedShape.id,
      faces: [] as CadPlanarFace[],
      hoverFaceId: null as number | null,
      selectedFaceId: null as number | null,
      kept: [] as FaceDraft[],
      direction: "out" as const,
      inset: 0,
      cornerRadius: 0,
      depth: 2,
      smooth: true,
      separate: false,
      joinThrough: false,
      busy: true,
      prepared: false,
      error: null as string | null,
    };
    faceSessionRef.current = session;
    setFaceSession(session);
    setFaceCutPreview(null);
    setNotice("Reading faces");
    const parts: CadModifierMeshPart[] = partInputs.map(cadModifierPartFromInput);
    const prepareRequestId = postCadModifierRequest({
      type: "prepare",
      parts,
      sharpAngle: 12,
    }, parts.flatMap((part) => part.positions && part.indices ? [part.positions.buffer, part.indices.buffer] : []));
    if (prepareRequestId === null) {
      const message = cadModifierWorkerFailureMessage();
      setFaceSession((current) => current ? { ...current, busy: false, prepared: false, error: message } : current);
      return;
    }
    cadModifierPrepareRef.current = prepareRequestId;
    armCadModifierWatchdog(prepareRequestId, "prepare");
  }, [armCadModifierWatchdog, clearEditorToolSessions, invalidateCadModifierSession, postCadModifierRequest, selectedShape, selectedShapes.length]);

  const cancelFace = useCallback(() => {
    invalidateCadModifierSession();
    setNotice("Pad/Pocket cancelled");
  }, [invalidateCadModifierSession]);

  const applyFace = useCallback(() => {
    const session = faceSessionRef.current;
    const host = session ? shapesRef.current.find((shape) => shape.id === session.shapeId) : null;
    if (!session || !host) {
      setNotice("Click a flat face first");
      return;
    }
    if (cadApplyBusyRef.current) return;
    const selected = session.selectedFaceId === null
      ? null
      : session.faces.find((entry) => entry.id === session.selectedFaceId);
    const current = selected && session.selectedFaceId !== null
      ? {
        faceId: session.selectedFaceId,
        direction: session.direction,
        inset: session.inset,
        cornerRadius: Math.min(
          session.cornerRadius,
          faceCornerRadiusLimit(selected.points, selected.origin, selected.normal, session.inset),
        ),
        depth: session.depth,
        smooth: session.smooth,
      }
      : null;
    const drafts = joinedFaceDrafts(
      host,
      session.faces,
      faceDraftsToBuild(session.kept, current),
      session.joinThrough,
    );
    if (drafts.length === 0) {
      setNotice("Click a flat face first");
      return;
    }
    const built = drafts.map((draft) => {
      const face = session.faces.find((entry) => entry.id === draft.faceId);
      return { draft, built: face ? buildFaceBody({ host, face, ...draft }) : null };
    });
    const failed = built.find((entry) => !entry.built?.shape);
    if (failed) {
      setFaceSession((currentSession) => currentSession ? {
        ...currentSession,
        error: failed.built?.error ?? "Click a flat face first",
      } : currentSession);
      return;
    }
    cadApplyBusyRef.current = true;
    setFaceSession((currentSession) => currentSession ? { ...currentSession, busy: true, error: null } : currentSession);
    const notice = faceApplyNotice(session.separate, drafts);
    void (async () => {
      try {
        const prisms = [];
        for (const entry of built) {
          const shape = entry.built!.shape!;
          const exact = await withExactSketchExtrusionSolid(shape, entry.built!.depth, { cutIntoFace: false });
          let prism = exact.cadBrep || exact.importedMesh?.brepStep ? exact : shape;
          if (entry.draft.direction === "in" && !prism.cadBrep && !prism.importedMesh?.brepStep) {
            prism = { ...prism, sketchProfile: undefined, sketchPlane: undefined, sketchDoc: undefined, sketchFinish: undefined };
          }
          prisms.push({
            ...prism,
            name: entry.draft.direction === "in" ? "Pocket" : "Pad",
            color: host.color,
            solidColor: host.solidColor || host.color,
            hole: entry.draft.direction === "in",
          });
        }
        if (session.separate) {
          commitShapes([...shapesRef.current, ...prisms], prisms[prisms.length - 1].id, notice);
        } else {
          const pads = prisms.filter((prism) => !prism.hole).map((prism) => withHoleMode(prism, false, host.color));
          const pockets = prisms.filter((prism) => prism.hole);
          let grouped = pads.length > 0
            ? await buildGroupedShapeFromSelection([withHoleMode(host, false), ...pads])
            : null;
          if (pads.length > 0 && !grouped?.group) {
            setFaceSession((currentSession) => currentSession ? { ...currentSession, busy: false } : currentSession);
            setNotice(grouped?.failureNotice || "Could not add that face. The body was left as it is.");
            return;
          }
          if (pockets.length > 0) {
            const base = grouped?.group ?? withHoleMode(host, false);
            grouped = await buildGroupedShapeFromSelection([withHoleMode(base, false), ...pockets]);
            if (!grouped.group) {
              setFaceSession((currentSession) => currentSession ? { ...currentSession, busy: false } : currentSession);
              setNotice(grouped.failureNotice || "Could not add that face. The body was left as it is.");
              return;
            }
          }
          const linked = asPreservedCsgBody(host, grouped!.group!);
          commitShapes(
            shapesRef.current.filter((shape) => shape.id !== host.id).concat(linked),
            linked.id,
            notice,
          );
          flashCadApply(linked.id);
        }
        invalidateCadModifierSession();
        setNotice(notice);
      } catch (error) {
        setFaceSession((currentSession) => currentSession ? {
          ...currentSession,
          busy: false,
          error: error instanceof Error && error.message ? error.message : "Could not create that face",
        } : currentSession);
      } finally {
        cadApplyBusyRef.current = false;
      }
    })();
  }, [commitShapes, invalidateCadModifierSession]);

  const keepFaceForAnother = useCallback(() => {
    const session = faceSessionRef.current;
    const host = session ? shapesRef.current.find((shape) => shape.id === session.shapeId) : null;
    const face = session?.faces.find((entry) => entry.id === session.selectedFaceId);
    if (!session || !host || !face || session.selectedFaceId === null) return;
    const cornerRadius = Math.min(
      session.cornerRadius,
      faceCornerRadiusLimit(face.points, face.origin, face.normal, session.inset),
    );
    const draft: FaceDraft = {
      faceId: face.id,
      direction: session.direction,
      inset: session.inset,
      cornerRadius,
      depth: session.depth,
      smooth: session.smooth,
    };
    const built = buildFaceBody({ host, face, ...draft });
    if (!built.shape) {
      setFaceSession((current) => current ? { ...current, error: built.error } : current);
      return;
    }
    setFaceSession((current) => {
      if (!current || current.selectedFaceId !== face.id) return current;
      // Every kept face carries the settings shown in the panel, so the body
      // built between picks is the one the preview showed.
      return {
        ...current,
        kept: faceDraftsToBuild(current.kept, draft),
        selectedFaceId: null,
        error: null,
      };
    });
    setNotice("Click the next flat face. It uses these same settings.");
  }, []);

  /**
   * `options.step` reopens that recorded push or pull (from the Parts tree) on the part as it
   * was just before it, with its face picked and its distance set; the steps after it are put
   * back when the edit is applied.
   */
  const startPushPull = useCallback(async (options?: { step?: Extract<PartFeature, { kind: "pushPull" }> }) => {
    if (selectedShapes.length !== 1 || !selectedShape || selectedShape.locked || selectedShape.hole) {
      setNotice("Select one unlocked solid to Push Pull");
      return;
    }
    const step = options?.step?.kind === "pushPull" ? options.step : undefined;
    const steps = selectedShape.features ?? [];
    const stepIndex = step ? steps.findIndex((entry) => entry.id === step.id) : -1;
    let workingShape = selectedShape;
    let laterSteps: PartFeature[] | null = null;
    if (step && stepIndex >= 0 && stepsReplaceSnapshots(selectedShape)) {
      invalidateCadModifierSession();
      setNotice(`Opening this ${step.distance < 0 ? "push" : "pull"}`);
      try {
        const before = await partWithStepsRef.current(selectedShape, stepIndex);
        if (before) {
          workingShape = before;
          laterSteps = steps.slice(stepIndex + 1);
        }
      } catch {
        // Opens as a new push or pull on the part as it is.
      }
      invalidateCadModifierSession();
      if (shapesRef.current.find((shape) => shape.id === selectedShape.id) !== selectedShape) return;
    }
    const editing = workingShape !== selectedShape;
    const sourceParts = pushPullSourceParts(workingShape);
    const hasCad = sourceParts.some((part) => Boolean(cadModifierPrimitiveForShape(part) || part.cadBrep || part.importedMesh?.brepStep));
    if (!hasCad) {
      setNotice("Push Pull needs an exact CAD body. Group CAD parts first.");
      return;
    }
    invalidateCadModifierSession();
    const partInputs = sourceParts.map(modifierPartInput);
    const triangleCount = partInputs.reduce((total, part) => total + (part.mesh?.faces.length ?? 0), 0);
    if (modifierInputsLackSurface(partInputs)) {
      setNotice("The selected object has no printable surface");
      return;
    }
    cadModifierBaseShapeRef.current = selectedShape;
    cadModifierBaseFingerprintRef.current = projectShapesFingerprint([selectedShape]);
    cadModifierSourcePartsRef.current = sourceParts;
    clearEditorToolSessions("fillet");
    cadModifierEditBeforeRef.current = editing ? workingShape : null;
    cadModifierLaterStepsRef.current = editing && laterSteps?.length ? laterSteps : null;
    pushPullEditStepRef.current = editing && step ? step : null;
    const session = {
      faces: [] as CadPlanarFace[],
      selectedFaceId: null as number | null,
      hoverFaceId: null as number | null,
      distance: 0,
      dragging: false,
      settling: false,
      ghostOpacity: 1,
      busy: true,
      prepared: false,
      error: null as string | null,
      preview: null as WorkplaneShape | null,
    };
    pushPullSessionRef.current = session;
    setPushPullSession(session);
    setNotice("Drag a flat face");
    const parts: CadModifierMeshPart[] = partInputs.map(cadModifierPartFromInput);
    const prepareRequestId = postCadModifierRequest({
      type: "prepare",
      parts,
      sharpAngle: 12,
    }, parts.flatMap((part) => part.positions && part.indices ? [part.positions.buffer, part.indices.buffer] : []));
    if (prepareRequestId === null) {
      const message = cadModifierWorkerFailureMessage();
      setPushPullSession((current) => current ? { ...current, busy: false, prepared: false, error: message } : current);
      return;
    }
    cadModifierPrepareRef.current = prepareRequestId;
    armCadModifierWatchdog(prepareRequestId, "prepare");
  }, [armCadModifierWatchdog, clearEditorToolSessions, invalidateCadModifierSession, postCadModifierRequest, selectedShape, selectedShapes.length]);

  const prepareCadModifierForMcp = useCallback(async (shape: WorkplaneShape, sharpAngle: number) => {
    if (shape.locked || shape.hole) {
      throw new Error("Select one unlocked solid object for edge treatment");
    }
    const appliedEdgeTreatmentCount = edgeTreatmentFeatureCount(shape);
    const hasAppliedEdgeTreatment = Boolean(shape.importedMesh && shape.edgeTreatments?.length);
    const sourceParts = edgeTreatmentSourceParts(shape, {
      keepResultMesh: hasAppliedEdgeTreatment,
      ignoreThreads: true,
    });
    const partInputs = sourceParts.map(modifierPartInput);
    const triangleCount = partInputs.reduce((total, part) => total + (part.mesh?.faces.length ?? 0), 0);
    if (modifierInputsLackSurface(partInputs)) {
      throw new Error("The selected object has no printable surface");
    }
    if (triangleCount > 180_000) {
      throw new Error("This mesh is too dense for interactive edge treatment. Simplify it below 180,000 triangles first.");
    }
    const parts: CadModifierMeshPart[] = partInputs.map(cadModifierPartFromInput);
    const transfer = parts.flatMap((part) => part.positions && part.indices ? [part.positions.buffer as Transferable, part.indices.buffer as Transferable] : []);
    const response = await postCadModifierRequestAsync({
      type: "prepare",
      parts,
      sharpAngle,
      suppressTreatmentDetailEdges: appliedEdgeTreatmentCount > 0,
    }, transfer);
    if (response.type !== "ready") {
      throw new Error("The CAD worker did not return an edge list");
    }
    return { response, sourceParts };
  }, [postCadModifierRequestAsync]);

  const applyCadModifierForMcp = useCallback(async (
    shape: WorkplaneShape,
    params: Record<string, unknown>,
  ) => {
    invalidateCadModifierSession();
    const sourceFingerprint = projectShapesFingerprint([shape]);
    const sourceProjectId = projectInfoRef.current.projectId;
    const kind: CadModifierKind = params.kind === "fillet" ? "fillet" : "chamfer";
    const sharpAngle = Math.max(1, Math.min(CAD_MODIFIER_MAX_SHARP_ANGLE, mcpNumber(params.sharpAngle, 25)));
    const amount = Math.max(MIN_EDGE_MODIFIER_AMOUNT, mcpNumber(params.amount, 1));
    const chamferAngle = Math.max(5, Math.min(85, mcpNumber(params.chamferAngle, 45)));
    const filletProfile = kind === "fillet" ? normalizeFilletProfile(params.filletProfile) : "round";
    const quality: CadModifierQuality = params.quality === "draft" || params.quality === "fine" ? params.quality : "standard";
    const preserveEdgeSize = typeof params.preserveEdgeSize === "boolean" ? params.preserveEdgeSize : shape.edgeResizeMode === "preserve";
    const { response, sourceParts } = await prepareCadModifierForMcp(shape, sharpAngle);
    const selectableIds = response.edges.filter((edge) => selectableCadModifierEdge(edge, sharpAngle)).map((edge) => edge.id);
    const query = params.query === undefined ? undefined : parseEdgeQuery(params.query);
    if (query && (params.edgeIds !== undefined || params.allEdges)) throw Error("Use a query or edge IDs, not both.");
    const matches = query && resolveEdgeQuery(query, response.edges, response.edges.filter(e => selectableCadModifierEdge(e, sharpAngle)), response.planarFaces ?? []);
    if (query && !matches) throw Error("The requested edges did not match uniquely. Inspect the current part again.");
    const requestedIds = matches ?? mcpNumberArray(params.edgeIds);
    const selectedEdgeIds = params.edgeIds === "all" || params.allEdges === true ? selectableIds : requestedIds.filter((edgeId) => selectableIds.includes(edgeId));
    const missingIds = requestedIds.filter((edgeId) => !selectableIds.includes(edgeId));
    if (selectedEdgeIds.length === 0) {
      throw new Error("Select at least one valid highlighted edge ID");
    }
    if (missingIds.length > 0) {
      throw new Error(`These edge IDs are not selectable at the current threshold: ${missingIds.join(", ")}`);
    }
    const previewResponse = await postCadModifierRequestAsync({
      type: "preview",
      kind,
      edgeIds: selectedEdgeIds,
      amount,
      quality,
      chamferAngle,
      filletProfile,
    }, [], 30000);
    if (previewResponse.type !== "preview") {
      throw new Error("The CAD worker did not return an edge preview");
    }
    let meshResponse = previewResponse;
    try {
      const refined = await postCadModifierRequestAsync({
        type: "refine",
        ...curvedDisplayTessellation(amount, curveSidesForShape(shape)),
      }, [], 30000);
      if (refined.type === "preview") meshResponse = refined;
    } catch {
      meshResponse = previewResponse;
    }
    let brep = meshResponse.brep || previewResponse.brep;
    if (!brep) {
      const exact = await postCadModifierRequestAsync({ type: "finalize" }, [], 30000);
      if (exact.type === "previewBrep" && exact.brep) brep = exact.brep;
    }
    const rawPreview = shapeFromCadMesh(shape, meshResponse.positions, meshResponse.normals, meshResponse.indices, brep, meshResponse.step ?? previewResponse.step);
    if (!rawPreview) {
      throw new Error("The CAD kernel returned an empty edge treatment");
    }
    const preview = canonicalizeShape({
      ...rawPreview,
      cadDisplayEdges: cadDisplayEdgesForShape(rawPreview, previewResponse.displayEdges),
      cadDisplayEdgesVersion: 2 as const,
    });
    const feature = {
      kind,
      amount,
      edgeCount: selectedEdgeIds.length,
      edgeIds: selectedEdgeIds,
      edgeFingerprints: fingerprintsForEdgeIds(response.edges, selectedEdgeIds),
      ...(query ? { query } : {}),
      allEdges: !query && (params.edgeIds === "all" || params.allEdges === true || selectedEdgeIds.length === selectableIds.length),
      sharpAngle,
      quality,
      ...(kind === "chamfer" ? { chamferAngle } : {}),
      ...(kind === "fillet" && filletProfile === "cove" ? { filletProfile } : {}),
    } satisfies NonNullable<WorkplaneShape["edgeTreatments"]>[number];
    const session: EdgeModifierSession = {
      kind,
      edges: response.edges,
      selectedEdgeIds,
      amount,
      sharpAngle,
      chamferAngle,
      filletProfile,
      quality,
      tangentChain: false,
      preserveEdgeSize,
      busy: false,
      prepared: true,
      error: null,
      preview,
      componentPreviews: cadModifierComponentPreviews(sourceParts, previewResponse.components),
    };
    const createdAt = Date.now();
    const groupedModifiedShape = groupedShapeWithComponentEdgeTreatment(shape, preview, sourceParts, session, feature, createdAt);
    const recordedShape = groupedModifiedShape ?? shapeWithEdgeTreatmentRecord(
      bakedEdgeTreatmentPreview(preview, shape),
      shape,
      feature,
      preserveEdgeSize,
      createdAt,
      response.edges,
    );
    const modifiedShape = await recutIgnoredThreadsAfterEdgeTreatment(recordedShape, shape);
    const currentTarget = shapesRef.current.find((candidate) => candidate.id === shape.id);
    if (
      projectInfoRef.current.projectId !== sourceProjectId ||
      !currentTarget ||
      projectShapesFingerprint([currentTarget]) !== sourceFingerprint
    ) {
      throw new Error("The target object or project changed while the edge treatment was running; try again");
    }
    commitShapes(
      shapesRef.current.map((candidate) => candidate.id === shape.id ? modifiedShape : candidate),
      modifiedShape.id,
      `${kind === "fillet" ? (filletProfile === "cove" ? "Concave filleted" : "Filleted") : "Chamfered"} ${selectedEdgeIds.length} edge${selectedEdgeIds.length === 1 ? "" : "s"} by MCP`,
    );
    flashCadApply(modifiedShape.id, edgeWipePointsFromSession(session));
    return {
      object: mcpShapeSummary(modifiedShape),
      selectedEdgeIds,
      selectableEdgeIds: selectableIds,
    };
  }, [commitShapes, flashCadApply, invalidateCadModifierSession, prepareCadModifierForMcp, postCadModifierRequestAsync]);

  reapplyEdgeTreatmentsRef.current = async (shape: WorkplaneShape) => {
    // A group whose steps were all recorded rebuilds every one of them (hollow and push/pull
    // too) on its freshly rebuilt pieces, as one undo step.
    if (shape.groupedShapes?.length && shape.features?.length && stepsCanReplay(shape.features)) {
      await replayPartStepsRef.current(shape.id, shape.features, "Rebuilt steps", { ...shape, features: undefined, edgeTreatments: undefined });
      return;
    }
    const recipes = [...(shape.edgeTreatments ?? [])];
    if (recipes.length === 0) return;
    // Strip recipes first so re-apply does not double-stack the same features.
    const stripped: WorkplaneShape = {
      ...shape,
      edgeTreatments: undefined,
      edgeTreatmentHistory: undefined,
      // Turned-off fillets and chamfers have no recipe to re-apply, so they are kept as they are;
      // stripping them lost them for good.
      features: [
        ...(withoutEdgeTreatmentFeatures(shape.features) ?? []),
        ...(shape.features ?? []).filter((feature) => (feature.kind === "fillet" || feature.kind === "chamfer") && feature.suppressed),
      ],
      cadBrep: undefined,
      cadBrepFrame: undefined,
      cadDisplayEdges: undefined,
      cadDisplayEdgesVersion: undefined,
    };
    if (!stripped.features?.length) stripped.features = undefined;
    commitShapes(
      shapesRef.current.map((entry) => (entry.id === shape.id ? stripped : entry)),
      shape.id,
    );
    let applied = 0;
    const failed: typeof recipes = [];
    for (const recipe of recipes) {
      const live = shapesRef.current.find((entry) => entry.id === shape.id);
      if (!live) {
        failed.push(recipe);
        continue;
      }
      try {
        const sharpAngle = recipe.sharpAngle ?? 25;
        const { response } = await prepareCadModifierForMcp(live, sharpAngle);
        const edgeIds = matchRecipeEdgeIds(recipe, response.edges, sharpAngle);
        const expectedEdges = recipe.allEdges
          ? edgeIds.length
          : (recipe.edgeFingerprints?.length || recipe.edgeIds?.length || recipe.edgeCount);
        if (edgeIds.length === 0 || edgeIds.length < expectedEdges) {
          failed.push(recipe);
          continue;
        }
        await applyCadModifierForMcp(live, {
          kind: recipe.kind,
          amount: recipe.amount,
          sharpAngle,
          quality: recipe.quality ?? "standard",
          chamferAngle: recipe.chamferAngle ?? 45,
          filletProfile: recipe.filletProfile ?? "round",
          edgeIds,
          preserveEdgeSize: shape.edgeResizeMode === "preserve",
        });
        applied += 1;
      } catch {
        failed.push(recipe);
      }
    }
    if (failed.length > 0) {
      const live = shapesRef.current.find((entry) => entry.id === shape.id);
      if (live) {
        commitShapes(
          shapesRef.current.map((entry) => (
            entry.id === shape.id
              ? {
                  ...entry,
                  edgeTreatments: [...(entry.edgeTreatments ?? []), ...failed],
                  features: [
                    ...(entry.features ?? []),
                    ...failedEdgeTreatmentFeatures(shape, failed.map((recipe) => recipes.indexOf(recipe))),
                  ],
                }
              : entry
          )),
          shape.id,
        );
      }
    }
    if (applied === recipes.length) {
      setNotice(`Re-applied ${applied} edge feature${applied === 1 ? "" : "s"} after remesh`);
    } else if (applied > 0) {
      setNotice(`Re-applied ${applied} of ${recipes.length} edge features after remesh`);
    } else {
      setNotice("Body rebuilt. Could not auto re-apply fillet/chamfer — use Edge tools again.");
    }
  };

  /**
   * Change a part's recorded steps and rebuild it. A group rebuilds its pieces first and
   * replays the steps on them; any other part replays on the base it stored.
   */
  const changePartSteps = useCallback(async (shapeId: string, change: (features: PartFeature[]) => PartFeature[], label: string) => {
    const live = shapesRef.current.find((shape) => shape.id === shapeId);
    if (!live?.features?.length) return;
    let base = live.featureBase;
    if (!base && live.groupedShapes?.length) {
      base = (await remeshCsgGroup({ ...live, features: undefined, edgeTreatments: undefined, edgeTreatmentHistory: undefined })) ?? undefined;
    }
    if (!base) {
      setNotice("This part does not have its starting shape stored, so its steps cannot be rebuilt.");
      return;
    }
    await replayPartStepsRef.current(shapeId, change(live.features), label, base);
  }, []);

  /**
   * Commit a step that was applied from a tool. A step opened from the middle of a part (the
   * Parts tree) has the steps after it put back by rebuilding the whole part, as one undo
   * step. If that rebuild fails, the edit is kept on its own and the later steps are left
   * off, and the notice says so.
   */
  const finishStepEdit = useCallback(async (shapeId: string, edited: WorkplaneShape, label: string, wipe?: { polylines: number[][] }) => {
    const later = cadModifierLaterStepsRef.current;
    cadModifierLaterStepsRef.current = null;
    const commitEdited = (shape: WorkplaneShape, message?: string) => {
      commitShapes(shapesRef.current.map((entry) => (entry.id === shapeId ? shape : entry)), shapeId, label);
      flashCadApply(shapeId, wipe);
      if (message) setNotice(message);
    };
    if (!later?.length) {
      commitEdited(edited);
      return;
    }
    const features = [...(edited.features ?? []), ...later];
    let base = edited.featureBase;
    if (!base && edited.groupedShapes?.length) {
      base = (await remeshCsgGroup({ ...edited, features: undefined, edgeTreatments: undefined, edgeTreatmentHistory: undefined })) ?? undefined;
    }
    // The tool's own apply is finished; the rebuild takes the engine over from here.
    cadApplyBusyRef.current = false;
    if (base && await replayPartStepsRef.current(shapeId, features, label, base)) return;
    const count = later.length;
    commitEdited(
      canonicalizeShape({ ...edited, edgeTreatments: edgeTreatmentsForSteps(edited.features ?? [], edited) }),
      `${label}. The ${count === 1 ? "step" : `${count} steps`} after it could not be rebuilt on the new shape, so ${count === 1 ? "it was" : "they were"} left off. Undo brings ${count === 1 ? "it" : "them"} back.`,
    );
  }, [commitShapes, flashCadApply]);

  /** The engine calls a step replay makes, answered with the live tools' own requests. */
  const editorReplayEngine = useCallback((): ReplayEngine => {
    const finish = async (source: WorkplaneShape, response: CadModifierWorkerResponse, refineFor?: number) => {
      if (response.type === "error") throw new Error(response.message);
      if (response.type !== "preview") throw new Error("The CAD engine did not return a result");
      let mesh = response;
      if (refineFor !== undefined) {
        try {
          const refined = await postCadModifierRequestAsync({
            type: "refine",
            ...curvedDisplayTessellation(refineFor, curveSidesForShape(source)),
          }, [], 30000);
          if (refined.type === "preview") mesh = refined;
        } catch {
          mesh = response;
        }
      }
      let brep = mesh.brep || response.brep;
      if (!brep) {
        const exact = await postCadModifierRequestAsync({ type: "finalize" }, [], 30000);
        if (exact.type === "previewBrep" && exact.brep) brep = exact.brep;
      }
      const raw = shapeFromCadMesh(source, mesh.positions, mesh.normals, mesh.indices, brep, mesh.step ?? response.step);
      if (!raw) throw new Error("The CAD engine returned an empty part");
      const shaped = canonicalizeShape({
        ...raw,
        cadDisplayEdges: cadDisplayEdgesForShape(raw, response.displayEdges),
        cadDisplayEdgesVersion: 2 as const,
      });
      return source.groupedShapes?.length ? bakedEdgeTreatmentPreview(shaped, source) : shaped;
    };
    let edgeStepsDone = 0;
    return {
      async prepare(shape, sharpAngle) {
        const sourceParts = edgeTreatmentSourceParts(shape, {
          keepResultMesh: Boolean(shape.importedMesh && shape.cadBrep),
          ignoreThreads: true,
        });
        const parts: CadModifierMeshPart[] = sourceParts.map(modifierPartInput).map(cadModifierPartFromInput);
        const transfer = parts.flatMap((part) => part.positions && part.indices ? [part.positions.buffer as Transferable, part.indices.buffer as Transferable] : []);
        const response = await postCadModifierRequestAsync({
          type: "prepare",
          parts,
          sharpAngle,
          // As the live tool: once a part has a fillet, its fillet seams are not offered as edges.
          suppressTreatmentDetailEdges: edgeStepsDone > 0 || edgeTreatmentFeatureCount(shape) > 0,
        }, transfer);
        if (response.type === "error") throw new Error(response.message);
        if (response.type !== "ready") throw new Error("The CAD engine did not return the part's edges");
        return { edges: response.edges, planarFaces: response.planarFaces ?? [] };
      },
      async edgeTreatment(shape, step) {
        const result = await finish(shape, await postCadModifierRequestAsync({ type: "preview", ...step }, [], 30000), step.amount);
        edgeStepsDone += 1;
        return result;
      },
      async hollow(shape, step) {
        return finish(shape, await postCadModifierRequestAsync({ type: "hollow", ...step, quality: "standard" }, [], 30000));
      },
      async pushPull(shape, step) {
        return finish(shape, await postCadModifierRequestAsync({ type: "pushPull", ...step, quality: "standard", matchTriangles: storedTriangleCount(shape) }, [], 30000));
      },
    };
  }, [postCadModifierRequestAsync]);

  partWithStepsRef.current = async (shape, count) => {
    const steps = shape.features ?? [];
    if (steps.length === 0) return null;
    const kept = Math.max(0, Math.min(steps.length, count));
    const base = shape.featureBase ?? (shape.groupedShapes?.length
      ? (await remeshCsgGroup({ ...shape, features: undefined, edgeTreatments: undefined, edgeTreatmentHistory: undefined })) ?? undefined
      : undefined);
    if (!base) return null;
    const result = await replayPartFeatures(base, steps.slice(0, kept), editorReplayEngine());
    // The first step left out recorded where the part sat just before it; follow the part's moves since.
    const next = steps[kept];
    const lastApplied = next?.frame && next.appliedAt
      ? {
          recordedAt: next.appliedAt,
          drift: [
            next.frame.origin[0] - result.shape.x,
            next.frame.origin[1] - (result.shape.elevation ?? 0),
            next.frame.origin[2] - result.shape.z,
          ] as [number, number, number],
        }
      : result.lastApplied;
    const placed = placeReplayedShape(result.shape, shape, lastApplied);
    return canonicalizeShape({
      ...placed,
      features: result.features.length ? result.features : undefined,
      featureBase: shape.groupedShapes?.length ? undefined : base,
      edgeTreatments: edgeTreatmentsForSteps(result.features, shape),
      edgeTreatmentHistory: undefined,
      edgeResizeMode: shape.edgeResizeMode,
    });
  };

  // A part with steps that was resized is rebuilt at its new size once the resize settles,
  // so its fillets, walls and pulls keep their sizes instead of stretching.
  // Only sizes changed while editing count: opening a file never rebuilds anything.
  const resizeRebuildTriedRef = useRef(new Set<string>());
  const partSizesSeenRef = useRef(new Map<string, string>());
  const resizedPartIdsRef = useRef(new Set<string>());
  useEffect(() => {
    for (const shape of shapes) {
      const size = `${shapeWidth(shape)}x${shape.height}x${shapeDepth(shape)}`;
      const seen = partSizesSeenRef.current.get(shape.id);
      if (seen !== undefined && seen !== size) resizedPartIdsRef.current.add(shape.id);
      partSizesSeenRef.current.set(shape.id, size);
    }
    const due = (shape: WorkplaneShape) => {
      if (!resizedPartIdsRef.current.has(shape.id) || !rebuildsOnResize(shape)) return null;
      const baked = bakedPartSize(shape);
      if (!baked) return null;
      const live: [number, number, number] = [shapeWidth(shape), shape.height, shapeDepth(shape)];
      if (live.every((size, axis) => Math.abs(size - baked[axis]) <= 1e-4)) return null;
      const key = `${shape.id}:${live.map((size) => size.toFixed(4)).join("x")}`;
      return resizeRebuildTriedRef.current.has(key) ? null : { shape, baked, live, key };
    };
    if (!shapes.some(due)) return;
    const timer = window.setTimeout(async () => {
      if (projectInteractionActiveRef.current || cadApplyBusyRef.current) return;
      for (const candidate of shapesRef.current) {
        const job = due(candidate);
        if (!job?.shape.featureBase || !job.shape.features) continue;
        resizeRebuildTriedRef.current.add(job.key);
        resizedPartIdsRef.current.delete(job.shape.id);
        const base = resizedFeatureBase(job.shape.featureBase, job.baked, job.live);
        await replayPartStepsRef.current(job.shape.id, job.shape.features, "Resized", base, { resized: true });
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [shapes]);

  /**
   * Rebuild a part from `features` and commit it as one undo step. `base` is the part before
   * its steps; a group passes its freshly rebuilt pieces, other parts use their stored base.
   */
  replayPartStepsRef.current = async (shapeId, features, label, base, options) => {
    const live = shapesRef.current.find((shape) => shape.id === shapeId);
    if (!live) return false;
    const start = base ?? live.featureBase;
    if (!start) {
      setNotice("This part does not have its starting shape stored, so its steps cannot be rebuilt.");
      return false;
    }
    if (cadApplyBusyRef.current) {
      if (!options?.resized) setNotice("Finish the current tool first");
      return false;
    }
    cadApplyBusyRef.current = true;
    invalidateCadModifierSession();
    const sourceFingerprint = projectShapesFingerprint([live]);
    try {
      const result = await replayStepsOnPart(live, features, start, editorReplayEngine(), { resized: options?.resized });
      const current = shapesRef.current.find((shape) => shape.id === shapeId);
      if (!current || projectShapesFingerprint([current]) !== sourceFingerprint) {
        if (!options?.resized) setNotice("The part changed while it was rebuilding. Try again.");
        return false;
      }
      if (options?.requireAllSteps) {
        const wasFine = new Set((live.features ?? []).filter((feature) => !feature.failed).map((feature) => feature.id));
        const broke = result.steps.find((step) => !step.ok && wasFine.has(step.id));
        if (broke) {
          const feature = features.find((entry) => entry.id === broke.id);
          setNotice(`That order doesn't work: ${feature ? partFeatureLabel(feature) : "a step"} can't be made there. Kept the order as it was.`);
          return false;
        }
      }
      const rebuilt = result.rebuilt;
      const nextShapes = shapesRef.current.map((shape) => (shape.id === shapeId ? rebuilt : shape));
      if (options?.resized) {
        const index = historyIndexRef.current;
        const resizeEntry = historyRef.current[index];
        const resizeFingerprint = editorHistoryEntry(shapesRef.current, selectedIdsRef.current).fingerprint;
        historyWriteSuspendedRef.current += 1;
        try {
          commitShapes(nextShapes, selectedIdsRef.current);
        } finally {
          historyWriteSuspendedRef.current -= 1;
        }
        if (resizeEntry?.fingerprint === resizeFingerprint) {
          const entries = historyRef.current.map((entry, entryIndex) => (
            entryIndex === index ? editorHistoryEntry(nextShapes, resizeEntry.selectedIds, resizeEntry.label) : entry
          ));
          historyRef.current = entries;
          setHistory(entries);
        }
      } else {
        commitShapes(nextShapes, shapeId, label);
        flashCadApply(shapeId);
      }
      const failed = result.steps.filter((step) => !step.ok);
      if (failed.length === 1) {
        setNotice(`One step no longer fits this part and was skipped. ${failed[0].message ?? ""}`.trim());
      } else if (failed.length > 1) {
        setNotice(`${failed.length} steps no longer fit this part and were skipped.`);
      }
      return true;
    } catch (error) {
      setNotice(error instanceof Error && error.message ? error.message : "Could not rebuild this part");
      return false;
    } finally {
      cadApplyBusyRef.current = false;
      invalidateCadModifierSession();
    }
  };

  valuesHostRef.current = {
    shapes: () => shapesRef.current,
    showShapes: (next) => {
      shapesRef.current = next;
      setShapes(next);
    },
    commitShapes: (next, selectedId, message) => commitShapes(next, selectedId, message),
    updateShape,
    notice: setNotice,
    unitMm: () => lengthDisplayUnit(workspaceSettingsRef.current).millimetersPerUnit,
    engine: () => editorRebuildEngine(editorReplayEngine, setNotice),
    toolBusy: () => cadApplyBusyRef.current,
    holdSession: (held) => {
      cadApplyBusyRef.current = held;
      invalidateCadModifierSession();
    },
    reapplyLegacyEdgeSteps: (body) => reapplyEdgeTreatmentsRef.current(body),
    report: (bodyId, problems) => setValuesReport(problems.length ? { bodyId, problems } : null),
  };

  useEffect(() => {
    const base = cadModifierBaseShapeRef.current;
    if (!edgeModifier || !base) return;
    const current = shapes.find((shape) => shape.id === base.id);
    if (current && projectShapesFingerprint([current]) === cadModifierBaseFingerprintRef.current) return;
    invalidateCadModifierSession();
    setNotice("Edge modifier cancelled because the object changed");
  }, [edgeModifier, invalidateCadModifierSession, shapes]);

  useEffect(() => {
    const base = cadModifierBaseShapeRef.current;
    if (!pushPullSession || !base) return;
    const current = shapes.find((shape) => shape.id === base.id);
    if (current && projectShapesFingerprint([current]) === cadModifierBaseFingerprintRef.current) return;
    invalidateCadModifierSession();
    setNotice("Push Pull cancelled because the object changed");
  }, [invalidateCadModifierSession, pushPullSession, shapes]);

  useEffect(() => {
    const base = cadModifierBaseShapeRef.current;
    if (!faceSession || !base) return;
    const current = shapes.find((shape) => shape.id === base.id);
    if (current && projectShapesFingerprint([current]) === cadModifierBaseFingerprintRef.current) return;
    invalidateCadModifierSession();
    setNotice("Pad/Pocket cancelled because the object changed");
  }, [faceSession, invalidateCadModifierSession, shapes]);

  const applyEdgeModifier = useCallback(() => {
    const base = cadModifierBaseShapeRef.current;
    const session = edgeModifier;
    if (!session?.preview || !base) {
      setNotice("Wait for a valid edge preview before applying");
      return;
    }
    // Apply can take seconds (smooth remesh + exact solid). A second Apply or
    // Enter in that window would record the same fillet twice.
    if (cadApplyBusyRef.current) return;
    cadApplyBusyRef.current = true;
    setEdgeModifier((current) => current ? { ...current, busy: true } : current);
    void (async () => {
      try {
      let previewSource = (edgePreviewSmoothRef.current ? edgePreviewShapeRef.current : null) ?? session.preview;
      if (!previewSource) return;
      if (!edgePreviewSmoothRef.current) {
        try {
          const refined = await postCadModifierRequestAsync({
            type: "refine",
            ...curvedDisplayTessellation(session.amount, curveSidesForShape(base)),
          }, [], 30000);
          if (refined.type === "preview") {
            const raw = shapeFromCadMesh(base, refined.positions, refined.normals, refined.indices, refined.brep || previewSource.cadBrep || "", refined.step);
            if (raw) {
              previewSource = canonicalizeShape({
                ...raw,
                cadDisplayEdges: previewSource.cadDisplayEdges,
                cadDisplayEdgesVersion: 2,
              });
            }
          }
        } catch {
          // The fast preview is still applied if the smooth mesh is not ready.
        }
      }
      if (!previewSource.cadBrep) {
        try {
          const exact = await postCadModifierRequestAsync({ type: "finalize" }, [], 30000);
          if (exact.type === "previewBrep" && exact.brep) {
            previewSource = { ...previewSource, cadBrep: exact.brep };
          }
        } catch {
          // The visible mesh is still applied if the exact solid is not ready.
        }
      }
      const recordBefore = cadModifierEditBeforeRef.current ?? base;
      const coved = session.kind === "fillet" && session.filletProfile === "cove";
      const label = cadModifierEditBeforeRef.current
        ? (session.kind === "fillet" ? (coved ? "Updated concave fillet on" : "Updated fillet") : "Updated chamfer")
        : (session.kind === "fillet" ? (coved ? "Concave filleted" : "Filleted") : "Chamfered");
      const selectableCount = session.edges.filter((edge) => selectableCadModifierEdge(edge, session.sharpAngle)).length;
      const selectedEdgeIds = [...session.selectedEdgeIds];
      const feature = {
        kind: session.kind,
        amount: session.amount,
        edgeCount: selectedEdgeIds.length,
        edgeIds: selectedEdgeIds,
        edgeFingerprints: fingerprintsForEdgeIds(session.edges, selectedEdgeIds),
        allEdges: selectedEdgeIds.length === selectableCount,
        sharpAngle: session.sharpAngle,
        quality: session.quality,
        ...(session.kind === "chamfer" ? { chamferAngle: session.chamferAngle } : {}),
        ...(coved ? { filletProfile: "cove" as const } : {}),
      } satisfies NonNullable<WorkplaneShape["edgeTreatments"]>[number];
      const createdAt = Date.now();
      const previewShape = canonicalizeShape({
        ...previewSource,
        cadDisplayEdges: previewSource.cadDisplayEdges?.length
          ? previewSource.cadDisplayEdges
          : cadDisplayEdgesAfterTreatment(previewSource, session),
        cadDisplayEdgesVersion: 2,
      });
      const groupedModifiedShape = groupedShapeWithComponentEdgeTreatment(
        recordBefore,
        previewShape,
        cadModifierSourcePartsRef.current,
        session,
        feature,
        createdAt,
      );
      const recordedShape = groupedModifiedShape ?? shapeWithEdgeTreatmentRecord(
        bakedEdgeTreatmentPreview(previewShape, recordBefore),
        recordBefore,
        feature,
        session.preserveEdgeSize,
        createdAt,
        session.edges,
      );
      const modifiedShape: WorkplaneShape = await recutIgnoredThreadsAfterEdgeTreatment(recordedShape, recordBefore);
      // The later steps (a step edited from the middle of the part) are read before the session clears.
      const finished = finishStepEdit(
        base.id,
        modifiedShape,
        `${label} ${session.selectedEdgeIds.length} edge${session.selectedEdgeIds.length === 1 ? "" : "s"}`,
        edgeWipePointsFromSession(session),
      );
      invalidateCadModifierSession();
      await finished;
      } catch (error) {
        setEdgeModifier((current) => current
          ? { ...current, busy: false, error: error instanceof Error && error.message ? error.message : "Could not apply the edge change" }
          : current);
      } finally {
        cadApplyBusyRef.current = false;
      }
    })();
  }, [edgeModifier, finishStepEdit, invalidateCadModifierSession, postCadModifierRequestAsync]);

  useEffect(() => {
    if (!edgeModifier) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelEdgeModifier();
      } else if (event.key === "Enter" && edgeModifier.preview && edgeModifier.selectedEdgeIds.length > 0 && !edgeModifier.busy && !edgeModifier.error) {
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (target?.closest("input, select, textarea, button, [contenteditable='true']")) return;
        event.preventDefault();
        applyEdgeModifier();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [applyEdgeModifier, cancelEdgeModifier, edgeModifier]);

  cadPreviewSendRef.current = (payload) => {
    const requestId = postCadModifierRequest(payload);
    if (requestId === null) return null;
    cadModifierLatestPreviewRef.current = requestId;
    armCadModifierWatchdog(requestId, "preview");
    setEdgeModifier((current) => current ? { ...current, busy: true, error: null } : current);
    return requestId;
  };

  useEffect(() => {
    if (!edgeModifier?.prepared) return;
    if (edgeModifier.selectedEdgeIds.length === 0) {
      // A size, angle, or profile change with nothing selected has no preview
      // to wait for; leaving `busy` set would lock every control in the panel.
      if (edgeModifier.busy) {
        setEdgeModifier((current) => current?.prepared && current.busy && current.selectedEdgeIds.length === 0 ? { ...current, busy: false } : current);
      }
      return;
    }
    const payload = {
      type: "preview" as const,
      kind: edgeModifier.kind,
      edgeIds: edgeModifier.selectedEdgeIds,
      amount: edgeModifier.amount,
      quality: edgeModifier.quality,
      chamferAngle: edgeModifier.chamferAngle,
      filletProfile: edgeModifier.filletProfile,
    };
    const timer = window.setTimeout(() => {
      const dispatch = cadPreviewQueueRef.current.request(payload);
      if (dispatch.status === "failed") {
        const message = cadModifierWorkerFailureMessage();
        setEdgeModifier((current) => current ? { ...current, busy: false, prepared: false, preview: null, error: message } : current);
      }
    }, 120);
    return () => window.clearTimeout(timer);
  // `busy` is read from the same render that changed a setting; it is not a
  // dependency, or every finished preview would schedule another one.
  }, [edgeModifier?.amount, edgeModifier?.chamferAngle, edgeModifier?.filletProfile, edgeModifier?.kind, edgeModifier?.prepared, edgeModifier?.quality, edgeModifier?.selectedEdgeIds, postCadModifierRequest]);

  useEffect(() => {
    if (!pushPullSession?.prepared || pushPullSession.selectedFaceId === null) return;
    if (Math.abs(pushPullSession.distance) < PUSH_PULL_APPLY_EPSILON) {
      setPushPullSession((current) => current?.preview ? { ...current, preview: null, error: null } : current);
      return;
    }
    const faceId = pushPullSession.selectedFaceId;
    const distance = pushPullSession.distance;
    const timer = window.setTimeout(() => {
      setPushPullSession((current) => current ? { ...current, busy: true, error: null } : current);
      const requestId = postCadModifierRequest({
        type: "pushPull",
        faceId,
        distance,
        quality: modifierPreviewQualityForDisplay(workspaceSettingsRef.current.displayQuality),
        matchTriangles: storedTriangleCount(cadModifierBaseShapeRef.current),
      });
      if (requestId === null) {
        setPushPullSession((current) => current ? { ...current, busy: false, error: cadModifierWorkerFailureMessage() } : current);
        return;
      }
      cadModifierLatestPreviewRef.current = requestId;
      armCadModifierWatchdog(requestId, "preview");
    }, pushPullSession.dragging ? 40 : 80);
    return () => window.clearTimeout(timer);
  }, [armCadModifierWatchdog, postCadModifierRequest, pushPullSession?.distance, pushPullSession?.dragging, pushPullSession?.prepared, pushPullSession?.selectedFaceId]);

  const applyShell = useCallback(() => {
    const base = cadModifierBaseShapeRef.current;
    const preview = shellSession?.preview;
    if (!base || !preview) {
      setNotice("Wait for a hollow preview before applying");
      return;
    }
    // The preview was computed from `base`. If the body was edited or removed
    // while Hollow was open (inspector, undo, another tool), applying would
    // silently overwrite the newer body with a shell of the old one.
    const live = shapesRef.current.find((shape) => shape.id === base.id);
    if (!live || !workplaneShapesEqual(live, base)) {
      invalidateCadModifierSession();
      setNotice(live ? "The object changed while Hollow was open. Start Hollow again." : "That object is no longer in the scene.");
      return;
    }
    const settings = shellSessionRef.current;
    // A hollow step reopened from the Parts tree was made on the part as it was before it.
    const before = cadModifierEditBeforeRef.current ?? base;
    const hollowed = settings
      ? withPartFeature(preview, before, hollowPartFeature(createLocalId("hollow"), settings, before))
      : preview;
    const finished = finishStepEdit(base.id, hollowed, cadModifierEditBeforeRef.current ? "Updated hollow" : "Hollowed");
    invalidateCadModifierSession();
    void finished;
  }, [finishStepEdit, invalidateCadModifierSession, shellSession?.preview]);

  const applyPushPull = useCallback((distanceOverride?: number) => {
    const base = cadModifierBaseShapeRef.current;
    const session = pushPullSessionRef.current;
    const distance = distanceOverride ?? session?.distance ?? 0;
    if (!base || !session) return;
    if (Math.abs(distance) < PUSH_PULL_APPLY_EPSILON) {
      setNotice("Drag a flat face");
      return;
    }
    const preview = session.preview;
    if (!preview) {
      // Pressed while the preview is still building: apply it as soon as it is ready.
      if (session.error) setNotice(session.error);
      else setPushPullSession((current) => current ? { ...current, applyQueued: distance } : current);
      return;
    }
    if (cadApplyBusyRef.current) return;
    cadApplyBusyRef.current = true;
    setPushPullSession((current) => current ? { ...current, busy: true } : current);
    const pushedFace = session.faces.find((face) => face.id === session.selectedFaceId);
    const finish = (exact: WorkplaneShape) => {
      // A push or pull reopened from the Parts tree was made on the part as it was before it.
      const before = cadModifierEditBeforeRef.current ?? base;
      const recorded = pushedFace
        ? withPartFeature(exact, before, pushPullPartFeature(createLocalId("push-pull"), pushedFace, distance, session.faces))
        : exact;
      const finished = finishStepEdit(base.id, recorded, pushPullHistoryLabel(distance, workspaceSettingsRef.current.accuracy));
      invalidateCadModifierSession();
      void finished;
    };
    void (async () => {
      try {
        let next = preview;
        if (!next.cadBrep) {
          try {
            const exact = await postCadModifierRequestAsync({ type: "finalize" }, [], 30000);
            if (exact.type === "previewBrep" && exact.brep) {
              next = { ...next, cadBrep: exact.brep };
            }
          } catch {
            // The visible mesh is still applied if the exact solid is not ready.
          }
        }
        finish(canonicalizeShape(next));
      } catch (error) {
        setPushPullSession((current) => current
          ? { ...current, busy: false, settling: false, error: error instanceof Error && error.message ? error.message : "Could not apply Push Pull" }
          : current);
      } finally {
        cadApplyBusyRef.current = false;
      }
    })();
  }, [finishStepEdit, invalidateCadModifierSession, postCadModifierRequestAsync]);

  const playPushPullSettle = useCallback((distance: number) => {
    const session = pushPullSessionRef.current;
    if (!session?.preview || session.settling) {
      applyPushPull(distance);
      return;
    }
    if (prefersReducedMotion()) {
      applyPushPull(distance);
      return;
    }
    setPushPullSession((current) => current ? { ...current, settling: true, dragging: false, ghostOpacity: 1 } : current);
    const started = performance.now();
    const tick = (now: number) => {
      if (!pushPullSessionRef.current) return;
      const t = Math.min(1, (now - started) / PUSH_PULL_COMMIT_MS);
      const eased = 1 - ((1 - t) ** 3);
      setPushPullSession((current) => current ? { ...current, ghostOpacity: 1 - eased } : current);
      if (t < 1) {
        window.requestAnimationFrame(tick);
        return;
      }
      applyPushPull(distance);
    };
    window.requestAnimationFrame(tick);
  }, [applyPushPull]);

  // A queued Apply runs once the preview for that same distance lands; a new distance or an error drops it.
  useEffect(() => {
    const queued = pushPullSession?.applyQueued;
    if (queued === undefined || !pushPullSession) return;
    if (pushPullSession.error || Math.abs(queued - pushPullSession.distance) > 1e-9) {
      setPushPullSession((current) => current ? { ...current, applyQueued: undefined } : current);
      return;
    }
    if (!pushPullSession.preview || pushPullSession.busy) return;
    setPushPullSession((current) => current ? { ...current, applyQueued: undefined } : current);
    playPushPullSettle(queued);
  }, [playPushPullSettle, pushPullSession]);

  useEffect(() => {
    if (!pushPullSession) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        invalidateCadModifierSession();
        setNotice("Push Pull cancelled");
      } else if (event.key === "Enter" && pushPullSession.preview && !pushPullSession.busy && !pushPullSession.error) {
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (target?.closest("input, select, textarea, button, [contenteditable='true']")) return;
        event.preventDefault();
        playPushPullSettle(pushPullSession.distance);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [invalidateCadModifierSession, playPushPullSettle, pushPullSession]);

  useEffect(() => {
    if (!faceSession) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      cancelFace();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cancelFace, faceSession]);

  useEffect(() => {
    const inward = faceBuilds.filter((entry) => entry.draft.direction === "in" && entry.built.shape);
    if (!faceSession?.shapeId || inward.length === 0) {
      setFaceCutPreview(null);
      return;
    }
    const hostId = faceSession.shapeId;
    const cutters = inward.map((entry) => entry.built.shape!);
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const host = shapesRef.current.find((shape) => shape.id === hostId);
      if (!host) return;
      void manifoldBooleanMeshShape([
        withHoleMode(host, false),
        ...cutters.map((cutter) => ({ ...cutter, hole: true })),
      ])
        .then((cut) => {
          if (!cancelled) setFaceCutPreview(cut);
        })
        .catch(() => {
          if (!cancelled) setFaceCutPreview(null);
        });
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [faceBuilds, faceSession?.shapeId]);

  const applySplit = useCallback(() => {
    if (!splitSession) return;
    const session = splitSession;
    const shape = shapesRef.current.find((entry) => entry.id === session.shapeId);
    if (!shape || shape.locked) {
      setSplitSession(null);
      return;
    }
    if (cadApplyBusyRef.current) return;
    cadApplyBusyRef.current = true;
    setNotice("Splitting…");
    void (async () => {
      try {
        const parts = await cutShapeToFitBest(shape, {
          axis: session.axis,
          offset: session.offset,
          joint: session.joint,
          clearance: clampCutClearance(session.clearance),
        });
        if (parts.length < 2) {
          setNotice("Move the line through the object. The cut has to cross it.");
          return;
        }
        const splitId = createLocalId("split");
        const recorded = parts.map((part, index) => ({
          ...part,
          splitFrom: {
            id: splitId,
            axis: session.axis,
            offset: session.offset,
            joint: session.joint,
            clearance: clampCutClearance(session.clearance),
            ...(index === 0 ? { source: shape } : {}),
          },
        }));
        parts.splice(0, parts.length, ...recorded);
        commitShapes(
          shapesRef.current.flatMap((entry) => entry.id === shape.id ? parts : [entry]),
          parts.map((part) => part.id),
          session.joint === "none" ? "Split" : "Cut to fit",
        );
        setSplitSession(null);
        const laid = session.layFlat && session.joint === "none"
          ? splitPiecesCutSideDown(shape, { axis: session.axis, offset: session.offset }, parts)
          : [];
        if (laid.length !== parts.length) {
          flashCadApply(parts.map((part) => part.id), undefined, "separate");
          return;
        }
        // The pieces rise, turn cut face down and settle apart; one more step, so Undo first
        // puts them back as they were cut.
        const ids = parts.map((part) => part.id);
        const commitLaid = () => {
          const poses = new Map(laid.map((entry) => [entry.id, entry.pose]));
          commitShapes(
            shapesRef.current.map((entry) => {
              const pose = poses.get(entry.id);
              return pose && !entry.locked ? { ...entry, ...pose } : entry;
            }),
            ids,
            "Laid pieces cut-side down",
          );
          flashCadApply(ids, undefined, "separate");
          setNotice("Split, and laid each piece cut-side down");
        };
        // Wait for the pieces to be drawn before moving them.
        window.setTimeout(() => {
          const motion = faceSnapMotionRef.current;
          if (!motion) {
            commitLaid();
            return;
          }
          let left = laid.length;
          const lift = Math.max(6, Math.min(30, shape.height * 0.6));
          laid.forEach((entry) => motion(entry.id, entry.pose, () => {
            left -= 1;
            if (left === 0) commitLaid();
          }, { durationMs: 650, liftMm: lift }));
        }, 160);
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "Could not split that object");
      } finally {
        cadApplyBusyRef.current = false;
      }
    })();
  }, [commitShapes, splitSession]);

  const cancelSplit = useCallback(() => {
    setSplitSession(null);
    setNotice("Split cancelled");
  }, []);

  useEffect(() => {
    if (!splitSession) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelSplit();
      } else if (event.key === "Enter") {
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (target?.closest("input, select, textarea, button, [contenteditable='true']")) return;
        event.preventDefault();
        applySplit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [applySplit, cancelSplit, splitSession]);

  const splitPlane = useMemo(() => {
    if (!splitSession) return null;
    const shape = shapes.find((entry) => entry.id === splitSession.shapeId);
    if (!shape) return null;
    const frame = splitPlaneFrame(shape, splitSession);
    return {
      origin: frame.origin,
      normal: frame.normal,
      width: frame.width,
      height: frame.height,
      limit: frame.limit,
    };
  }, [shapes, splitSession]);

  const openTextureSession = useCallback((shape: WorkplaneShape) => {
    const draft = shape.surfaceTexture ? normalizeSurfaceTexture(shape.surfaceTexture) : defaultSurfaceTexture("knurl");
    setTexturePicking(false);
    setTextureSession({ shapeId: shape.id, draft, hadTexture: Boolean(shape.surfaceTexture) });
    setNotice(shape.surfaceTexture ? "Change the texture, then apply" : "Pick a pattern, then apply");
  }, []);

  const finishTexture = useCallback((texture: SurfaceTexture | undefined) => {
    const session = textureSession;
    if (!session) return;
    const shape = shapesRef.current.find((entry) => entry.id === session.shapeId);
    setTextureSession(null);
    if (!shape || shape.locked) return;
    commitShapes(
      shapesRef.current.map((entry) => entry.id === shape.id ? { ...entry, surfaceTexture: texture, surfaceTextureOff: undefined } : entry),
      [shape.id],
      texture ? "Texture" : "Removed texture",
    );
    setNotice(texture ? "Texture applied" : "Texture removed");
  }, [commitShapes, textureSession]);

  const cancelTexture = useCallback(() => {
    setTextureSession(null);
    setTexturePicking(false);
    setNotice("Texture cancelled");
  }, []);

  useEffect(() => {
    if (!textureSession && !texturePicking) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelTexture();
      } else if (event.key === "Enter" && textureSession) {
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (target?.closest("input, select, textarea, button, [contenteditable='true']")) return;
        event.preventDefault();
        finishTexture(textureSession.draft);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cancelTexture, finishTexture, textureSession, texturePicking]);

  const textureTarget = textureSession ? shapes.find((shape) => shape.id === textureSession.shapeId) ?? null : null;

  // What the view helps with while texturing: placing a picture, or choosing faces.
  const textureGuide = useMemo(() => {
    if (!textureSession || !textureTarget) return null;
    const draft = textureSession.draft;
    const mode: "place" | "faces" | null = draft.pattern === "image" && draft.placement === "once"
      ? "place"
      : draft.faces === "picked" ? "faces" : null;
    return mode ? { shape: { ...textureTarget, surfaceTexture: draft }, mode } : null;
  }, [textureSession, textureTarget]);

  // Scrolling over a placed picture makes it bigger or smaller instead of zooming.
  const resizeTextureOnWheel = useCallback((pick: { point: [number, number, number] }, deltaY: number) => {
    if (textureGuide?.mode !== "place") return false;
    const draft = normalizeSurfaceTexture(textureGuide.shape.surfaceTexture);
    if (!pointOnStamp(textureGuide.shape, draft, pick.point)) return false;
    const factor = Math.min(1.2, Math.max(1 / 1.2, Math.exp(-deltaY * 0.0015)));
    const spacing = Number(Math.min(SURFACE_TEXTURE_LIMITS.spacing.max, Math.max(SURFACE_TEXTURE_LIMITS.spacing.min, draft.spacing * factor)).toFixed(2));
    setTextureSession((current) => current ? { ...current, draft: normalizeSurfaceTexture({ ...current.draft, spacing }) } : current);
    return true;
  }, [textureGuide]);

  useEffect(() => {
    if (!shellSession?.prepared) return;
    const openings = shellSession.openings;
    const thickness = shellSession.thickness;
    const corners = shellSession.corners;
    const cornerRadius = shellSession.cornerRadius;
    const timer = window.setTimeout(() => {
      const requestId = postCadModifierRequest({
        type: "hollow",
        thickness,
        openings,
        corners,
        cornerRadius,
        quality: "standard",
      });
      if (requestId === null) {
        setShellSession((current) => current ? { ...current, busy: false, error: cadModifierWorkerFailureMessage() } : current);
        return;
      }
      cadModifierLatestPreviewRef.current = requestId;
      armCadModifierWatchdog(requestId, "preview");
      setShellSession((current) => current ? { ...current, busy: true, error: null } : current);
    }, 160);
    return () => window.clearTimeout(timer);
  }, [armCadModifierWatchdog, postCadModifierRequest, shellSession?.cornerRadius, shellSession?.corners, shellSession?.openings, shellSession?.prepared, shellSession?.thickness]);

  const snapSelected = useCallback(() => {
    if (faceSnap) {
      setFaceSnap(null);
      setNotice("Snap cancelled");
      return;
    }
    clearEditorToolSessions();
    setFaceSnap({ source: null });
    setNotice("Click the face to move, then the face it should meet");
  }, [clearEditorToolSessions, faceSnap]);

  const laySelectedFace = useCallback(() => {
    if (layFlat) {
      setLayFlat(false);
      setNotice("Lay flat cancelled");
      return;
    }
    clearEditorToolSessions();
    setLayFlat(true);
    setNotice("Click the face that should lie on the workplane");
  }, [clearEditorToolSessions, layFlat]);

  const pickFaceSnap = useCallback((pick: { shapeId: string; point: [number, number, number]; normal: [number, number, number] }) => {
    if (texturePicking) {
      const shape = shapesRef.current.find((item) => item.id === pick.shapeId);
      if (!shape || shape.locked) {
        setNotice(shape?.locked ? "That part is locked" : "Click the part to texture");
        return;
      }
      if (!canTextureShape(shape)) {
        setNotice("That can't take a texture. Click a solid part.");
        return;
      }
      setSelectedIds([shape.id]);
      openTextureSession(shape);
      return;
    }
    if (textureSession?.draft.pattern === "image" && textureSession.draft.placement === "once") {
      const shape = shapesRef.current.find((item) => item.id === textureSession.shapeId);
      if (!shape) return;
      if (pick.shapeId !== shape.id) {
        setNotice(`Click on ${shape.name} to place the ${textureSession.draft.image?.text ? "text" : "picture"}`);
        return;
      }
      const stamp = facePickFromWorld(shape, pick.point, pick.normal);
      setTextureSession((current) => current ? { ...current, draft: normalizeSurfaceTexture({ ...current.draft, stamp }) } : current);
      return;
    }
    if (textureSession?.draft.faces === "picked") {
      const shape = shapesRef.current.find((item) => item.id === textureSession.shapeId);
      if (!shape) return;
      if (pick.shapeId !== shape.id) {
        setNotice(`Click a face on ${shape.name}`);
        return;
      }
      const draft = textureSession.draft;
      const facePick = facePickFromWorld(shape, pick.point, pick.normal);
      const face = textureFaceOf(shape, facePick);
      // A second click on a picked face takes it off.
      const kept = face === null ? draft.picks : draft.picks.filter((entry) => textureFaceOf(shape, entry) !== face);
      const picks = kept.length < draft.picks.length ? kept : [...draft.picks, facePick].slice(0, MAX_TEXTURE_FACE_PICKS);
      setTextureSession((current) => current ? { ...current, draft: normalizeSurfaceTexture({ ...current.draft, picks }) } : current);
      return;
    }
    if (layFlat) {
      const shape = shapesRef.current.find((item) => item.id === pick.shapeId);
      if (!shape || shape.locked) {
        setNotice(shape?.locked ? "That shape is locked" : "Click a shape");
        return;
      }
      const facePose = layFaceOnWorkplane(shape, pick);
      if (!facePose) {
        setNotice("Could not lay that face down");
        return;
      }
      // An inside face of a U or hollow part has the rest of the part below it once it points
      // down. Rest the part on its lowest point so nothing goes through the workplane.
      const sunk = meshAabb({ ...shape, ...facePose }).minY;
      const pose = sunk < -0.01 ? { ...facePose, elevation: Number((facePose.elevation - sunk).toFixed(6)) } : facePose;
      const finish = () => {
        commitShapes(
          shapesRef.current.map((item) => item.id === shape.id && !item.locked ? { ...item, ...pose } : item),
          [shape.id],
          "Laid face on the workplane",
        );
        setNotice("Laid face on the workplane");
      };
      setLayFlat(false);
      const motion = faceSnapMotionRef.current;
      if (motion) motion(shape.id, pose, finish);
      else finish();
      return;
    }
    if (!faceSnap) return;
    const faceSnapSource = faceSnap.source;
    if (!faceSnapSource) {
      const shape = shapesRef.current.find((item) => item.id === pick.shapeId);
      if (!shape || shape.locked) {
        setNotice(shape?.locked ? "That shape is locked" : "Click a shape");
        return;
      }
      setFaceSnap({ source: pick });
      setNotice("Now click the face it should meet");
      return;
    }
    if (pick.shapeId === faceSnapSource.shapeId) {
      setNotice("Click a face on the other shape");
      return;
    }
    const sourceShape = shapesRef.current.find((item) => item.id === faceSnapSource.shapeId);
    const targetShape = shapesRef.current.find((item) => item.id === pick.shapeId);
    if (!sourceShape || sourceShape.locked || !targetShape) {
      setNotice(sourceShape?.locked ? "That shape is locked" : "Click a shape");
      return;
    }
    const pose = faceToFaceMate(sourceShape, faceSnapSource, targetShape, pick);
    if (!pose) {
      setNotice("Could not snap those faces");
      return;
    }
    const sourceId = sourceShape.id;
    const finish = () => {
      commitShapes(
        shapesRef.current.map((shape) => shape.id === sourceId && !shape.locked
          ? { ...shape, ...pose }
          : shape),
        [sourceId],
        "Snapped faces together",
      );
      setNotice("Snapped faces together");
    };
    setFaceSnap(null);
    const motion = faceSnapMotionRef.current;
    if (motion) motion(sourceId, pose, finish);
    else finish();
  }, [commitShapes, faceSnap, layFlat, openTextureSession, texturePicking, textureSession]);

  const toggleHidden = useCallback(() => {
    if (!hasSelection) {
      setNotice("Select a shape first");
      return;
    }
    const selected = new Set(selectedIds);
    const shouldHide = selectedShapes.some((shape) => !shape.hidden);
    const next = shapes.map((shape) => (selected.has(shape.id) && !shape.locked ? { ...shape, hidden: shouldHide } : shape));
    // Hidden shapes leave the selection: a Delete or drag right after Hide
    // must not act on bodies the person can no longer see.
    const nextSelected = shouldHide
      ? selectedIds.filter((id) => next.find((shape) => shape.id === id)?.hidden !== true)
      : selectedIds;
    commitShapes(next, nextSelected, shouldHide ? "Selection hidden" : "Selection visible");
  }, [commitShapes, hasSelection, selectedIds, selectedShapes, shapes]);

  const showHidden = useCallback(() => {
    const hiddenCount = shapes.filter((shape) => shape.hidden).length;
    if (hiddenCount === 0) {
      setNotice("No hidden shapes");
      return;
    }
    commitShapes(
      shapes.map((shape) => ({ ...shape, hidden: false })),
      selectedIds,
      `Showed ${hiddenCount} hidden shape${hiddenCount === 1 ? "" : "s"}`,
    );
  }, [commitShapes, selectedIds, shapes]);

  const toggleLocked = useCallback(() => {
    if (!hasSelection) {
      setNotice("Select a shape first");
      return;
    }
    const selected = new Set(selectedIds);
    const shouldLock = selectedShapes.some((shape) => !shape.locked);
    commitShapes(
      shapes.map((shape) => (selected.has(shape.id) ? { ...shape, locked: shouldLock } : shape)),
      selectedIds,
      shouldLock ? "Selection locked" : "Selection unlocked",
    );
  }, [commitShapes, hasSelection, selectedIds, selectedShapes, shapes]);

  const setSelectionHoleMode = useCallback(
    async (hole: boolean) => {
      if (!hasSelection) {
        setNotice("Select a shape first");
        return;
      }
      const selected = new Set(selectedIds);
      const keptSolid = hole && shapesRef.current.some((shape) => selected.has(shape.id) && !threadCanBeHole(shape));
      const nextShapes = shapesRef.current.map((shape) =>
        selected.has(shape.id) && !shape.locked && (!hole || threadCanBeHole(shape)) ? withHoleMode(shape, hole) : shape,
      );
      if (keptSolid && !nextShapes.some((shape, index) => shape !== shapesRef.current[index])) {
        setNotice(SCREW_STAYS_SOLID_NOTICE);
        return;
      }

      if (hole) {
        // Face-sketch holes know their host — cut immediately instead of requiring a manual Group.
        const faceHoles = nextShapes.filter(
          (shape) => selected.has(shape.id) && shape.hole && shape.sketchPlane?.hostShapeId && !shape.locked,
        );
        for (const holeShape of faceHoles) {
          const hostId = holeShape.sketchPlane?.hostShapeId;
          const host = hostId ? nextShapes.find((shape) => shape.id === hostId && !shape.hole && !shape.locked && !shape.hidden) : null;
          if (!host) continue;
          const sourceFingerprint = projectShapesFingerprint(shapesRef.current);
          const sourceProjectId = projectInfoRef.current.projectId;
          const result = await buildGroupedShapeFromSelection([withHoleMode(host, false), holeShape]);
          if (projectInfoRef.current.projectId !== sourceProjectId || projectShapesFingerprint(shapesRef.current) !== sourceFingerprint) {
            setNotice("The scene changed while cutting; try Hole again");
            return;
          }
          if (result.group) {
            const linkedGroup = asPreservedCsgBody(host, result.group);
            commitShapes(
              shapesRef.current.filter((shape) => shape.id !== host.id && shape.id !== holeShape.id).concat(linkedGroup),
              linkedGroup.id,
              `Cut hole into ${host.name}`,
            );
            flashCadApply(linkedGroup.id, undefined, "combine");
            return;
          }
          if (result.consumed) {
            commitShapes(
              shapesRef.current.filter((shape) => shape.id !== host.id && shape.id !== holeShape.id),
              null,
              "Hole used up the part",
            );
            setNotice(macShortcutText("The hole covered the whole part, so nothing is left. Press Ctrl+Z to undo."));
            return;
          }
          setNotice(result.failureNotice);
          return;
        }
      }

      commitShapes(
        nextShapes,
        selectedIds,
        hole
          ? "Changed selection to hole — select a solid and Group to cut"
          : "Changed selection to solid",
      );
    },
    [commitShapes, hasSelection, selectedIds],
  );

  const cutSelected = useCallback(async () => {
    if (!hasSelection) {
      setNotice("Select a shape first");
      return;
    }
    // Cut honours locks the same way Delete does: locked shapes are copied to
    // the clipboard but stay on the workplane.
    const movable = selectedShapes.filter((shape) => !shape.locked);
    const lockedCount = selectedShapes.length - movable.length;
    if (movable.length === 0) {
      setNotice(lockedCount ? "Unlock the shape before cutting it" : "Select a shape first");
      return;
    }
    const removed = new Set(movable.map((shape) => shape.id));
    setClipboard(movable);
    await writeShapeClipboard(movable);
    commitShapes(
      shapes.filter((shape) => !removed.has(shape.id)),
      [],
      lockedCount
        ? `Cut ${movable.length} shape${movable.length === 1 ? "" : "s"} (${lockedCount} locked kept)`
        : `Cut ${movable.length} shape${movable.length === 1 ? "" : "s"}`,
    );
  }, [commitShapes, hasSelection, selectedShapes, shapes]);

  const raiseSelected = useCallback(
    (delta: number) => {
      if (!hasSelection) {
        return;
      }
      const selected = new Set(selectedIds);
      const repeatEntries: Array<{ shapeId: string; delta: ShapeRepeatDelta }> = [];
      selectedIds.forEach((shapeId) => {
        const shape = shapes.find((entry) => entry.id === shapeId);
        if (shape && !shape.locked) {
          repeatEntries.push({ shapeId, delta: { elevation: delta } });
        }
      });
      recordShapeRepeatActions(repeatEntries);
      commitShapes(
        shapes.map((shape) =>
          selected.has(shape.id) && !shape.locked
            ? {
                ...shape,
                elevation: Math.max(0, Math.min(180, (shape.elevation ?? 0) + delta)),
              }
            : shape,
        ),
        selectedIds,
        delta > 0 ? "Moved selection up" : "Moved selection down",
      );
    },
    [commitShapes, hasSelection, recordShapeRepeatActions, selectedIds, shapes],
  );

  const applyDropOntoSurface = useCallback((
    surfaceY: number,
    shift: { x: number; z: number } | undefined,
    message: string,
  ) => {
    const selected = new Set(selectedIds);
    const moving = shapes.filter((shape) => selected.has(shape.id) && !shape.locked);
    if (moving.length === 0) {
      setNotice("Select a shape first");
      return;
    }
    const patches = new Map(moving.map((shape) => [
      shape.id,
      dropPatchOntoFrame(shape, meshAabb(shape), surfaceY, shift),
    ] as const));
    const finish = () => {
      commitShapes(
        shapesRef.current.map((shape) => {
          const patch = patches.get(shape.id);
          return patch && !shape.locked ? { ...shape, ...patch } : shape;
        }),
        [...selected],
        message,
      );
      setNotice(message);
    };
    setDropSurface(false);
    const primary = moving[0];
    const patch = primary ? patches.get(primary.id) : undefined;
    const motion = moving.length === 1 && primary && patch ? faceSnapMotionRef.current : null;
    if (motion && primary && patch) {
      motion(primary.id, {
        x: patch.x ?? primary.x,
        z: patch.z ?? primary.z,
        elevation: patch.elevation ?? primary.elevation ?? 0,
        rotationX: primary.rotationX ?? 0,
        rotation: primary.rotation,
        rotationZ: primary.rotationZ ?? 0,
      }, finish);
      return;
    }
    finish();
  }, [commitShapes, selectedIds, shapes]);

  const dropSelectedToWorkplane = useCallback(() => {
    if (dropSurface) {
      setDropSurface(false);
      setNotice("Drop cancelled");
      return;
    }
    if (!hasSelection) {
      setNotice("Select a shape first");
      return;
    }
    clearEditorToolSessions();
    setDropSurface(true);
    setNotice("Click the workplane or a flat face to drop onto");
  }, [clearEditorToolSessions, dropSurface, hasSelection]);

  const pickDropSurface = useCallback((pick: {
    kind: "workplane";
  } | {
    kind: "face";
    shapeId: string;
    point: [number, number, number];
    normal: [number, number, number];
  }) => {
    if (!dropSurface) return;
    const selected = new Set(selectedIds);
    const moving = shapes.filter((shape) => selected.has(shape.id) && !shape.locked);
    if (moving.length === 0) {
      setNotice("Select a shape first");
      return;
    }
    if (pick.kind === "workplane") {
      applyDropOntoSurface(0, undefined, "Dropped onto the workplane");
      return;
    }
    if (selected.has(pick.shapeId)) {
      setNotice("Click the workplane or a different shape");
      return;
    }
    const surfaceY = dropSurfaceY(pick.normal, pick.point);
    if (surfaceY === null) {
      setNotice("Click a flat face facing up, or the workplane");
      return;
    }
    const group = boundsForCuboids(moving.map(meshAabb));
    const shift = {
      x: pick.point[0] - (group.minX + group.maxX) / 2,
      z: pick.point[2] - (group.minZ + group.maxZ) / 2,
    };
    applyDropOntoSurface(surfaceY, shift, "Dropped onto the face");
  }, [applyDropOntoSurface, dropSurface, selectedIds, shapes]);

  useEffect(() => {
    if (dropSurface && !hasSelection) setDropSurface(false);
  }, [dropSurface, hasSelection]);

  const togglePlacementRuler = useCallback(() => {
    setPlacementRuler((current) => {
      if (current) {
        setNotice("Placement ruler closed");
        return null;
      }
      clearEditorToolSessions("placement");
      const primary = selectedIds[0] ? shapes.find((shape) => shape.id === selectedIds[0]) : undefined;
      setNotice(primary ? "Enter how far to move in X, Y, or Z" : "Please select a shape to begin");
      return {
        baseline: primary ? placementPoseOf(primary) : null,
        baselineId: primary?.id ?? null,
      };
    });
  }, [clearEditorToolSessions, selectedIds, shapes]);

  const deactivatePlacementRuler = useCallback(() => {
    setPlacementRuler((current) => {
      if (current) setNotice("Placement ruler closed");
      return null;
    });
  }, []);

  const applyPlacementRulerOffset = useCallback((axis: keyof PlacementOffsets, millimeters: number) => {
    if (!hasSelection) {
      setNotice("Please select a shape to begin");
      return;
    }
    const primary = shapes.find((shape) => shape.id === selectedIds[0] && !shape.locked);
    const baseline = placementRuler?.baselineId === selectedIds[0] && placementRuler.baseline
      ? placementRuler.baseline
      : primary
        ? placementPoseOf(primary)
        : null;
    if (!baseline) {
      setNotice("Please select a shape to begin");
      return;
    }
    commitShapes(
      applyPlacementOffsetsToSelection(shapes, selectedIds, baseline, axis, millimeters),
      selectedIds,
      `Moved selection ${axis.toUpperCase()} ${millimeters.toFixed(2)} mm`,
    );
  }, [commitShapes, hasSelection, placementRuler, selectedIds, shapes]);

  useEffect(() => {
    if (!placementRuler) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setPlacementRuler(null);
      setNotice("Placement ruler closed");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [placementRuler]);

  useEffect(() => {
    if (!placementRuler) return;
    const id = selectedIds[0] ?? null;
    if (placementRuler.baselineId === id) return;
    const shape = id ? shapes.find((entry) => entry.id === id) : undefined;
    setPlacementRuler((current) => {
      if (!current || current.baselineId === id) return current;
      return {
        ...current,
        baseline: shape ? placementPoseOf(shape) : null,
        baselineId: id,
      };
    });
    if (shape) setNotice("Enter how far to move in X, Y, or Z");
    else setNotice("Please select a shape to begin");
  }, [placementRuler, selectedIds, shapes]);

  const groupSelected = useCallback(async () => {
    const groupable = selectedShapes.filter((shape) => !isConstructionShape(shape));
    if (groupable.length < 2) {
      setNotice("Select at least two solids to group (construction planes stay out of Group)");
      return;
    }

    if (groupable.some((shape) => shape.locked)) {
      setNotice("Unlock every selected shape before grouping");
      return;
    }

    flushSync(() => {
      setNotice(groupable.length >= 8 ? `Grouping ${groupable.length} solids…` : "Grouping…");
    });
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 0);
    });

    const sourceFingerprint = projectShapesFingerprint(shapesRef.current);
    const sourceProjectId = projectInfoRef.current.projectId;
    const result = await buildGroupedShapeFromSelection(groupable);
    if (projectInfoRef.current.projectId !== sourceProjectId || projectShapesFingerprint(shapesRef.current) !== sourceFingerprint) {
      setNotice("The scene changed while grouping; select the objects and try again");
      return;
    }
    const { group } = result;
    if (!group) {
      if (result.consumed) {
        const selected = new Set(selectedIds);
        commitShapes(shapesRef.current.filter((shape) => !selected.has(shape.id)), null, "Grouped: hole used up the solid");
        setNotice(macShortcutText("The hole covered the whole solid, so nothing is left. Press Ctrl+Z to undo."));
        return;
      }
      setNotice(result.failureNotice);
      return;
    }
    // Preserve sketch↔host links so later face sketches / re-cuts still find this body.
    let linkedGroup = group;
    for (const solid of selectedShapes.filter((shape) => !shape.hole)) {
      linkedGroup = rewriteSketchHostIds(linkedGroup, solid.id, group.id);
    }
    const leftOutIds = new Set((result.leftOutShapes ?? []).map((shape) => shape.id));
    const groupedIds = new Set(groupable.filter((shape) => !leftOutIds.has(shape.id)).map((shape) => shape.id));
    const kept = shapesRef.current.filter((shape) => !groupedIds.has(shape.id));
    commitShapes([...kept, linkedGroup], linkedGroup.id, `Grouped ${groupedIds.size} shapes`);
    flashCadApply(linkedGroup.id, undefined, "combine");
    setActiveFeatureId(null);
    if (result.qualityNotice) {
      setNotice(result.qualityNotice);
    }
  }, [commitShapes, flashCadApply, selectedIds, selectedShapes]);

  const assembleSelected = useCallback(() => {
    const groupable = selectedShapes.filter((shape) => !isConstructionShape(shape));
    if (groupable.length < 2) {
      setNotice("Select at least two shapes to tie");
      return;
    }
    if (groupable.some((shape) => shape.locked)) {
      setNotice("Unlock every selected shape before tying");
      return;
    }
    const assembly = groupedShape(groupable);
    if (!assembly) {
      setNotice("Could not tie this selection");
      return;
    }
    let linked = assembly;
    groupable.forEach((shape, index) => {
      const child = linked.groupedShapes?.[index];
      if (child) linked = rewriteSketchHostIds(linked, shape.id, child.id);
    });
    const groupedIds = new Set(groupable.map((shape) => shape.id));
    commitShapes(
      [...shapesRef.current.filter((shape) => !groupedIds.has(shape.id)), linked],
      linked.id,
      `Tied ${groupable.length} shapes`,
    );
    flashCadApply(linked.id, undefined, "combine");
    setActiveFeatureId(null);
  }, [commitShapes, flashCadApply, selectedShapes]);

  const intersectSelected = useCallback(async () => {
    const groupable = selectedShapes.filter((shape) => !shape.locked);
    if (!canIntersectShapes(groupable)) {
      setNotice("Select two or more overlapping shapes for Intersection");
      return;
    }

    flushSync(() => {
      setNotice("Intersecting…");
    });
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 0);
    });

    const sourceFingerprint = projectShapesFingerprint(shapesRef.current);
    const sourceProjectId = projectInfoRef.current.projectId;
    const result = await buildIntersectionShapeFromSelection(groupable);
    if (projectInfoRef.current.projectId !== sourceProjectId || projectShapesFingerprint(shapesRef.current) !== sourceFingerprint) {
      setNotice("The scene changed while intersecting; select the objects and try again");
      return;
    }
    if (!result.group && !result.empty) {
      setNotice(result.failureNotice);
      return;
    }

    const operandIds = new Set(groupable.map((shape) => shape.id));
    const remainingShapes = shapesRef.current.filter((shape) => !operandIds.has(shape.id));
    if (result.empty) {
      commitShapes(remainingShapes, null, "Intersection is empty");
      return;
    }

    const intersection = result.group;
    if (!intersection) {
      return;
    }
    commitShapes([...remainingShapes, intersection], intersection.id, `Intersected ${groupable.length} shapes`);
    flashCadApply(intersection.id, undefined, "combine");
    setActiveFeatureId(null);
  }, [commitShapes, flashCadApply, selectedShapes]);

  const shrinkWrapSelected = useCallback(async () => {
    const wrappable = selectedShapes.filter((shape) => !isConstructionShape(shape));
    if (wrappable.filter((shape) => !shape.hole).length < 2) {
      setNotice("Select two or more solids to shrink wrap");
      return;
    }
    if (wrappable.some((shape) => shape.locked)) {
      setNotice("Unlock every selected shape before wrapping");
      return;
    }
    flushSync(() => {
      setNotice("Wrapping…");
    });
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 0);
    });
    const sourceFingerprint = projectShapesFingerprint(shapesRef.current);
    const sourceProjectId = projectInfoRef.current.projectId;
    const wrapped = await shrinkWrapMeshShape(wrappable);
    if (projectInfoRef.current.projectId !== sourceProjectId || projectShapesFingerprint(shapesRef.current) !== sourceFingerprint) {
      setNotice("The scene changed while wrapping; select the objects and try again");
      return;
    }
    if (!wrapped) {
      setNotice("Could not wrap these shapes");
      return;
    }
    const wrappedIds = new Set(wrappable.map((shape) => shape.id));
    commitShapes(
      [...shapesRef.current.filter((shape) => !wrappedIds.has(shape.id)), wrapped],
      wrapped.id,
      `Shrink wrapped ${wrappable.length} shapes. Ungroup brings them back.`,
    );
    flashCadApply(wrapped.id, undefined, "combine");
    setActiveFeatureId(null);
  }, [commitShapes, flashCadApply, selectedShapes]);

  const smoothSelected = useCallback(async () => {
    const sources = selectedShapes.filter((shape) => !isConstructionShape(shape));
    if (!sources.some((shape) => !shape.hole)) {
      setNotice("Select a solid to smooth");
      return;
    }
    if (sources.some((shape) => shape.locked)) {
      setNotice("Unlock every selected shape before smoothing");
      return;
    }
    flushSync(() => {
      setNotice("Smoothing…");
    });
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 0);
    });
    const sourceFingerprint = projectShapesFingerprint(shapesRef.current);
    const sourceProjectId = projectInfoRef.current.projectId;
    let lowered: string | null = null;
    const smoothed = await smoothMeshShape(sources, { level: 3, keepEdges: true }, { onNotice: (message) => { lowered = message; } });
    if (projectInfoRef.current.projectId !== sourceProjectId || projectShapesFingerprint(shapesRef.current) !== sourceFingerprint) {
      setNotice("The scene changed while smoothing; select the objects and try again");
      return;
    }
    if (!smoothed) {
      setNotice("Could not smooth these shapes");
      return;
    }
    const sourceIds = new Set(sources.map((shape) => shape.id));
    commitShapes(
      [...shapesRef.current.filter((shape) => !sourceIds.has(shape.id)), smoothed],
      smoothed.id,
      lowered ?? `Smoothed ${sources.length === 1 ? "1 shape" : `${sources.length} shapes`}. Ungroup brings ${sources.length === 1 ? "it" : "them"} back.`,
    );
    flashCadApply(smoothed.id, undefined, "combine");
    setActiveFeatureId(null);
  }, [commitShapes, flashCadApply, selectedShapes]);

  const loftSelected = useCallback(() => {
    const sources = selectedShapes.filter((shape) => !isConstructionShape(shape));
    if (sources.some((shape) => shape.locked)) {
      setNotice("Unlock every selected outline before lofting");
      return;
    }
    const result = createSketchLoft(sources);
    if ("error" in result) {
      setNotice(result.error);
      return;
    }
    const sourceIds = new Set(sources.map((shape) => shape.id));
    commitShapes(
      [...shapesRef.current.filter((shape) => !sourceIds.has(shape.id)), result.shape],
      result.shape.id,
      `Lofted ${sources.length} outlines. Ungroup brings them back.`,
    );
    flashCadApply(result.shape.id, undefined, "combine");
    setActiveFeatureId(null);
  }, [commitShapes, flashCadApply, selectedShapes]);

  const ungroupSelected = useCallback(() => {
    const loft = selectedShapes.find((shape) => loftSources(shape).length > 0);
    if (loft && !selectedShapes.some((shape) => shape.groupedShapes?.length)) {
      const restored = loftSources(loft);
      commitShapes(
        [...shapesRef.current.filter((shape) => shape.id !== loft.id), ...restored],
        restored.map((shape) => shape.id),
        "Separated the loft back into its outlines",
      );
      flashCadApply(restored.map((shape) => shape.id), undefined, "separate");
      return;
    }
    const groups = selectedShapes.filter((shape) => shape.groupedShapes?.length);
    if (groups.length === 0) {
      setNotice("Select a group first");
      return;
    }
    const targetId = pickGroupToUngroup(selectedIds, groups.map((group) => group.id));
    const target = groups.find((group) => group.id === targetId) ?? groups[groups.length - 1];
    const restored = restoreGroupedChildren(target);
    commitShapes(
      [...shapes.filter((shape) => shape.id !== target.id), ...restored],
      restored.map((shape) => shape.id),
      "Ungrouped last group",
    );
    flashCadApply(restored.map((shape) => shape.id), undefined, "separate");
  }, [commitShapes, flashCadApply, selectedIds, selectedShapes, shapes]);

  const separateSelectedParts = useCallback(() => {
    if (selectedShapes.length !== 1 || !selectedShape) {
      setNotice("Select one object to separate");
      return;
    }
    if (selectedShape.locked) {
      setNotice("Unlock the object before separating parts");
      return;
    }
    const parts = separateShapeParts(selectedShape);
    if (parts.length <= 1) {
      setNotice("The selected object has only one connected part");
      return;
    }
    const separatedThreads = canSeparateThreadScrew(selectedShape);
    commitShapes(
      [...shapes.filter((shape) => shape.id !== selectedShape.id), ...parts],
      parts.map((shape) => shape.id),
      separatedThreads ? "Separated shaft and thread cutter" : `Separated ${parts.length} parts`,
    );
    if (separatedThreads) {
      setNotice("Shaft kept as solid; thread cutter is a Hole — adjust Clearance, then Group with your part");
    }
  }, [commitShapes, selectedShape, selectedShapes.length, shapes]);

  const makeMatchingThread = useCallback(() => {
    if (selectedShapes.length !== 1 || !selectedShape) return;
    const mate = matchingThreadPart(selectedShape, workspaceSettingsRef.current.printerKind);
    if (!mate) return;
    commitShapes([...shapes, mate], [mate.id], `Made a matching ${mate.threadSpec?.designation ?? ""} threaded hole`);
    setNotice("Matching Threaded Hole added on the same axis. Move it into your part, then Group.");
  }, [commitShapes, selectedShape, selectedShapes.length, shapes]);

  /** Replace a baseplate that overhangs the printer bed with tabbed pieces laid out around its centre. */
  const splitSelectedGridfinityPlate = useCallback(() => {
    if (selectedShapes.length !== 1 || !selectedShape || selectedShape.kind !== "gridfinityBaseplate" || !selectedShape.gridfinityBaseplate) {
      setNotice("Select one Gridfinity baseplate to split");
      return;
    }
    if (selectedShape.locked) {
      setNotice("Unlock the baseplate before splitting it");
      return;
    }
    const bed = normalizePrinterBed(workspaceSettingsRef.current);
    const pieces = gridfinitySplitForBed(selectedShape.gridfinityBaseplate, bed, { connectors: true });
    if (!pieces) {
      setNotice(`${selectedShape.name} already fits the ${bed.label} bed`);
      return;
    }
    const yaw = THREE.MathUtils.degToRad(selectedShape.rotation ?? 0);
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const parts = pieces.map((piece) => {
      const built = createGridfinityShape("gridfinityBaseplate", undefined, {
        ...selectedShape,
        id: createLocalId("gridfinity-baseplate"),
        name: `${selectedShape.name} ${String.fromCharCode(65 + piece.col)}${piece.row + 1}`,
        gridfinityBaseplate: piece.spec,
        importedMesh: undefined,
        cadBrep: undefined,
        cadBrepFrame: undefined,
        gridfinityBuilt: undefined,
        edgeTreatments: undefined,
        edgeTreatmentHistory: undefined,
        features: undefined,
      });
      // Piece centres are given about the plate's grid centre; the shape's x/z is its
      // outline centre, which padding and tabs shift, so go through the footprint offset.
      const offset = gridfinityFootprint(built);
      const localX = piece.gridX + (offset?.offsetX ?? 0);
      const localZ = piece.gridZ + (offset?.offsetZ ?? 0);
      const original = gridfinityFootprint(selectedShape);
      const originX = selectedShape.x - (original?.offsetX ?? 0);
      const originZ = selectedShape.z - (original?.offsetZ ?? 0);
      return canonicalizeShape({
        ...built,
        x: originX + localX * cos + localZ * sin,
        z: originZ - localX * sin + localZ * cos,
      });
    });
    commitShapes(
      [...shapesRef.current.filter((shape) => shape.id !== selectedShape.id), ...parts],
      parts.map((shape) => shape.id),
      `Split ${selectedShape.name} into ${parts.length} plates for the ${bed.label} bed`,
    );
    flashCadApply(parts.map((shape) => shape.id), undefined, "separate");
  }, [commitShapes, flashCadApply, selectedShape, selectedShapes.length]);

  const canSplitSelectedGridfinityPlate = useMemo(() => {
    if (selectedShapes.length !== 1 || !selectedShape || selectedShape.kind !== "gridfinityBaseplate" || !selectedShape.gridfinityBaseplate) return false;
    return gridfinitySplitForBed(selectedShape.gridfinityBaseplate, normalizePrinterBed(workspaceSettings), { connectors: true }) !== null;
  }, [selectedShape, selectedShapes.length, workspaceSettings]);

  const reduceSelectedMesh = useCallback(async (keepFraction: number) => {
    if (!selectedShape?.importedMesh) {
      setNotice("Select an imported mesh to reduce");
      return;
    }
    if (selectedShape.locked) {
      setNotice("Unlock the object before reducing triangles");
      return;
    }
    let patch: Partial<WorkplaneShape> | null = null;
    try {
      patch = await simplifiedImportedShapePatch(selectedShape, keepFraction);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not reduce this mesh");
      return;
    }
    if (!patch?.importedMesh) {
      setNotice("Could not reduce this mesh. Try a lower detail setting.");
      return;
    }
    const next = { ...selectedShape, ...patch };
    commitShapes(
      shapesRef.current.map((shape) => (shape.id === selectedShape.id ? next : shape)),
      selectedShape.id,
      `Reduced ${selectedShape.name} to ${patch.importedMesh.triangleCount.toLocaleString()} triangles`,
    );
  }, [commitShapes, selectedShape]);

  const mcpSceneSnapshot = useCallback((includeRawShapes = false): SketchForgeMcpSceneSummary & { rawShapes?: WorkplaneShape[] } => {
    const projectInfo = projectInfoRef.current;
    const currentShapes = shapesRef.current;
    return {
      projectId: projectInfo.projectId,
      projectName: projectInfo.projectName,
      notice: noticeRef.current,
      selectedIds: selectedIdsRef.current,
      shapeCount: currentShapes.length,
      workspace: workspaceSettingsRef.current,
      snap: snapGrid,
      shapes: currentShapes.map(mcpShapeSummary),
      ...(includeRawShapes ? { rawShapes: currentShapes.map((shape) => canonicalizeShape(shape)) } : {}),
    };
  }, [snapGrid]);

  const [draftView,setDraftView] = useState<{token:unknown; image:ReturnType<typeof renderDraft>; parts:WorkplaneShape[]; scene:WorkplaneShape[]; summary:string} | null>(null);
  useEffect(()=>{ setDraftView(v=>v && v.scene!==shapes ? null : v); },[shapes]);
  const modelDrafts = useMemo(() => createModelDrafts(), []);
  const executeMcpCommand = useCallback(async (command: SketchForgeMcpCommand): Promise<unknown> => {
    const params = command.params ?? {};
    const currentShapes = () => shapesRef.current;
    const findShape = (id: unknown) => (typeof id === "string" ? currentShapes().find((shape) => shape.id === id) ?? null : null);

    try {
      lastMcpErrorRef.current = null;
      if (command.action === "preview_model_draft" || command.action === "inspect_model" || command.action === "draft_model" ||
          command.action === "apply_model_draft" || command.action === "discard_model_draft") {
        const host = valuesHostRef.current;
        if (!host) throw new Error("Wait for the editor to finish opening.");
        if(command.action!=="inspect_model") setDraftView(null);
        return await modelDrafts(command.action, params, {
          show:(parts,face,summary)=>{
            const image=renderDraft(parts,face);
            setDraftView({token:params.token,image,parts,scene:currentShapes(),summary});
            return image;
          },
          ...host,
          project: () => projectInfoRef.current.projectId,
          pro: () => Boolean(workspaceSettingsRef.current.peakcadPro),
          laser: () => isLaserDesign(workspaceSettingsRef.current),
          toolBusy: () => host.toolBusy() || valuesController.isRunning() || sketchExtrudeBusyRef.current ||
            sketchActiveRef.current || historyBrowseRef.current !== null || Boolean(edgeModifierRef.current),
        }, command.clientName ?? "");
      }
      if (command.action === "get_scene") {
        return mcpSceneSnapshot(params.includeRawShapes === true);
      }

      if (command.action === "list_objects") {
        return { objects: currentShapes().map(mcpShapeSummary) };
      }

      if (command.action === "select_objects") {
        const requestedIds = mcpStringArray(params.ids ?? params.id);
        const validIds = requestedIds.filter((id) => currentShapes().some((shape) => shape.id === id));
        setSelectedIds(validIds);
        selectedIdsRef.current = validIds;
        setNotice(validIds.length ? `MCP selected ${validIds.length} object${validIds.length === 1 ? "" : "s"}` : "MCP cleared selection");
        return { selectedIds: validIds, objects: currentShapes().filter((shape) => validIds.includes(shape.id)).map(mcpShapeSummary) };
      }

      if (command.action === "delete_objects") {
        const requestedIds = mcpStringArray(params.ids ?? params.id);
        const ids = requestedIds.length ? requestedIds : selectedIdsRef.current;
        const { remaining, removedIds, lockedIds } = planShapeDelete(currentShapes(), ids);
        if (removedIds.length === 0) {
          throw new Error(lockedIds.length ? "Unlock the object before deleting it" : "No matching objects to delete");
        }
        commitShapes(
          remaining,
          [],
          lockedIds.length
            ? `MCP deleted ${removedIds.length} object${removedIds.length === 1 ? "" : "s"} (${lockedIds.length} locked kept)`
            : `MCP deleted ${removedIds.length} object${removedIds.length === 1 ? "" : "s"}`,
        );
        selectedIdsRef.current = [];
        return { deletedIds: removedIds, deletedCount: removedIds.length, lockedKeptIds: lockedIds };
      }

      if (command.action === "create_shape") {
        const rawKind = mcpString(params.kind, "box");
        const kind = rawKind === "cube" ? "box" : rawKind;
        const width = Math.max(MIN_SHAPE_DIMENSION, mcpNumber(params.width ?? params.size, 20));
        const depth = Math.max(MIN_SHAPE_DIMENSION, mcpNumber(params.depth ?? params.size, rawKind === "cube" ? width : 20));
        const height = Math.max(MIN_SHAPE_DIMENSION, mcpNumber(params.height ?? params.size, rawKind === "cube" ? width : 20));
        const x = mcpNumber(params.x, 0);
        const z = mcpNumber(params.z, 0);
        const elevation = mcpNumber(params.elevation, 0);
        const color = mcpString(params.color, kind === "cylinder" ? "#d97813" : "#d41721");
        const name = mcpString(params.name, kind === "cylinder" ? "Cylinder" : kind === "sketch" ? "Sketch extrusion" : rawKind === "cube" ? "Cube" : "Box");
        let shape: WorkplaneShape;
        if (kind === "sketch") {
          const hostShapeId = typeof params.hostShapeId === "string" && params.hostShapeId.trim()
            ? params.hostShapeId.trim()
            : undefined;
          const host = hostShapeId
            ? currentShapes().find((entry) => entry.id === hostShapeId && !entry.hole && !entry.hidden && !entry.locked)
            : undefined;
          if (!host && hostShapeId && findShape(hostShapeId)?.locked) {
            throw new Error("Unlock the host object before sketching on it");
          }
          // Bake on the host top face when hosted so hole auto-cut overlaps the solid.
          const hostPlane = host
            ? {
                ...defaultSketchPlane(),
                origin: {
                  x: host.x,
                  y: (host.elevation ?? 0) + host.height,
                  z: host.z,
                },
                uAxis: { x: 1, y: 0, z: 0 },
                vAxis: { x: 0, y: 0, z: 1 },
                normal: { x: 0, y: 1, z: 0 },
                hostShapeId,
              }
            : undefined;
          const profile = {
            ...defaultMcpSketchProfile(width, depth),
            ...(hostPlane ? { sketchPlane: hostPlane } : {}),
          };
          const extruded = shapeFromSketchProfile(profile, height);
          if (!extruded) throw new Error("Could not create the sketch profile");
          const withHost = hostPlane
            ? {
                ...extruded,
                sketchPlane: hostPlane,
                sketchProfile: extruded.sketchProfile
                  ? { ...extruded.sketchProfile, sketchPlane: hostPlane }
                  : extruded.sketchProfile,
              }
            : extruded;
          shape = canonicalizeShape({
            ...withHost,
            name,
            color,
            x: host ? host.x + x : x,
            z: host ? host.z + z : z,
            elevation: host ? (host.elevation ?? 0) + host.height : elevation,
            rotation: mcpNumber(params.rotation, 0),
            rotationX: mcpNumber(params.rotationX, 0),
            rotationZ: mcpNumber(params.rotationZ, 0),
          });
        } else if (kind === "box" || kind === "cylinder") {
          shape = sceneShape({
            name,
            kind,
            color,
            x,
            z,
            elevation,
            width,
            depth,
            height,
            size: Math.max(width, depth),
            rotation: mcpNumber(params.rotation, 0),
            rotationX: mcpNumber(params.rotationX, 0),
            rotationZ: mcpNumber(params.rotationZ, 0),
            sides: kind === "cylinder" ? Math.max(3, Math.floor(mcpNumber(params.sides, 96))) : undefined,
          });
        } else {
          const asset = toolbarShapeAssets.find((entry) => entry.kind === kind || entry.id === rawKind);
          if (!asset || asset.kind === "thread") {
            throw new Error("create_shape supports box, cube, cylinder, sketch, sphere, cone, pyramid, roof, polygon, roundRoof, halfSphere, torus, tube, gear, and text. Use create_thread for threads.");
          }
          const made = makeShapeFromAsset(asset, { x, z, elevation }, workspaceSettingsRef.current.displayQuality);
          shape = sceneShape({
            ...made,
            name,
            color: mcpString(params.color, asset.color),
            x,
            z,
            elevation,
            width,
            depth,
            height,
            size: Math.max(width, depth),
            rotation: mcpNumber(params.rotation, 0),
            rotationX: mcpNumber(params.rotationX, 0),
            rotationZ: mcpNumber(params.rotationZ, 0),
            ...(typeof params.sides === "number" ? { sides: Math.max(3, Math.floor(params.sides)) } : {}),
            ...(typeof params.text === "string" ? { text: params.text } : {}),
          });
        }
        const committedShape = canonicalizeShape(bakeShapeTransformIntoMesh(shape));
        commitShapes([...currentShapes(), committedShape], committedShape.id, `${committedShape.name} added by MCP`);
        return { object: mcpShapeSummary(committedShape) };
      }

      if (command.action === "import_mesh") {
        const positions = mcpFiniteNumberArray(params.positions);
        const normals = mcpFiniteNumberArray(params.normals);
        if (positions.length < 9 || positions.length % 9 !== 0) {
          throw new Error("import_mesh requires positions as triangle xyz values");
        }
        let minX = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let minY = Number.POSITIVE_INFINITY;
        let maxY = Number.NEGATIVE_INFINITY;
        let minZ = Number.POSITIVE_INFINITY;
        let maxZ = Number.NEGATIVE_INFINITY;
        for (let index = 0; index < positions.length; index += 3) {
          const x = positions[index];
          const y = positions[index + 1];
          const z = positions[index + 2];
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
          minZ = Math.min(minZ, z);
          maxZ = Math.max(maxZ, z);
        }
        const width = Math.max(MIN_SHAPE_DIMENSION, mcpNumber(params.width, maxX - minX));
        const depth = Math.max(MIN_SHAPE_DIMENSION, mcpNumber(params.depth, maxZ - minZ));
        const height = Math.max(MIN_SHAPE_DIMENSION, mcpNumber(params.height, maxY - minY));
        const shape = canonicalizeShape({
          id: createLocalId("mcp-imported-mesh"),
          name: mcpString(params.name, "Imported mesh"),
          kind: "mesh",
          color: mcpString(params.color, "#9bd7f0"),
          x: mcpNumber(params.x, 0),
          z: mcpNumber(params.z, 0),
          elevation: mcpNumber(params.elevation, 0),
          size: Math.max(width, depth),
          width,
          depth,
          height,
          rotation: mcpNumber(params.rotation, 0),
          rotationX: mcpNumber(params.rotationX, 0),
          rotationZ: mcpNumber(params.rotationZ, 0),
          importedMesh: {
            positions,
            normals: normals.length === positions.length ? normals : undefined,
            baseWidth: width,
            baseDepth: depth,
            baseHeight: height,
            triangleCount: Math.floor(positions.length / 9),
            sourceFormat: "json",
          },
          locked: false,
          hidden: false,
        } satisfies WorkplaneShape);
        commitShapes([...currentShapes(), shape], shape.id, `${shape.name} imported by MCP`);
        return { object: mcpShapeSummary(shape) };
      }

      if (command.action === "update_object") {
        const target = findShape(params.id);
        if (!target) throw new Error("Object not found");
        if (target.locked) throw new Error("Unlock the object before updating it");
        const patch: ShapeUpdatePatch = {};
        const rotationWasRequested = [params.rotation, params.rotationX, params.rotationZ].some(
          (value) => typeof value === "number" && Number.isFinite(value),
        );
        (["x", "z", "elevation", "width", "depth", "height", "size", "rotation", "rotationX", "rotationZ"] as const).forEach((key) => {
          if (typeof params[key] === "number" && Number.isFinite(params[key])) {
            patch[key] = params[key];
          }
        });
        if (typeof params.color === "string") patch.color = params.color;
        if (typeof params.name === "string") patch.name = params.name;
        if (typeof params.hole === "boolean") patch.hole = params.hole;

        // Face-sketch cutters: mirror updateShape auto-cut when MCP sets hole:true.
        if (patch.hole && target.sketchPlane?.hostShapeId) {
          const holeShape = withHoleMode(target, true, typeof patch.color === "string" ? patch.color : undefined);
          const hostId = target.sketchPlane.hostShapeId;
          const host = currentShapes().find(
            (shape) => shape.id === hostId && !shape.hole && !shape.locked && !shape.hidden,
          );
          if (!host) {
            const nextShapes = currentShapes().map((shape) => (shape.id === target.id ? holeShape : shape));
            commitShapes(nextShapes, target.id, "MCP changed selection to hole — select a solid and Group to cut");
            return { object: mcpShapeSummary(holeShape), autoCut: false, reason: "host_not_found" };
          }
          const sourceFingerprint = projectShapesFingerprint(currentShapes());
          const sourceProjectId = projectInfoRef.current.projectId;
          const result = await buildGroupedShapeFromSelection([withHoleMode(host, false), holeShape]);
          if (projectInfoRef.current.projectId !== sourceProjectId || projectShapesFingerprint(currentShapes()) !== sourceFingerprint) {
            throw new Error("The scene changed while cutting; run the command again");
          }
          if (result.group) {
            const linkedGroup = asPreservedCsgBody(host, result.group);
            commitShapes(
              currentShapes().filter((shape) => shape.id !== host.id && shape.id !== target.id).concat(linkedGroup),
              linkedGroup.id,
              `MCP cut hole into ${host.name}`,
            );
            return { object: mcpShapeSummary(linkedGroup), autoCut: true };
          }
          if (result.consumed) {
            commitShapes(
              currentShapes().filter((shape) => shape.id !== host.id && shape.id !== target.id),
              null,
              "MCP hole consumed the host solid",
            );
            return { consumed: true, autoCut: true };
          }
          const nextShapes = currentShapes().map((shape) => (shape.id === target.id ? holeShape : shape));
          commitShapes(nextShapes, target.id, result.failureNotice);
          return { object: mcpShapeSummary(holeShape), autoCut: false, reason: result.failureNotice };
        }

        const nextShapes = currentShapes().map((shape) => {
          if (shape.id !== target.id) return shape;
          const patched = { ...shape, ...cleanShapePatch(clampShapeSizePatch(patch)) };
          const width = shapeWidth(patched);
          const depth = shapeDepth(patched);
          const sized = { ...patched, size: Math.max(width, depth) };
          const canonical = canonicalizeShape(
            "hole" in patch ? withHoleMode(sized, Boolean(patch.hole), typeof patch.color === "string" ? patch.color : undefined) : sized,
          );
          return rotationWasRequested ? canonicalizeShape(bakeShapeTransformIntoMesh(canonical)) : canonical;
        });
        const updated = nextShapes.find((shape) => shape.id === target.id) as WorkplaneShape;
        commitShapes(nextShapes, target.id, `${updated.name} updated by MCP`);
        return { object: mcpShapeSummary(updated) };
      }

      if (command.action === "align_objects") {
        const axis = params.axis === "x" || params.axis === "y" || params.axis === "z" ? params.axis : null;
        const target = params.target === "min" || params.target === "center" || params.target === "max" ? params.target : null;
        if (!axis || !target) throw new Error("align_objects requires axis x/y/z and target min/center/max");
        const requestedIds = mcpStringArray(params.ids);
        const ids = requestedIds.length ? requestedIds : selectedIdsRef.current;
        const selectedForAlign = currentShapes().filter((shape) => ids.includes(shape.id));
        if (selectedForAlign.length < 2) throw new Error("Select at least two objects to align");
        const validIds = selectedForAlign.map((shape) => shape.id);
        const requestedAnchorId = typeof params.anchorId === "string" ? params.anchorId : null;
        const anchorId = effectiveAlignmentAnchorId(selectedForAlign, requestedAnchorId);
        const { nextShapes, moved } = alignedShapesForSelection(currentShapes(), validIds, selectedForAlign, anchorId, axis, target);
        if (moved === 0) {
          setSelectedIds(validIds);
          selectedIdsRef.current = validIds;
          setNotice(`MCP alignment already ${alignmentLabel(axis, target)}`);
          return {
            moved,
            selectedIds: validIds,
            anchorId,
            objects: selectedForAlign.map(mcpShapeSummary),
          };
        }
        commitShapes(nextShapes, validIds, `MCP aligned ${moved} object${moved === 1 ? "" : "s"} ${alignmentLabel(axis, target)}`);
        return {
          moved,
          selectedIds: validIds,
          anchorId,
          objects: nextShapes.filter((shape) => validIds.includes(shape.id)).map(mcpShapeSummary),
        };
      }

      if (command.action === "group_objects") {
        const groupable = groupableShapes(currentShapes(), mcpStringArray(params.ids));
        if (groupable.length < 2) throw new Error("Select at least two solids to group (construction planes stay out of Group)");
        if (groupable.some((shape) => shape.locked)) throw new Error("Unlock every selected object before grouping");
        const operandIds = new Set(groupable.map((shape) => shape.id));
        const sourceFingerprint = projectShapesFingerprint(currentShapes());
        const sourceProjectId = projectInfoRef.current.projectId;
        const result = await buildGroupedShapeFromSelection(groupable);
        if (projectInfoRef.current.projectId !== sourceProjectId || projectShapesFingerprint(currentShapes()) !== sourceFingerprint) {
          throw new Error("The scene changed while grouping; run the command again");
        }
        if (!result.group) {
          if (result.consumed) {
            const kept = currentShapes().filter((shape) => !operandIds.has(shape.id));
            commitShapes(kept, null, "MCP group consumed solid");
            return { consumed: true, objects: kept.map(mcpShapeSummary) };
          }
          throw new Error(result.failureNotice);
        }
        const { next, linkedGroup, groupedIds } = placeGroupedShape(currentShapes(), groupable, result.group, result.leftOutShapes);
        commitShapes(next, linkedGroup.id, `MCP grouped ${groupedIds.size} objects`);
        flashCadApply(linkedGroup.id, undefined, "combine");
        if (result.qualityNotice) setNotice(result.qualityNotice);
        return {
          object: mcpShapeSummary(linkedGroup),
          ...(result.qualityNotice ? { qualityNotice: result.qualityNotice } : {}),
        };
      }

      if (command.action === "ungroup_objects") {
        const requestedIds = mcpStringArray(params.ids ?? params.id);
        const ids = requestedIds.length ? new Set(requestedIds) : new Set(selectedIdsRef.current);
        const groups = currentShapes().filter((shape) => ids.has(shape.id) && shape.groupedShapes?.length);
        if (groups.length === 0) throw new Error("Select at least one group to ungroup");
        const targetId = pickGroupToUngroup(
          requestedIds.length ? requestedIds : selectedIdsRef.current,
          groups.map((group) => group.id),
        );
        const target = groups.find((group) => group.id === targetId) ?? groups[groups.length - 1];
        const restored = restoreGroupedChildren(target);
        commitShapes(
          [...currentShapes().filter((shape) => shape.id !== target.id), ...restored],
          restored.map((shape) => shape.id),
          "MCP ungrouped last group",
        );
        flashCadApply(restored.map((shape) => shape.id), undefined, "separate");
        return { objects: restored.map(mcpShapeSummary) };
      }

      if (command.action === "tie_objects") {
        const groupable = groupableShapes(currentShapes(), mcpStringArray(params.ids));
        if (groupable.length < 2) throw new Error("Select at least two objects to tie");
        if (groupable.some((shape) => shape.locked)) throw new Error("Unlock every object before tying");
        const assembly = groupedShape(groupable);
        if (!assembly) throw new Error("Could not tie this selection");
        let linked = assembly;
        groupable.forEach((shape, index) => {
          const child = linked.groupedShapes?.[index];
          if (child) linked = rewriteSketchHostIds(linked, shape.id, child.id);
        });
        const tiedIds = new Set(groupable.map((shape) => shape.id));
        commitShapes(
          [...currentShapes().filter((shape) => !tiedIds.has(shape.id)), linked],
          linked.id,
          `Tied ${groupable.length} shapes`,
        );
        flashCadApply(linked.id, undefined, "combine");
        return { object: mcpShapeSummary(linked) };
      }

      if (command.action === "intersect_objects") {
        const ids = new Set(mcpStringArray(params.ids));
        const groupable = currentShapes().filter((shape) => ids.has(shape.id) && !shape.locked);
        if (!canIntersectShapes(groupable)) {
          throw new Error("Intersect needs two or more overlapping shapes, at least one of them solid");
        }
        const sourceFingerprint = projectShapesFingerprint(currentShapes());
        const sourceProjectId = projectInfoRef.current.projectId;
        const result = await buildIntersectionShapeFromSelection(groupable);
        if (projectInfoRef.current.projectId !== sourceProjectId || projectShapesFingerprint(currentShapes()) !== sourceFingerprint) {
          throw new Error("The scene changed while intersecting; run the command again");
        }
        const operandIds = new Set(groupable.map((shape) => shape.id));
        const remaining = currentShapes().filter((shape) => !operandIds.has(shape.id));
        if (result.empty || !result.group) {
          if (result.empty) {
            commitShapes(remaining, null, "Intersection is empty");
            return { empty: true };
          }
          throw new Error(result.failureNotice);
        }
        commitShapes([...remaining, result.group], result.group.id, `Intersected ${groupable.length} shapes`);
        flashCadApply(result.group.id, undefined, "combine");
        return { object: mcpShapeSummary(result.group) };
      }

      if (command.action === "mirror_objects") {
        const requested = mcpStringArray(params.ids ?? params.id);
        const chosen = requested.length ? requested : selectedIdsRef.current;
        const side = parseMirrorSide(params.side) ?? (params.axis === "y" ? "top" : params.axis === "z" ? "front" : "right");
        const chosenShapes = currentShapes().filter((shape) => chosen.includes(shape.id));
        const { nextShapes, copies } = mirroredCopiesForSelection(currentShapes(), chosenShapes, side);
        if (copies.length === 0) throw new Error("Nothing to mirror");
        commitShapes(nextShapes, copies.map((copy) => copy.id), mirrorCopyLabel(copies.length, side));
        return { copied: copies.length, objects: copies.map(mcpShapeSummary) };
      }

      if (command.action === "circular_pattern") {
        const ids = mcpStringArray(params.ids ?? params.id);
        const sources = currentShapes().filter((shape) => ids.includes(shape.id) && !shape.locked && !isConstructionShape(shape));
        if (sources.length === 0) throw new Error("Choose at least one unlocked object");
        if (sources.some((shape) => shape.patternFeature)) throw new Error("One of those objects is already part of a pattern. Dissolve that pattern first.");
        const center = typeof params.centerX === "number" && typeof params.centerZ === "number"
          ? { x: params.centerX, z: params.centerZ }
          : defaultCircularPatternCenter(sources);
        const radius = clampCircularPatternRadius(mcpNumber(params.radius, circularPatternSuggestedRadius(sources, center)));
        const count = clampCircularPatternCount(mcpNumber(params.count, CIRCULAR_PATTERN_DEFAULT_COUNT));
        const rotation = clampCircularPatternRotation(mcpNumber(params.rotation, 0));
        const preview = circularPatternInstances(sources, center, count, {
          radius,
          rotationOffset: rotation,
          createId: circularPatternCopyId,
        });
        const sourceIds = new Set(sources.map((shape) => shape.id));
        let tagged: WorkplaneShape[] = [];
        for (const source of sources) {
          const instances = preview.filter((shape) => shape.id === source.id || shape.id.startsWith(`${source.id}__circular_pattern__`));
          tagged = tagged.concat(tagCircularPatternInstances(
            instances.length ? instances : [source],
            source,
            { count, center, radius, rotationOffset: rotation },
            patternFeatureId(),
          ));
        }
        commitShapes(
          currentShapes().filter((shape) => !sourceIds.has(shape.id)).concat(tagged),
          tagged.map((shape) => shape.id),
          `Circular pattern ×${count}`,
        );
        return { count, radius, objects: tagged.map(mcpShapeSummary) };
      }

      if (command.action === "linear_pattern") {
        const ids = mcpStringArray(params.ids ?? params.id);
        const sources = currentShapes().filter((shape) => ids.includes(shape.id) && !shape.locked && !isConstructionShape(shape));
        if (sources.length === 0) throw new Error("Choose at least one unlocked object");
        if (sources.some((shape) => shape.patternFeature)) throw new Error("One of those objects is already part of a pattern. Dissolve that pattern first.");
        const session = {
          countX: clampLinearPatternCount(mcpNumber(params.countX, LINEAR_PATTERN_DEFAULT_COUNT_X)),
          countZ: clampLinearPatternCount(mcpNumber(params.countZ, LINEAR_PATTERN_DEFAULT_COUNT_Z)),
          countY: clampLinearPatternCount(mcpNumber(params.countY, LINEAR_PATTERN_DEFAULT_COUNT_Y)),
          spacingX: clampLinearPatternSpacing(mcpNumber(params.spacingX, linearPatternSuggestedSpacing(sources, "x"))),
          spacingZ: clampLinearPatternSpacing(mcpNumber(params.spacingZ, linearPatternSuggestedSpacing(sources, "z"))),
          spacingY: clampLinearPatternSpacing(mcpNumber(params.spacingY, linearPatternSuggestedSpacing(sources, "y"))),
        };
        const preview = linearPatternInstances(sources, session, session);
        const sourceIds = new Set(sources.map((shape) => shape.id));
        let tagged: WorkplaneShape[] = [];
        for (const source of sources) {
          const instances = preview.filter((shape) => shape.id === source.id || shape.id.startsWith(`${source.id}__linear_pattern__`));
          tagged = tagged.concat(tagLinearPatternInstances(
            instances.length ? instances : [source],
            source,
            session,
            patternFeatureId(),
          ));
        }
        commitShapes(
          currentShapes().filter((shape) => !sourceIds.has(shape.id)).concat(tagged),
          tagged.map((shape) => shape.id),
          `Linear pattern ×${tagged.length}`,
        );
        return { ...session, objects: tagged.map(mcpShapeSummary) };
      }

      if (command.action === "duplicate_objects") {
        const ids = mcpStringArray(params.ids ?? params.id);
        const sources = currentShapes().filter((shape) => (ids.length ? ids.includes(shape.id) : selectedIdsRef.current.includes(shape.id)));
        if (sources.length === 0) throw new Error("Choose at least one object to duplicate");
        const duplicates = sources.map((shape) => duplicateShapeWithFreshIds(shape, createLocalId(`${shape.id}-copy`)));
        commitShapes(
          [...currentShapes(), ...duplicates],
          duplicates.map((shape) => shape.id),
          `Duplicated ${duplicates.length} shape${duplicates.length === 1 ? "" : "s"}`,
        );
        return { objects: duplicates.map(mcpShapeSummary) };
      }

      if (command.action === "hide_objects") {
        const ids = mcpStringArray(params.ids ?? params.id);
        const chosen = new Set(ids.length ? ids : selectedIdsRef.current);
        if (chosen.size === 0) throw new Error("Choose at least one object");
        const hidden = typeof params.hidden === "boolean" ? params.hidden : true;
        const { next, changedIds, nextSelected } = planShapeVisibility(currentShapes(), chosen, hidden, selectedIdsRef.current);
        if (changedIds.length === 0) return { hidden, ids: [] };
        commitShapes(next, nextSelected, hidden ? "Hidden by a model" : "Shown by a model");
        selectedIdsRef.current = nextSelected;
        return { hidden, ids: changedIds };
      }

      if (command.action === "drop_objects") {
        const ids = mcpStringArray(params.ids ?? params.id);
        const chosen = new Set(ids.length ? ids : selectedIdsRef.current);
        if (chosen.size === 0) throw new Error("Choose at least one object");
        const { next, changedIds } = changeUnlockedShapes(currentShapes(), chosen, (shape) => {
          const patch = dropPatchOntoFrame(shape, meshAabb(shape));
          return Math.abs((patch.elevation ?? 0) - (shape.elevation ?? 0)) > 1e-6 ? { ...shape, ...patch } : null;
        });
        if (changedIds.length === 0) return { ids: [] };
        commitShapes(next, [...chosen], "Dropped onto the workplane");
        return { ids: changedIds };
      }

      if (command.action === "undo" || command.action === "redo") {
        if (projectInteractionActiveRef.current) throw new Error("Finish the current drag before changing history");
        const currentIndex = historyIndexRef.current;
        const nextIndex = command.action === "undo" ? currentIndex - 1 : currentIndex + 1;
        if (nextIndex < 0 || nextIndex >= historyRef.current.length) {
          throw new Error(command.action === "undo" ? "Nothing to undo" : "Nothing to redo");
        }
        await restoreHistoryEntry(nextIndex, command.action === "undo" ? "Undo" : "Redo", false);
        return { historyIndex: nextIndex, shapeCount: shapesRef.current.length };
      }

      if (command.action === "reduce_mesh") {
        const target = findShape(params.id) ?? (selectedIdsRef.current.length === 1 ? findShape(selectedIdsRef.current[0]) : null);
        if (!target?.importedMesh) throw new Error("Choose an imported mesh");
        if (target.locked) throw new Error("Unlock the object before reducing it");
        const patch = await simplifiedImportedShapePatch(target, mcpNumber(params.keepFraction, 0.5));
        if (!patch?.importedMesh) throw new Error("Could not reduce this mesh");
        const next = { ...target, ...patch };
        commitShapes(
          currentShapes().map((shape) => shape.id === target.id ? next : shape),
          next.id,
          `Reduced ${target.name}`,
        );
        return { object: mcpShapeSummary(next), triangleCount: patch.importedMesh.triangleCount };
      }

      if (command.action === "export_model") {
        const format = params.format === "obj" || params.format === "3mf" || params.format === "stl" ? params.format : "stl";
        const ids = mcpStringArray(params.ids ?? params.id);
        const source = (ids.length
          ? currentShapes().filter((shape) => ids.includes(shape.id))
          : selectedIdsRef.current.length
            ? currentShapes().filter((shape) => selectedIdsRef.current.includes(shape.id))
            : currentShapes()
        ).filter((shape) => !shape.hole && !shape.hidden && !isConstructionShape(shape));
        if (source.length === 0) throw new Error("Nothing to export");
        const fileName = projectExportFileName(projectInfoRef.current.projectName, format);
        // Files leave at full smoothness, whatever the view is set to draw.
        const textures = await holdSurfaceTextures(source);
        if (textures.failed.length > 0) throw new Error(textureFailureNotice(textures.failed));
        if (format === "3mf") {
          const exported = withHeldTextures(textures, () => withDisplayQuality("smooth", () => to3mfForShapes(source)));
          await downloadBlobFile(fileName, exported.bytes, "model/3mf");
          return { fileName, format, count: source.length };
        }
        if (format === "obj") {
          const meshes = withHeldTextures(textures, () => withDisplayQuality("smooth", () => source.map(printMeshForShape)));
          await downloadTextFile(fileName, toObj(meshes), "text/plain");
        } else {
          await downloadBlobFile(fileName, withHeldTextures(textures, () => withDisplayQuality("smooth", () => toStlForShapes(source))), "model/stl");
        }
        return { fileName, format, count: source.length };
      }

      if (command.action === "boolean_cut") {
        const solidIds = new Set(mcpStringArray(params.solidIds ?? params.solids));
        const holeIds = new Set(mcpStringArray(params.holeIds ?? params.holes));
        const operandIds = new Set([...solidIds, ...holeIds]);
        const operands = currentShapes()
          .filter((shape) => operandIds.has(shape.id))
          .map((shape) => holeIds.has(shape.id) ? withHoleMode(shape, true) : withHoleMode(shape, false));
        if (!operands.some((shape) => !shape.hole) || !operands.some((shape) => shape.hole)) {
          throw new Error("Provide at least one solidId and one holeId for boolean_cut");
        }
        if (operands.some((shape) => shape.locked)) {
          throw new Error("Unlock every boolean operand before cutting");
        }
        const sourceFingerprint = projectShapesFingerprint(currentShapes());
        const sourceProjectId = projectInfoRef.current.projectId;
        const result = await buildGroupedShapeFromSelection(operands);
        if (projectInfoRef.current.projectId !== sourceProjectId || projectShapesFingerprint(currentShapes()) !== sourceFingerprint) {
          throw new Error("The scene changed while cutting; run the command again");
        }
        const remainingShapes = currentShapes().filter((shape) => !operandIds.has(shape.id));
        if (result.consumed) {
          commitShapes(remainingShapes, null, "MCP cut consumed solid");
          return { consumed: true };
        }
        if (!result.group) {
          throw new Error(result.failureNotice);
        }
        commitShapes([...remainingShapes, result.group], result.group.id, "MCP boolean cut complete");
        flashCadApply(result.group.id, undefined, "combine");
        return { object: mcpShapeSummary(result.group) };
      }

      if (command.action === "separate_parts") {
        const target = findShape(params.id) ?? (selectedIdsRef.current.length === 1 ? findShape(selectedIdsRef.current[0]) : null);
        if (!target) throw new Error("Select one object to separate");
        if (target.locked) throw new Error("Unlock the object before separating parts");
        const parts = separateShapeParts(target);
        if (parts.length <= 1) throw new Error("The selected object has only one connected part");
        commitShapes([...currentShapes().filter((shape) => shape.id !== target.id), ...parts], parts.map((shape) => shape.id), `MCP separated ${parts.length} parts`);
        return { objects: parts.map(mcpShapeSummary) };
      }

      if (command.action === "list_edges") {
        const target = findShape(params.id);
        if (!target) throw new Error("Object not found");
        invalidateCadModifierSession();
        const sharpAngle = Math.max(1, Math.min(CAD_MODIFIER_MAX_SHARP_ANGLE, mcpNumber(params.sharpAngle, 25)));
        const { response } = await prepareCadModifierForMcp(target, sharpAngle);
        const selectableEdgeIds = response.edges.filter((edge) => selectableCadModifierEdge(edge, sharpAngle)).map((edge) => edge.id);
        const faces = response.planarFaces ?? [];
        const largest = largestUpFace(faces);
        const matched = params.query === undefined ? undefined : resolveEdgeQuery(parseEdgeQuery(params.query), response.edges,
          response.edges.filter(e => selectableCadModifierEdge(e, sharpAngle)), faces);
        return { object: mcpShapeSummary(target), sharpAngle, selectableEdgeIds, matched,
          largestUpFace: largest ? {id:largest.id,area:largest.area,normal:largest.normal,origin:largest.origin} : null,
          edges: params.query === undefined ? response.edges : undefined };
      }

      if (command.action === "apply_edge_treatment") {
        const target = findShape(params.id);
        if (!target) throw new Error("Object not found");
        if (target.locked) throw new Error("Unlock the object before rounding or chamfering its edges");
        if (target.hole) throw new Error("Fillet and chamfer work on solids, not holes");
        return applyCadModifierForMcp(target, params);
      }

      if (command.action === "edit_sketch") {
        const raw = findShape(params.id)
          ?? (typeof params.id === "string" ? findShapeInTree(currentShapes(), params.id) : null)
          ?? (selectedIdsRef.current[0] ? findShape(selectedIdsRef.current[0]) : null);
        const target = resolveEditableSketchShape(raw, { preferFaceFeatures: true });
        if (!target || !shapeHasEditableSketch(target)) throw new Error("edit_sketch requires a sketched solid or face sketch feature id");
        const session = beginEditSketchSession(target, "3d");
        if (!session?.doc) throw new Error("Shape has no editable sketch document");
        const profile = target.sketchProfile ?? sketchDocToProfile(session.doc);
        beginSketch(profile, target.id, target.sketchPlane ?? session.doc.plane, session.doc);
        return {
          editingShapeId: target.id,
          sketchId: session.doc.id,
          status: solveSketchDoc(session.doc).status,
          constraintCount: session.doc.constraints.length,
          dimensionCount: session.doc.dimensions.length,
        };
      }

      if (command.action === "set_sketch_dimension") {
        const raw = findShape(params.id)
          ?? (typeof params.id === "string" ? findShapeInTree(currentShapes(), params.id) : null)
          ?? (selectedIdsRef.current[0] ? findShape(selectedIdsRef.current[0]) : null);
        const target = resolveEditableSketchShape(raw);
        if (!target?.sketchDoc) throw new Error("set_sketch_dimension requires a sketched solid with sketchDoc");
        const dimensionId = typeof params.dimensionId === "string" ? params.dimensionId : target.sketchDoc.dimensions[0]?.id;
        const value = typeof params.value === "number" ? params.value : Number.NaN;
        if (!dimensionId || !Number.isFinite(value) || value <= 0) throw new Error("Provide dimensionId and a positive value");
        const solved = setDrivingDimensionValue(target.sketchDoc, dimensionId, value);
        const rebuild = await rebuildSketchedShape(target, solved.doc);
        if (!rebuild.ok) throw new Error(rebuild.message);
        const rebuilt = rebuild.shape;
        const owner = findCsgBodyOwningLeaf(currentShapes(), target.id);
        if (owner) {
          const remeshGen = remeshGenerationRef.current + 1;
          remeshGenerationRef.current = remeshGen;
          const { body, remeshed } = await updateCsgLeafAndRemesh(owner, target.id, rebuilt);
          if (remeshGen !== remeshGenerationRef.current) {
            return { object: mcpShapeSummary(owner), dimensionId, value, status: solved.status, dof: solved.dof, remeshed: false, stale: true };
          }
          commitShapes(
            currentShapes().map((shape) => (shape.id === owner.id ? body : shape)),
            body.id,
            `MCP sketch dimension → ${value.toFixed(2)} mm`,
          );
          if (!remeshed) {
            setNotice("Could not remesh after dimension change — last good mesh kept. Ungroup then Group to retry.");
          }
          return {
            object: mcpShapeSummary(body),
            dimensionId,
            value,
            status: solved.status,
            dof: solved.dof,
            remeshed,
          };
        }
        commitShapes(
          currentShapes().map((shape) => (shape.id === target.id ? rebuilt : shape)),
          rebuilt.id,
          `MCP sketch dimension → ${value.toFixed(2)} mm`,
        );
        return {
          object: mcpShapeSummary(rebuilt),
          dimensionId,
          value,
          status: solved.status,
          dof: solved.dof,
        };
      }

      if (command.action === "inspect_errors") {
        return {
          notice: noticeRef.current,
          edgeModifierError: edgeModifierRef.current?.error ?? null,
          lastMcpError: lastMcpErrorRef.current,
        };
      }

      if (command.action === "capture_image") {
        const face = mcpString(params.face, "current") as SketchForgeMcpViewFace;
        const image = await (window.sketchforgeCaptureView?.(face) ?? window.sketchforgeCaptureCanvas?.() ?? "");
        if (!image || image.length < 100) {
          throw new Error("The Mintr viewport did not return an image");
        }
        return { face, dataUrl: image, bytesApprox: Math.floor(image.length * 0.75) };
      }

      if (command.action === "hollow") {
        const target = findShape(params.id);
        if (!target) throw new Error("Object not found");
        if (target.locked || target.hole) throw new Error("Select one unlocked solid");
        const openings = (Array.isArray(params.openings) ? params.openings : ["top"]).filter(
          (side): side is ShellSide => typeof side === "string" && (SHELL_SIDES as readonly string[]).includes(side),
        );
        if (openings.length === 0) openings.push("top");
        const maxWall = shellMaxThickness(
          { width: shapeWidth(target), depth: shapeDepth(target), height: target.height },
          openings,
        );
        const thickness = Math.min(Math.max(0.2, mcpNumber(params.thickness, 2)), maxWall);
        const corners = params.corners === "round" ? "round" : "sharp";
        const cornerRadius = Math.min(Math.max(0.2, mcpNumber(params.cornerRadius, thickness)), thickness);
        invalidateCadModifierSession();
        await prepareCadModifierForMcp(target, 12);
        const preview = await postCadModifierRequestAsync({
          type: "hollow",
          thickness,
          openings,
          corners,
          cornerRadius,
          quality: "standard",
        }, [], 60000);
        if (preview.type !== "preview") throw new Error("Could not hollow that object");
        const raw = shapeFromCadMesh(target, preview.positions, preview.normals, preview.indices, preview.brep, preview.step);
        if (!raw) throw new Error("The hollow result was empty");
        const next = canonicalizeShape({
          ...raw,
          cadDisplayEdges: cadDisplayEdgesForShape(raw, preview.displayEdges),
          cadDisplayEdgesVersion: 2 as const,
        });
        commitShapes(
          currentShapes().map((shape) => shape.id === target.id ? next : shape),
          next.id,
          "Hollowed by a model",
        );
        return { object: mcpShapeSummary(next), thickness, openings };
      }

      if (command.action === "split") {
        const target = findShape(params.id);
        if (!target) throw new Error("Object not found");
        if (target.kind === "gridfinityBin") throw new Error("Gridfinity bins stay in one piece");
        if (target.locked) throw new Error("Unlock the object before splitting it");
        const axis = params.axis === "y" || params.axis === "z" ? params.axis : "x";
        const parts = splitShapeWithPlane(target, { axis, offset: mcpNumber(params.offset, 0) });
        if (parts.length < 2) throw new Error("The cut has to cross the object");
        commitShapes(
          currentShapes().flatMap((entry) => entry.id === target.id ? parts : [entry]),
          parts.map((part) => part.id),
          "Split by a model",
        );
        return { objects: parts.map(mcpShapeSummary) };
      }

      if (command.action === "snap_faces" || command.action === "lay_flat") {
        const sideOf = (value: unknown) => {
          const side = typeof value === "string" ? value : "";
          return (SHELL_SIDES as readonly string[]).includes(side) ? side as ShellSide : null;
        };
        if (command.action === "lay_flat") {
          const target = findShape(params.id);
          const faceName = sideOf(params.face);
          if (!target || !faceName) throw new Error("Choose an object and a face");
          if (target.locked) throw new Error("Unlock the object before laying it flat");
          const face = faceSampleForSide(target, faceName);
          const pose = face ? layFaceOnWorkplane(target, face) : null;
          if (!pose) throw new Error("Could not lay that face flat");
          const next = { ...target, ...pose };
          commitShapes(currentShapes().map((shape) => shape.id === target.id ? next : shape), target.id, "Laid flat by a model");
          return { object: mcpShapeSummary(next) };
        }
        const source = findShape(params.sourceId);
        const target = findShape(params.targetId);
        const sourceFaceName = sideOf(params.sourceFace);
        const targetFaceName = sideOf(params.targetFace);
        if (!source || !target || !sourceFaceName || !targetFaceName) throw new Error("Choose two objects and a face on each");
        if (source.locked) throw new Error("Unlock the object before snapping it");
        const sourceFace = faceSampleForSide(source, sourceFaceName);
        const targetFace = faceSampleForSide(target, targetFaceName);
        const pose = sourceFace && targetFace ? faceToFaceMate(source, sourceFace, target, targetFace) : null;
        if (!pose) throw new Error("Could not snap those faces");
        const next = { ...source, ...pose };
        commitShapes(currentShapes().map((shape) => shape.id === source.id ? next : shape), source.id, "Snapped faces by a model");
        return { object: mcpShapeSummary(next) };
      }

      if (command.action === "create_thread") {
        const role = params.role === "screw" || params.role === "nut" || params.role === "bore" ? params.role : "rod";
        const head = params.head === "countersunk" || params.head === "hex" ? params.head : "cylinder";
        const designation = mcpString(params.designation, DEFAULT_THREAD_DESIGNATION);
        const nextShape = createThreadShape({
          designation,
          height: typeof params.length === "number" ? params.length : undefined,
          point: { x: mcpNumber(params.x, 0), z: mcpNumber(params.z, 0), elevation: mcpNumber(params.elevation, 0) },
          base: {
            id: createLocalId("thread"),
            name: typeof params.name === "string" && params.name.trim() ? params.name.trim() : "Threads",
            color: "#d97813",
            threadSpec: {
              designation,
              majorDiameter: 1,
              pitch: 1,
              role,
              head,
              part: role === "rod" ? "shaft" : "screw",
            },
          },
        });
        commitShapes([...currentShapes(), nextShape], nextShape.id, `${nextShape.name} added by a model`);
        return { object: mcpShapeSummary(nextShape) };
      }

      if (command.action === "sketch") {
        const rawShapes = Array.isArray(params.shapes)
          ? params.shapes.filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object" && !Array.isArray(entry))
          : [];
        if (rawShapes.length === 0) throw new Error("sketch needs shapes, such as a rectangle, circle, or line");
        const parts = rawShapes.map((spec) => {
          const geometry = geometryForSketchPart(spec);
          if (!geometry) throw new Error(`Could not draw sketch ${typeof spec.kind === "string" ? spec.kind : "shape"}`);
          return geometry;
        });
        const profile = composeSketchProfile(parts);
        const host = typeof params.hostShapeId === "string"
          ? currentShapes().find((shape) => shape.id === params.hostShapeId && !shape.hole && !shape.hidden && !shape.locked)
          : undefined;
        if (!host && typeof params.hostShapeId === "string" && findShape(params.hostShapeId)?.locked) {
          throw new Error("Unlock the host object before sketching on it");
        }
        const faceName = typeof params.face === "string" && (SHELL_SIDES as readonly string[]).includes(params.face)
          ? params.face as ShellSide
          : host ? "top" as const : null;
        let plane = {
          ...defaultSketchPlane(host?.id),
          origin: {
            x: mcpNumber(params.x, 0),
            y: mcpNumber(params.elevation, 0),
            z: mcpNumber(params.z, 0),
          },
        };
        if (host && faceName) {
          const sample = faceSampleForSide(host, faceName);
          if (!sample) throw new Error("Could not read that face");
          const normal = new THREE.Vector3(...sample.normal).normalize();
          const helper = Math.abs(normal.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
          const uAxis = new THREE.Vector3().crossVectors(helper, normal);
          if (uAxis.lengthSq() < 1e-8) uAxis.set(1, 0, 0);
          uAxis.normalize();
          plane = {
            origin: { x: sample.point[0], y: sample.point[1], z: sample.point[2] },
            normal: { x: normal.x, y: normal.y, z: normal.z },
            uAxis: { x: uAxis.x, y: uAxis.y, z: uAxis.z },
            hostShapeId: host.id,
          };
        }
        profile.sketchPlane = plane;
        const height = Math.max(0.5, mcpNumber(params.height, 10));
        const asHole = params.hole === true;
        const finish = params.finish === "revolve" ? "revolve" : "extrude";
        let sketched: WorkplaneShape | null;
        if (finish === "revolve") {
          const minX = Math.min(...profile.points.map((point) => point.x));
          const axis: SketchRevolveAxis = {
            start: { x: mcpNumber(params.axisX1, minX), z: mcpNumber(params.axisZ1, -10) },
            end: { x: mcpNumber(params.axisX2, minX), z: mcpNumber(params.axisZ2, 10) },
          };
          sketched = shapeFromSketchRevolve(profile, axis);
        } else {
          sketched = shapeFromSketchProfile(profile, height, null, { cutIntoFace: Boolean(asHole && host) });
        }
        if (!sketched) throw new Error("Close at least one profile before finishing the sketch");
        sketched = canonicalizeShape({
          ...sketched,
          name: mcpString(params.name, finish === "revolve" ? "Sketch revolve" : "Sketch"),
          color: typeof params.color === "string" ? params.color : sketched.color,
        });
        if (asHole) sketched = withHoleMode(sketched, true);
        if (host) {
          const operands = asHole
            ? [withHoleMode(host, false), sketched]
            : [withHoleMode(host, false), withHoleMode(sketched, false, sketched.color)];
          const sourceFingerprint = projectShapesFingerprint(currentShapes());
          const sourceProjectId = projectInfoRef.current.projectId;
          const result = await buildGroupedShapeFromSelection(operands);
          if (projectInfoRef.current.projectId !== sourceProjectId || projectShapesFingerprint(currentShapes()) !== sourceFingerprint) {
            throw new Error("The scene changed while sketching; run the command again");
          }
          if (!result.group) throw new Error(result.failureNotice);
          const linked = asPreservedCsgBody(host, result.group);
          commitShapes(
            currentShapes().filter((shape) => shape.id !== host.id).concat(linked),
            linked.id,
            asHole ? `Sketch hole cut into ${host.name}` : `Sketch joined to ${host.name}`,
          );
          return { object: mcpShapeSummary(linked), finish };
        }
        const placed = canonicalizeShape(bakeShapeTransformIntoMesh(sketched));
        commitShapes([...currentShapes(), placed], placed.id, `${placed.name} sketched`);
        return { object: mcpShapeSummary(placed), finish };
      }

      if (command.action === "export_step") {
        const ids = mcpStringArray(params.ids ?? params.id);
        const source = ids.length
          ? currentShapes().filter((shape) => ids.includes(shape.id))
          : selectedIdsRef.current.length
            ? currentShapes().filter((shape) => selectedIdsRef.current.includes(shape.id))
            : currentShapes();
        if (source.length === 0) throw new Error("Nothing to export");
        const { exportShapesToStep } = await import("@/lib/stepExport");
        const exported = await exportShapesToStep(source);
        const text = await exported.blob.text();
        const fileName = projectExportFileName(projectInfoRef.current.projectName, "step");
        await downloadTextFile(fileName, text, "application/step");
        return {
          fileName,
          exactCount: exported.exactCount,
          facetedCount: exported.facetedCount,
          skipped: exported.skipped,
          degraded: exported.degraded,
          step: text.length > 1_500_000 ? undefined : text,
          stepOmitted: text.length > 1_500_000,
        };
      }

      throw new Error(`Unknown MCP command: ${command.action}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      lastMcpErrorRef.current = message;
      setNotice(message);
      throw error;
    }
  }, [
    applyCadModifierForMcp,
    beginSketch,
    commitShapes,
    initialSnap,
    invalidateCadModifierSession,
    mcpSceneSnapshot,
    modelDrafts,
    valuesController,
    postCadModifierRequestAsync,
    prepareCadModifierForMcp,
    restoreHistoryEntry,
  ]);

  useEffect(() => {
    executeMcpCommandRef.current = executeMcpCommand;
  }, [executeMcpCommand]);

  const stopModels = useCallback(() => {
    setDraftView(null);
    modelDrafts.clear();
    writeModelsEnabled(false);
    sessionStorage.removeItem(modelGrantKey(projectInfoRef.current.projectId));
    modelConsentSettleRef.current?.("deny");
    setModelPrompt(null);
    setModelConnected(false);
    setModelAction("");
  }, [modelDrafts]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    // The iPad and Mac app also runs at "localhost", but has no model bridge to talk to.
    if (!["localhost", "127.0.0.1", "::1"].includes(window.location.hostname) || insideIpadApp()) {
      return;
    }

    const identity = readMcpEditorIdentity();
    let stopped = false;
    let polling = false;

    const submitResult = (commandId: string, ok: boolean, data?: unknown, error?: string) => {
      void fetch(SKETCHFORGE_MCP_ROUTE, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "result",
          editorId: identity.editorId,
          result: { commandId, ok, data, error, completedAt: Date.now() },
        }),
      }).catch(() => undefined);
    };

    const poll = async () => {
      if (polling || stopped || document.hidden) return;
      polling = true;
      try {
        const response = await fetch(SKETCHFORGE_MCP_ROUTE, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "poll",
            editorId: identity.editorId,
            waitMs: SKETCHFORGE_MCP_POLL_WAIT_MS,
          }),
        });
        const payload = (await response.json().catch(() => null)) as { command?: SketchForgeMcpCommand | null } | null;
        const command = payload?.command;
        if (command) {
          const label = (command.action === "apply_model_draft"
            ? modelDrafts.summary(command.params.token, command.clientName ?? "") : undefined) ?? modelActionLabel(command.action);
          setModelAction(label);
          try {
            if (modelActionNeedsConsent(command.action)) {
              const grantKey = modelGrantKey(projectInfoRef.current.projectId);
              if (sessionStorage.getItem(grantKey) !== "project") {
                const choice = await new Promise<"once" | "project" | "deny">((resolve) => {
                  modelConsentSettleRef.current = resolve;
                  setModelPrompt({ clientName: command.clientName || "A model", label, applying:command.action==="apply_model_draft" && modelDrafts.summary(command.params.token, command.clientName ?? "") ? command.params.token : undefined, draftOnly: command.action === "draft_model" || command.action === "discard_model_draft" });
                });
                modelConsentSettleRef.current = null;
                setModelPrompt(null);
                if (choice === "deny") throw new Error("Mintr declined this change");
                if (choice === "project") sessionStorage.setItem(grantKey, "project");
              }
            }
            const data = await executeMcpCommandRef.current?.(command);
            submitResult(command.id, true, data);
          } catch (error) {
            submitResult(command.id, false, undefined, error instanceof Error ? error.message : String(error));
          }
        }
      } catch {
        // The local bridge may not exist while static builds or tests render the editor.
      } finally {
        polling = false;
      }
    };

    let listening = false;
    let loopActive = false;
    const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
    const pollLoop = async () => {
      loopActive = true;
      try {
        while (!stopped && listening) {
          if (document.hidden) {
            await sleep(1000);
            continue;
          }
          await poll();
          if (stopped || !listening) return;
          await sleep(SKETCHFORGE_MCP_POLL_MS);
        }
      } finally {
        loopActive = false;
      }
    };
    const stopPoll = () => {
      listening = false;
    };
    const startPoll = () => {
      listening = true;
      if (loopActive) return;
      void pollLoop();
    };
    const heartbeatAndListen = async () => {
      if (stopped) return;
      try {
        const projectInfo = projectInfoRef.current;
        const currentShapes = shapesRef.current;
        const response = await fetch(SKETCHFORGE_MCP_ROUTE, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "heartbeat",
            editor: {
              ...identity,
              projectId: projectInfo.projectId,
              projectName: projectInfo.projectName,
              url: window.location.href,
              focused: document.visibilityState === "visible" && document.hasFocus(),
              shapeCount: currentShapes.length,
              selectedCount: selectedIdsRef.current.length,
              notice: noticeRef.current,
              lastError: edgeModifierRef.current?.error ?? lastMcpErrorRef.current,
              modelsEnabled: readModelsEnabled(),
            },
          }),
        });
        const payload = (await response.json().catch(() => null)) as { listen?: boolean; clientName?: string } | null;
        const connected = Boolean(payload?.listen) && readModelsEnabled();
        setModelConnected(connected);
        if (payload?.clientName) setModelAction((current) => current || payload.clientName || "");
        if (connected) startPoll();
        else stopPoll();
      } catch {
        stopPoll();
      }
    };

    const onWake = () => void heartbeatAndListen();
    void heartbeatAndListen();
    const heartbeatTimer = window.setInterval(onWake, 2000);
    window.addEventListener("focus", onWake);
    document.addEventListener("visibilitychange", onWake);
    return () => {
      stopped = true;
      modelDrafts.clear();
      window.clearInterval(heartbeatTimer);
      stopPoll();
      window.removeEventListener("focus", onWake);
      document.removeEventListener("visibilitychange", onWake);
    };
  }, [modelDrafts]);

  useEffect(() => {
    if (process.env.NODE_ENV === "production" || typeof window === "undefined") {
      return;
    }
    if (!["localhost", "127.0.0.1", "::1"].includes(window.location.hostname)) {
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const caseId = params.get("codexBooleanCase");
    if (!caseId) {
      return;
    }

    const modeParam = params.get("codexBooleanMode");
    const mode: BooleanAutomationMode = modeParam === "before" || modeParam === "ungroup" ? modeParam : "after";
    const runKey = `${caseId}:${mode}`;
    if (booleanAutomationRunRef.current === runKey) {
      return;
    }
    booleanAutomationRunRef.current = runKey;
    document.body.dataset.codexBooleanTestDone = "running";
    delete document.body.dataset.codexBooleanTestResult;
    delete document.body.dataset.codexBooleanTestImageReady;
    delete document.body.dataset.codexBooleanTestScreenshotPath;

    const finish = (detail: BooleanAutomationResult) => {
      window.__sketchforgeBooleanTest = detail;
      const captureCanvas = () => {
        try {
          const canvas = document.querySelector("canvas") as HTMLCanvasElement | null;
          const image = window.sketchforgeCaptureCanvas?.() ?? canvas?.toDataURL("image/png") ?? "";
          if (image.length > 100) {
            window.__sketchforgeBooleanTestImage = image;
            document.body.dataset.codexBooleanTestImageReady = "true";
            void fetch("/api/codex-screenshot", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ name: `boolean-${detail.caseId}-${detail.mode}.png`, dataUrl: image }),
            })
              .then((response) => (response.ok ? response.json() : null))
              .then((payload: { path?: string } | null) => {
                if (payload?.path) {
                  document.body.dataset.codexBooleanTestScreenshotPath = payload.path;
                }
              })
              .catch(() => {
                document.body.dataset.codexBooleanTestImageReady = "false";
              });
          }
        } catch {
          document.body.dataset.codexBooleanTestImageReady = "false";
        }
      };
      const publish = () => {
        document.body.dataset.codexBooleanTestDone = detail.ok ? "true" : "false";
        document.body.dataset.codexBooleanTestResult = JSON.stringify(detail);
        window.dispatchEvent(new CustomEvent("sketchforge:boolean-test-done", { detail }));
      };
      publish();
      window.setTimeout(publish, 100);
      window.setTimeout(captureCanvas, 1000);
      window.setTimeout(captureCanvas, 1800);
    };

    const run = async () => {
      const testCase = booleanAutomationScene(caseId);
      if (!testCase) {
        finish({
          ok: false,
          caseId,
          label: "Unknown boolean test",
          mode,
          notice: "Unknown boolean automation case",
          shapeCount: 0,
          selectedCount: 0,
          error: `Unknown boolean automation case: ${caseId}`,
        });
        return;
      }

      const ids = testCase.shapes.map((shape) => shape.id);
      if (mode === "before") {
        const noticeText = `Boolean test before: ${testCase.label}`;
        commitShapes(testCase.shapes, ids, noticeText);
        finish({
          ok: true,
          caseId,
          label: testCase.label,
          mode,
          notice: noticeText,
          shapeCount: testCase.shapes.length,
          selectedCount: ids.length,
        });
        return;
      }

      const result = await buildGroupedShapeFromSelection(testCase.shapes);
      if (!result.group) {
        const noticeText = result.consumed ? "Grouped: hole consumed solid" : result.failureNotice;
        commitShapes(result.consumed ? [] : testCase.shapes, result.consumed ? [] : ids, noticeText);
        finish({
          ok: result.consumed,
          caseId,
          label: testCase.label,
          mode,
          notice: noticeText,
          shapeCount: result.consumed ? 0 : testCase.shapes.length,
          selectedCount: result.consumed ? 0 : ids.length,
          error: result.consumed ? undefined : result.failureNotice,
        });
        return;
      }

      const triangleCount = result.group.importedMesh?.triangleCount ?? meshForShape(result.group).faces.length;
      const groupedCount = result.group.groupedShapes?.length ?? 0;
      if (mode === "ungroup") {
        const restored = restoreGroupedChildren(result.group);
        const noticeText = `Boolean test ungrouped: ${testCase.label}`;
        commitShapes(restored, restored.map((shape) => shape.id), noticeText);
        finish({
          ok: restored.length === groupedCount,
          caseId,
          label: testCase.label,
          mode,
          notice: noticeText,
          shapeCount: restored.length,
          selectedCount: restored.length,
          triangleCount,
          groupedCount,
          groupId: result.group.id,
        });
        return;
      }

      const noticeText = `Boolean test after: ${testCase.label}`;
      commitShapes([result.group], result.group.id, noticeText);
      finish({
        ok: true,
        caseId,
        label: testCase.label,
        mode,
        notice: noticeText,
        shapeCount: 1,
        selectedCount: 1,
        triangleCount,
        groupedCount,
        groupId: result.group.id,
      });
    };

    void run();
  }, [commitShapes]);

  const exportDesign = useCallback((format: ExportFormat, held?: HeldTextures) => {
    const sourceShapes = hasSelection ? selectedShapes : shapes;
    const exportable = sourceShapes.filter((shape) => !shape.hole && !shape.hidden && !isConstructionShape(shape));
    if (exportable.length === 0) {
      setNotice(hasSelection ? "Select at least one solid shape before exporting" : "Add a solid shape before exporting");
      return;
    }
    const invalidSvg = exportable.map(invalidSvgMeshReason).find((reason): reason is string => Boolean(reason));
    if (invalidSvg) {
      setNotice(`${invalidSvg}. Re-import the source SVG after fixing its contours`);
      return;
    }
    // The parts, and the textures built for them, stay the ones chosen when Export was pressed.
    if (!held) {
      if (!surfaceTexturesReady(exportable)) setNotice("Finishing the texture, then exporting");
      void holdSurfaceTextures(exportable).then((textures) => {
        if (textures.failed.length > 0) setNotice(textureFailureNotice(textures.failed));
        else exportDesign(format, textures);
      });
      return;
    }
    const textures = held;
    const selectedNotice = `Exported ${exportable.length} selected shape${exportable.length === 1 ? "" : "s"}`;
    // Near xTool Studio's 100 MB model limit, say so, for anyone engraving it inside crystal.
    const trianglesOf = (shape: WorkplaneShape): number => {
      if (shape.groupedShapes?.length) return shape.groupedShapes.reduce((total, child) => total + trianglesOf(child), 0);
      if (shape.importedMesh?.triangleCount) return shape.importedMesh.triangleCount;
      try {
        return meshForShape(shape).faces.length;
      } catch {
        return 0;
      }
    };
    const sizeNote = crystalSizeNote(exportable.reduce((total, shape) => total + trianglesOf(shape), 0));
    const finishNotice = (label: string, result: DownloadResult) => {
      celebrateExport(label, `${exportable.length} solid${exportable.length === 1 ? "" : "s"}`);
      const done = result.mode === "folder" ? `Saved ${label} to ${result.path}` : hasSelection ? `${selectedNotice} as ${label}` : `Exported ${label}`;
      setNotice(sizeNote ? `${done}. ${sizeNote}` : done);
    };
    const failNotice = (label: string, error: unknown) => {
      setNotice(error instanceof Error ? error.message : `Could not export ${label}`);
    };
    if (format === "stl") {
      // Mesh building runs synchronously; a degenerate imported mesh or an
      // allocation failure on a very dense model throws here, not in the promise.
      try {
        // Files leave at full smoothness, whatever the view is set to draw.
        const bytes = withHeldTextures(textures, () => withDisplayQuality("smooth", () => toStlForShapes(exportable)));
        void downloadBlobFile(projectExportFileName(projectName, "stl"), bytes, "model/stl")
          .then((result) => {
            finishNotice("STL", result);
            if (!isLessonProjectId(projectInfoRef.current.projectId)) return;
            const report = { keptHole: lessonStlKeepsHole(sourceShapes) };
            setLessonExport(report);
            if (lessonExportOk(report, sceneHasThroughHole(sourceShapes))) markLessonCompleted();
          })
          .catch((error: unknown) => failNotice("STL", error));
      } catch (error: unknown) {
        failNotice("STL", error);
      }
      return;
    }
    if (format === "3mf") {
      try {
        const exported = withHeldTextures(textures, () => withDisplayQuality("smooth", () => to3mfForShapes(exportable)));
        const label = exported.preserved
          ? "3MF. The model was updated and the file’s other settings were kept"
          : exportable.some((shape) => shape.source3mfKey)
            ? "3MF. The model is right, but the original file’s slicer settings could not be kept"
            : "3MF";
        void downloadBlobFile(projectExportFileName(projectName, "3mf"), exported.bytes, "model/3mf")
          .then((result) => finishNotice(label, result))
          .catch((error: unknown) => failNotice("3MF", error));
      } catch (error: unknown) {
        failNotice("3MF", error);
      }
      return;
    }
    try {
      const meshes = withHeldTextures(textures, () => withDisplayQuality("smooth", () => exportable.map(printMeshForShape)));
      void downloadTextFile(projectExportFileName(projectName, "obj"), toObj(meshes), "text/plain")
        .then((result) => finishNotice("OBJ", result))
        .catch((error: unknown) => failNotice("OBJ", error));
    } catch (error: unknown) {
      failNotice("OBJ", error);
    }
  }, [celebrateExport, hasSelection, projectName, selectedShapes, shapes]);

  const [cutFileBusy, setCutFileBusy] = useState(false);
  // The laser programs here, looked for once a laser design is open.
  const [laserApps, setLaserApps] = useState<LaserApp[] | null>(null);
  const laserDesignOpen = isLaserDesign(workspaceSettings);
  useEffect(() => {
    if (!laserDesignOpen || laserApps) return;
    let cancelled = false;
    void detectLaserApps().then((apps) => {
      if (!cancelled) setLaserApps(apps);
    });
    return () => {
      cancelled = true;
    };
  }, [laserApps, laserDesignOpen]);
  const laserApp = laserDesignOpen && laserApps ? laserAppFor(workspaceSettings.cutFileStyle, laserApps) : null;
  const [boxMakerOpen, setBoxMakerOpen] = useState(false);
  const [traceLogoOpen, setTraceLogoOpen] = useState(false);
  const [tracePhotoOpen, setTracePhotoOpen] = useState(false);
  const [sendToLaserOpen, setSendToLaserOpen] = useState(false);
  const [laserUpdateBusy, setLaserUpdateBusy] = useState(false);
  const laserArrivalRef = useRef(false);
  const [flatPartsTarget, setFlatPartsTarget] = useState<{ id: string; name: string; size: { width: number; depth: number; height: number } } | null>(null);

  /** Box maker: every panel as a flat sketch part, laid out apart on the workplane and selected together. */
  /** New flat parts moved, all together, to just in front of the parts already laid out, so none land on another. */
  const clearOfOtherParts = useCallback((made: WorkplaneShape[], skipId?: string) => {
    const bounds = (list: WorkplaneShape[]) => {
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const shape of list) {
        try {
          for (const [x, , z] of meshForShape(shape).vertices) {
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minZ = Math.min(minZ, z);
            maxZ = Math.max(maxZ, z);
          }
        } catch {
          // A part with no mesh yet takes no room.
        }
      }
      return Number.isFinite(minX) ? { minX, maxX, minZ, maxZ } : null;
    };
    const others = bounds(shapesRef.current.filter((shape) => shape.id !== skipId && !shape.hidden && !shape.hole && !isConstructionShape(shape)));
    const mine = bounds(made);
    if (!others || !mine) return made;
    const gap = 10;
    const overlaps = mine.minX < others.maxX + gap && others.minX < mine.maxX + gap && mine.minZ < others.maxZ + gap && others.minZ < mine.maxZ + gap;
    if (!overlaps) return made;
    const dz = others.maxZ + gap - mine.minZ;
    const dx = others.minX - mine.minX;
    return made.map((shape) => ({ ...shape, x: shape.x + dx, z: shape.z + dz }));
  }, []);

  const makeBox = useCallback((spec: BoxSpec) => {
    const placed = layOutPanels(boxPanels(spec), { gap: 5 });
    const made: WorkplaneShape[] = [];
    for (const panel of placed) {
      const outline = placedOutline(panel);
      const ids = outline.map(() => createLocalId("box-point"));
      const profile: SketchProfile = {
        points: outline.map(([x, z], index) => ({ id: ids[index], x, z, mode: "corner" })),
        segments: ids.map((id, index) => ({ id: createLocalId("box-edge"), startId: id, endId: ids[(index + 1) % ids.length], kind: "line" })),
        images: [],
      };
      const part = shapeFromSketchProfile(profile, spec.thickness);
      if (part) made.push(canonicalizeShape({ ...part, id: createLocalId("box-panel"), name: `Box ${panel.name.toLowerCase()}`, color: BOX_PANEL_COLOR }));
    }
    if (made.length === 0) {
      setNotice("Could not make the box panels");
      return;
    }
    const clear = clearOfOtherParts(made);
    commitShapes([...shapesRef.current, ...clear], clear.map((shape) => shape.id), `Made a box: ${clear.length} panels`);
    setNotice(`Made ${made.length} panels. Save the cut file to cut them, or use Nest to pack them on the bed.`);
  }, [clearOfOtherParts, commitShapes]);

  /** Fit test: a comb of slots, each numbered with the kerf it tests, and a key to push into them. */
  const addFitTest = useCallback(() => {
    const settings = workspaceSettingsRef.current;
    const thickness = settings.materialThickness;
    const layout = fitTestLayout(fitTestKerfs(settings.laserType), settings.kerfMm);
    const part = (outline: [number, number][], name: string) => {
      const ids = outline.map(() => createLocalId("fit-point"));
      const shape = shapeFromSketchProfile({
        // A sketch's z runs the other way to the workplane's.
        points: outline.map(([x, z], index) => ({ id: ids[index], x, z: -z, mode: "corner" as const })),
        segments: ids.map((id, index) => ({ id: createLocalId("fit-edge"), startId: id, endId: ids[(index + 1) % ids.length], kind: "line" as const })),
        images: [],
      }, thickness);
      return shape ? canonicalizeShape({ ...shape, id: createLocalId("fit-test"), name, color: BOX_PANEL_COLOR }) : null;
    };
    const comb = part(layout.comb, "Fit test comb");
    const key = part(layout.key, "Fit test key");
    const textAsset = toolbarShapeAssets.find((asset) => asset.kind === "text");
    if (!comb || !key || !textAsset) {
      setNotice("Could not make the fit test");
      return;
    }
    const labels = layout.labels.map((label) => ({
      ...makeShapeFromAsset(textAsset, { x: label.x, z: label.z }, settings.displayQuality, thickness),
      name: `Fit test ${label.text}`,
      text: label.text,
      width: label.width,
      depth: label.depth,
      laserJob: "engrave" as const,
    }));
    const made = clearOfOtherParts([comb, key, ...labels]);
    commitShapes([...shapesRef.current, ...made], made.map((shape) => shape.id), "Added a fit test");
  }, [clearOfOtherParts, commitShapes]);

  /** Trace logo: the traced outlines become one sheet-thick part, each piece with its own holes. */
  const makeTracedLogo = useCallback((logo: TracedLogo) => {
    const points: SketchProfile["points"] = [];
    const segments: SketchProfile["segments"] = [];
    const addLoop = (loop: Array<{ x: number; y: number }>, regionId: string) => {
      if (loop.length < 3) return;
      const ids = loop.map(() => createLocalId("logo-point"));
      loop.forEach((point, index) => {
        // Centred, the picture's top toward the back; a sketch's z runs the other way to the workplane's.
        points.push({ id: ids[index], x: point.x - logo.width / 2, z: -(point.y - logo.height / 2), mode: "corner" });
      });
      ids.forEach((id, index) => segments.push({ id: createLocalId("logo-edge"), startId: id, endId: ids[(index + 1) % ids.length], kind: "line", regionId }));
    };
    for (const piece of logo.pieces) {
      // A region each, so a dot inside a letter's hole stays solid instead of becoming a hole.
      const regionId = createLocalId("logo-region");
      addLoop(piece.outer, regionId);
      for (const hole of piece.holes) addLoop(hole, regionId);
    }
    const shape = segments.length > 0 ? shapeFromSketchProfile({ points, segments, images: [] }, workspaceSettingsRef.current.materialThickness) : null;
    if (!shape) {
      setNotice("Could not make a part from that logo");
      return;
    }
    const made = clearOfOtherParts([canonicalizeShape({ ...shape, id: createLocalId("logo"), name: logo.name, color: BOX_PANEL_COLOR, laserJob: logo.job })]);
    commitShapes([...shapesRef.current, ...made], made.map((part) => part.id), `Traced ${logo.name}`);
    const job = logo.job === "engrave" ? "engrave" : logo.job === "cut" ? "cut out" : "score";
    setNotice(`Made ${logo.name}, ${Number(logo.width.toFixed(1))} × ${Number(logo.height.toFixed(1))} mm, set to ${job}.`);
  }, [clearOfOtherParts, commitShapes]);

  /** Trace a drawing, in a print design: a keychain, plaque or drawing where the shape was dropped. */
  const makeTracedDrawing = useCallback((logo: TracedLogo, at: { x: number; z: number; elevation: number }) => {
    const runtime = manifoldRuntimeIfReady();
    if (!runtime) {
      void getManifoldRuntime().catch(() => clearManifoldRuntimeCache());
      setNotice("Still getting ready. Try Make again in a moment");
      return false;
    }
    const spec = defaultPictureKeychainSpec(encodeDrawing(logo.pieces), logo.width, logo.height, logo.make ?? "keychain");
    const name = logo.make === "plaque" ? `${logo.name} plaque` : logo.make === "drawing" ? logo.name : `${logo.name} keychain`;
    const report = buildPictureKeychain(runtime, spec, { name, x: at.x, z: at.z, elevation: at.elevation });
    if (!report) {
      setNotice("Could not make a part from that drawing");
      return true;
    }
    const made = clearOfOtherParts([report.shape]);
    commitShapes([...shapesRef.current, ...made], made.map((part) => part.id), `Traced ${logo.name}`);
    setNotice(pictureKeychainNotice(report) ?? `Made ${name}, ${Number(report.shape.width.toFixed(1))} × ${Number(report.shape.depth.toFixed(1))} mm. Change the plate, hole and lines in its settings.`);
    return true;
  }, [clearOfOtherParts, commitShapes]);

  /** Trace from photo: the object's outline joins the open sketch at true size, centred on its middle. */
  const addTracedPhoto = useCallback((traced: TracedPhoto) => {
    const current = sketchProfileRef.current;
    const points = [...current.points];
    const segments = [...current.segments];
    let count = 0;
    // Centred, the photo's top toward the back; a sketch's z runs the other way to the picture's y.
    const place = (point: { x: number; y: number }) => ({ x: point.x - traced.width / 2, z: -(point.y - traced.height / 2) });
    const makeId = (kind: "point" | "edge") => createLocalId(kind === "point" ? "trace-point" : "trace-edge");
    for (const piece of traced.pieces) {
      // A region each, so a part lying inside another's hole stays solid instead of becoming a hole.
      const regionId = createLocalId("trace-region");
      for (const loop of [piece.outer, ...piece.holes]) {
        const made = tracedLoopToSketch(loop, place, makeId, regionId);
        if (made.points.length < 3) continue;
        points.push(...made.points);
        segments.push(...made.segments);
        count += 1;
      }
    }
    if (count === 0) {
      setNotice("Nothing was traced");
      return;
    }
    const size = (value: number) => Number(value.toFixed(value < 20 ? 2 : 1));
    commitSketchProfile(
      { ...current, points, segments },
      `Traced ${traced.name}, ${size(traced.width)} × ${size(traced.height)} mm. Extrude it, or cut it from a part as a pocket.`,
    );
  }, [commitSketchProfile]);

  /**
   * Fit in crystal: scales the selected parts (or every part) together and centres them in
   * the crystal blank, a margin in from every surface.
   */
  const fitInCrystal = useCallback(() => {
    const settings = workspaceSettingsRef.current;
    if (!isCrystalDesign(settings)) return;
    const pool = selectedShapes.length > 0 ? selectedShapes : shapesRef.current;
    const chosen = pool.filter((shape) => !shape.hidden && !isConstructionShape(shape));
    if (chosen.length === 0) {
      setNotice("Add a model to fit in the crystal");
      return;
    }
    if (chosen.some((shape) => shape.locked)) {
      setNotice("Unlock the parts before fitting them in the crystal");
      return;
    }
    const reach = crystalReach(settings);
    const pointsOf = (list: WorkplaneShape[]) => list.flatMap((shape) => {
      try {
        return meshForShape(shape).vertices;
      } catch {
        return [];
      }
    });
    let next = chosen;
    // Scaling, then measuring again, settles in a pass or two even for rotated parts.
    for (let pass = 0; pass < 3; pass += 1) {
      const fit = fitInsideCrystal(pointsOf(next), settings.crystal, reach);
      if (!fit) {
        setNotice("This model has no shape to fit yet");
        return;
      }
      const [mx, my, mz] = fit.middle;
      const scaled = Math.abs(fit.ratio - 1) < 1e-4 ? next : next.map((shape) => ({
        ...shape,
        ...(uniformScalePatch(shape, fit.ratio) ?? {}),
        x: mx + (shape.x - mx) * fit.ratio,
        z: mz + (shape.z - mz) * fit.ratio,
        elevation: my + ((shape.elevation ?? 0) - my) * fit.ratio,
      }));
      // Then move them together so their middle is the crystal's middle.
      const placed = fitInsideCrystal(pointsOf(scaled), settings.crystal, reach);
      if (!placed) return;
      const [dx, dy, dz] = [placed.target[0] - placed.middle[0], placed.target[1] - placed.middle[1], placed.target[2] - placed.middle[2]];
      next = scaled.map((shape) => ({ ...shape, x: shape.x + dx, z: shape.z + dz, elevation: (shape.elevation ?? 0) + dy }));
      if (Math.abs(fit.ratio - 1) < 1e-3) break;
    }
    const byId = new Map(next.map((shape) => [shape.id, canonicalizeShape(shape)]));
    commitShapes(shapesRef.current.map((shape) => byId.get(shape.id) ?? shape), [...byId.keys()], "Fit in crystal");
    const final = fitInsideCrystal(pointsOf(next), settings.crystal, reach);
    const label = crystalSizeLabel(settings.crystal);
    setNotice(final
      ? `Fitted ${chosen.length === 1 ? chosen[0].name : `${chosen.length} parts`} inside the ${label}, ${settings.crystal.margin} mm in from the surface.`
      : `Fitted inside the ${label}.`);
  }, [commitShapes, selectedShapes]);

  /** Opens Make flat parts for the one selected part. */
  const openFlatParts = useCallback(() => {
    const target = selectedShapes.length === 1 ? selectedShapes[0] : null;
    if (!target || target.hole || isConstructionShape(target)) {
      setNotice("Select one 3D part to make into flat parts");
      return;
    }
    let mesh;
    try {
      mesh = meshForShape(target);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "That part has no shape to slice");
      return;
    }
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    for (const vertex of mesh.vertices) {
      for (let axis = 0; axis < 3; axis += 1) {
        low[axis] = Math.min(low[axis], vertex[axis]);
        high[axis] = Math.max(high[axis], vertex[axis]);
      }
    }
    setFlatPartsTarget({ id: target.id, name: target.name, size: { width: high[0] - low[0], depth: high[2] - low[2], height: high[1] - low[1] } });
  }, [selectedShapes]);

  /** Make flat parts: slices the part into sheet-thick parts, laid out on the bed, and hides the 3D part. */
  const makeFlatParts = useCallback(async (targetId: string, choice: FlatPartsChoice) => {
    const source = shapesRef.current.find((shape) => shape.id === targetId);
    if (!source) return;
    setNotice("Making flat parts…");
    try {
      const runtime = await getManifoldRuntime();
      const settings = workspaceSettingsRef.current;
      const thickness = settings.materialThickness;
      const parts = flatParts(runtime, meshForShape(source), choice.style, { thickness, across: choice.across, along: choice.along });
      if (parts.length === 0) {
        setNotice(`${source.name} left nothing to cut. It may be thinner than the sheet.`);
        return;
      }
      // Each part lies with its top toward the back, then is packed by its outline, turned where that fits better.
      const lying = ([u, v]: readonly [number, number], height: number): [number, number] => [u, height - v];
      const result = nestOutlines(
        runtime,
        parts.map((part, index) => ({ id: String(index), loops: part.polygons.map((polygon) => polygon.map((point) => lying(point, part.height))) })),
        { width: settings.laserWidth, depth: settings.laserDepth },
        settings.nestGapMm,
      );
      const made: WorkplaneShape[] = [];
      for (const placement of result.placements) {
        const part = parts[Number(placement.id)];
        const loops = part.polygons.map((polygon) => polygon.map((point) => placePoint(lying(point, part.height), placement)));
        // Each solid piece gets its own region, so an island inside a hole stays solid.
        const shape = sheetPartFromLoops(loops, thickness, { name: `${source.name} · ${part.name}`, color: BOX_PANEL_COLOR });
        if (shape) made.push({ ...shape, id: createLocalId("flat-part") });
      }
      if (made.length === 0) {
        setNotice("Could not make the flat parts");
        return;
      }
      const placed = clearOfOtherParts(made, source.id);
      const next = [...shapesRef.current.map((shape) => (shape.id === source.id ? { ...shape, hidden: true } : shape)), ...placed];
      commitShapes(next, placed.map((shape) => shape.id), `Made ${placed.length} flat parts from ${source.name}`);
      const sheets = result.sheets > 1 ? ` They need ${result.sheets} sheets; the rest are laid out beside the bed.` : "";
      const how = choice.style === "stack" ? "Glue them in order, Layer 1 at the bottom." : "Push each across slice down onto the along slices.";
      const packed = placed === made ? "" : " Use Nest to pack everything on the bed.";
      setNotice(`Made ${made.length} flat parts and hid ${source.name}. ${how}${sheets}${packed}`);
    } catch {
      setNotice(`Could not slice ${source.name}. It needs to be one closed solid; try Combine first.`);
    }
  }, [clearOfOtherParts, commitShapes]);

  /** The sheet the laser design cuts from, for making sent parts. */
  const laserSheet = useCallback(() => {
    const settings = workspaceSettingsRef.current;
    return { thickness: settings.materialThickness, bedWidth: settings.laserWidth, bedDepth: settings.laserDepth, gap: settings.nestGapMm };
  }, []);

  /** Send to laser: hands the selected parts (or every part) to a laser design, which makes them into sheet parts. */
  const sendToLaser = useCallback(async (choice: SendToLaserChoice) => {
    setSendToLaserOpen(false);
    const sources = sendableShapes(selectedIdsRef.current.length > 0
      ? shapesRef.current.filter((shape) => selectedIdsRef.current.includes(shape.id))
      : shapesRef.current);
    if (sources.length === 0 || !onSendToLaser || !projectId) {
      setNotice("Add a part to send to the laser");
      return;
    }
    // Save this design first, so the laser parts link to the model as it is now.
    flushProjectShapesSync();
    const sent = pendingLaserShapes(sources, {
      designId: projectId,
      designName: projectName,
      mode: choice.mode,
      across: choice.mode === "interlock" ? choice.across : undefined,
      along: choice.mode === "interlock" ? choice.along : undefined,
      // Never older than the design's own revision, or the laser parts would read as changed at once.
      revision: Math.max(Date.now(), designRevision?.(projectId) ?? 0),
    });
    await onSendToLaser(choice.target, projectName, sent);
  }, [designRevision, flushProjectShapesSync, onSendToLaser, projectId, projectName]);

  // Parts sent from a 3D design arrive as they are; a laser design makes them into sheet parts
  // with its own material and bed. This is not an undo step: the design opens with them made.
  useEffect(() => {
    if (!laserDesignOpen || laserArrivalRef.current) return;
    if (!shapes.some((shape) => shape.laserLink?.pending)) return;
    laserArrivalRef.current = true;
    void (async () => {
      try {
        const runtime = await getManifoldRuntime();
        const current = shapesRef.current;
        const pending = current.filter((shape) => shape.laserLink?.pending);
        const rest = current.filter((shape) => !shape.laserLink?.pending);
        const made: WorkplaneShape[] = [];
        const skipped: string[] = [];
        let sheets = 0;
        let from = "";
        for (const batch of laserBatches(pending).values()) {
          const result = makeLaserParts(runtime, batch, laserSheet(), { color: BOX_PANEL_COLOR });
          from = batch[0].laserLink?.designName ?? from;
          skipped.push(...result.skipped);
          sheets = Math.max(sheets, result.sheets);
          const mode = batch[0].laserLink?.mode;
          // Flat parts are already packed on the bed; the others go to its middle.
          made.push(...(mode === "stack" || mode === "interlock" ? result.shapes : centreShapesAt(result.shapes, 0, 0)));
        }
        shapesRef.current = rest;
        const placed = clearOfOtherParts(made);
        const next = [...rest, ...placed].map(canonicalizeShape);
        const ids = placed.map((shape) => shape.id);
        shapesRef.current = next;
        selectedIdsRef.current = ids;
        setShapes(next);
        setSelectedIds(ids);
        const entries = historyRef.current;
        const index = historyIndexRef.current;
        if (entries[index]) {
          const nextEntries = entries.slice();
          nextEntries[index] = editorHistoryEntry(next, ids);
          historyRef.current = nextEntries;
          setHistory(nextEntries);
        }
        syncProjectShapes(next);
        const left = skipped.length > 0 ? ` ${skipped.join(", ")} had nothing to cut from above and ${skipped.length === 1 ? "was" : "were"} left out.` : "";
        const more = sheets > 1 ? ` They need ${sheets} sheets; the rest are laid out beside the bed.` : "";
        setNotice(placed.length > 0
          ? `Made ${placed.length} laser part${placed.length === 1 ? "" : "s"} from ${from}.${more}${left}`
          : `Nothing from ${from} could be made into laser parts.${left}`);
      } catch {
        setNotice("Could not make the laser parts. Open the 3D design and check the parts are closed solids.");
      } finally {
        laserArrivalRef.current = false;
      }
    })();
  }, [clearOfOtherParts, laserDesignOpen, laserSheet, shapes, syncProjectShapes]);

  /** Update from model: makes a send's laser parts again from the 3D design as it is now, where they were. */
  const updateLaserPartsFromModel = useCallback(async (batch: string) => {
    const linked = shapesRef.current.filter((shape) => shape.laserLink?.batch === batch);
    const link = linked[0]?.laserLink;
    if (!link || !onLoadDesignForLaser || laserUpdateBusy) return;
    setLaserUpdateBusy(true);
    try {
      const design = await onLoadDesignForLaser(link.designId);
      if (!design) {
        setNotice(`Could not find ${link.designName}. It may have been deleted.`);
        return;
      }
      const { found, missing } = sourcesForUpdate(link, design.shapes);
      if (found.length === 0) {
        setNotice(`The parts sent from ${design.name} are no longer in it.`);
        return;
      }
      const runtime = await getManifoldRuntime();
      const sourceIds = found.map((shape) => shape.id);
      const sources = found.map((shape) => ({ ...shape, laserLink: { ...link, designName: design.name, sourceIds, revision: design.revision, pending: true } }));
      const result = makeLaserParts(runtime, sources, laserSheet(), { color: linked[0].color, previous: linked });
      if (result.shapes.length === 0) {
        setNotice(`Nothing from ${design.name} could be made into laser parts.`);
        return;
      }
      const centre = shapesCentre(linked);
      const made = centreShapesAt(result.shapes, centre.x, centre.z);
      const firstIndex = shapesRef.current.findIndex((shape) => shape.laserLink?.batch === batch);
      const rest = shapesRef.current.filter((shape) => shape.laserLink?.batch !== batch);
      const next = [...rest.slice(0, firstIndex), ...made, ...rest.slice(firstIndex)];
      const gone = missing > 0 ? ` ${missing} part${missing === 1 ? " is" : "s are"} no longer in the model and ${missing === 1 ? "was" : "were"} left out.` : "";
      commitShapes(next, made.map((shape) => shape.id), `Updated ${made.length} part${made.length === 1 ? "" : "s"} from ${design.name}.${gone}`);
    } catch {
      setNotice(`Could not update from ${link.designName}.`);
    } finally {
      setLaserUpdateBusy(false);
    }
  }, [commitShapes, laserSheet, laserUpdateBusy, onLoadDesignForLaser]);

  /** The selected laser part's model, for the inspector's Update from model. */
  const laserSourceInfo = useMemo(() => {
    const link = laserDesignOpen && selectedShapes.length >= 1 ? selectedShapes[0].laserLink : undefined;
    if (!link || link.pending || !onLoadDesignForLaser) return null;
    const latest = designRevision?.(link.designId);
    return {
      designName: link.designName,
      missing: latest === null,
      changed: typeof latest === "number" && latest > link.revision,
      busy: laserUpdateBusy,
      onUpdate: () => void updateLaserPartsFromModel(link.batch),
    };
  }, [designRevision, laserDesignOpen, laserUpdateBusy, onLoadDesignForLaser, selectedShapes, updateLaserPartsFromModel]);

  /**
   * Nest: packs the parts on the laser bed by their real outlines, the gap from the
   * machine settings apart, turning them where that fits better. Parts that overlap,
   * such as engraving on a plate, move together.
   */
  const nestLaserParts = useCallback(async () => {
    const source = (hasSelection ? selectedShapes : shapes).filter((shape) => !shape.hole && !shape.hidden && !shape.locked && !isConstructionShape(shape));
    if (source.length === 0) {
      setNotice(hasSelection ? "Select unlocked parts to nest" : "Add a part to nest first");
      return;
    }
    setNotice("Nesting…");
    let runtime;
    try {
      runtime = await getManifoldRuntime();
    } catch {
      setNotice("Could not load the geometry engine to nest");
      return;
    }
    const settings = workspaceSettingsRef.current;
    const gap = settings.nestGapMm;
    const outlined: { shape: WorkplaneShape; loops: [number, number][][] }[] = [];
    const flat: string[] = [];
    for (const shape of source) {
      let loops: [number, number][][] = [];
      try {
        loops = footprintOutline(runtime, meshForShape(shape));
      } catch {
        loops = [];
      }
      if (loops.length === 0) flat.push(shape.name);
      else outlined.push({ shape, loops });
    }
    // Parts whose outlines overlap stay together, so engraving stays on its plate.
    const groups = overlappingGroups(runtime, outlined.map((entry) => entry.loops));
    // A part tipped over turns differently about the up axis, so it keeps the way it lies.
    const upright = (shape: WorkplaneShape) => Math.abs(cleanRotationDegrees(shape.rotationX ?? 0)) < 1e-6 && Math.abs(cleanRotationDegrees(shape.rotationZ ?? 0)) < 1e-6;
    const items = groups.map((group, index) => ({
      id: String(index),
      loops: group.loops,
      canTurn: group.members.every((member) => upright(outlined[member].shape)),
    }));
    // Parts left out of the nest (not chosen, or locked) stay put, so the nest keeps clear of them.
    const moving = new Set(source.map((shape) => shape.id));
    const obstacles: [number, number][][][] = [];
    for (const shape of shapesRef.current) {
      if (moving.has(shape.id) || shape.hole || shape.hidden || isConstructionShape(shape)) continue;
      try {
        const loops = footprintOutline(runtime, meshForShape(shape));
        if (loops.length > 0) obstacles.push(loops);
      } catch {
        // No outline from above: nothing to keep clear of.
      }
    }
    const result = nestOutlines(runtime, items, { width: settings.laserWidth, depth: settings.laserDepth }, gap, { obstacles });
    const moves = new Map<string, (typeof result.placements)[number]>();
    for (const placement of result.placements) {
      for (const member of groups[Number(placement.id)].members) moves.set(outlined[member].shape.id, placement);
    }
    // Each part turns about the bed's centre and moves with its group; a part turns about its own position, so that moves too.
    const next = shapesRef.current.map((shape) => {
      const placement = moves.get(shape.id);
      if (!placement) return shape;
      const [x, z] = placePoint([shape.x, shape.z], placement);
      const rotation = placement.quarterTurns === 0 ? shape.rotation : cleanRotationDegrees((shape.rotation ?? 0) + 90 * placement.quarterTurns);
      return { ...shape, x, z, rotation };
    });
    const count = moves.size;
    commitShapes(next, [...moves.keys()], `Nested ${count} part${count === 1 ? "" : "s"}`);
    const extra = result.sheets > 1 ? ` They need ${result.sheets} sheets; the rest are laid out beside the bed.` : "";
    const big = result.tooBig.length > 0 ? ` ${result.tooBig.length === 1 ? "One part is" : `${result.tooBig.length} parts are`} bigger than the bed.` : "";
    const skipped = flat.length > 0 ? ` ${flat.join(", ")} had no outline from above, so stayed put.` : "";
    setNotice(`Packed ${count} part${count === 1 ? "" : "s"} on the bed, ${Number(gap.toFixed(2))} mm apart.${extra}${big}${skipped}`);
  }, [commitShapes, hasSelection, selectedShapes, shapes]);
  /** A laser design's cut file: every part's outline, marked cut, score or engrave, at true size. */
  // The cut the "too narrow" warning was about, so saving the same one again goes ahead.
  const warnedCutRef = useRef<{ parts: WorkplaneShape[]; kerf: number } | null>(null);
  const saveCutFile = useCallback(async (format: "svg" | "dxf", openIn?: LaserApp | null) => {
    const source = (hasSelection ? selectedShapes : shapes).filter((shape) => !shape.hole && !shape.hidden && !isConstructionShape(shape));
    if (source.length === 0) {
      setNotice(hasSelection ? "Select a part to cut first" : "Add a part to cut first");
      return;
    }
    setCutFileBusy(true);
    try {
      const runtime = await getManifoldRuntime();
      const settings = workspaceSettingsRef.current;
      const parts = source.map((shape) => ({ name: shape.name, job: shape.laserJob ?? "cut", mesh: meshForShape(shape) }));
      const layout = buildCutLayout(runtime, parts, { kerfMm: settings.kerfMm });
      if (!layout.bounds) {
        setNotice("Nothing to cut: the parts have no outline seen from above. Lay them flat on the workplane.");
        return;
      }
      const lostGaps = closedGapNotice(layout, settings.kerfMm);
      const warned = warnedCutRef.current;
      const sameCut = warned?.kerf === settings.kerfMm && warned.parts.length === source.length && warned.parts.every((shape, index) => shape === source[index]);
      if (lostGaps && !sameCut) {
        warnedCutRef.current = { parts: source, kerf: settings.kerfMm };
        setNotice(lostGaps);
        return;
      }
      const label = format === "svg" ? "cut file" : "DXF";
      const fileName = projectExportFileName(projectName, format);
      const svg = format === "svg" ? cutLayoutSvg(layout, { title: projectName, style: settings.cutFileStyle }) : "";
      const opened = openIn && format === "svg" ? await openInLaserApp(openIn, fileName, svg) : null;
      const result = opened
        ? { mode: "folder" as const, path: opened.path }
        : format === "svg"
          ? await downloadTextFile(fileName, svg, "image/svg+xml")
          : await downloadTextFile(fileName, cutLayoutDxf(layout), "application/dxf");
      const lengths = [
        layout.cutLength > 0 ? `${lengthLabel(layout.cutLength)} of cutting` : null,
        layout.scoreLength > 0 ? `${lengthLabel(layout.scoreLength)} of scoring` : null,
        layout.engrave.length > 0 ? "engraving" : null,
      ].filter(Boolean).join(", ");
      celebrateExport(format === "svg" ? "SVG" : "DXF", lengths);
      const skipped = layout.skipped.length > 0 ? ` ${layout.skipped.join(", ")} had nothing to cut.` : "";
      // A laser cuts the sheet it is given, so a part drawn thicker or thinner comes out the sheet's thickness.
      const offSheet = source.filter((shape) => (shape.laserJob ?? "cut") === "cut" && Math.abs(shape.height - settings.materialThickness) > 0.05);
      const thickness = offSheet.length === 1
        ? ` ${offSheet[0].name} is ${Number(offSheet[0].height.toFixed(2))} mm thick; it will come out ${settings.materialThickness} mm, the sheet's thickness.`
        : offSheet.length > 1 ? ` ${offSheet.length} parts are not ${settings.materialThickness} mm thick; they will come out the sheet's thickness.` : "";
      // xTool Studio only takes the file when it is already running; it doesn't start up for it.
      const xtoolHint = opened?.name === "xTool Studio" ? " If it didn't appear, open xTool Studio and try again." : "";
      const saved = opened
        ? `Sent the ${label} to ${opened.name}.${xtoolHint} It is saved at ${opened.path}`
        : result.mode === "folder" ? `Saved the ${label} to ${result.path}` : `Saved the ${label}`;
      const wide = layout.bounds.maxX - layout.bounds.minX;
      const deep = layout.bounds.maxY - layout.bounds.minY;
      const oversize = wide > settings.laserWidth + settings.kerfMm + 0.2 || deep > settings.laserDepth + settings.kerfMm + 0.2
        ? " It is bigger than the laser's bed. To cut one sheet at a time, select that sheet's parts and save again."
        : "";
      setNotice(`${saved}: ${lengths}.${skipped}${thickness}${oversize}`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not make the cut file");
    } finally {
      setCutFileBusy(false);
    }
  }, [celebrateExport, hasSelection, projectName, selectedShapes, shapes]);

  const openInSlicer = useCallback((held?: HeldTextures) => {
    if (slicer.busy) return;
    const sourceShapes = hasSelection ? selectedShapes : shapes;
    const exportable = sourceShapes.filter((shape) => !shape.hole && !shape.hidden && !isConstructionShape(shape));
    if (exportable.length === 0) {
      setNotice(hasSelection ? "Select at least one solid shape before exporting" : "Add a solid shape before exporting");
      return;
    }
    const invalidSvg = exportable.map(invalidSvgMeshReason).find((reason): reason is string => Boolean(reason));
    if (invalidSvg) {
      setNotice(`${invalidSvg}. Re-import the source SVG after fixing its contours`);
      return;
    }
    if (!slicer.choice.launch) {
      exportDesign("3mf");
      return;
    }
    if (!held) {
      if (!surfaceTexturesReady(exportable)) setNotice("Finishing the texture, then opening the slicer");
      void holdSurfaceTextures(exportable).then((textures) => {
        if (textures.failed.length > 0) setNotice(textureFailureNotice(textures.failed));
        else openInSlicer(textures);
      });
      return;
    }
    const format = slicer.choice.format;
    const filename = projectExportFileName(projectName, format);
    let bytes: Uint8Array;
    try {
      bytes = withHeldTextures(held, () => withDisplayQuality("smooth", () => (format === "stl" ? toStlForShapes(exportable) : to3mfForShapes(exportable).bytes)));
    } catch (error: unknown) {
      setNotice(error instanceof Error ? error.message : "Could not open the slicer");
      return;
    }
    const folder = window.localStorage.getItem(DOWNLOAD_FOLDER_STORAGE_KEY)?.trim() ?? "";
    slicer.setBusy(true);
    void launchInstalledSlicer({ filename, bytes, exePath: slicer.choice.path, folder })
      .then((result) => {
        celebrateExport(format === "stl" ? "STL" : "3MF", slicer.choice.name);
        setNotice(`Opened ${result.path} in ${result.name}`);
      })
      .catch((error: unknown) => {
        setNotice(error instanceof Error ? error.message : "Could not open the slicer");
      })
      .finally(() => slicer.setBusy(false));
  }, [celebrateExport, exportDesign, hasSelection, projectName, selectedShapes, shapes, slicer]);

  const exportStepDesign = useCallback(async () => {
    if (stepExporting) {
      return;
    }
    const sourceShapes = hasSelection ? selectedShapes : shapes;
    if (sourceShapes.some((shape) => shape.hole) && !sourceShapes.some((shape) => !shape.hole)) {
      setNotice("Select at least one solid shape before exporting STEP");
      return;
    }
    const preflight = buildStepExportPreflight(sourceShapes);
    const pending = preflight.filter((row) => row.quality === "pending");
    const facetedPreview = preflight.filter((row) => row.quality === "faceted").length;
    const exactPreview = preflight.filter((row) => row.quality === "exact").length;
    if (pending.length > 0) {
      setNotice(
        `STEP preflight: ${exactPreview} exact · ${facetedPreview} faceted · ${pending.length} pending (${pending.map((row) => row.name).join(", ")}). Building anyway…`,
      );
    } else {
      setNotice(
        `STEP preflight: ${exactPreview} exact · ${facetedPreview} faceted. Building…`,
      );
    }
    setStepExporting(true);
    try {
      const { exportShapesToStep } = await import("@/lib/stepExport");
      const { blob, exportedCount, exactCount, facetedCount, skipped, degraded } = await exportShapesToStep(sourceShapes);
      persistBakedImportedBrepSteps();
      if (exportedCount === 0 || blob.size === 0) {
        // Nothing made it into the file. Writing a 0-byte .step and celebrating would
        // hide the failure until the user opens it somewhere else.
        const reasons = skipped.map((entry) => `${entry.name}: ${entry.reason}`).join("; ");
        setNotice(`STEP export failed — no solid could be built${reasons ? ` (${reasons})` : ""}. Export STL or 3MF instead.`);
        return;
      }
      const text = await blob.text();
      const result = await downloadTextFile(projectExportFileName(projectName, "step"), text, "application/step");
      const qualityNote = `Exported ${exactCount} exact · ${facetedCount} faceted solid${exportedCount === 1 ? "" : "s"}`;
      const facetTip = facetedCount > 0
        ? " Faceted STEP is mesh-based CAD interchange, not feature-editable B-Rep."
        : "";
      const skipNote = skipped.length > 0
        ? ` Skipped ${skipped.length} empty/degenerate shape${skipped.length === 1 ? "" : "s"}.`
        : "";
      // Name the affected bodies: this is the one outcome where the file looks fine but the part
      // is wrong, so a bare count is not enough to keep someone from machining solid stock.
      const degradedNote = degraded.length > 0
        ? ` WARNING — ${degraded.length} body${degraded.length === 1 ? "" : "s"} exported with missing cuts: ${degraded.map((entry) => `${entry.name} (${entry.reason})`).join("; ")}.`
        : "";
      celebrateExport("STEP", `${exactCount} exact · ${facetedCount} faceted`);
      if (result.mode === "folder") {
        setNotice(`Saved STEP to ${result.path}. ${qualityNote}.${facetTip}${skipNote}${degradedNote}`);
      } else {
        setNotice(`${qualityNote}.${facetTip}${skipNote}${degradedNote}`);
      }
    } catch (error: unknown) {
      setNotice(error instanceof Error ? error.message : "Could not export STEP");
    } finally {
      setStepExporting(false);
    }
  }, [celebrateExport, hasSelection, persistBakedImportedBrepSteps, projectName, selectedShapes, shapes, stepExporting]);

  const exportBlueprint = useCallback(async (formats: BlueprintExportFormat[]) => {
    if (blueprintExporting || formats.length === 0) {
      return;
    }
    const sourceShapes = (hasSelection ? selectedShapes : shapes).filter((shape) => !shape.hole && !shape.hidden && !isConstructionShape(shape));
    if (sourceShapes.length === 0) {
      setNotice(hasSelection ? "Select at least one solid shape before exporting a blueprint" : "Add a solid shape before exporting a blueprint");
      return;
    }
    setBlueprintExporting(true);
    const formatLabels = formats.map((format) => format.toUpperCase()).join(" + ");
    setNotice(`Building 2D blueprint (${formatLabels})…`);
    try {
      const { blueprintPartFrame, buildBlueprintDrawing, writeBlueprintDxf, writeBlueprintPdf, writeBlueprintSvg } = await import("@/lib/blueprintExport");
      const parts = sourceShapes.map((shape) => {
        const mesh = meshForShape(shape);
        const frame = blueprintPartFrame(mesh.vertices, {
          width: shapeWidth(shape),
          depth: shapeDepth(shape),
          height: shape.height,
          elevation: shape.elevation ?? 0,
          x: shape.x,
          z: shape.z,
        });
        return {
          name: shape.name,
          kind: shape.kind,
          vertices: mesh.vertices,
          faces: mesh.faces,
          sides: shape.sides,
          leftAngle: shape.leftAngle,
          rightAngle: shape.rightAngle,
          topRadius: shape.topRadius ?? shape.groupedShapes?.find((child) => child.kind === "cone" && !child.hole)?.topRadius,
          baseRadius: shape.baseRadius ?? shape.groupedShapes?.find((child) => child.kind === "cone" && !child.hole)?.baseRadius,
          color: shape.color,
          ...frame,
        };
      });
      const drawing = buildBlueprintDrawing({
        projectName,
        parts,
        workspace: workspaceSettings,
      });

      const savedPaths: string[] = [];
      for (const format of formats) {
        let result: DownloadResult;
        if (format === "pdf") {
          result = await downloadBlobFile(projectExportFileName(projectName, "pdf"), writeBlueprintPdf(drawing), "application/pdf");
        } else if (format === "dxf") {
          result = await downloadTextFile(projectExportFileName(projectName, "dxf"), writeBlueprintDxf(drawing), "application/dxf");
        } else {
          result = await downloadTextFile(projectExportFileName(projectName, "svg"), writeBlueprintSvg(drawing), "image/svg+xml");
        }
        if (result.mode === "folder") {
          savedPaths.push(result.path);
        }
      }

      celebrateExport(`Blueprint ${formatLabels}`, `${parts.length} part${parts.length === 1 ? "" : "s"}`);
      setBlueprintExportOpen(false);
      if (savedPaths.length > 0) {
        setNotice(`Saved blueprint ${formatLabels} to ${savedPaths.join(", ")}`);
      } else {
        setNotice(hasSelection
          ? `Exported blueprint ${formatLabels} for ${parts.length} selected shape${parts.length === 1 ? "" : "s"}`
          : `Exported blueprint ${formatLabels} (${parts.length} part${parts.length === 1 ? "" : "s"})`);
      }
    } catch (error: unknown) {
      setNotice(error instanceof Error ? error.message : "Could not export blueprint");
    } finally {
      setBlueprintExporting(false);
    }
  }, [blueprintExporting, celebrateExport, hasSelection, projectName, selectedShapes, shapes, workspaceSettings]);

  const openBlueprintExport = useCallback(() => {
    const sourceShapes = (hasSelection ? selectedShapes : shapes).filter((shape) => !shape.hole && !shape.hidden && !isConstructionShape(shape));
    if (sourceShapes.length === 0) {
      setNotice(hasSelection ? "Select at least one solid shape before exporting a blueprint" : "Add a solid shape before exporting a blueprint");
      return;
    }
    setBlueprintExportOpen(true);
  }, [hasSelection, selectedShapes, shapes]);

  const clearDesign = useCallback(() => {
    commitShapes([], [], "New empty design");
    setClipboard([]);
    setMenuOpen(false);
    setTopPanel(null);
  }, [commitShapes]);

  const createHouseScene = useCallback(
    (replace = true) => {
      const house = makeHouseScene();
      const next = replace ? house : [...shapes, ...house];
      commitShapes(next, house.map((shape) => shape.id), "House scene created");
      setMenuOpen(false);
      setTopPanel(null);
      return house;
    },
    [commitShapes, shapes],
  );

  const createPerfScene = useCallback(
    (count = 500) => {
      const scene = makeBlockPerfScene(count);
      commitShapes(scene, [], `Performance scene: ${scene.length} blocks`);
      setMenuOpen(false);
      setTopPanel(null);
      return scene;
    },
    [commitShapes],
  );

  const saveDesign = useCallback(() => {
    setNotice(`Saved design with ${shapes.length} shape${shapes.length === 1 ? "" : "s"}`);
    setMenuOpen(false);
  }, [shapes.length]);

  const makeCopy = useCallback(() => {
    if (shapes.length === 0) {
      setNotice("Nothing to copy yet");
      setMenuOpen(false);
      return;
    }
    // Fresh ids inside each part too, as Ctrl+D does: shared child or sketch ids tangled the copies.
    const copies = shapes.map((shape) => {
      const copy = duplicateShapeWithFreshIds(shape, createLocalId(`${shape.id}-copy`));
      return { ...copy, x: shape.x + 12, z: shape.z + 12 };
    });
    commitShapes([...shapes, ...copies], copies.map((shape) => shape.id), "Made a copy of the design");
    setMenuOpen(false);
  }, [commitShapes, shapes]);

  // The wheel is painted before import work starts. STEP meshing runs off this thread and
  // reports each body; only the latest import's token may clear the wheel.
  const showModelLoading = useCallback(async (fileName: string, message?: string) => {
    const token = ++modelLoadingTokenRef.current;
    flushSync(() => {
      if (message) setNotice(message);
      setModelLoadingName(fileName);
    });
    await afterNextPaint();
    return token;
  }, [setNotice]);

  // Waits for the frame that shows the new shapes: the viewport builds their meshes after
  // commit, and that freeze should still show the wheel.
  const hideModelLoading = useCallback(async (token: number) => {
    await afterNextPaint();
    if (modelLoadingTokenRef.current === token) setModelLoadingName(null);
  }, []);

  const selectFile = useCallback(async (file: File) => {
    // A font file joins this computer's fonts, for Text shapes and text textures.
    if (/\.(ttf|otf|woff)$/i.test(file.name)) {
      const result = await addCustomFont(file);
      setNotice("error" in result ? result.error : `Added the font ${result.name}. Choose it for a Text shape or a text texture.`);
      return;
    }
    const isStep = /\.(step|stp)$/i.test(file.name);
    const isSvg = /\.svg$/i.test(file.name) || file.type === "image/svg+xml";
    const is3mf = /\.3mf$/i.test(file.name);
    if (!isStep && !isSvg && !importExtensionSupported(file.name)) {
      setNotice("Unsupported file type. Use STL, STEP, SVG, 3MF, or a font file.");
      return;
    }

    const sourceProjectId = projectInfoRef.current.projectId;
    const loadingNotice = isStep
      ? "Reading STEP…"
      : isSvg ? `Importing SVG (${file.name})…` : undefined;
    const loadingToken = isStep || isSvg || is3mf ? await showModelLoading(file.name, loadingNotice) : 0;
    let stepBase: WorkplaneShape[] | null = null;
    try {
      let nextShapes: WorkplaneShape[];
      const importWarnings: string[] = [];
      if (isStep) {
        const { importedShapesFromStep } = await import("@/lib/stepImport");
        stepBase = shapesRef.current.slice();
        nextShapes = await importedShapesFromStep(file.name, await file.arrayBuffer(), {
          onProgress: (progress) => {
            const label = progress.phase === "place"
              ? "Placing parts…"
              : `Meshing ${progress.index} of ${progress.total} — ${progress.name}`;
            flushSync(() => {
              setNotice(label);
              setModelLoadingName(label);
            });
          },
          onPreview: (preview) => {
            const visible = [...stepBase!, ...preview];
            flushSync(() => {
              shapesRef.current = visible;
              setShapes(visible);
            });
          },
        });
      } else if (isSvg) {
        nextShapes = [importedShapeFromSvg(file.name, await file.text(), (warning) => importWarnings.push(warning))];
      } else if (is3mf) {
        nextShapes = [importedShapeFrom3mf(file.name, await file.arrayBuffer())];
      } else {
        setStlSeatPrompt({ name: file.name, buffer: await file.arrayBuffer() });
        setTopPanel("import");
        setNotice(`${file.name} is ready. Lay it flat, or keep the file’s orientation and sit it on the floor.`);
        return;
      }
      if (projectInfoRef.current.projectId !== sourceProjectId) {
        if (stepBase) {
          shapesRef.current = stepBase;
          setShapes(stepBase);
        }
        setNotice(`Import of ${file.name} cancelled because the project changed`);
        return;
      }
      const imported = nextShapes.map((shape) => importAsHole ? withHoleMode(shape, true) : shape);
      setStlSeatPrompt(null);
      const preserved3mf = is3mf && imported.some((shape) => shape.source3mf);
      const label = preserved3mf
        ? `Imported ${file.name}. Exporting 3MF keeps this file’s other settings.`
        : imported.length === 1
          ? (importAsHole ? `Imported ${file.name} as a hole` : `Imported ${file.name}`)
          : `Imported ${imported.length} bodies from ${file.name}`;
      commitShapes([...(stepBase ?? shapesRef.current), ...imported], imported.map((shape) => shape.id), label);
      if (isStep) void bakeImportedBrepForAutosave();
      setTopPanel(null);
      // Overrides the commit notice on purpose: a partial import needs to be seen.
      if (importWarnings.length > 0) setNotice(`Imported ${file.name} — ${importWarnings.join(" ")}`);
    } catch (error) {
      if (stepBase) {
        shapesRef.current = stepBase;
        setShapes(stepBase);
      }
      setNotice(error instanceof Error ? error.message : `Could not import ${file.name}`);
    } finally {
      if (loadingToken) void hideModelLoading(loadingToken);
    }
  }, [bakeImportedBrepForAutosave, commitShapes, hideModelLoading, importAsHole, showModelLoading]);

  const placeStlImport = useCallback(async (mode: MeshSeatMode) => {
    const prompt = stlSeatPrompt;
    if (!prompt) return;
    // Cleared up front so a second click can't import the same file twice while it loads.
    setStlSeatPrompt(null);
    const loadingToken = await showModelLoading(prompt.name);
    try {
      const shape = importedShapeFromStl(prompt.name, prompt.buffer, mode, workspaceSettings);
      const imported = importAsHole ? withHoleMode(shape, true) : shape;
      const label = importAsHole
        ? `Imported ${prompt.name} as a hole`
        : mode === "keep-orientation"
          ? `Imported ${prompt.name} in its file orientation`
          : `Imported ${prompt.name} laid flat`;
      commitShapes([...shapesRef.current, imported], [imported.id], label);
      setTopPanel(null);
    } catch (error) {
      setStlSeatPrompt((current) => current ?? prompt);
      setNotice(error instanceof Error ? error.message : `Could not import ${prompt.name}`);
    } finally {
      void hideModelLoading(loadingToken);
    }
  }, [commitShapes, hideModelLoading, importAsHole, showModelLoading, stlSeatPrompt, workspaceSettings]);

  const selectFiles = useCallback(
    (files: FileList | File[]) => {
      const file = Array.from(files)[0];
      if (file) {
        void selectFile(file);
      }
    },
    [selectFile],
  );

  // iPad app: a file that could not reach the share sheet says so instead of vanishing.
  useEffect(() => {
    const onShareError = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      setNotice(`Could not save the file${detail ? `: ${detail}` : "."}`);
    };
    window.addEventListener("mintr:ipad-file-error", onShareError);
    return () => window.removeEventListener("mintr:ipad-file-error", onShareError);
  }, []);

  const selectShape = useCallback((id: string | string[] | null, mode: "replace" | "toggle" = "replace") => {
    const resolveId = (pickId: string) => {
      if (circularPattern) {
        return resolveCircularPatternSourceId(pickId, circularPattern) ?? pickId;
      }
      if (linearPattern) {
        return resolveLinearPatternSourceId(pickId, linearPattern) ?? pickId;
      }
      return pickId;
    };
    setSelectedIds((current) => {
      if (Array.isArray(id)) {
        const unique = id.map(resolveId).filter((entry, index, list) => list.indexOf(entry) === index);
        return mode === "toggle" ? unique.reduce((next, entry) => (next.includes(entry) ? next.filter((selected) => selected !== entry) : [...next, entry]), current) : unique;
      }
      if (!id) {
        return mode === "toggle" ? current : [];
      }
      const resolved = resolveId(id);
      if (mode === "toggle") {
        return current.includes(resolved) ? current.filter((entry) => entry !== resolved) : [...current, resolved];
      }
      return [resolved];
    });
  }, [circularPattern, linearPattern]);

  /** The Parts tree: select a part inside a group, as Alt-click in the view does. */
  const selectTreeChild = useCallback((bodyId: string, childId: string) => {
    selectShape(bodyId);
    setActiveFeatureId(childId);
  }, [selectShape]);

  /** The Parts tree: rename a part inside a group. A name changes no geometry, so nothing rebuilds. */
  const renameChildInTree = useCallback((bodyId: string, childId: string, name: string) => {
    const body = shapesRef.current.find((entry) => entry.id === bodyId);
    const child = body ? findShapeInTree(body.groupedShapes ?? [], childId) : null;
    if (!body || !child) return;
    if (child.locked) {
      setNotice(`“${child.name}” is locked`);
      return;
    }
    const next = replaceLeafInCsgTree(body, childId, { ...child, name }, { markDirty: false });
    commitShapes(
      shapesRef.current.map((entry) => (entry.id === bodyId ? next : entry)),
      selectedIdsRef.current,
      `Renamed ${child.name || child.kind} to ${name}`,
    );
  }, [commitShapes]);

  /** The words for a step row in the Parts tree, in the design's units. The rail is narrow, so the edges are left to the tooltip. */
  const treeStepLabel = useCallback((step: PartFeature) => partFeatureShortLabel(
    step,
    (mm) => `${formatMeasurementNumber(millimetersToDisplay(mm, workspaceSettings), workspaceSettings.accuracy)} ${lengthDisplayUnit(workspaceSettings).label}`,
  ), [workspaceSettings]);

  /** A tool is open on a part, so its steps and groups must not rebuild under it. */
  const treeToolOpen = Boolean(edgeModifier || shellSession || pushPullSession || faceSession);

  /** A step picked in the Parts tree to open, once its part is the one selected. */
  const [pendingStepOpen, setPendingStepOpen] = useState<{ bodyId: string; stepId: string } | null>(null);
  useEffect(() => {
    if (!pendingStepOpen) return;
    if (selectedShapes.length !== 1 || selectedShape?.id !== pendingStepOpen.bodyId) return;
    setPendingStepOpen(null);
    const step = selectedShape.features?.find((entry) => entry.id === pendingStepOpen.stepId);
    if (!step) return;
    if (step.kind === "hollow") void startShell({ step });
    else if (step.kind === "pushPull") void startPushPull({ step });
    else void startEdgeModifier(step.kind, undefined, step.id);
  }, [pendingStepOpen, selectedShape, selectedShapes.length, startEdgeModifier, startPushPull, startShell]);

  /** The Parts tree: open a step in its tool, on the part as it was just before that step. */
  const openPartStep = useCallback((bodyId: string, stepId: string) => {
    const body = shapesRef.current.find((entry) => entry.id === bodyId);
    const step = body?.features?.find((entry) => entry.id === stepId);
    if (!body || !step) return;
    if (body.locked) {
      setNotice(`“${body.name}” is locked`);
      return;
    }
    if (!stepsReplaceSnapshots(body)) {
      setNotice("This part's steps were made before Mintr recorded them, so they cannot be reopened.");
      return;
    }
    setStepPreview(null);
    setActiveFeatureId(null);
    selectShape(bodyId);
    setPendingStepOpen({ bodyId, stepId });
  }, [selectShape]);

  /** The Parts tree: leave a step out of its part, or put it back. */
  const togglePartStepInBody = useCallback((bodyId: string, stepId: string) => {
    const body = shapesRef.current.find((entry) => entry.id === bodyId);
    const step = body?.features?.find((entry) => entry.id === stepId);
    if (!body || !step) return;
    if (body.locked) {
      setNotice(`“${body.name}” is locked`);
      return;
    }
    setStepPreview(null);
    void changePartSteps(
      bodyId,
      (features) => features.map((feature) => (feature.id === stepId ? { ...feature, suppressed: !feature.suppressed || undefined } : feature)),
      `${step.suppressed ? "Put back" : "Left out"} ${partFeatureLabel(step)}`,
    );
  }, [changePartSteps]);

  /** The Parts tree: take the part back to just before a step, dropping it and every step after it. */
  const removePartStepsFrom = useCallback((bodyId: string, stepId: string) => {
    const body = shapesRef.current.find((entry) => entry.id === bodyId);
    const step = body?.features?.find((entry) => entry.id === stepId);
    if (!body?.features || !step) return;
    if (body.locked) {
      setNotice(`“${body.name}” is locked`);
      return;
    }
    const removed = body.features.length - partStepsBefore(body.features, stepId).length;
    setStepPreview(null);
    void changePartSteps(
      bodyId,
      (features) => partStepsBefore(features, stepId),
      removed > 1 ? `Removed ${partFeatureLabel(step)} and ${removed - 1} later step${removed === 2 ? "" : "s"}` : `Removed ${partFeatureLabel(step)}`,
    );
  }, [changePartSteps]);

  /** Pro, the Parts tree: move a step to a new place in its part's steps. The order only changes if every step still fits. */
  const reorderPartStep = useCallback((bodyId: string, stepId: string, toIndex: number) => {
    void (async () => {
      const live = shapesRef.current.find((entry) => entry.id === bodyId);
      const step = live?.features?.find((entry) => entry.id === stepId);
      if (!live?.features?.length || !step) return;
      if (live.locked) {
        setNotice(`“${live.name}” is locked`);
        return;
      }
      const features = reorderPartSteps(live.features, stepId, toIndex);
      if (features.every((feature, index) => feature === live.features?.[index])) return;
      setStepPreview(null);
      let base = live.featureBase;
      if (!base && live.groupedShapes?.length) {
        base = (await remeshCsgGroup({ ...live, features: undefined, edgeTreatments: undefined, edgeTreatmentHistory: undefined })) ?? undefined;
      }
      if (!base) {
        setNotice("This part does not have its starting shape stored, so its steps cannot be reordered.");
        return;
      }
      await replayPartStepsRef.current(bodyId, features, `Moved ${partFeatureLabel(step)}`, base, { requireAllSteps: true });
    })();
  }, []);

  /** Pro, the Parts tree: show a part as it was right after one of its steps, or all of it again. Only the view changes. */
  const showUpToStep = useCallback((bodyId: string, stepId: string | null) => {
    if (!stepId) {
      setStepPreview(null);
      setNotice("Showing every step again");
      return;
    }
    const body = shapesRef.current.find((entry) => entry.id === bodyId);
    const index = body?.features?.findIndex((entry) => entry.id === stepId) ?? -1;
    if (!body?.features || index < 0) return;
    const step = body.features[index];
    if (index === body.features.length - 1) {
      setStepPreview(null);
      setNotice(`${partFeatureLabel(step)} is the last step, so this is the whole part`);
      return;
    }
    void (async () => {
      setNotice("Rebuilding the part up to that step…");
      try {
        const shown = await partWithStepsRef.current(body, index + 1);
        if (shapesRef.current.find((entry) => entry.id === bodyId) !== body) return;
        if (!shown) {
          setNotice("Could not rebuild the part up to that step.");
          return;
        }
        setStepPreview({ bodyId, stepId, shape: shown, fingerprint: projectShapesFingerprint([body]) });
        const after = body.features ? body.features.length - index - 1 : 0;
        setNotice(`Showing ${body.name} as it was after ${partFeatureLabel(step)}, without the ${after === 1 ? "step" : `${after} steps`} after it. Nothing has changed; pick “Show all steps” to see it whole again.`);
      } catch (error) {
        setNotice(error instanceof Error && error.message ? error.message : "Could not rebuild the part up to that step.");
      }
    })();
  }, []);

  /** The words for a texture, pattern or split row in the Parts tree, in the design's units. */
  const treeExtraStepLabel = useCallback((extra: PartExtraStep) => partExtraStepLabel(
    extra,
    (mm) => `${formatMeasurementNumber(millimetersToDisplay(mm, workspaceSettings), workspaceSettings.accuracy)} ${lengthDisplayUnit(workspaceSettings).label}`,
  ), [workspaceSettings]);

  /** A pattern picked in the Parts tree to edit, once its source is the part selected. */
  const [pendingPatternOpen, setPendingPatternOpen] = useState<string | null>(null);
  useEffect(() => {
    if (!pendingPatternOpen) return;
    if (selectedShapes.length !== 1 || selectedShape?.id !== pendingPatternOpen) return;
    setPendingPatternOpen(null);
    if (selectedShape.patternFeature?.kind === "circular") toggleCircularPattern();
    else if (selectedShape.patternFeature?.kind === "linear") toggleLinearPattern();
  }, [pendingPatternOpen, selectedShape, selectedShapes.length, toggleCircularPattern, toggleLinearPattern]);

  /**
   * The Parts tree: a texture, pattern or split on a part. A texture can be edited, turned off
   * (kept but not applied) or removed; a pattern edited, its copies made separate or removed; a
   * split's pieces joined back into the part they were cut from, or cut again somewhere else.
   */
  const changeExtraStep = useCallback((bodyId: string, kind: PartExtraStep["kind"], action: ExtraStepAction) => {
    const all = shapesRef.current;
    const body = all.find((entry) => entry.id === bodyId);
    if (!body) return;
    if (body.locked) {
      setNotice(`“${body.name}” is locked`);
      return;
    }
    if (treeToolOpen) {
      setNotice("Finish the open tool first");
      return;
    }
    setStepPreview(null);
    if (kind === "texture") {
      const texture = body.surfaceTexture ?? body.surfaceTextureOff;
      if (!texture) return;
      if (action === "edit") {
        clearEditorToolSessions();
        setSplitSession(null);
        selectShape(bodyId);
        openTextureSession({ ...body, surfaceTexture: texture });
        return;
      }
      const off = action === "toggle" ? Boolean(body.surfaceTexture) : false;
      const removed = action === "remove";
      commitShapes(
        all.map((entry) => entry.id === bodyId
          ? { ...entry, surfaceTexture: removed || off ? undefined : texture, surfaceTextureOff: !removed && off ? texture : undefined }
          : entry),
        [bodyId],
        removed ? "Removed texture" : off ? "Turned texture off" : "Turned texture back on",
      );
      setNotice(removed ? "Texture removed" : off ? "Texture off. Its settings are kept; turn it back on in the Parts tab." : "Texture back on");
      return;
    }
    if (kind === "pattern") {
      const feature = body.patternFeature;
      if (!feature) return;
      if (action === "edit") {
        setActiveFeatureId(null);
        selectShape(bodyId);
        setPendingPatternOpen(bodyId);
        return;
      }
      if (action === "separate") {
        commitShapes(dissolvePatternFeature(all, feature.id), [bodyId], "Pattern dissolved — copies are independent");
        setNotice("The copies are separate parts now");
        return;
      }
      const copies = all.filter((entry) => entry.id !== bodyId && entry.patternFeature?.id === feature.id);
      if (copies.some((entry) => entry.locked)) {
        setNotice("A copy in this pattern is locked. Unlock it first.");
        return;
      }
      commitShapes(removePatternFeature(all, feature.id, true), [bodyId], "Removed pattern copies");
      setNotice(`Removed ${copies.length} ${copies.length === 1 ? "copy" : "copies"}`);
      return;
    }
    const split = body.splitFrom;
    if (!split) return;
    const source = splitSourceFor(all, split.id);
    if (!source) {
      setNotice("The first piece of this split was deleted, so the part it was cut from is gone.");
      return;
    }
    const pieces = splitPieces(all, split.id);
    const lockedPiece = pieces.find((entry) => entry.locked);
    if (lockedPiece) {
      setNotice(`“${lockedPiece.name}” is locked. Unlock it first.`);
      return;
    }
    const pieceIds = new Set(pieces.map((entry) => entry.id));
    const firstIndex = all.findIndex((entry) => pieceIds.has(entry.id));
    const joined = all.flatMap((entry, index) => (index === firstIndex ? [source] : pieceIds.has(entry.id) ? [] : [entry]));
    commitShapes(joined, [source.id], `Joined ${source.name} back together`);
    if (action === "edit") {
      clearEditorToolSessions();
      setSplitSession({ shapeId: source.id, axis: split.axis, offset: split.offset, joint: split.joint, clearance: split.clearance, layFlat: splitLayFlatRef.current });
      setNotice("Move the cut, then Split again");
      return;
    }
    setNotice(`Joined the pieces back into ${source.name}, as it was before the cut`);
  }, [clearEditorToolSessions, commitShapes, openTextureSession, selectShape, treeToolOpen]);

  /**
   * Pro, the Parts tree: move a part into a group, or out of its group to the top level. The
   * part keeps its place in the world either way, so nothing jumps. A group whose parts changed
   * is rebuilt and its steps are replayed on the new shape; the result is one undo step.
   */
  const movePartInTree = useCallback((drop: TreeDrop) => {
    if (drop.kind === "reorder-step") return;
    if (treeToolOpen) {
      setNotice("Finish the open tool first");
      return;
    }
    void (async () => {
      const all = shapesRef.current;
      const sourceFingerprint = projectShapesFingerprint(all);
      /** A part anywhere inside `body`, in its world pose. */
      const worldPartIn = (body: WorkplaneShape, id: string): WorkplaneShape | null => {
        for (const child of restoreGroupedChildren(body, { preserveIds: true })) {
          if (child.id === id) return child;
          if (child.groupedShapes?.length && csgTreeContainsId(child, id)) return worldPartIn(child, id);
        }
        return null;
      };
      /**
       * A group with its parts changed, built again by `build` and with its steps replayed on
       * the new shape. The new shape is where the pieces truly are, so it is not moved.
       */
      const rebuilt = async (body: WorkplaneShape, build: (stripped: WorkplaneShape) => Promise<WorkplaneShape | null>): Promise<{ shape: WorkplaneShape; note?: string } | null> => {
        const stripped: WorkplaneShape = {
          ...body,
          features: undefined,
          edgeTreatments: undefined,
          edgeTreatmentHistory: undefined,
          cadBrep: undefined,
          cadBrepFrame: undefined,
          cadDisplayEdges: undefined,
          cadDisplayEdgesVersion: undefined,
        };
        const base = await build(stripped);
        if (!base) return null;
        if (!body.features?.length || !stepsCanReplay(body.features)) {
          const hadTreatments = Boolean(body.edgeTreatments?.length);
          return {
            shape: base,
            note: hadTreatments ? "The fillet on this group was made before Mintr recorded steps, so it could not be rebuilt and was cleared. Add it again." : undefined,
          };
        }
        const result = await replayPartFeatures(base, body.features, editorReplayEngine());
        const placed = placeReplayedShape(
          result.shape,
          { ...body, x: result.shape.x, z: result.shape.z, elevation: result.shape.elevation, rotation: 0, rotationX: undefined, rotationZ: undefined, mirrorX: undefined, mirrorY: undefined, mirrorZ: undefined, cadBrepFrame: undefined },
          null,
        );
        const failed = result.steps.filter((entry) => !entry.ok);
        return {
          shape: canonicalizeShape({
            ...placed,
            features: result.features.length ? result.features : undefined,
            featureBase: undefined,
            edgeTreatments: edgeTreatmentsForSteps(result.features, body),
            edgeTreatmentHistory: undefined,
            edgeResizeMode: body.edgeResizeMode,
            csg: base.csg ? { ...base.csg, dirty: false } : base.csg,
          }),
          note: failed.length === 1
            ? `One step no longer fits this group and was skipped. ${failed[0].message ?? ""}`.trim()
            : failed.length > 1 ? `${failed.length} steps no longer fit this group and were skipped.` : undefined,
        };
      };
      try {
        const notes: string[] = [];
        let shapes = all;
        let part: WorkplaneShape | null = null;
        // 1. The part in its world pose, and the design without it.
        const fromBodyId = drop.kind === "out-of-group" ? drop.fromBodyId : drop.fromBodyId;
        if (fromBodyId) {
          const fromBody = all.find((entry) => entry.id === fromBodyId);
          if (!fromBody) return;
          if (fromBody.locked) {
            setNotice(`“${fromBody.name}” is locked`);
            return;
          }
          part = worldPartIn(fromBody, drop.partId);
          if (!part) return;
          if (part.locked) {
            setNotice(`“${part.name}” is locked`);
            return;
          }
          const trimmed = removePartFromTree(fromBody, drop.partId);
          let remaining: WorkplaneShape | null = null;
          if (trimmed) {
            const outcome = await rebuilt(fromBody, (stripped) => remeshCsgGroup({ ...trimmed, ...stripped, groupedShapes: trimmed.groupedShapes }));
            if (!outcome) {
              setNotice(`Could not rebuild “${fromBody.name}” without “${part.name}”, so nothing was changed.`);
              return;
            }
            remaining = outcome.shape;
            if (outcome.note) notes.push(outcome.note);
          }
          shapes = all.flatMap((entry) => (entry.id !== fromBodyId ? [entry] : remaining ? [remaining] : []));
        } else {
          part = all.find((entry) => entry.id === drop.partId) ?? null;
          if (!part) return;
          if (part.locked) {
            setNotice(`“${part.name}” is locked`);
            return;
          }
          shapes = all.filter((entry) => entry.id !== drop.partId);
        }
        const moved: WorkplaneShape = { ...part, suppressed: undefined, csg: part.csg ? { ...part.csg, suppressed: undefined } : part.csg };
        // 2. Put it where it goes.
        if (drop.kind === "out-of-group") {
          if (projectShapesFingerprint(shapesRef.current) !== sourceFingerprint) {
            setNotice("The design changed while the group was rebuilding. Try again.");
            return;
          }
          commitShapes([...shapes, moved], moved.id, `Moved ${moved.name} out of its group`);
          setActiveFeatureId(null);
          flashCadApply(moved.id, undefined, "separate");
          if (notes.length) setNotice(notes.join(" "));
          return;
        }
        const body = shapes.find((entry) => entry.id === drop.bodyId);
        if (!body) return;
        if (body.locked) {
          setNotice(`“${body.name}” is locked`);
          return;
        }
        const group = drop.groupId === body.id ? body : worldPartIn(body, drop.groupId);
        if (!group) return;
        if (group.locked) {
          setNotice(`“${group.name}” is locked`);
          return;
        }
        // A plain group given a hole becomes a cut, as grouping a hole with a solid does.
        const groupOp = group.csg?.op ?? inferCsgOp(group) ?? "union";
        const op = moved.hole && groupOp === "union" ? "subtract" : groupOp;
        const withOp = (target: WorkplaneShape): WorkplaneShape => (op === groupOp ? target : { ...target, csg: { ...(target.csg ?? { version: 1 }), op } });
        const groupChildren = [...restoreGroupedChildren(group, { preserveIds: true }), moved];
        const outcome = group.id === body.id
          ? await rebuilt(body, (stripped) => remeshCsgGroupFromWorldChildren(withOp(stripped), groupChildren))
          : await (async () => {
              const nested = await remeshCsgGroupFromWorldChildren(withOp(group), groupChildren);
              if (!nested) return null;
              return rebuilt(body, async (stripped) => {
                const updated = await updateCsgLeafAndRemesh(stripped, group.id, nested);
                return updated.remeshed ? updated.body : null;
              });
            })();
        if (!outcome) {
          setNotice(`Could not rebuild “${group.name}” with “${moved.name}” in it, so nothing was changed.`);
          return;
        }
        if (outcome.note) notes.push(outcome.note);
        if (projectShapesFingerprint(shapesRef.current) !== sourceFingerprint) {
          setNotice("The design changed while the group was rebuilding. Try again.");
          return;
        }
        commitShapes(
          shapes.map((entry) => (entry.id === body.id ? outcome.shape : entry)),
          body.id,
          `Moved ${moved.name} into ${group.name}`,
        );
        setActiveFeatureId(moved.id);
        flashCadApply(body.id, undefined, "combine");
        if (notes.length) setNotice(notes.join(" "));
      } catch (error) {
        setNotice(error instanceof Error && error.message ? error.message : "Could not move that part.");
      }
    })();
  }, [commitShapes, editorReplayEngine, flashCadApply, treeToolOpen]);

  const nudgeSelected = useCallback(
    (deltaX: number, deltaZ: number, gridStep = 0) => {
      if (!hasSelection) {
        return;
      }
      const snapCoord = (value: number, delta: number) => {
        const next = value + delta;
        // An axis that was not pressed stays put: snapping it too moved the part sideways.
        if (Math.abs(delta) < 1e-9) return value;
        if (gridStep <= 0) return Math.max(-10000, Math.min(10000, next));
        // Land on the grid cell in the nudge direction (no diagonal / half-step drift).
        const snapped = Math.round(next / gridStep) * gridStep;
        return Math.max(-10000, Math.min(10000, Number(snapped.toFixed(6))));
      };
      const selected = new Set(selectedIds);
      const repeatEntries: Array<{ shapeId: string; delta: ShapeRepeatDelta }> = [];
      const nextShapes = shapes.map((shape) => {
        if (!selected.has(shape.id) || shape.locked) return shape;
        const x = snapCoord(shape.x, deltaX);
        const z = snapCoord(shape.z, deltaZ);
        repeatEntries.push({ shapeId: shape.id, delta: { x: x - shape.x, z: z - shape.z } });
        return { ...shape, x, z };
      });
      recordShapeRepeatActions(repeatEntries);
      commitShapes(
        nextShapes,
        selectedIds,
        `Moved ${selectedShapes.length} shape${selectedShapes.length === 1 ? "" : "s"}`,
      );
    },
    [commitShapes, hasSelection, recordShapeRepeatActions, selectedIds, selectedShapes.length, shapes],
  );

  const nudgeSelectedByView = useCallback(
    (screenRight: number, screenUp: number, step: number, gridStep = step) => {
      const { deltaX, deltaZ } = viewNudgeDelta(viewNudgeAxesRef.current, screenRight, screenUp, step);
      nudgeSelected(deltaX, deltaZ, gridStep);
    },
    [nudgeSelected],
  );

  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) {
        return false;
      }
      return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isHotkeyRecordingActive()) {
        return;
      }

      if (!isTypingTarget(event.target) && (event.ctrlKey || event.metaKey) && !event.altKey) {
        if (event.key === ",") {
          event.preventDefault();
          setSettingsOpen(true);
          return;
        }
        if (event.key === "s" || event.key === "S") {
          event.preventDefault();
          void saveProjectExplicitly(event.shiftKey ? "save-as" : "save");
          return;
        }
        if ((event.key === "e" || event.key === "E") && !event.shiftKey) {
          event.preventDefault();
          setTopPanel("export");
          return;
        }
      }

      const action = matchHotkeyAction(
        event,
        hotkeys,
        undefined,
        sketchActive && toolbarMode === "sketch" ? { preferCategory: "Sketch" } : undefined,
      );

      // Inspector / overlay fields steal focus when a shape is selected. Still allow
      // undo/redo so Ctrl+Z is not trapped in a dimension box.
      if (isTypingTarget(event.target)) {
        if (action === "undo" || action === "redo") {
          const target = event.target;
          const inCadField = target instanceof HTMLElement && Boolean(
            target.closest(".shape-inspector, .edge-modifier-panel, .transform-overlay, .placement-ruler-overlay, .dimension-input"),
          );
          if (inCadField) {
            event.preventDefault();
            if (sketchActive && toolbarMode === "sketch") {
              if (action === "undo") undo();
              else redo();
            } else if (action === "undo") {
              undo();
            } else {
              redo();
            }
          }
        }
        return;
      }

      if (!action) return;

      const snapGridStep = (() => {
        if (snapGrid === "Off") return 0;
        return Number.parseFloat(snapGrid) || 1;
      })();
      const unit = snapGridStep > 0 ? snapGridStep : 0.01;
      const step = event.shiftKey ? unit * 5 : unit;

      if (sketchActive && toolbarMode === "sketch") {
        if (action === "escape") {
          event.preventDefault();
          if (polygonSidesPrompt !== null) {
            cancelPolygonSidesPrompt();
            return;
          }
          if (extrudeHeightPrompt !== null) {
            cancelExtrudeHeightPrompt();
            return;
          }
          setSketchActivePointId(null);
          setSketchSelection(null);
          setRevolvePrompt(null);
          setSweepPrompt(null);
          setSweepPreview(null);
          setSweepBuildError(null);
          setNotice("Current sketch chain cleared");
          return;
        }
        if (action === "delete") {
          event.preventDefault();
          if (sketchSelection) deleteSelectedSketchEntity();
          else if (sketchMeasurement) clearSketchMeasurement();
          else {
            // Never wipe the whole sketch on Delete with an empty selection.
            setNotice("Nothing selected to delete");
          }
          return;
        }
        if (action === "undo") {
          event.preventDefault();
          undo();
          return;
        }
        if (action === "redo") {
          event.preventDefault();
          redo();
          return;
        }
        if (action === "copy") {
          event.preventDefault();
          copySelectedSketch();
          return;
        }
        if (action === "cut") {
          event.preventDefault();
          cutSelectedSketch();
          return;
        }
        if (action === "paste") {
          event.preventDefault();
          pasteSelectedSketch();
          return;
        }
        if (action === "selectAll") {
          event.preventDefault();
          const pointIds = sketchProfile.points.map((point) => point.id);
          const segmentIds = sketchProfile.segments.map((segment) => segment.id);
          const imageIds = (sketchProfile.images ?? []).map((image) => image.id);
          if (!pointIds.length && !segmentIds.length && !imageIds.length) {
            setNotice("Sketch is empty");
            return;
          }
          setSketchSelection({ kind: "multiple", pointIds, segmentIds, imageIds });
          setSketchActivePointId(null);
          setNotice(`Selected all sketch items (${pointIds.length + segmentIds.length + imageIds.length})`);
          return;
        }
        if (action === "nudgeLeft" || action === "nudgeRight" || action === "nudgeUp" || action === "nudgeDown") {
          const pointIds =
            sketchSelection?.kind === "point"
              ? [sketchSelection.id]
              : sketchSelection?.kind === "multiple"
                ? sketchSelection.pointIds
                : [];
          if (!pointIds.length) {
            setNotice("Select sketch points to nudge");
            return;
          }
          event.preventDefault();
          const deltaX = action === "nudgeLeft" ? -step : action === "nudgeRight" ? step : 0;
          const deltaZ = action === "nudgeUp" ? -step : action === "nudgeDown" ? step : 0;
          const idSet = new Set(pointIds);
          const next = {
            ...sketchProfile,
            points: sketchProfile.points.map((point) => {
              if (!idSet.has(point.id)) return point;
              return {
                ...point,
                x: point.x + deltaX,
                z: point.z + deltaZ,
                handleIn: point.handleIn
                  ? { x: point.handleIn.x + deltaX, z: point.handleIn.z + deltaZ }
                  : undefined,
                handleOut: point.handleOut
                  ? { x: point.handleOut.x + deltaX, z: point.handleOut.z + deltaZ }
                  : undefined,
              };
            }),
          };
          commitSketchProfile(next, "Sketch points nudged");
          return;
        }
        if (action === "sketchLine") {
          event.preventDefault();
          setActiveSketchTool("line");
          return;
        }
        if (action === "sketchCircle") {
          event.preventDefault();
          setActiveSketchTool("circle");
          return;
        }
        if (action === "sketchRectangle") {
          event.preventDefault();
          setActiveSketchTool("rectangle");
          return;
        }
        if (action === "sketchDimension") {
          event.preventDefault();
          setActiveSketchTool("dimension");
          return;
        }
        if (action === "sketchExtrude") {
          event.preventDefault();
          pressSketchExtrude();
          return;
        }
        if (action === "sketchFocusToggle") {
          // Only toggle 2D/3D when focus is on the sketch surface (or loose body focus),
          // so Tab can still move through inspector/tool UI controls.
          const target = event.target as HTMLElement | null;
          const onSketchSurface = Boolean(target?.closest?.(".sketch-plate, .sketch-plate-wrap"));
          const looseFocus =
            !target
            || target === document.body
            || target === document.documentElement
            || target.classList?.contains("peakcad-editor");
          if (!onSketchSurface && !looseFocus) {
            return;
          }
          event.preventDefault();
          setSketchFocusMode((mode) => {
            const next = mode === "2d" ? "3d" : "2d";
            if (next === "2d") setSketchFrameRequest(0);
            return next;
          });
          return;
        }
        if (action === "holeMode") {
          event.preventDefault();
          setNotice("Hole mode applies in 3D — finish or exit the sketch first");
          return;
        }
        if (action === "solidMode") {
          event.preventDefault();
          setActiveSketchTool("select");
          return;
        }
        return;
      }

      switch (action) {
        case "escape":
          event.preventDefault();
          if (sketchFacePickMode) {
            cancelSketchFacePick();
            break;
          }
          if (edgeModifier) {
            cancelEdgeModifier();
            break;
          }
          if (pushPullSession) {
            invalidateCadModifierSession();
            setNotice("Push Pull cancelled");
            break;
          }
          if (linearPattern) {
            cancelLinearPattern();
            break;
          }
          if (circularPattern) {
            cancelCircularPattern();
            break;
          }
          if (placementRuler) {
            setPlacementRuler(null);
            setNotice("Placement ruler closed");
            break;
          }
          if (alignMode) {
            setAlignMode(false);
            setAlignPreview(null);
            setNotice("Align cancelled");
            break;
          }
          if (mirrorMode) {
            setMirrorMode(false);
            setMirrorPreviewAxis(null);
            setNotice("Mirror cancelled");
            break;
          }
          setSelectedIds([]);
          setNotice("Selection cleared");
          break;
        case "delete":
          event.preventDefault();
          deleteSelected();
          break;
        case "undo":
          event.preventDefault();
          undo();
          break;
        case "redo":
          event.preventDefault();
          redo();
          break;
        case "copy":
          event.preventDefault();
          copySelected();
          break;
        case "cut":
          event.preventDefault();
          cutSelected();
          break;
        case "paste":
          // Not prevented: the paste event that follows carries the clipboard (see pasteFromKeyboard).
          pasteFromKeyboard();
          break;
        case "duplicate":
          event.preventDefault();
          duplicateSelected();
          break;
        case "duplicateRepeat":
          event.preventDefault();
          duplicateAndRepeatSelected();
          break;
        case "selectAll":
          event.preventDefault();
          setSelectedIds(shapes.filter((shape) => !shape.hidden).map((shape) => shape.id));
          setNotice("Selected all visible shapes");
          break;
        case "group":
          event.preventDefault();
          groupSelected();
          break;
        case "ungroup":
          event.preventDefault();
          ungroupSelected();
          break;
        case "toggleLocked":
          event.preventDefault();
          toggleLocked();
          break;
        case "toggleHidden":
          event.preventDefault();
          toggleHidden();
          break;
        case "showHidden":
          event.preventDefault();
          showHidden();
          break;
        case "raise":
          event.preventDefault();
          raiseSelected(step);
          break;
        case "lower":
          event.preventDefault();
          raiseSelected(-step);
          break;
        case "nudgeLeft":
          event.preventDefault();
          nudgeSelectedByView(-1, 0, step, unit);
          break;
        case "nudgeRight":
          event.preventDefault();
          nudgeSelectedByView(1, 0, step, unit);
          break;
        case "nudgeUp":
          event.preventDefault();
          nudgeSelectedByView(0, 1, step, unit);
          break;
        case "nudgeDown":
          event.preventDefault();
          nudgeSelectedByView(0, -1, step, unit);
          break;
        case "dropToWorkplane":
          if (!hasSelection) return;
          event.preventDefault();
          dropSelectedToWorkplane();
          break;
        case "holeMode":
          event.preventDefault();
          if (extrudeHeightPrompt !== null) {
            setExtrudeAsHole(true);
            break;
          }
          setSelectionHoleMode(true);
          break;
        case "solidMode":
          event.preventDefault();
          if (extrudeHeightPrompt !== null) {
            setExtrudeAsHole(false);
            break;
          }
          setSelectionHoleMode(false);
          break;
        case "align":
          event.preventDefault();
          toggleAlignMode();
          break;
        case "mirror":
          event.preventDefault();
          toggleMirrorMode();
          break;
        case "pattern":
          event.preventDefault();
          toggleCircularPattern();
          break;
        case "chamfer":
          event.preventDefault();
          if (edgeModifier?.kind === "chamfer") cancelEdgeModifier();
          else startEdgeModifier("chamfer");
          break;
        case "fillet":
          event.preventDefault();
          if (edgeModifier?.kind === "fillet") cancelEdgeModifier();
          else startEdgeModifier("fillet");
          break;
        default:
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    cancelEdgeModifier,
    cancelExtrudeHeightPrompt,
    cancelPolygonSidesPrompt,
    cancelCircularPattern,
    cancelLinearPattern,
    cancelSketchFacePick,
    clearSketchMeasurement,
    commitSketchProfile,
    copySelected,
    copySelectedSketch,
    cutSelected,
    cutSelectedSketch,
    deleteSelected,
    deleteSelectedSketchEntity,
    dropSelectedToWorkplane,
    duplicateAndRepeatSelected,
    duplicateSelected,
    edgeModifier,
    alignMode,
    circularPattern,
    linearPattern,
    mirrorMode,
    placementRuler,
    groupSelected,
    hasSelection,
    hotkeys,
    nudgeSelectedByView,
    pasteSelectedSketch,
    pasteFromKeyboard,
    polygonSidesPrompt,
    extrudeHeightPrompt,
    raiseSelected,
    redo,
    saveProjectExplicitly,
    shapes,
    sketchActive,
    sketchFacePickMode,
    sketchMeasurement,
    sketchProfile,
    sketchRedo,
    sketchSelection,
    sketchUndo,
    setActiveSketchTool,
    setSelectionHoleMode,
    showHidden,
    snapGrid,
    startEdgeModifier,
    pressSketchExtrude,
    toggleAlignMode,
    toggleCircularPattern,
    toggleLinearPattern,
    toggleHidden,
    toggleLocked,
    toggleMirrorMode,
    toolbarMode,
    undo,
    ungroupSelected,
  ]);

  const geometryToolbarProps = {
    laserTools: isLaserDesign(workspaceSettings)
      ? {
        onBoxMaker: () => setBoxMakerOpen(true),
        onNest: nestLaserParts,
        canNest: shapes.some((shape) => !shape.hole && !shape.hidden && !isConstructionShape(shape)),
        onFlatParts: openFlatParts,
        canFlatParts: selectedShapes.length === 1 && !selectedShapes[0].hole,
        onTraceLogo: () => setTraceLogoOpen(true),
        crystal: isCrystalDesign(workspaceSettings),
        onFitCrystal: fitInCrystal,
        canFitCrystal: shapes.some((shape) => !shape.hidden && !isConstructionShape(shape)),
      }
      : null,
    canUndo: historyIndex > 0 || Boolean(sketchCancelUndo) || Boolean(edgeModifier) || Boolean(pushPullSession) || Boolean(faceSession) || Boolean(circularPattern) || Boolean(linearPattern),
    canRedo: historyIndex < history.length - 1 || sketchParkRef.current.has(historyIndex + 1),
    hasClipboard: clipboard.length > 0 || systemClipboardSupported,
    hasSelection,
    canGroup: selectedShapes.filter((shape) => !isConstructionShape(shape)).length > 1 && selectedShapes.every((shape) => !shape.locked),
    canIntersect: canIntersectShapes(selectedShapes.filter((shape) => !isConstructionShape(shape))),
    canUngroup: selectedShapes.some((shape) => Boolean(shape.groupedShapes?.length) || loftSources(shape).length > 0),
    canLoft: selectedShapes.length >= 2 && selectedShapes.every((shape) => canLoftShape(shape)),
    canShrinkWrap: selectedShapes.filter((shape) => !isConstructionShape(shape) && !shape.hole).length > 1 && selectedShapes.every((shape) => !shape.locked),
    canSmooth: selectedShapes.some((shape) => !isConstructionShape(shape) && !shape.hole)
      && selectedShapes.every((shape) => !shape.locked)
      && !(selectedShapes.length === 1 && inferCsgOp(selectedShapes[0]) === "smooth"),
    alignMode,
    snapActive: faceSnap !== null,
    layFlatActive: layFlat,
    canAlign: selectedShapes.length > 1,
    canEdgeModify: selectedShapes.length === 1 && Boolean(selectedShape && !selectedShape.locked && !selectedShape.hole),
    canSplit: selectedShapes.length === 1 && Boolean(selectedShape && !selectedShape.locked && !selectedShape.hole && selectedShape.kind !== "gridfinityBin"),
    edgeModifierKind: edgeModifier?.kind ?? null,
    circularPatternActive: Boolean(circularPattern),
    canCircularPattern,
    linearPatternActive: Boolean(linearPattern),
    canLinearPattern,
    mirrorMode,
    onCopy: copySelected,
    onPaste: pasteShape,
    onDuplicate: duplicateSelected,
    onDuplicateAndRepeat: duplicateAndRepeatSelected,
    onDelete: deleteSelected,
    onUndo: undo,
    onHistory: () => setHistoryBrowse((current) => current === null ? historyIndexRef.current : null),
    onRedo: redo,
    historyActive: historyBrowse !== null,
    onGroup: groupSelected,
    onAssemble: assembleSelected,
    onUngroup: ungroupSelected,
    onIntersect: intersectSelected,
    onLoft: loftSelected,
    onShrinkWrap: shrinkWrapSelected,
    onSmooth: smoothSelected,
    onAlign: toggleAlignMode,
    onSnap: snapSelected,
    onLayFlat: laySelectedFace,
    onMirror: toggleMirrorMode,
    onCircularPattern: toggleCircularPattern,
    onLinearPattern: toggleLinearPattern,
    onChamfer: () => edgeModifier?.kind === "chamfer" ? cancelEdgeModifier() : startEdgeModifier("chamfer"),
    onFillet: () => edgeModifier?.kind === "fillet" ? cancelEdgeModifier() : startEdgeModifier("fillet"),
    onPushPull: () => pushPullSession ? invalidateCadModifierSession() : startPushPull(),
    pushPullActive: Boolean(pushPullSession),
    onFace: () => faceSession ? cancelFace() : startFace(),
    faceActive: Boolean(faceSession),
    onSplit: () => {
      if (splitSession) {
        setSplitSession(null);
        setNotice("Split cancelled");
        return;
      }
      if (!selectedShape || selectedShape.locked) return;
      if (selectedShape.kind === "gridfinityBin") {
        setNotice("Gridfinity bins stay in one piece");
        return;
      }
      if (edgeModifier) cancelEdgeModifier();
      if (shellSession || pushPullSession) invalidateCadModifierSession();
      setSplitSession({ shapeId: selectedShape.id, axis: "x", offset: 0, joint: "none", clearance: 0.2, layFlat: splitLayFlatRef.current });
    },
    splitActive: Boolean(splitSession),
    onTexture: () => {
      if (textureSession || texturePicking) {
        cancelTexture();
        return;
      }
      clearEditorToolSessions();
      setSplitSession(null);
      if (selectedShapes.length === 1 && selectedShape && !selectedShape.locked && canTextureShape(selectedShape)) {
        openTextureSession(selectedShape);
        return;
      }
      setTexturePicking(true);
      setNotice("Click the part to texture");
    },
    textureActive: Boolean(textureSession) || texturePicking,
  };

  const sweepStepsDialog = sweepSteps ? (
    <div className="sketch-revolve-prompt phase-pick" role="dialog" aria-live="polite" aria-label="Sweep steps">
      <div className="sketch-revolve-prompt-copy">
        <strong className={sweepSteps.building ? "sweep-building" : undefined}>
          {sweepSteps.building ? <LoaderCircle className="edge-modifier-spinner" size={16} aria-hidden="true" /> : null}
          {sweepSteps.step === "profile"
            ? "Sweep, step 1 of 2: draw the profile"
            : sweepSteps.building
              ? "Building sweep…"
              : "Sweep, step 2 of 2: draw the path"}
        </strong>
        <span>
          {sweepStepsIssue
            ?? (sweepSteps.building
              ? "Long or curved paths can take a few seconds. Mintr is still working."
              : sweepSteps.step === "profile"
              ? "The profile is the shape of a slice through the finished part, like a circle for a rod. Where you draw it does not matter. Then click Next."
              : "Draw the line or curve the profile should follow. The part is placed on this sheet. Then click Sweep.")}
        </span>
      </div>
      <div className="sketch-revolve-prompt-actions">
        {sweepSteps.step === "profile" ? (
          <button type="button" className="primary" onClick={() => sweepStepsNext()}>Next</button>
        ) : (
          <>
            <button type="button" className="primary" disabled={sweepSteps.building} onClick={sweepStepsBuild}>
              {sweepSteps.building ? <LoaderCircle className="edge-modifier-spinner" size={15} aria-hidden="true" /> : null}
              Sweep
            </button>
            <button type="button" disabled={sweepSteps.building} onClick={sweepStepsBack}>Back to profile</button>
          </>
        )}
        <button type="button" className="cancel" onClick={() => cancelSweepSteps()}>Cancel</button>
      </div>
    </div>
  ) : null;

  const sweepDialog = sweepStepsDialog ?? (sweepPrompt ? (
    <div className={`sketch-revolve-prompt phase-${sweepPrompt.phase === "confirm" ? "confirm" : "pick"}`} role="dialog" aria-live="polite" aria-label="Sweep">
      {sweepPrompt.phase === "pick-outline" ? (
        <>
          <div className="sketch-revolve-prompt-copy">
            <strong>Sweep: choose the outline</strong>
            <span>{touchCopy("Click the closed shape you want to carry.")}</span>
          </div>
          <div className="sketch-revolve-prompt-actions">
            <button type="button" className="cancel" onClick={() => setSweepPrompt(null)}>Cancel</button>
          </div>
        </>
      ) : null}
      {sweepPrompt.phase === "pick-path" ? (
        <>
          <div className="sketch-revolve-prompt-copy">
            <strong>Sweep: choose the path</strong>
            <span>{touchCopy("Click the line the outline should follow.")}</span>
          </div>
          <div className="sketch-revolve-prompt-actions">
            <button type="button" onClick={() => setSweepPrompt({ phase: "pick-outline" })}>Pick the outline again</button>
            <button type="button" className="cancel" onClick={() => setSweepPrompt(null)}>Cancel</button>
          </div>
        </>
      ) : null}
      {sweepPrompt.phase === "confirm" ? (
        <>
          <div className="sketch-revolve-prompt-copy">
            <strong className={!sweepPreview && !sweepBuildError ? "sweep-building" : undefined}>
              {!sweepPreview && !sweepBuildError ? <LoaderCircle className="edge-modifier-spinner" size={16} aria-hidden="true" /> : null}
              {sweepPreview ? "Sweep this outline along this path?" : sweepBuildError ? "Sweep stopped" : "Building sweep…"}
            </strong>
            <span>{sweepBuildError ?? "The outline is the cross-section. It sits on the start of the path."}</span>
          </div>
          <div className="sketch-revolve-prompt-actions">
            <button type="button" className="primary" disabled={!sweepPreview} onClick={() => sweepPreview && commitSweepShape(sweepPreview)}>
              Sweep
            </button>
            <button type="button" onClick={() => { setSweepPrompt({ phase: "pick-outline" }); setSweepPreview(null); }}>
              Pick again
            </button>
            <button type="button" className="cancel" onClick={() => { setSweepPrompt(null); setSweepPreview(null); }}>Cancel</button>
          </div>
        </>
      ) : null}
    </div>
  ) : null);

  const lessonActive = isLessonProjectId(projectId);
  const lessonThroughHole = lessonActive && sceneHasThroughHole(shapes);
  const lesson = lessonActive
    ? lessonPrompt({
      shapes,
      sketching: toolbarMode === "sketch" || sketchActive || sketchFacePickMode,
      selectedIds,
    })
    : null;
  const lessonNote = lesson && !lesson.complete ? lessonExportNote(lessonExport, lessonThroughHole) : null;
  useEffect(() => {
    if (lesson?.complete) markLessonCompleted();
  }, [lesson?.complete]);
  useEffect(() => {
    const cue = lesson && !lessonCoachDismissed ? lesson.cue : null;
    if (!cue) {
      document.body.removeAttribute("data-lesson-prompt");
      return;
    }
    document.body.setAttribute("data-lesson-prompt", cue);
    return () => document.body.removeAttribute("data-lesson-prompt");
  }, [lesson, lessonCoachDismissed]);

  const guideLesson = guidePlayback
    ? guidePrompt({
      guide: guidePlayback.guide,
      history: guidePlayback.history,
      shapes,
      sketchMode: toolbarMode === "sketch" && !sketchActive && !sketchFacePickMode,
      pickingFace: sketchFacePickMode,
      sketching: sketchActive,
      sketchingOffPart: sketchActive && !isFaceHostedSketch(
        sketchProfile.sketchPlane ?? sketchDoc.plane,
        sketchProfile.faceReferenceLoops ?? sketchDoc.faceReferenceLoops,
      ),
      sketchClosed: closedProfilesFromLegacy(sketchProfile).length > 0,
      extrudeOpen: extrudeHeightPrompt !== null,
      sketchPoints: sketchProfile.points,
      faceTool: Boolean(faceSession),
      faceChosen: faceSession?.selectedFaceId != null,
      faceDirection: faceSession?.direction ?? null,
      pushPullOpen: Boolean(pushPullSession),
      pushPullFaceNormal: (() => {
        const face = pushPullSession?.faces.find((entry) => entry.id === pushPullSession.selectedFaceId);
        return face ? [face.normal.x, face.normal.y, face.normal.z] as [number, number, number] : null;
      })(),
      pushPullDistance: pushPullSession?.distance ?? null,
      edgeKind: edgeModifier?.kind ?? null,
      edgeAmount: edgeModifier?.amount ?? null,
      allEdgesSelected: Boolean(
        edgeModifier?.prepared
        && modifierAvailableEdgeIds.length > 0
        && edgeModifier.selectedEdgeIds.length === modifierAvailableEdgeIds.length,
      ),
      edgeSelectedCount: edgeModifier?.selectedEdgeIds.length ?? 0,
      edgeFingerprints: edgeModifier ? fingerprintsForEdgeIds(edgeModifier.edges, edgeModifier.selectedEdgeIds) : undefined,
      alignMode,
      mirrorMode,
      designKind: workspaceSettings.designKind,
    })
    : null;
  // A tutorial project keeps its guide after the tutorial ends, so Extrude asks for the typed
  // height only while an unfinished tutorial is on its extrude step.
  guideExtrudeStepRef.current = Boolean(
    guideLesson && !guideLesson.complete && (guideLesson.cue === "extrude" || guideLesson.cue === "cut"),
  );
  useEffect(() => {
    if (!guideLesson?.complete || !guidePlayback || guideCompletedRef.current) return;
    guideCompletedRef.current = true;
    markTutorialCompleted(guidePlayback.id);
    onGuideCompleted?.(guidePlayback.id);
  }, [guideLesson, guidePlayback, onGuideCompleted]);
  const guideComplete = Boolean(guidePlayback && guideLesson?.complete);
  const lessonFinished = Boolean(lessonActive && lesson?.complete);
  useEffect(() => {
    const finished = guideComplete || lessonFinished;
    if (!finished) {
      if (guidePlayback || lessonActive) guideConfettiArmed.current = true;
      return;
    }
    if (!guideConfettiArmed.current) return;
    guideConfettiArmed.current = false;
    setGuideConfetti(true);
  }, [guideComplete, guidePlayback, lessonActive, lessonFinished]);
  useEffect(() => {
    const cue = guideLesson && !guideLesson.complete && !guideCoachDismissed ? guideLesson.cue : "";
    const marked = document.querySelectorAll(".lesson-target-hot");
    marked.forEach((node) => node.classList.remove("lesson-target-hot"));
    if (cue && cue !== "model") {
      document.body.dataset.lessonCue = cue;
      document.querySelectorAll(`[data-lesson-target="${CSS.escape(cue)}"]`).forEach((node) => {
        node.classList.add("lesson-target-hot");
      });
    } else {
      delete document.body.dataset.lessonCue;
    }
    return () => {
      document.querySelectorAll(".lesson-target-hot").forEach((node) => node.classList.remove("lesson-target-hot"));
      delete document.body.dataset.lessonCue;
    };
  }, [guideCoachDismissed, guideLesson]);

  useEffect(() => {
    guideLogRef.current = syncGuideLog(guideLogRef.current, history, historyIndex);
    // Until the stored log has loaded, saving would overwrite its early steps.
    if (projectId && guideLogLoadedRef.current) saveGuideLogSoon(projectId, guideLogRef.current);
  }, [history, historyIndex, projectId]);
  useEffect(() => {
    if (!projectId) {
      guideLogLoadedRef.current = true;
      return;
    }
    let cancelled = false;
    void loadGuideLog(projectId).then((saved) => {
      if (cancelled) return;
      if (saved) guideLogRef.current = syncGuideLog(saved, historyRef.current, historyIndexRef.current);
      guideLogLoadedRef.current = true;
      saveGuideLogSoon(projectId, guideLogRef.current);
    });
    return () => {
      cancelled = true;
    };
  }, [projectId]);
  const currentGuideLog = () => {
    guideLogRef.current = syncGuideLog(guideLogRef.current, historyRef.current, historyIndexRef.current);
    return guideLogRef.current;
  };
  const previewGuideStep = (index: number | null) => {
    if (index === null) {
      setGuidePreview(null);
      return;
    }
    const log = guideLogRef.current;
    const live = index - log.offset >= 0 ? historyRef.current[index - log.offset] : undefined;
    const entry = live ?? log.entries[index];
    setGuidePreview(entry ? { index, entry } : null);
  };

  const openGuideDraft = () => {
    const log = currentGuideLog();
    const proposed = proposeGuideSteps(log.entries, log.entries.length - 1);
    if (!proposed.length) {
      setNotice("Model a few steps first. A guide is built from the steps you kept.");
      return;
    }
    // Reopening picks up the author's earlier choices for this design, and the same guide card.
    const remembered = projectId ? readGuideDraft(projectId) : null;
    setGuideDraft({
      guideId: remembered?.guideId ?? `${projectId ?? "design"}-g${Date.now().toString(36)}`,
      editingExisting: Boolean(remembered),
      title: remembered?.title || projectName,
      summary: remembered?.summary ?? "",
      steps: applyGuideDraft(proposed, remembered),
      identity: readGuideAuthor(),
      issue: null,
      saving: false,
      saved: null,
    });
  };
  const closeGuideDraft = () => {
    setGuideDraft(null);
    setGuidePreview(null);
    setHistoryBrowse(null);
  };
  /** A picture of the finished part for the guide's card: the live model, not a step being previewed. */
  const captureGuideCover = async () => {
    setGuidePreview(null);
    setHistoryBrowse(null);
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve())));
    const frame = captureProjectPreviewFrame();
    if (!frame) return undefined;
    try {
      return await shrinkPicture(frame, 480, 300, "cover", 0.8);
    } catch {
      return undefined;
    }
  };
  const saveGuideDraft = async () => {
    if (!guideDraft || !projectId || guideDraft.saving) return;
    const author = guideDraft.identity.name.trim();
    // Problems are shown in the panel, where the author is looking.
    if (!author) {
      setGuideDraft((current) => current ? { ...current, issue: "Type your name. It is shown on the guide." } : current);
      return;
    }
    if (!guideDraft.steps.some((step) => step.included)) {
      setGuideDraft((current) => current ? { ...current, issue: "Keep at least one step." } : current);
      return;
    }
    setGuideDraft((current) => current ? { ...current, issue: null, saving: true } : current);
    const log = currentGuideLog();
    const title = guideDraft.title.trim() || projectName;
    const steps = guideDraft.steps.map((step) => ({
      ...step,
      ...(step.name?.trim() ? { name: step.name.trim() } : { name: undefined }),
      ...(step.tip?.trim() ? { tip: step.tip.trim() } : { tip: undefined }),
    }));
    const cover = await captureGuideCover();
    const guide: MintrGuide = {
      title,
      author,
      summary: guideDraft.summary.trim() || `A guide by ${author}.`,
      steps,
      color: guideDraft.identity.color,
      ...(guideDraft.identity.avatar ? { avatar: guideDraft.identity.avatar } : {}),
      ...(cover ? { cover } : {}),
    };
    // The file holds the starting model in full and a slim recipe for each step the lesson reads.
    const startIndex = guideStartIndex(log.entries, steps.filter((step) => step.included));
    const liveStart = startIndex - log.offset >= 0 ? historyRef.current[startIndex - log.offset] : undefined;
    const compact = compactGuideForFile(log.entries, steps, liveStart);
    const kept = compact.history;
    guide.steps = compact.steps;
    guide.minutes = guideMinutes(guide, kept);
    writeGuideAuthor({ name: author, color: guideDraft.identity.color, ...(guideDraft.identity.avatar ? { avatar: guideDraft.identity.avatar } : {}) });
    writeGuideDraft(projectId, {
      guideId: guideDraft.guideId,
      title,
      summary: guideDraft.summary.trim(),
      steps: steps.map(({ historyIndex, cue, included, name, tip, fold }) => ({ historyIndex, cue, included, name, tip, fold })),
    });
    try {
      const text = await packMintrGuideText(serializeMintrGuide(buildPeakcadDocument({
        project: {
          // Each guide has its own id, so one design can make several guides.
          id: guideDraft.guideId,
          name: guide.title,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          accent: "cyan",
          shapes: shapes.length,
        },
        shapes: kept[kept.length - 1]?.shapes ?? shapes,
        history: kept,
        historyIndex: kept.length - 1,
        guide,
        fonts: designFontLibrary(),
      })));
      const path = await saveGuideTextAs(text, guide.title);
      onGuidePublished?.({ id: `guide:${guideDraft.guideId}`, guide, history: kept }, path, workspaceSettingsRef.current.designKind);
      setGuideDraft((current) => current ? { ...current, saving: false, saved: { path } } : current);
    } catch (error) {
      setGuideDraft((current) => current ? {
        ...current,
        saving: false,
        issue: error instanceof Error ? error.message : "Could not save the guide.",
      } : current);
    }
  };

  const sketchFocusTabs = (
    <SketchFocusTabs
      focusMode={sketchFocusMode}
      onFocusModeChange={(mode) => {
        setSketchFocusMode(mode);
        if (mode === "2d") setSketchFrameRequest(0);
      }}
      onReframe3d={() => setSketchFrameRequest((count) => count + 1)}
    />
  );

  return (
    <SageProvider>
    <div className="peakcad-editor">
      <EditorTopBar
        projectName={projectName}
        onProjectNameChange={onProjectNameChange}
        chromeBusy={
          exactStepSaveProgress
            ? { progress: exactStepSaveProgress.done / Math.max(1, exactStepSaveProgress.total) }
            : (shellSession?.busy || edgeModifier?.busy || stepExporting || Boolean(modelLoadingName))
              ? {}
              : null
        }
        onHome={onHome ? () => void handleHome() : undefined}
        onImport={() => {
          setTopPanel("import");
          setMenuOpen(false);
        }}
        onSaveProject={projectId && onSaveProject ? () => void saveProjectExplicitly("save") : undefined}
        onSaveProjectAs={projectId && onSaveProjectAs ? () => void saveProjectExplicitly("save-as") : undefined}
        onSaveAsGuide={projectId ? openGuideDraft : undefined}
        hasMatchingSavedFile={hasMatchingSavedFile}
        onExport={() => {
          setTopPanel("export");
          setMenuOpen(false);
        }}
        toolbarMode={toolbarMode}
        onToolbarModeChange={changeToolbarMode}
        leftTools={
          toolbarMode === "sketch" && sketchActive ? (
            <EditorModeStrip
              part={tablet ? "clipboard" : "all"}
              canUndo
              canRedo={sketchHistoryIndex < sketchHistory.length - 1 || Boolean(sketchCancelRedo) || sketchParkRef.current.has(historyIndex + 1)}
              canCopy={Boolean(sketchSelection)}
              canPaste={Boolean(sketchClipboard)}
              onUndo={undo}
              onRedo={redo}
              onCopy={copySelectedSketch}
              onPaste={pasteSelectedSketch}
            />
          ) : toolbarMode === "sketch" ? (
            tablet ? null : (
              <EditorModeStrip
                canUndo={historyIndex > 0 || Boolean(sketchCancelUndo)}
                canRedo={historyIndex < history.length - 1 || Boolean(sketchCancelRedo) || sketchParkRef.current.has(historyIndex + 1)}
                onUndo={undo}
                onRedo={redo}
              />
            )
          ) : toolbarMode === "geometry" ? (
            // On iPad every tool sits in one bottom dock: two rows upright, one long row sideways.
            // History is beside Settings on iPad.
            <EditorViewportToolbar cluster={tablet ? "dock" : "edit"} {...geometryToolbarProps} />
          ) : null
        }
        historyTools={
          !tablet ? null
          : toolbarMode === "sketch" && sketchActive ? (
            <EditorModeStrip
              part="history"
              canUndo
              canRedo={sketchHistoryIndex < sketchHistory.length - 1 || Boolean(sketchCancelRedo) || sketchParkRef.current.has(historyIndex + 1)}
              onUndo={undo}
              onRedo={redo}
            />
          ) : toolbarMode === "sketch" ? (
            <EditorModeStrip
              part="history"
              canUndo={historyIndex > 0 || Boolean(sketchCancelUndo)}
              canRedo={historyIndex < history.length - 1 || Boolean(sketchCancelRedo) || sketchParkRef.current.has(historyIndex + 1)}
              onUndo={undo}
              onRedo={redo}
            />
          ) : (
            <EditorViewportToolbar cluster="history" {...geometryToolbarProps} />
          )
        }
        rightTools={
          toolbarMode === "geometry" && tablet ? null
          : toolbarMode === "geometry" ? (
            <EditorViewportToolbar cluster="modify" {...geometryToolbarProps} />
          ) : sketchActive ? (
            <SketchFinishToolbar
              onSketchExtrude={pressSketchExtrude}
              onSketchRevolve={startSketchRevolve}
              onSketchSweep={startSketchSweep}
              onSketchCancel={cancelSketch}
              revolveDisabled={!isDefaultSketchPlane(sketchProfile.sketchPlane)}
            />
          ) : null
        }
      />
      {modelConnected ? (
        <div className="model-bridge-bar" role="status">
          <span>{modelAction ? modelAction : "A model is connected"}</span>
          <button type="button" onClick={stopModels}>Stop</button>
        </div>
      ) : null}
      {draftView && draftView.scene===shapes && !modelPrompt ? (
        <aside aria-label="Model draft" style={{position:"absolute",zIndex:90,left:"50%",top:"50%",transform:"translate(-50%,-50%)",background:"var(--panel, #fff)",color:"var(--ink, #362d26)",padding:16,borderRadius:16,boxShadow:"0 12px 50px #0004",maxHeight:"76vh",overflow:"auto",width:"min(520px,85vw)"}}>
          <strong>Draft · Changes haven’t been applied</strong>
          <button type="button" style={{float:"right"}} onClick={()=>setDraftView(null)}>Close</button>
          <img alt={draftView.image.face+" view of proposed parts"} src={draftView.image.dataUrl} style={{width:"100%",height:"min(46vh,440px)",objectFit:"contain",marginBlock:8}} />
          <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
            {draftFaces.map(face=><button key={face} type="button" aria-pressed={draftView.image.face===face}
              style={{textTransform:"capitalize",fontWeight:draftView.image.face===face ? 800 : 400}}
              onClick={()=>{try {setDraftView({...draftView,image:renderDraft(draftView.parts,face)});} catch {setNotice("Couldn’t show this angle.");}}}>{face}</button>)}
          </div>
          <p style={{overflowWrap:"anywhere"}}>{draftView.summary}</p>
        </aside>
      ) : null}
      {modelPrompt ? (
        <section className="dashboard-confirm-overlay editor-unsaved-overlay" role="dialog" aria-modal="true" aria-labelledby="model-allow-title">
          <div className="dashboard-confirm-dialog">
            <header>
              <strong id="model-allow-title">{modelPrompt.clientName} {modelPrompt.draftOnly ? "wants to work on a draft" : "wants to change this project"}</strong>
            </header>
            {draftView && draftView.scene===shapes && modelPrompt.applying===draftView.token ? (
              <img alt={draftView.image.face+" view of changes"} src={draftView.image.dataUrl} style={{width:"100%",height:"min(22vh,200px)",objectFit:"contain"}} />
            ) : null}
            <p style={{ maxHeight: "28vh", overflow: "auto", overflowWrap: "anywhere" }}>{modelPrompt.label}. {modelPrompt.draftOnly ? "Your design will stay as it is." : "You can undo it from History."}</p>
            <div className="dashboard-confirm-actions">
              <button type="button" className="dashboard-confirm-cancel" onClick={() => modelConsentSettleRef.current?.("deny")}>Deny</button>
              <button type="button" className="dashboard-confirm-cancel" onClick={() => modelConsentSettleRef.current?.("once")}>Allow once</button>
              <button type="button" className="dashboard-confirm-save" onClick={() => modelConsentSettleRef.current?.("project")}>Allow while this project is open</button>
            </div>
          </div>
        </section>
      ) : null}
      {unsavedPrompt ? (
        <section
          className="dashboard-confirm-overlay editor-unsaved-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="editor-unsaved-title"
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Escape" && !unsavedPrompt.saving) settleUnsavedPrompt(false);
          }}
        >
          <div className="dashboard-confirm-dialog">
            <header>
              <strong id="editor-unsaved-title">Keep the exact curves?</strong>
              <button
                type="button"
                aria-label="Stay in this project"
                disabled={unsavedPrompt.saving}
                onClick={() => settleUnsavedPrompt(false)}
              >
                <X size={18} />
              </button>
            </header>
            <p>
              {unsavedPrompt.saving
                ? exactStepSaveProgress
                  ? `Saving exact STEP… ${exactStepSaveProgress.done} / ${exactStepSaveProgress.total} imported ${exactStepSaveProgress.total === 1 ? "body" : "bodies"}`
                  : "Saving…"
                : "Your imported STEP parts keep their exact curves for STEP export only once the design is saved. Exit without saving and they export as triangles."}
            </p>
            <div className="dashboard-confirm-actions">
              <button
                className="dashboard-confirm-cancel editor-unsaved-discard"
                type="button"
                disabled={unsavedPrompt.saving}
                onClick={() => settleUnsavedPrompt(true)}
              >
                Exit without saving
              </button>
              <button
                className="dashboard-confirm-save"
                type="button"
                autoFocus
                disabled={unsavedPrompt.saving}
                onClick={() => void saveFromUnsavedPrompt()}
              >
                {unsavedPrompt.saving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </section>
      ) : null}
      {blueprintExportOpen ? (
        <BlueprintExportModal
          exporting={blueprintExporting}
          onClose={() => {
            if (!blueprintExporting) {
              setBlueprintExportOpen(false);
            }
          }}
          onExport={(formats) => {
            void exportBlueprint(formats);
          }}
        />
      ) : null}
      <div className={`editor-body${modeTransitioning ? " mode-transitioning" : ""}${sketchLeaving ? " is-sketch-leaving" : ""}`}>
        {sketchActive ? (
          <SketchRibbon
            sketchTool={sketchTool}
            polygonSides={sketchPolygonSides}
            hasSelection={Boolean(sketchSelection) || sketchDoc.selectedProfileIds.length > 0}
            proEnabled={workspaceSettings.peakcadPro}
            eraseWhole={eraseWhole}
            onSketchTool={setActiveSketchTool}
            onEraseWholeChange={chooseErase}
            onPolygonSidesChange={setSketchPolygonSideCount}
            onHoverTool={setSketchHoverTool}
            onSketchImage={() => {
              if (sketchFocusMode !== "2d") {
                setSketchFocusMode("2d");
                setSketchFrameRequest(0);
                setNotice("Choose Select on the flat sheet, then add the image");
                return;
              }
              if (sketchTool !== "select") {
                setNotice("Choose Select before adding a sketch image");
                return;
              }
              sketchImageInputRef.current?.click();
            }}
            onTracePhoto={() => {
              if (sketchFocusMode !== "2d") {
                setSketchFocusMode("2d");
                setSketchFrameRequest(0);
              }
              setTracePhotoOpen(true);
            }}
          />
        ) : null}
        {sketchActive ? (
          <div className="editor-sketch-bar">
            <div className="editor-sketch-notch">
              {sketchFocusTabs}
            </div>
          </div>
        ) : null}
        {sketchFacePickMode && !sketchActive ? (
          <div className="sketch-revolve-prompt sketch-face-prompt phase-confirm" role="status">
            <div className="sketch-revolve-prompt-copy">
              <strong>Where do you want to sketch?</strong>
              <span>{touchCopy("Click a face of a part, or anywhere on the workplane.")}</span>
            </div>
            <div className="sketch-revolve-prompt-actions">
              <button type="button" className="cancel" onClick={cancelSketchFacePick}>Cancel</button>
            </div>
          </div>
        ) : null}
        {sketchActive && offsetRing && sketchTool === "offset" ? (
          <form
            className="sketch-revolve-prompt phase-confirm"
            role="dialog"
            aria-label="Offset distance"
            onSubmit={(event) => {
              event.preventDefault();
              commitOffsetDistance();
            }}
          >
            <div className="sketch-revolve-prompt-copy">
              <strong>Offset the outline</strong>
              <span>{offsetOutward ? "Outside the shape." : "Inside the shape."} Drag an edge to set it by eye.</span>
            </div>
            <div className="sketch-revolve-prompt-actions">
              <label className="sketch-offset-distance">
                Distance
                <input
                  ref={offsetInputRef}
                  type="text"
                  inputMode="decimal"
                  aria-label="Offset distance"
                  value={offsetText}
                  placeholder="mm"
                  onChange={(event) => setOffsetText(event.currentTarget.value)}
                />
              </label>
              <button type="button" onClick={() => setOffsetOutward((outward) => !outward)}>
                {offsetOutward ? "Outside" : "Inside"}
              </button>
              <button type="submit" className="primary">Offset</button>
              <button type="button" className="cancel" onClick={() => { setOffsetRing(null); setSketchTool("select"); }}>
                Cancel
              </button>
            </div>
          </form>
        ) : null}
        {toolbarMode === "sketch" && sketchActive && sketchFocusMode === "2d" ? (
          <>
          <div className="editor-sketch-area">
            {polygonSidesPrompt !== null ? (
              <>
                <div className="sketch-tool-prompt-backdrop" aria-hidden onPointerDown={(event) => event.preventDefault()} />
                <div className="sketch-revolve-prompt phase-pick" role="dialog" aria-modal="true" aria-label="Polygon sides">
                  <div className="sketch-revolve-prompt-copy">
                    <strong>Polygon: how many sides?</strong>
                    <span>Choose a side count, then confirm to start drawing.</span>
                  </div>
                  <div className="sketch-polygon-sides-prompt" aria-label="Polygon side count">
                    <button
                      type="button"
                      aria-label="Fewer sides"
                      disabled={polygonSidesPrompt <= MIN_SKETCH_POLYGON_SIDES}
                      onClick={() => setPolygonSidesPrompt((sides) => Math.max(MIN_SKETCH_POLYGON_SIDES, (sides ?? MIN_SKETCH_POLYGON_SIDES) - 1))}
                    >
                      −
                    </button>
                    <span>{polygonSidesPrompt}</span>
                    <button
                      type="button"
                      aria-label="More sides"
                      disabled={polygonSidesPrompt >= MAX_SKETCH_POLYGON_SIDES}
                      onClick={() => setPolygonSidesPrompt((sides) => Math.min(MAX_SKETCH_POLYGON_SIDES, (sides ?? MAX_SKETCH_POLYGON_SIDES) + 1))}
                    >
                      +
                    </button>
                  </div>
                  <div className="sketch-polygon-sides-presets" aria-label="Common side counts">
                    {[3, 4, 5, 6, 8, 12].map((sides) => (
                      <button
                        key={sides}
                        type="button"
                        className={polygonSidesPrompt === sides ? "active" : ""}
                        onClick={() => setPolygonSidesPrompt(sides)}
                      >
                        {sides}
                      </button>
                    ))}
                  </div>
                  <div className="sketch-revolve-prompt-actions">
                    <button type="button" className="primary" onClick={confirmPolygonSidesPrompt}>
                      Draw polygon
                    </button>
                    <button type="button" className="cancel" onClick={cancelPolygonSidesPrompt}>
                      Cancel
                    </button>
                  </div>
                </div>
              </>
            ) : null}
            {revolvePrompt ? (
              <div className="sketch-revolve-prompt phase-pick" role="dialog" aria-live="polite" aria-label="Revolve axis">
                <div className="sketch-revolve-prompt-copy">
                  <strong>Revolve around a line</strong>
                  <span>{touchCopy("Click a straight line. The sketch revolves around it.")}</span>
                </div>
                <div className="sketch-revolve-prompt-actions">
                  <button type="button" className="cancel" onClick={() => setRevolvePrompt(null)}>Cancel</button>
                </div>
              </div>
            ) : null}
            {sweepDialog}
            <SketchPalette
              doc={sketchDoc}
              status={sketchSolveStatus}
              dof={sketchDof}
              conflicts={sketchConflicts}
              selectedProfileCount={sketchDoc.selectedProfileIds.length || closedProfilesFromLegacy(sketchProfile).length}
              proEnabled={workspaceSettings.peakcadPro}
              onPatchSettings={(patch) => {
                setSketchDoc((doc) => ({ ...doc, settings: { ...doc.settings, ...patch } }));
              }}
              onRemoveConstraint={(constraintId) => {
                const nextDoc = removeConstraint(sketchDoc, constraintId);
                const solved = solveSketchDoc(nextDoc);
                setSketchDoc(solved.doc);
                setSketchSolveStatus(solved.status);
                setSketchDof(solved.dof);
                setSketchConflicts(solved.conflicts);
                setSketchProfile(sketchDocToProfile(solved.doc));
                setNotice("Constraint removed");
              }}
            />
            {sketchDoc.plane.hostShapeId ? (
              <div className="sketch-project-actions">
                <button
                  type="button"
                  className="sketch-project-edges-button"
                  onClick={() => {
                    const hostId = sketchDoc.plane.hostShapeId;
                    const host = hostId ? shapes.find((shape) => shape.id === hostId) : null;
                    if (!host) {
                      setNotice("Sketch on a face of a part first, then you can copy its edges");
                      return;
                    }
                    const edges = boxEdgesForProjection(
                      host.id,
                      { x: host.x, y: (host.elevation ?? 0) + host.height / 2, z: host.z },
                      { width: host.width, height: host.height, depth: host.depth },
                      sketchDoc.plane,
                    );
                    const projected = projectEdgesOntoSketch(sketchDoc, edges.slice(0, 4));
                    const solved = solveSketchDoc(projected.doc);
                    setSketchDoc(solved.doc);
                    setSketchSolveStatus(solved.status);
                    setSketchDof(solved.dof);
                    setSketchConflicts(solved.conflicts);
                    commitSketchProfile(sketchDocToProfile(solved.doc), `Projected ${projected.addedEntityIds.length} reference entities`, solved.doc);
                  }}
                >
                  Copy the part&apos;s edges
                </button>
              </div>
            ) : null}
            <div className="sketch-stage-footer">
              {sketchHoverTool ? (
                <SketchCoach
                  tool={sketchHoverTool}
                  closedCount={closedProfilesFromLegacy(sketchProfile).length}
                  drawingGuides={sketchDoc.settings.constructionMode}
                  placingPoint={Boolean(sketchActivePointId)}
                  hovering
                />
              ) : null}
            </div>
            <SketchWorkspace
              profile={sketchProfile}
              guideGhost={guideLesson?.showGhost ? guideLesson.ghost : null}
              viewKey={sketchDoc.id}
              referenceShapes={shapes.filter((shape) => shape.id !== editingSketchShapeId)}
              tool={sketchTool}
              eraseWhole={eraseWhole}
              activePointId={sketchActivePointId}
              selected={sketchSelection}
              measurement={sketchMeasurement}
              pendingMeasurementStart={sketchMeasureStart}
              initialSnap={snapGrid}
              initialWorkspace={workspaceSettings}
              onSnapChange={(nextSnap) => {
                updateProjectWorkspaceSettings({ workspace: workspaceSettings, snap: nextSnap });
              }}
              polygonSides={sketchPolygonSides}
              selectedProfileIds={sketchDoc.selectedProfileIds}
              activeSnap={lastSketchSnap}
              showDimensions={workspaceSettings.peakcadPro && sketchDoc.settings.showDimensions}
              dimensions={sketchDoc.dimensions}
              showConstraints={workspaceSettings.peakcadPro && sketchDoc.settings.showConstraints}
              constraints={sketchDoc.constraints}
              constraintEntities={sketchDoc.entities}
              constraintConflicts={sketchConflicts}
              solveStatus={workspaceSettings.peakcadPro ? sketchSolveStatus : "empty"}
              solveDof={workspaceSettings.peakcadPro ? sketchDof : 0}
              proRulesNote={!workspaceSettings.peakcadPro && sketchProNoteFor === sketchDoc.id ? PRO_SKETCH_RULES_NOTE : null}
              sweepMarkIds={sweepMarkIds}
              onPlanePoint={addSketchPlanePoint}
              onDrawCircle={addSketchCircle}
              onDrawEllipse={addSketchEllipse}
              onDrawSquare={addSketchSquare}
              onDrawRectangle={addSketchRectangle}
              onDrawRoundRect={addSketchRoundRect}
              onDrawSlot={addSketchSlot}
              onDrawTriangle={addSketchTriangle}
              onDrawPolygon={addSketchPolygon}
              onDrawStar={addSketchStar}
              onDrawArc={addSketchArc}
              onOffsetSegment={addSketchOffsetLine}
              onBeginOffsetProfile={beginOffsetProfile}
              offsetGhost={offsetGhost}
              onPointPress={pressSketchPoint}
              onSelectSegment={(id, at) => {
                if (pickSweepSegment(id)) return;
                if (sketchTool === "mirror") {
                  applySketchMirrorAxis(id);
                  return;
                }
                if (revolvePrompt) {
                  applySketchRevolveAxis(id);
                  return;
                }
                if (sketchTool === "smooth") {
                  const segment = sketchProfile.segments.find((entry) => entry.id === id);
                  if (!segment) {
                    setNotice("Click a point to curve it");
                    return;
                  }
                  const next = withSketchPointMode(withSketchPointMode(sketchProfile, segment.startId, "smooth"), segment.endId, "smooth");
                  commitSketchProfile(next, "Point curved");
                  setSketchActivePointId(null);
                  setSketchSelection({ kind: "point", id: segment.endId });
                  return;
                }
                sketchPickAtRef.current = at ?? null;
                setSketchActivePointId(null);
                setSketchDoc((doc) => (doc.selectedProfileIds.length ? { ...doc, selectedProfileIds: [] } : doc));
                setSketchSelection((current) => accumulateSketchPick(current, sketchTool, { segmentId: id }));
              }}
              onSelectMany={(pointIds, segmentIds, imageIds) => {
                setSketchDoc((doc) => (doc.selectedProfileIds.length ? { ...doc, selectedProfileIds: [] } : doc));
                setSketchSelection(pointIds.length || segmentIds.length || imageIds.length ? { kind: "multiple", pointIds, segmentIds, imageIds } : null);
                setSketchActivePointId(null);
                const count = pointIds.length + segmentIds.length + imageIds.length;
                setNotice(count ? `Selected ${count} sketch item${count === 1 ? "" : "s"}` : "Sketch selection cleared");
              }}
              onSelectImage={(id) => {
                setSketchSelection({ kind: "image", id });
                setSketchActivePointId(null);
                setNotice("Sketch image selected");
              }}
              onUpdateImage={updateSketchImage}
              onDeleteImage={deleteSketchImage}
              onDeletePoint={deleteSketchPoint}
              onDeleteSegment={deleteSketchSegment}
              onEraseEntities={eraseSketchEntities}
              onMovePoint={moveSketchPoint}
              onMoveHandle={moveSketchHandle}
              onInsertPoint={insertSketchPoint}
              onSetPointMode={setSketchPointMode}
              onClearMeasurement={clearSketchMeasurement}
              onSelectProfile={(profileId) => {
                if (revolvePrompt) {
                  setNotice("Select a straight line to revolve around");
                  return;
                }
                const whole = closedShapeSelection(sketchProfile, sketchDoc.entities, { profileId });
                if (!whole) {
                  setSketchDoc((doc) => ({ ...doc, selectedProfileIds: [] }));
                  setSketchSelection(null);
                  return;
                }
                setSketchDoc((doc) => ({ ...doc, selectedProfileIds: [whole.profileId] }));
                setSketchSelection({ kind: "multiple", pointIds: whole.pointIds, segmentIds: whole.segmentIds, imageIds: [] });
                setSketchActivePointId(null);
                if (sketchTool === "pattern" || sketchTool === "circular-pattern" || sketchTool === "stroke") return;
                setSketchTool("select");
              }}
              onEditDimension={(dimensionId, value) => {
                const solved = setDrivingDimensionValue(sketchDoc, dimensionId, value);
                setSketchDoc(solved.doc);
                setSketchSolveStatus(solved.status);
                setSketchDof(solved.dof);
                setSketchConflicts(solved.conflicts);
                commitSketchProfile(sketchDocToProfile(solved.doc), `Dimension → ${value.toFixed(2)}`, solved.doc);
              }}
              onSnapResolved={setLastSketchSnap}
              onToolChange={setActiveSketchTool}
              onNotice={setNotice}
              showConstruction={sketchDoc.settings.showConstruction}
              constructionGuides={sketchGuideLines}
              onEditSegmentLength={editSketchSegmentLength}
              onEditCornerAngle={editSketchCornerAngle}
              onEditCircleRadius={editSketchCircleRadius}
            />
          </div>
          </>
        ) : (
          <>
          <div className="editor-canvas-area">
            <ActiveToolChip
              visible={Boolean(sketchActive && sketchFocusMode === "3d" ? sketchToolChip : activeToolChip)}
              label={(sketchActive && sketchFocusMode === "3d" ? sketchToolChip : activeToolChip)?.label ?? ""}
              hint={(sketchActive && sketchFocusMode === "3d" ? sketchToolChip : activeToolChip)?.hint}
            />
            {toolbarMode === "sketch" && !sketchActive ? (
              <>
              {/* Entering Sketch goes straight to picking a place; only a part that already
                  has a sketch asks whether to edit it or start a new one. */}
              {sketchEditOffer ? (
                <div className="sketch-revolve-prompt phase-confirm" role="dialog" aria-label="Edit sketch">
                  <div className="sketch-revolve-prompt-copy">
                    <strong>{sketchEditOffer.name} already has a sketch</strong>
                    <span>Edit that sketch, or start a new one on this face.</span>
                  </div>
                  <div className="sketch-revolve-prompt-actions">
                    <button
                      type="button"
                      className="primary"
                      onClick={() => {
                        const host = shapesRef.current.find((shape) => shape.id === sketchEditOffer.shapeId) ?? null;
                        const shape = resolveEditableSketchShape(host, { preferFaceFeatures: true });
                        if (!shape) {
                          setSketchEditOffer(null);
                          setNotice("That part has no sketch to edit");
                          return;
                        }
                        openSketchForEdit(shape);
                      }}
                    >
                      Edit sketch
                    </button>
                    <button type="button" onClick={() => beginSketch(undefined, null, sketchEditOffer.plane)}>
                      New sketch
                    </button>
                    <button type="button" className="cancel" onClick={() => setSketchEditOffer(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}
              </>
            ) : null}
            {sketchActive && sketchFocusMode === "3d" ? (
              <>
                {sweepDialog}
                <SketchPalette
                  doc={sketchDoc}
                  status={sketchSolveStatus}
                  dof={sketchDof}
                  conflicts={sketchConflicts}
                  selectedProfileCount={sketchDoc.selectedProfileIds.length || closedProfilesFromLegacy(sketchProfile).length}
                  proEnabled={workspaceSettings.peakcadPro}
                  onPatchSettings={(patch) => {
                    setSketchDoc((doc) => ({ ...doc, settings: { ...doc.settings, ...patch } }));
                  }}
                  onRemoveConstraint={(constraintId) => {
                    const nextDoc = removeConstraint(sketchDoc, constraintId);
                    const solved = solveSketchDoc(nextDoc);
                    setSketchDoc(solved.doc);
                    setSketchSolveStatus(solved.status);
                    setSketchDof(solved.dof);
                    setSketchConflicts(solved.conflicts);
                    setSketchProfile(sketchDocToProfile(solved.doc));
                    setNotice("Constraint removed");
                  }}
                />
              </>
            ) : null}
          <WorkplaneViewport
          settingsOpen={settingsOpen && !(toolbarMode === "sketch" && sketchActive && sketchFocusMode === "2d")}
          settingsSection={settingsSection}
          onSettingsClose={() => setSettingsOpen(false)}
          onAddFitTest={laserDesignOpen && !isCrystalDesign(workspaceSettings) ? addFitTest : undefined}
          tutorialDesign={Boolean(guidePlayback) || lessonActive}
          designKindRequest={designKindRequest}
          applyFlash={cadApplyFlash}
          sketchGuides={sketchActive ? {
            showGuides: sketchDoc.settings.showConstruction,
            drawAsGuides: sketchDoc.settings.constructionMode,
            onChange: patchSketchGuideSettings,
          } : undefined}
          sketchFrameRequest={sketchFrameRequest}
          sketchExtrudePreview={extrudeLook !== null && extrudeHeightPrompt !== null && Number.isFinite(extrudeHeightPrompt)
            ? { height: extrudeHeightPrompt, cut: extrudeAsHole }
            : null}
          sketchOnModel={sketchActive && sketchFocusMode === "3d" ? {
            plane: sketchProfile.sketchPlane ?? sketchDoc.plane,
            profile: sketchProfile,
            tool: sketchTool,
            eraseWhole,
            entities: sketchDoc.entities,
            snap: snapGrid,
            activePointId: sketchActivePointId,
            onPlanePoint: addSketchPlanePoint,
            onDrawCircle: addSketchCircle,
            onDrawEllipse: addSketchEllipse,
            onDrawSquare: addSketchSquare,
            onDrawRectangle: addSketchRectangle,
            onDrawRoundRect: addSketchRoundRect,
            onDrawSlot: addSketchSlot,
            onDrawTriangle: addSketchTriangle,
            onDrawPolygon: addSketchPolygon,
            onDrawStar: addSketchStar,
            onDrawArc: addSketchArc,
            onOffsetSegment: addSketchOffsetLine,
            onBeginOffsetSegment: beginOffsetSegment,
            offsetGhost,
            onPointPress: pressSketchPoint,
            onSelectSegment: (id, at) => {
              if (pickSweepSegment(id)) return;
              if (sketchTool === "mirror") {
                applySketchMirrorAxis(id);
                return;
              }
              if (revolvePrompt) {
                applySketchRevolveAxis(id);
                return;
              }
              sketchPickAtRef.current = at ?? null;
              setSketchActivePointId(null);
              setSketchSelection((current) => accumulateSketchPick(current, sketchTool, { segmentId: id }));
            },
            onSelectMany: (pointIds, segmentIds, imageIds) => {
              setSketchSelection(pointIds.length || segmentIds.length || imageIds.length ? { kind: "multiple", pointIds, segmentIds, imageIds } : null);
              setSketchActivePointId(null);
            },
            onMovePoint: moveSketchPoint,
            onEraseEntities: eraseSketchEntities,
            onNotice: setNotice,
            shapes: shapes.filter((shape) => shape.id !== editingSketchShapeId),
            guideGhost: guideLesson?.showGhost ? guideLesson.ghost : null,
          } : null}
          shapes={textureViewportShapes}
          selectedIds={historyBrowse !== null && historyBrowse !== historyIndex ? (history[historyBrowse]?.selectedIds ?? []) : selectedIds}
          alignMode={alignMode}
          alignAnchorId={effectiveAlignAnchorId}
          alignHandles={alignHandleStatuses}
          alignReferenceShapes={shapes}
          mirrorMode={mirrorMode}
          mirrorReferenceShapes={shapes}
          circularPatternMode={Boolean(circularPattern)}
          circularPatternCenter={circularPattern?.center ?? null}
          circularPatternRadius={circularPatternRadius}
          onCircularPatternCenterPick={setCircularPatternCenter}
          onCircularPatternShapePick={pickCircularPatternPivot}
          transformHandlesHidden={patternSliderDragging && Boolean(circularPattern || linearPattern)}
          sketchFacePickMode={sketchFacePickMode}
          onSketchPlanePicked={acceptSketchPlane}
          onSketchFacePickRejected={(reason) => setNotice(reason)}
          onSketchFacePickCancel={cancelSketchFacePick}
          placementRulerMode={Boolean(placementRuler)}
          onActivatePlacementRuler={togglePlacementRuler}
          onDeactivatePlacementRuler={deactivatePlacementRuler}
          initialSnap={initialSnap}
          initialWorkspace={initialWorkspace}
          workspaceSettingsKey={projectId ?? "local-workplane"}
          onSceneReady={onViewportReady}
          onAddShape={addShape}
          onAlignAnchorChange={chooseAlignAnchor}
          onAlignPreview={previewAlignSelection}
          onAlignPreviewClear={clearAlignPreview}
          onAlignSelection={alignSelectionTo}
          onMirrorPreview={previewMirrorSelection}
          onMirrorPreviewClear={clearMirrorPreview}
          onMirrorSelection={mirrorSelectionAcross}
          onSelectShape={historyBrowse !== null && historyBrowse !== historyIndex ? () => setHistoryBrowse(null) : selectShape}
          onInteractionActiveChange={updateProjectInteractionActive}
          onEditSketch={shapeHasEditableSketch(selectedShape) ? beginEditSelectedSketch : undefined}
          onApplyValues={workspaceSettings.peakcadPro ? (body, message) => { void applyValues(body, message); } : undefined}
          onPreviewValues={workspaceSettings.peakcadPro ? (body) => { valuesController.preview(body); } : undefined}
          valueRebuildProblems={valuesReport && valuesReport.bodyId === selectedShape?.id ? valuesReport.problems : undefined}
          onEditSketchDimension={workspaceSettings.peakcadPro && resolveEditableSketchShape(
            activeFeatureId && selectedShape?.groupedShapes
              ? selectedShape.groupedShapes.find((child) => child.id === activeFeatureId) ?? selectedShape
              : selectedShape,
          )?.sketchDoc?.dimensions?.length ? editSelectedSketchDimension : undefined}
          canSeparateParts={canSeparateSelectedParts}
          onSeparateParts={separateSelectedParts}
          onMakeMatchingThread={makeMatchingThread}
          canSplitForPrintBed={canSplitSelectedGridfinityPlate}
          onSplitForPrintBed={splitSelectedGridfinityPlate}
          onReduceTriangles={reduceSelectedMesh}
          activeFeatureId={activeFeatureId}
          onSelectFeature={(featureId) => {
            setActiveFeatureId(featureId);
            if (featureId) {
              const body = selectedShape?.groupedShapes?.length
                ? selectedShape
                : shapes.find((shape) => shape.groupedShapes?.length && csgTreeContainsId(shape, featureId));
              const feature = body ? findShapeInTree(body.groupedShapes ?? [], featureId) : null;
              setNotice(feature ? `Part selected: ${feature.name || feature.kind}` : "Part selected");
            }
          }}
          modelTreeLocked={Boolean(edgeModifier)}
          onUpdateFeature={selectedShape?.groupedShapes?.length ? updateSelectedFeature : undefined}
          onEditPattern={selectedShape?.patternFeature ? () => {
            if (selectedShape.patternFeature?.kind === "linear") toggleLinearPattern();
            else toggleCircularPattern();
          } : undefined}
          onDissolvePattern={selectedShape?.patternFeature ? () => {
            const featureId = selectedShape.patternFeature?.id;
            if (!featureId) return;
            commitShapes(dissolvePatternFeature(shapesRef.current, featureId), selectedIds, "Pattern dissolved — copies are independent");
          } : undefined}
          onEditEdgeTreatment={selectedShape?.edgeTreatments?.length ? (index) => {
            const feature = selectedShape.edgeTreatments?.[index];
            if (!feature) return;
            void startEdgeModifier(feature.kind, index);
          } : undefined}
          onEditPartStep={selectedShape?.features?.length && (selectedShape.featureBase || selectedShape.groupedShapes?.length) && stepsCanReplay(selectedShape.features) ? (featureId, valueMm) => {
            const step = selectedShape.features?.find((feature) => feature.id === featureId);
            if (!step) return;
            const changed = withPartStepSize(step, valueMm);
            void changePartSteps(selectedShape.id, (features) => withTypedStepSize(features, featureId, valueMm), `Changed ${partFeatureLabel(changed)}`);
          } : undefined}
          onOpenPartStep={selectedShape && stepsReplaceSnapshots(selectedShape) && !treeToolOpen ? (featureId) => openPartStep(selectedShape.id, featureId) : undefined}
          onTogglePartStep={(featureId) => {
            if (!selectedShape) return;
            togglePartStepInBody(selectedShape.id, featureId);
          }}
          onRemovePartStep={(featureId) => {
            if (!selectedShape) return;
            const step = selectedShape.features?.find((feature) => feature.id === featureId);
            if (!step) return;
            setStepPreview(null);
            void changePartSteps(selectedShape.id, (features) => features.filter((feature) => feature.id !== featureId), `Removed ${partFeatureLabel(step)}`);
          }}
          laserSource={laserSourceInfo}
          onRemovePartStepsFrom={(featureId) => {
            if (!selectedShape) return;
            removePartStepsFrom(selectedShape.id, featureId);
          }}
          onRemoveEdgeTreatment={selectedShape?.edgeTreatments?.length ? (index) => {
            const entry = selectedShape.edgeTreatmentHistory?.[index];
            if (!entry) {
              setNotice("This edge feature has no stored edit history");
              return;
            }
            void removeEdgeTreatment(`root:${entry.id}`);
          } : undefined}
          smoothControls={smoothEditing.smoothControls}
          smoothEdit={smoothEditing.smoothEdit}
          onSmoothPointPick={smoothEditing.onSmoothPointPick}
          onSmoothDragStart={smoothEditing.onSmoothDragStart}
          onSmoothDrag={smoothEditing.onSmoothDrag}
          onSmoothDragEnd={smoothEditing.onSmoothDragEnd}
          onSmoothBoxSelect={smoothEditing.onSmoothBoxSelect}
          onSmoothFacePick={(spot, toward) => void smoothEditing.onSmoothFacePick(spot, toward)}
          onUpdateShape={updateShape}
          onWorkspaceSettingsChange={updateProjectWorkspaceSettings}
          modifierActive={Boolean(edgeModifier)}
          modifierPreserveSelection={false}
          modifierPreviewActive={Boolean(edgeModifier?.preview || pushPullSession?.preview)}
          modifierEdges={modifierSelectableEdges}
          selectedModifierEdgeIds={edgeModifier?.selectedEdgeIds}
          onModifierEdgeToggle={toggleModifierEdge}
          pushPullActive={Boolean(pushPullSession || faceSession)}
          facePickOnly={Boolean(faceSession)}
          pushPullFaces={(faceSession ?? pushPullSession)?.faces}
          pushPullHoverFaceId={(faceSession ?? pushPullSession)?.hoverFaceId ?? null}
          pushPullSelectedFaceId={(faceSession ?? pushPullSession)?.selectedFaceId ?? null}
          pushPullMarkedFaceIds={faceKeptIds}
          pushPullDistance={pushPullSession?.distance ?? 0}
          pushPullShowGhost={Boolean(
            pushPullSession
            && pushPullSession.selectedFaceId !== null
            && Math.abs(pushPullSession.distance) > 1e-4
            && (pushPullSession.dragging || pushPullSession.settling || !pushPullSession.preview),
          )}
          pushPullGhostOpacity={pushPullSession?.ghostOpacity ?? 1}
          pushPullChipText={pushPullSession && Math.abs(pushPullSession.distance) > 1e-3
            ? `${formatMeasurementNumber(millimetersToDisplay(pushPullSession.distance, workspaceSettings), workspaceSettings.accuracy)} ${lengthDisplayUnit(workspaceSettings).label}`
            : null}
          onPushPullHover={(faceId) => {
            if (faceSessionRef.current) {
              setFaceSession((current) => current ? { ...current, hoverFaceId: faceId } : current);
              return;
            }
            setPushPullSession((current) => current ? { ...current, hoverFaceId: faceId } : current);
          }}
          onPushPullFacePick={(faceId) => setFaceSession((current) => {
            if (!current) return current;
            const saved = current.kept.find((entry) => entry.faceId === faceId);
            if (!saved) return { ...current, selectedFaceId: faceId, error: null };
            let kept = current.kept.filter((entry) => entry.faceId !== faceId);
            const leaving = current.selectedFaceId !== null && current.selectedFaceId !== faceId
              ? current.faces.find((entry) => entry.id === current.selectedFaceId)
              : undefined;
            const host = shapesRef.current.find((shape) => shape.id === current.shapeId);
            if (host && leaving) {
              const draft: FaceDraft = {
                faceId: leaving.id,
                direction: current.direction,
                inset: current.inset,
                cornerRadius: current.cornerRadius,
                depth: current.depth,
                smooth: current.smooth,
              };
              if (buildFaceBody({ host, face: leaving, ...draft }).shape) {
                kept = rememberFaceDraft(kept, draft);
              }
            }
            return { ...current, kept, selectedFaceId: faceId, error: null };
          })}
          onPushPullFaceMiss={() => {
            if (!faceSessionRef.current?.prepared) return;
            setNotice("A curved face does not work. Click a flat face.");
          }}
          onPushPullDragStart={(faceId, distance) => setPushPullSession((current) => current?.prepared ? {
            ...current,
            selectedFaceId: faceId,
            distance,
            dragging: true,
            settling: false,
            ghostOpacity: 1,
            error: null,
          } : current)}
          onPushPullDrag={(distance) => setPushPullSession((current) => current?.prepared ? {
            ...current,
            distance,
            dragging: true,
            error: null,
          } : current)}
          onPushPullDragEnd={(distance) => {
            const session = pushPullSessionRef.current;
            if (!session?.prepared) return;
            if (Math.abs(distance) < PUSH_PULL_APPLY_EPSILON) {
              setPushPullSession({ ...session, distance: 0, dragging: false, preview: null, error: null });
              return;
            }
            setPushPullSession({ ...session, distance, dragging: false });
          }}
          onPushPullDistanceCommit={(distance) => {
            const millimeters = displayToMillimeters(distance, workspaceSettingsRef.current);
            setPushPullSession((current) => current?.prepared ? { ...current, distance: millimeters, dragging: false } : current);
          }}
          viewNudgeAxesRef={viewNudgeAxesRef}
          rotationEditApiRef={rotationEditApiRef}
          onDropToWorkplane={dropSelectedToWorkplane}
          dropSurfaceActive={dropSurface}
          onDropSurfacePick={pickDropSurface}
          faceSnapActive={faceSnap !== null || layFlat || dropSurface || texturePicking || textureSession?.draft.faces === "picked"
            || (textureSession?.draft.pattern === "image" && textureSession.draft.placement === "once")}
          faceSnapSource={faceSnap?.source ?? null}
          faceSnapMotionRef={faceSnapMotionRef}
          onFaceSnapPick={pickFaceSnap}
          textureGuide={textureGuide}
          onTextureWheel={resizeTextureOnWheel}
          splitPlane={splitPlane}
          inspectorBadgeShape={(edgeModifier?.preview ?? pushPullSession?.preview) ? cadModifierBaseShapeRef.current : null}
          inspectorDockTop={
            textureSession && textureTarget ? (
              <ToolbarFlow tool="Texture" label="Texture">
                <TexturePanel
                  targetName={textureTarget.name}
                  texture={textureSession.draft}
                  previewShape={{ ...textureTarget, surfaceTexture: textureSession.draft }}
                  hadTexture={textureSession.hadTexture}
                  workspace={workspaceSettings}
                  onChange={(draft) => setTextureSession((current) => current ? { ...current, draft } : current)}
                  onCentreStamp={() => {
                    const stamp = textureSession.draft.stamp;
                    const centred = stamp ? centredStamp(textureTarget, stamp, textureSession.draft.angle) : null;
                    if (!centred) {
                      setNotice("Could not find the middle of that face");
                      return;
                    }
                    setTextureSession((current) => current ? { ...current, draft: normalizeSurfaceTexture({ ...current.draft, stamp: centred }) } : current);
                  }}
                  onApply={() => finishTexture(textureSession.draft)}
                  onRemove={() => finishTexture(undefined)}
                  onCancel={cancelTexture}
                />
              </ToolbarFlow>
            ) : splitSession && selectedShape && selectedShape.id === splitSession.shapeId ? (
              <ToolbarFlow tool="Split" label="Split">
                <SplitPanel
                  targetName={selectedShape.name}
                  axis={splitSession.axis}
                  offset={splitSession.offset}
                  limit={splitPlane?.limit ?? 10}
                  joint={splitSession.joint}
                  clearance={splitSession.clearance}
                  workspace={workspaceSettings}
                  busy={false}
                  onAxisChange={(axis) => setSplitSession((current) => current ? { ...current, axis, offset: 0 } : current)}
                  onOffsetChange={(offset) => setSplitSession((current) => current ? { ...current, offset } : current)}
                  onJointChange={(joint) => setSplitSession((current) => current ? { ...current, joint } : current)}
                  onClearanceChange={(clearance) => setSplitSession((current) => current ? { ...current, clearance } : current)}
                  layFlat={splitSession.layFlat}
                  onLayFlatChange={(layFlat) => {
                    splitLayFlatRef.current = layFlat;
                    setSplitSession((current) => current ? { ...current, layFlat } : current);
                  }}
                  onApply={applySplit}
                  onCancel={cancelSplit}
                />
              </ToolbarFlow>
            ) : pushPullSession && selectedShape ? (
              <ToolbarFlow tool="Push Pull" label="Push Pull">
                <PushPullPanel
                  targetName={selectedShape.name}
                  distance={pushPullSession.distance}
                  maxDistance={Math.max(shapeWidth(selectedShape), shapeDepth(selectedShape), selectedShape.height) * 2}
                  workspace={workspaceSettings}
                  busy={pushPullSession.busy || pushPullSession.settling || pushPullSession.applyQueued !== undefined}
                  prepared={pushPullSession.prepared}
                  error={pushPullSession.error}
                  onDistanceChange={(distance) => setPushPullSession((current) => current?.prepared ? {
                    ...current,
                    selectedFaceId: current.selectedFaceId ?? current.faces[0]?.id ?? null,
                    distance,
                    preview: null,
                    error: null,
                  } : current)}
                  onApply={() => playPushPullSettle(pushPullSession.distance)}
                  onCancel={() => {
                    invalidateCadModifierSession();
                    setNotice("Push Pull cancelled");
                  }}
                />
              </ToolbarFlow>
            ) : faceSession ? (
              <ToolbarFlow tool="Pad/Pocket" label="Pad/Pocket">
                <FacePanel
                  targetName={shapes.find((shape) => shape.id === faceSession.shapeId)?.name ?? "Pad/Pocket"}
                  direction={faceSession.direction}
                  inset={faceSession.inset}
                  maxInset={(() => {
                    const limits = faceOperationIds.flatMap((faceId) => {
                      const face = faceSession.faces.find((entry) => entry.id === faceId);
                      return face ? [faceInsetLimit(face.points, face.origin, face.normal)] : [];
                    });
                    return limits.length > 0 ? Math.min(...limits) : 20;
                  })()}
                  cornerRadius={faceSession.cornerRadius}
                  maxCornerRadius={faceCornerLimit ?? 20}
                  depth={faceSession.depth}
                  maxDepth={(() => {
                    const host = shapes.find((shape) => shape.id === faceSession.shapeId);
                    return host ? Math.max(shapeWidth(host), shapeDepth(host), host.height) * 2 : 40;
                  })()}
                  separate={faceSession.separate}
                  joinThrough={faceSession.joinThrough}
                  smooth={faceSession.smooth}
                  depthHeld={(() => {
                    const inward = faceBuilds.filter((entry) => entry.draft.direction === "in");
                    return inward.length > 0 && inward.every((entry) => entry.draft.passThrough);
                  })()}
                  faceChosen={faceSession.selectedFaceId !== null}
                  keptCount={faceSession.kept.length}
                  prepared={faceSession.prepared}
                  busy={faceSession.busy}
                  error={faceBuild?.error ?? faceSession.error}
                  notice={faceBuild?.notice ?? null}
                  workspace={workspaceSettings}
                  onDirectionChange={(direction) => setFaceSession((current) => current ? { ...current, direction, error: null } : current)}
                  onInsetChange={(inset) => setFaceSession((current) => current ? { ...current, inset, error: null } : current)}
                  onCornerRadiusChange={(cornerRadius) => setFaceSession((current) => current ? { ...current, cornerRadius, error: null } : current)}
                  onDepthChange={(depth) => setFaceSession((current) => current ? { ...current, depth, error: null } : current)}
                  onSeparateChange={(separate) => setFaceSession((current) => current ? { ...current, separate } : current)}
                  onJoinThroughChange={(joinThrough) => setFaceSession((current) => current ? { ...current, joinThrough, error: null } : current)}
                  onSmoothChange={(smooth) => setFaceSession((current) => current ? { ...current, smooth, error: null } : current)}
                  onAnotherFace={keepFaceForAnother}
                  onCreate={applyFace}
                  onCancel={cancelFace}
                />
              </ToolbarFlow>
            ) : shellSession && selectedShape ? (
              <ToolbarFlow tool="Hollow" label="Hollow">
              <ShellPanel
                targetName={selectedShape.name}
                thickness={shellSession.thickness}
                maxThickness={shellMaxThickness(
                  { width: shapeWidth(selectedShape), depth: shapeDepth(selectedShape), height: selectedShape.height },
                  shellSession.openings,
                )}
                openings={shellSession.openings}
                corners={shellSession.corners}
                cornerRadius={shellSession.cornerRadius}
                workspace={workspaceSettings}
                busy={shellSession.busy}
                prepared={shellSession.prepared}
                error={shellSession.error}
                onThicknessChange={(thickness) => setShellSession((current) => current ? {
                  ...current,
                  thickness,
                  cornerRadius: Math.min(current.cornerRadius, thickness),
                  preview: null,
                } : current)}
                onCornersChange={(corners) => setShellSession((current) => current ? { ...current, corners, preview: null } : current)}
                onCornerRadiusChange={(cornerRadius) => setShellSession((current) => current ? { ...current, cornerRadius, preview: null } : current)}
                onOpeningsChange={(openings) => setShellSession((current) => current ? { ...current, openings, preview: null } : current)}
                onApply={applyShell}
                onCancel={() => {
                  invalidateCadModifierSession();
                  setNotice("Hollow cancelled");
                }}
              />
              </ToolbarFlow>
            ) : edgeModifier ? (
              <ToolbarFlow tool={edgeModifier.kind === "fillet" ? "Fillet" : "Chamfer"} label={edgeModifier.kind === "fillet" ? "Fillet" : "Chamfer"}>
              <EdgeModifierPanel
                kind={edgeModifier.kind}
                editing={Boolean(edgeModifier.editRecipe)}
                amount={edgeModifier.amount}
                maxAmount={edgeModifierMaxAmount}
                chamferAngle={edgeModifier.chamferAngle}
                filletProfile={edgeModifier.filletProfile}
                quality={edgeModifier.quality}
                sharpAngle={edgeModifier.sharpAngle}
                workspace={workspaceSettings}
                tangentChain={edgeModifier.tangentChain}
                preserveEdgeSize={edgeModifier.preserveEdgeSize}
                targetName={selectedShape?.name ?? "Object"}
                groupedCount={selectedShape?.groupedShapes?.length ?? 0}
                appliedFeatureCount={selectedEdgeFeatureCount}
                reversibleFeatureCount={selectedReversibleEdgeFeatureCount}
                historyOptions={selectedEdgeHistoryOptions}
                selectedCount={edgeModifier.selectedEdgeIds.length}
                availableCount={modifierAvailableEdgeIds.length}
                busy={edgeModifier.busy}
                prepared={edgeModifier.prepared}
                error={edgeModifier.error}
                onAmountChange={(value) => setEdgeModifier((current) => current?.prepared ? { ...current, amount: Math.max(MIN_EDGE_MODIFIER_AMOUNT, Math.min(edgeModifierMaxAmount, value)), preview: null, busy: true, error: null } : current)}
                onChamferAngleChange={(value) => setEdgeModifier((current) => current?.prepared ? { ...current, chamferAngle: Math.max(5, Math.min(85, value)), preview: null, busy: true, error: null } : current)}
                onFilletProfileChange={(filletProfile) => setEdgeModifier((current) => current?.prepared && current.filletProfile !== filletProfile ? { ...current, filletProfile, preview: null, busy: true, error: null } : current)}
                onQualityChange={(quality) => setEdgeModifier((current) => current?.prepared ? { ...current, quality, preview: null, busy: true, error: null } : current)}
                onSharpAngleChange={(sharpAngle) => setEdgeModifier((current) => {
                  if (!current?.prepared) return current;
                  const nextAngle = Math.max(1, Math.min(CAD_MODIFIER_MAX_SHARP_ANGLE, sharpAngle));
                  const availableIds = new Set(current.edges
                    .filter((edge) => selectableCadModifierEdge(edge, nextAngle))
                    .map((edge) => edge.id));
                  const selectedEdgeIds = current.selectedEdgeIds.filter((edgeId) => availableIds.has(edgeId));
                  return {
                    ...current,
                    sharpAngle: nextAngle,
                    selectedEdgeIds,
                    preview: null,
                    busy: selectedEdgeIds.length > 0,
                    error: availableIds.size === 0 ? "No sharp edges match this threshold" : selectedEdgeIds.length ? null : "Select at least one highlighted edge",
                  };
                })}
                onTangentChainChange={(tangentChain) => setEdgeModifier((current) => current?.prepared ? { ...current, tangentChain } : current)}
                onPreserveEdgeSizeChange={(preserveEdgeSize) => setEdgeModifier((current) => current?.prepared ? { ...current, preserveEdgeSize } : current)}
                onSelectAll={() => setEdgeModifier((current) => current?.prepared ? { ...current, selectedEdgeIds: modifierAvailableEdgeIds, preview: null, busy: modifierAvailableEdgeIds.length > 0, error: modifierAvailableEdgeIds.length ? null : current.error } : current)}
                onClear={() => setEdgeModifier((current) => current?.prepared ? { ...current, selectedEdgeIds: [], preview: null, busy: false, error: "Select at least one highlighted edge" } : current)}
                onRemoveFeature={removeEdgeTreatment}
                onApply={applyEdgeModifier}
                onCancel={cancelEdgeModifier}
              />
              </ToolbarFlow>
            ) : null
          }
          inspectorDock={
            placementRuler && hasSelection ? (
              <PlacementRulerPanel
                offsets={placementRuler.baseline && selectedShape && selectedShape.id === placementRuler.baselineId
                  ? placementOffsetsFromBaseline(selectedShape, placementRuler.baseline)
                  : { x: 0, y: 0, z: 0 }}
                workspace={workspaceSettings}
                autoFocusFirst
                onOffsetChange={applyPlacementRulerOffset}
                onCancel={() => {
                  setPlacementRuler(null);
                  setNotice("Placement ruler closed");
                }}
              />
            ) : linearPattern ? (
              <ToolbarFlow tool="Linear pattern" label="Linear pattern">
              <LinearPatternPanel
                sourceCount={linearPattern.sourceIds.length}
                countX={linearPattern.countX}
                countZ={linearPattern.countZ}
                countY={linearPattern.countY}
                spacingX={linearPattern.spacingX}
                spacingZ={linearPattern.spacingZ}
                spacingY={linearPattern.spacingY}
                canApply={Boolean(linearPattern.preview?.length)}
                workspace={workspaceSettings}
                onCountXChange={(countX) => patchLinearPattern({ countX })}
                onCountZChange={(countZ) => patchLinearPattern({ countZ })}
                onCountYChange={(countY) => patchLinearPattern({ countY })}
                onSpacingXChange={(spacingX) => patchLinearPattern({ spacingX })}
                onSpacingZChange={(spacingZ) => patchLinearPattern({ spacingZ })}
                onSpacingYChange={(spacingY) => patchLinearPattern({ spacingY })}
                turnDeg={linearPattern.turn ?? 0}
                onTurnChange={(turn) => patchLinearPattern({ turn })}
                onSliderDragChange={setPatternSliderDragging}
                onApply={applyLinearPattern}
                onCancel={cancelLinearPattern}
                applyLabel={linearPattern.editing ? "Update" : "Apply"}
                editing={Boolean(linearPattern.editing)}
                positionClampWarning={linearPatternWouldClamp(
                  shapes.filter((shape) => linearPattern.sourceIds.includes(shape.id)),
                  linearPattern,
                  linearPattern,
                )}
              />
              </ToolbarFlow>
            ) : circularPattern ? (
              <ToolbarFlow tool="Circular pattern" label="Circular pattern">
              <CircularPatternPanel
                sourceCount={circularPatternSources.length}
                count={circularPattern.count}
                radiusMm={circularPatternRadius}
                rotationDeg={circularPattern.rotation}
                turnDeg={circularPattern.turn ?? 0}
                onTurnChange={patchCircularPatternTurn}
                onSliderDragChange={setPatternSliderDragging}
                canApply={Boolean(circularPattern.center && circularPattern.preview?.length)}
                workspace={workspaceSettings}
                onCountChange={patchCircularPatternCount}
                onRadiusChange={patchCircularPatternRadius}
                onRotationChange={patchCircularPatternRotation}
                onApply={applyCircularPattern}
                onCancel={cancelCircularPattern}
                applyLabel={circularPattern.editing ? "Update" : "Apply"}
                editing={Boolean(circularPattern.editing)}
                positionClampWarning={Boolean(
                  circularPattern.center
                  && circularPatternWouldClamp(circularPattern.center, circularPattern.radius, circularPattern.count),
                )}
              />
              </ToolbarFlow>
            ) : null
          }
          />
          {modelLoadingName || exactStepSaveProgress ? (
            <div className="model-loading-overlay" role="status" aria-live="polite">
              <div className="model-loading-card">
                <span className="model-loading-wheel" aria-hidden="true" />
                <strong>{exactStepSaveProgress ? "Saving exact STEP…" : "Loading model…"}</strong>
                <span className="model-loading-file">
                  {exactStepSaveProgress
                    ? `${exactStepSaveProgress.done} / ${exactStepSaveProgress.total} imported ${exactStepSaveProgress.total === 1 ? "body" : "bodies"}`
                    : modelLoadingName}
                </span>
              </div>
            </div>
          ) : null}
          {historyBrowse !== null && !guideDraft ? (
            <HistoryPanel
              entries={history}
              index={historyBrowse}
              liveIndex={historyIndex}
              onIndexChange={(index) => {
                const max = Math.max(0, history.length - 1);
                setHistoryBrowse(Math.min(max, Math.max(0, index)));
              }}
              onRestore={() => {
                const next = historyBrowse;
                void restoreHistoryEntry(next, "Restored", false).then(() => setHistoryBrowse(null));
              }}
              onClose={() => setHistoryBrowse(null)}
            />
          ) : null}
          </div>
          {toolbarMode === "geometry" ? (
            <ShapeSidebar
              shapes={historyBrowse !== null && historyBrowse !== historyIndex ? viewportShapes : shapes}
              selectedIds={historyBrowse !== null && historyBrowse !== historyIndex ? (history[historyBrowse]?.selectedIds ?? []) : selectedIds}
              collapsed={!partsTreeOpen && (shapeRailHidden || (hasSelection && !shapeRailPinned))}
              onExpand={() => {
                setShapeRailHidden(false);
                setShapeRailPinned(true);
              }}
              onCollapse={() => {
                // With a part selected the rail makes room for its settings and comes back once
                // nothing is selected. Hidden with nothing selected, it stays hidden until shown,
                // so a tablet can give the whole screen to the design.
                if (hasSelection) setShapeRailPinned(false);
                else setShapeRailHidden(true);
                // The Parts tab keeps the rail open; closing the rail goes back to the shapes.
                setPartsTreeOpen(false);
              }}
              laserDesign={laserDesignOpen}
              treeOpen={partsTreeOpen}
              onTreeOpenChange={setPartsTreeOpen}
              activeFeatureId={historyBrowse !== null && historyBrowse !== historyIndex ? null : activeFeatureId}
              onSelectShape={historyBrowse !== null && historyBrowse !== historyIndex ? () => setHistoryBrowse(null) : selectShape}
              onSelectChild={historyBrowse !== null && historyBrowse !== historyIndex ? undefined : selectTreeChild}
              onUpdateShape={historyBrowse !== null && historyBrowse !== historyIndex ? undefined : updateShape}
              onRenameChild={historyBrowse !== null && historyBrowse !== historyIndex ? undefined : renameChildInTree}
              onTurnOff={historyBrowse !== null && historyBrowse !== historyIndex ? undefined : suppressFeatureInBody}
              turnOffBlocked={treeToolOpen}
              pro={workspaceSettings.peakcadPro}
              stepLabel={treeStepLabel}
              shownStep={stepPreview ? { bodyId: stepPreview.bodyId, stepId: stepPreview.stepId } satisfies ShownStep : null}
              onOpenStep={historyBrowse !== null && historyBrowse !== historyIndex ? undefined : openPartStep}
              onToggleStep={historyBrowse !== null && historyBrowse !== historyIndex ? undefined : togglePartStepInBody}
              onRemoveStepsFrom={historyBrowse !== null && historyBrowse !== historyIndex ? undefined : removePartStepsFrom}
              onReorderStep={historyBrowse !== null && historyBrowse !== historyIndex || !workspaceSettings.peakcadPro ? undefined : reorderPartStep}
              onShowUpToStep={historyBrowse !== null && historyBrowse !== historyIndex || !workspaceSettings.peakcadPro ? undefined : showUpToStep}
              onMovePart={historyBrowse !== null && historyBrowse !== historyIndex || !workspaceSettings.peakcadPro ? undefined : movePartInTree}
              extraStepLabel={treeExtraStepLabel}
              onExtraStep={historyBrowse !== null && historyBrowse !== historyIndex ? undefined : changeExtraStep}
              onAddShape={(shape) => {
                addShape(shape);
                setTopPanel(null);
                setMenuOpen(false);
              }}
            />
          ) : null}
          </>
        )}
        {sketchActive && extrudeHeightPrompt !== null ? (
          <div className={`sketch-extrude-prompt-layer${extrudeLook !== null ? " is-previewing" : ""}`}>
            {extrudeLook === null ? (
              <div className="sketch-tool-prompt-backdrop" aria-hidden onPointerDown={(event) => event.preventDefault()} />
            ) : null}
            <div
              key={extrudeLook !== null ? "preview" : "set"}
              className="sketch-revolve-prompt phase-confirm"
              role="dialog"
              aria-modal={extrudeLook === null}
              aria-label="Extrude height"
            >
              <div className="sketch-revolve-prompt-copy">
                <strong>{extrudeLook !== null ? "Check the extrude" : "Extrude to 3D"}</strong>
                <span>
                  {extrudeAsHole
                    ? (isDefaultSketchPlane(sketchProfile.sketchPlane)
                      ? "Create a hole cutter, then select it with a solid and Group to cut."
                      : "Cut into the face you sketched on. This number is how far the cut goes. The part's thickness goes all the way through.")
                    : (isDefaultSketchPlane(sketchProfile.sketchPlane)
                      ? "Create a solid you can move and edit like any other object."
                      : "Join onto the face you sketched on. This number is how far the solid sticks out.")}
                </span>
              </div>
              <div className="shape-state-card sketch-extrude-mode" role="group" aria-label="Extrude as solid or hole">
                <button
                  type="button"
                  className={!extrudeAsHole ? "active solid-choice" : "solid-choice"}
                  aria-pressed={!extrudeAsHole}
                  aria-label="Extrude as solid"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setExtrudeAsHole(false);
                  }}
                >
                  <ShapeModeMark kind="sketch" color="#d41721" silhouette={classifySketchExtrude(sketchProfile, sketchDoc)} />
                  <span>{isDefaultSketchPlane(sketchProfile.sketchPlane) ? "Solid" : "Join"}</span>
                </button>
                <button
                  type="button"
                  className={extrudeAsHole ? "active hole-choice" : "hole-choice"}
                  aria-pressed={extrudeAsHole}
                  aria-label="Extrude as hole"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setExtrudeAsHole(true);
                  }}
                >
                  <ShapeModeMark kind="sketch" hole silhouette={classifySketchExtrude(sketchProfile, sketchDoc)} />
                  <span>{isDefaultSketchPlane(sketchProfile.sketchPlane) ? "Hole" : "Cut"}</span>
                </button>
              </div>
              <div className="sketch-extrude-height-prompt" aria-label="Extrude height">
                <button
                  type="button"
                  aria-label="Decrease height"
                  onClick={() => setExtrudeHeightPrompt((value) => {
                    const current = typeof value === "number" && Number.isFinite(value) ? value : 1;
                    return Math.max(0.5, Number((current - 1).toFixed(2)));
                  })}
                >
                  −
                </button>
                <label className="sketch-extrude-height-field">
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0.5}
                    max={SKETCH_EXTRUDE_MAX_MM}
                    step={0.5}
                    value={Number.isFinite(extrudeHeightPrompt) ? extrudeHeightPrompt : ""}
                    placeholder={guidePlayback ? "mm" : undefined}
                    onChange={(event) => {
                      if (!event.target.value.trim()) {
                        setExtrudeHeightPrompt(Number.NaN);
                        return;
                      }
                      const next = Number.parseFloat(event.target.value);
                      if (Number.isFinite(next)) setExtrudeHeightPrompt(Math.min(SKETCH_EXTRUDE_MAX_MM, Math.max(0.5, next)));
                    }}
                  />
                  <span>mm</span>
                </label>
                <button
                  type="button"
                  aria-label="Increase height"
                  onClick={() => setExtrudeHeightPrompt((value) => {
                    const current = typeof value === "number" && Number.isFinite(value) ? value : 0;
                    return Math.min(SKETCH_EXTRUDE_MAX_MM, Number((current + 1).toFixed(2)));
                  })}
                >
                  +
                </button>
              </div>
              <div className="sketch-revolve-prompt-actions">
                {/* Finish straight away, or look at it in 3D first. */}
                <button type="button" className="primary" data-lesson-target={extrudeLook === null ? undefined : "cut"} disabled={extrudeBuilding} onClick={() => finishSketchExtrude(extrudeHeightPrompt, extrudeAsHole)}>
                  {extrudeBuilding ? <LoaderCircle className="edge-modifier-spinner" size={16} aria-hidden="true" /> : null}
                  {extrudeBuilding
                    ? "Building…"
                    : extrudeAsHole
                      ? (isDefaultSketchPlane(sketchProfile.sketchPlane) ? "Create hole" : "Cut into part")
                      : (isDefaultSketchPlane(sketchProfile.sketchPlane) ? "Create solid" : "Join to part")}
                </button>
                {extrudeLook === null ? (
                  <>
                    <button type="button" data-lesson-target="cut" disabled={extrudeBuilding} onClick={previewSketchExtrude}>
                      Preview in 3D
                    </button>
                    <button type="button" className="cancel" disabled={extrudeBuilding} onClick={cancelExtrudeHeightPrompt}>Cancel</button>
                  </>
                ) : (
                  <button type="button" disabled={extrudeBuilding} onClick={backFromExtrudePreview}>Back to sketch</button>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </div>
      {renderedTopPanel ? (
        <TopActionPanel
          panel={renderedTopPanel}
          closing={topPanelClosing}
          shapeCount={exportableShapeCount}
          scopeLabel={exportScopeLabel}
          exportShapes={hasSelection ? selectedShapes : shapes}
          stepPreflight={exportPreflight}
          onClose={() => {
            setStlSeatPrompt(null);
            setTopPanel(null);
          }}
          onExport={(format) => exportDesign(format)}
          onOpenSlicer={() => openInSlicer()}
          slicerLabel={slicer.choice.label}
          slicerCaption={slicer.choice.caption}
          slicerBusy={slicer.busy}
          slicerOptions={slicer.options}
          slicerListOpen={slicer.listOpen}
          onToggleSlicerList={() => slicer.setListOpen((open) => !open)}
          onSelectSlicer={(key) => {
            slicer.selectKey(key);
            slicer.setListOpen(false);
          }}
          onExportStep={exportStepDesign}
          onExportBlueprint={() => {
            setTopPanel(null);
            openBlueprintExport();
          }}
          onSendToLaser={onSendToLaser && projectId && machineHasLaser(loadMachineChoice()) ? () => {
            setTopPanel(null);
            if (sendableShapes(hasSelection ? selectedShapes : shapes).length === 0) {
              setNotice("Add a part to send to the laser");
              return;
            }
            setSendToLaserOpen(true);
          } : undefined}
          blueprintExporting={blueprintExporting}
          stepExporting={stepExporting}
          onImportFiles={selectFiles}
          onPickFile={() => {
            // The iPad app opens its own file picker; everywhere else, the browser's.
            if (!canPickFilesOnIpad()) {
              fileInputRef.current?.click();
              return;
            }
            void pickFilesOnIpad()
              .then((files) => { if (files?.length) selectFiles(files); })
              .catch((error) => setNotice(error instanceof Error ? error.message : "Could not open that file."));
          }}
          importAsHole={importAsHole}
          onImportAsHoleChange={setImportAsHole}
          stlSeatFileName={stlSeatPrompt?.name ?? null}
          stlSeatUnitLabel={lengthDisplayUnit(workspaceSettings).label}
          onLayStlFlat={() => void placeStlImport("lay-flat")}
          onKeepStlOrientation={() => void placeStlImport("keep-orientation")}
          laser={isLaserDesign(workspaceSettings) ? {
            machine: laserMachineName(workspaceSettings),
            sheet: materialLabel(materialById(workspaceSettings.materialPreset), workspaceSettings.materialThickness),
            style: CUT_FILE_STYLES.find((style) => style.id === workspaceSettings.cutFileStyle)?.label ?? "LightBurn",
            busy: cutFileBusy,
            onSaveCutFile: (format) => void saveCutFile(format),
            appName: laserApp?.name ?? null,
            onOpenInApp: () => void saveCutFile("svg", laserApp),
            crystal: isCrystalDesign(workspaceSettings) ? crystalSizeLabel(workspaceSettings.crystal) : null,
          } : null}
        />
      ) : null}
      <input
        ref={sketchImageInputRef}
        className="hidden-file-input"
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) void addSketchImageFile(file);
          event.currentTarget.value = "";
        }}
      />
      <input
        ref={fileInputRef}
        className="hidden-file-input"
        type="file"
        accept=".stl,.step,.stp,.svg,.3mf,image/svg+xml,.ttf,.otf,.woff"
        onChange={(event) => {
          if (event.currentTarget.files) {
            selectFiles(event.currentTarget.files);
          }
          event.currentTarget.value = "";
        }}
      />
      <ExportSuccessOverlay event={exportSuccess} />
      {valueDialog?.kind === "sketch-fillet" || valueDialog?.kind === "sketch-chamfer" ? (
        <InlineValueDialog
          title={valueDialog.kind === "sketch-fillet" ? "Fillet corners" : "Chamfer corners"}
          fields={[
            {
              key: "amount",
              label: valueDialog.kind === "sketch-fillet" ? "Fillet radius" : "Chamfer distance",
              value: "2",
              unit: "mm",
              min: 0,
            },
          ]}
          note={`${valueDialog.pointIds.length} corner${valueDialog.pointIds.length === 1 ? "" : "s"}. Each shared edge keeps at most 45%.`}
          confirmLabel={valueDialog.kind === "sketch-fillet" ? "Fillet" : "Chamfer"}
          onCancel={cancelValueDialog}
          onConfirm={confirmSketchFilletChamferDialog}
        />
      ) : null}
      {valueDialog?.kind === "sketch-stroke" ? (
        <InlineValueDialog
          title="Lineweight"
          fields={[
            {
              key: "weight",
              label: "Thickness",
              value: sketchLineweightDraft ?? sketchStrokeDraft(sketchDoc, valueDialog.entityIds),
              min: 0.5,
              step: "0.5",
            },
          ]}
          note="1 is a hairline, 2.5 is the standard line, 8 is heavy. The shape stays the same. Click another line to set that one too."
          confirmLabel="Apply"
          onCancel={() => {
            cancelValueDialog();
            setSketchSelection(null);
            setNotice("Lineweight: click a line, or click inside a shape");
          }}
          onConfirm={confirmSketchStrokeDialog}
        />
      ) : null}
      {valueDialog?.kind === "sketch-pattern" ? (
        <InlineValueDialog
          title="Linear pattern"
          fields={[
            { key: "countX", label: "Count X", value: "3", inputMode: "numeric", min: 1, step: "1" },
            { key: "countZ", label: "Count Z", value: "1", inputMode: "numeric", min: 1, step: "1" },
            { key: "spacingX", label: "Spacing X", value: "10", unit: "mm" },
            { key: "spacingZ", label: "Spacing Z", value: "10", unit: "mm" },
          ]}
          note="A line copies that line. A click inside a shape copies the whole shape."
          confirmLabel="Create pattern"
          onCancel={cancelValueDialog}
          onConfirm={confirmSketchPatternDialog}
        />
      ) : null}
      {settingsOpen && sketchActive && sketchFocusMode === "2d" && toolbarMode === "sketch" ? (
        <WorkspaceSettingsModal
          workspace={workspaceSettings}
          snap={snapGrid}
          onWorkspaceChange={(workspace) => updateProjectWorkspaceSettings({ workspace, snap: snapGrid })}
          onSnapChange={(snap) => updateProjectWorkspaceSettings({ workspace: workspaceSettings, snap })}
          onMakeDefault={makeSketchWorkspaceDefault}
          onClose={() => setSettingsOpen(false)}
          initialSection={settingsSection}
          onAddFitTest={laserDesignOpen && !isCrystalDesign(workspaceSettings) ? addFitTest : undefined}
          sketchGuides={{
            showGuides: sketchDoc.settings.showConstruction,
            drawAsGuides: sketchDoc.settings.constructionMode,
            onChange: patchSketchGuideSettings,
          }}
        />
      ) : null}
      {boxMakerOpen ? (
        <BoxMakerDialog
          thickness={workspaceSettings.materialThickness}
          sheetLabel={materialLabel(materialById(workspaceSettings.materialPreset), workspaceSettings.materialThickness)}
          onCancel={() => setBoxMakerOpen(false)}
          onMake={(spec) => {
            setBoxMakerOpen(false);
            makeBox(spec);
          }}
        />
      ) : null}
      {traceLogoOpen ? (
        <TraceLogoDialog
          sheetLabel={materialLabel(materialById(workspaceSettings.materialPreset), workspaceSettings.materialThickness)}
          bedWidth={workspaceSettings.laserWidth}
          onCancel={() => setTraceLogoOpen(false)}
          onMake={(logo) => {
            setTraceLogoOpen(false);
            makeTracedLogo(logo);
          }}
        />
      ) : null}
      {traceDrawingAt ? (
        <TraceLogoDialog
          print
          sheetLabel=""
          bedWidth={220}
          onCancel={() => setTraceDrawingAt(null)}
          onMake={(logo) => {
            if (makeTracedDrawing(logo, traceDrawingAt)) setTraceDrawingAt(null);
          }}
        />
      ) : null}
      {tracePhotoOpen ? (
        <TracePhotoDialog
          onCancel={() => setTracePhotoOpen(false)}
          onMake={(traced) => {
            setTracePhotoOpen(false);
            addTracedPhoto(traced);
          }}
        />
      ) : null}
      {sendToLaserOpen ? (
        <SendToLaserDialog
          summary={(() => {
            const sending = sendableShapes(hasSelection ? selectedShapes : shapes);
            return sending.length === 1 ? sending[0].name : `${sending.length} parts`;
          })()}
          laserDesigns={laserDesigns}
          onCancel={() => setSendToLaserOpen(false)}
          onSend={(choice) => void sendToLaser(choice)}
        />
      ) : null}
      {flatPartsTarget ? (
        <FlatPartsDialog
          partName={flatPartsTarget.name}
          size={flatPartsTarget.size}
          thickness={workspaceSettings.materialThickness}
          sheetLabel={materialLabel(materialById(workspaceSettings.materialPreset), workspaceSettings.materialThickness)}
          onCancel={() => setFlatPartsTarget(null)}
          onMake={(choice) => {
            setFlatPartsTarget(null);
            void makeFlatParts(flatPartsTarget.id, choice);
          }}
        />
      ) : null}
      {valueDialog?.kind === "sketch-circular-pattern" ? (
        <InlineValueDialog
          title="Circular pattern"
          fields={[
            { key: "count", label: "Copies", value: "6", inputMode: "numeric", min: 2, step: "1" },
          ]}
          note="A line spins that line. A click inside a shape spins the whole shape."
          confirmLabel="Create pattern"
          onCancel={() => {
            cancelValueDialog();
            setSketchTool("select");
          }}
          onConfirm={confirmSketchCircularPatternDialog}
        />
      ) : null}
      <div
        className={`editor-toast${noticeVisible ? " visible" : ""}${noticeQuiet ? " editor-toast--quiet" : ""}`}
        role="status"
        aria-live="polite"
      >
        <span className="editor-toast-message">{touchCopy(notice)}</span>
        {noticeVisible ? (
          <button
            className="editor-toast-dismiss"
            type="button"
            aria-label="Dismiss message"
            onClick={dismissNotice}
          >
            <X size={14} strokeWidth={2.5} />
          </button>
        ) : null}
      </div>
      <pre data-codex-state hidden>
        {debugState}
      </pre>
      <pre data-codex-summary hidden>
        {compactDebugState}
      </pre>
      {guideConfetti ? <GuideConfetti onDone={() => setGuideConfetti(false)} /> : null}
      {lesson && !lessonCoachDismissed ? (
        <IntroCoach
          prompt={lesson}
          note={lessonNote}
          onDismiss={() => {
            markLessonCoachDismissed();
            setLessonCoachDismissed(true);
            document.body.removeAttribute("data-lesson-prompt");
          }}
        />
      ) : null}
      {guideLesson && !guideCoachDismissed ? (
        <GuideCoach
          prompt={guideLesson}
          author={guidePlayback?.guide.author ?? ""}
          color={guidePlayback?.guide.color}
          avatar={guidePlayback?.guide.avatar}
          official={Boolean(guidePlayback?.guide.official)}
          onSwitchKind={(kind) => requestDesignKind(kind, false)}
          onDismiss={() => setGuideCoachDismissed(true)}
        />
      ) : null}
      {guideDraft ? (
        <GuideBuilderPanel
          draft={guideDraft}
          history={guideLogRef.current.entries}
          startsPartWay={(guideLogRef.current.entries[0]?.shapes.length ?? 0) > 0}
          previewIndex={guidePreview?.index ?? null}
          onChange={(patch) => setGuideDraft((current) => current ? { ...current, ...patch } : current)}
          onStepChange={(index, patch) => setGuideDraft((current) => current ? {
            ...current,
            issue: null,
            steps: current.steps.map((step, stepIndex) => stepIndex === index ? { ...step, ...patch } : step),
          } : current)}
          onPreview={previewGuideStep}
          onCancel={closeGuideDraft}
          onSave={() => void saveGuideDraft()}
          onShowInFolder={(path) => void revealPeakcadFile(path).catch(() => setNotice("Could not show that file."))}
          editingExisting={guideDraft.editingExisting}
          onStartFresh={() => setGuideDraft((current) => current ? {
            ...current,
            guideId: `${projectId ?? "design"}-g${Date.now().toString(36)}`,
            editingExisting: false,
            title: projectName,
            summary: "",
            steps: proposeGuideSteps(currentGuideLog().entries, guideLogRef.current.entries.length - 1),
            issue: null,
          } : current)}
        />
      ) : null}
    </div>
    </SageProvider>
  );
}

function TopActionPanel({
  panel,
  closing = false,
  shapeCount,
  scopeLabel,
  exportShapes,
  stepPreflight,
  onClose,
  onExport,
  onOpenSlicer,
  slicerLabel,
  slicerCaption,
  slicerBusy,
  slicerOptions,
  slicerListOpen,
  onToggleSlicerList,
  onSelectSlicer,
  onExportStep,
  onExportBlueprint,
  onSendToLaser,
  blueprintExporting = false,
  stepExporting,
  onImportFiles,
  onPickFile,
  importAsHole = false,
  onImportAsHoleChange,
  stlSeatFileName = null,
  stlSeatUnitLabel = "mm",
  onLayStlFlat,
  onKeepStlOrientation,
  laser = null,
}: {
  panel: Exclude<TopPanel, null>;
  closing?: boolean;
  shapeCount: number;
  scopeLabel: "selected" | "total";
  /** The shapes an export would write, for how much their textures add. */
  exportShapes: readonly WorkplaneShape[];
  stepPreflight: StepPreflightRow[];
  onClose: () => void;
  onExport: (format: ExportFormat) => void;
  onOpenSlicer: () => void;
  slicerLabel: string;
  slicerCaption: string;
  slicerBusy: boolean;
  slicerOptions: { key: string; label: string; selected: boolean }[];
  slicerListOpen: boolean;
  onToggleSlicerList: () => void;
  onSelectSlicer: (key: string) => void;
  onExportStep: () => void;
  onExportBlueprint?: () => void;
  /** In a 3D print design, when the machines include a laser: bring the parts into a laser design. */
  onSendToLaser?: () => void;
  blueprintExporting?: boolean;
  stepExporting: boolean;
  onImportFiles: (files: FileList | File[]) => void;
  onPickFile: () => void;
  importAsHole?: boolean;
  onImportAsHoleChange?: (hole: boolean) => void;
  stlSeatFileName?: string | null;
  stlSeatUnitLabel?: string;
  onLayStlFlat?: () => void;
  onKeepStlOrientation?: () => void;
  /** Set in a laser design: the export panel saves cut files instead of print files. */
  laser?: {
    machine: string;
    sheet: string;
    style: string;
    busy: boolean;
    onSaveCutFile: (format: "svg" | "dxf") => void;
    /** A laser program found here that opens the cut file, or null to only save it. */
    appName: string | null;
    onOpenInApp: () => void;
    /** The crystal blank, such as "50 × 50 × 80 mm block", when engraving inside crystal. */
    crystal: string | null;
  } | null;
}) {
  // The iPad and Mac app can't open a slicer, so Export there is just the downloads.
  const slicersHere = !useInsideApp();
  const touchCopy = useTouchText();
  const title =
    panel === "tips"
      ? "Tips"
      : panel === "export"
        ? "Export"
        : "Import";
  const anchored = panel === "import" || panel === "export";
  const [anchor, setAnchor] = useState<{ top: number; left: number; caret: number } | null>(null);

  useLayoutEffect(() => {
    if (!anchored) {
      setAnchor(null);
      return;
    }
    const place = () => {
      const button = document.querySelector<HTMLElement>(`[data-toolbar-tool="${title}"]`);
      const width = 322;
      const margin = 12;
      if (!button) {
        setAnchor(null);
        return;
      }
      const rect = button.getBoundingClientRect();
      const center = rect.left + rect.width / 2;
      let left = center - 36;
      left = Math.min(Math.max(margin, left), Math.max(margin, window.innerWidth - margin - width));
      setAnchor({
        top: rect.bottom + 8,
        left,
        caret: Math.max(16, center - left),
      });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchored, title]);

  return (
    <div
      className={`top-action-anchor${anchored && anchor ? " is-anchored" : ""}${closing ? " is-closing" : ""}`}
      style={anchored
        ? anchor
          ? {
            top: anchor.top,
            left: anchor.left,
            right: "auto",
            ["--toolbar-caret" as string]: `${anchor.caret}px`,
          }
          : { visibility: "hidden" }
        : undefined}
    >
    <div className="top-action-panel" role="dialog" aria-label={title}>
      <header>
        <strong>{title}</strong>
        <button aria-label={`Close ${title}`} onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      {panel === "import" ? (
        <div className="top-action-body">
          <button
            className="import-drop-zone"
            onClick={onPickFile}
            onDragOver={(event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = "copy";
            }}
            onDrop={(event) => {
              event.preventDefault();
              if (event.dataTransfer.files.length > 0) {
                onImportFiles(event.dataTransfer.files);
              }
            }}
          >
            <ToolbarImportIcon />
            <strong>{touchCopy("Drop STL, STEP, SVG, or 3MF files", "Bring in STL, STEP, SVG, or 3MF files")}</strong>
            <span>{touchCopy("or click to choose from your computer", "or tap to choose a file")}</span>
          </button>
          <label className="import-as-hole">
            <input
              type="checkbox"
              checked={importAsHole}
              onChange={(event) => onImportAsHoleChange?.(event.currentTarget.checked)}
            />
            Import as hole
          </label>
          {stlSeatFileName ? (
            <div className="import-seat-choice">
              <p>{stlSeatFileName} is ready. Choose how it should sit.</p>
              <p>1 file unit imports as 1 {stlSeatUnitLabel}, the workplane unit.</p>
              <button type="button" className="export-primary" onClick={onLayStlFlat}>
                Lay flat
              </button>
              <button type="button" onClick={onKeepStlOrientation}>
                Keep orientation
              </button>
            </div>
          ) : null}
          <TinkercadBookmark />
        </div>
      ) : null}
      {panel === "export" && laser?.crystal ? (
        <div className="top-action-body export-panel-body">
          <p>{shapeCount} {scopeLabel} part{shapeCount === 1 ? "" : "s"} ready to engrave inside a {laser.crystal} of K9 crystal on {laser.machine}.</p>
          <button className="export-primary" type="button" onClick={() => onExport("stl")}>
            <Download size={18} />
            Download STL
          </button>
          <p className="export-step-note">Open the STL in your laser&apos;s software and choose inner engraving. It is saved at the size it is here, ready for the same blank.</p>
          <div className="export-mesh-actions export-mesh-actions--pair">
            <button type="button" onClick={() => onExport("3mf")}>
              <Download size={18} />
              Download 3MF
            </button>
            <button type="button" onClick={() => onExport("obj")}>
              <ToolbarExportIcon />
              Download OBJ
            </button>
          </div>
        </div>
      ) : null}
      {panel === "export" && laser && !laser.crystal ? (
        <div className="top-action-body export-panel-body">
          <p>{shapeCount} {scopeLabel} part{shapeCount === 1 ? "" : "s"} ready to cut from {laser.sheet} on {laser.machine}.</p>
          <button
            className="export-primary"
            type="button"
            onClick={() => (laser.appName ? laser.onOpenInApp() : laser.onSaveCutFile("svg"))}
            disabled={laser.busy}
          >
            <ToolbarExportIcon />
            {laser.busy ? "Making the cut file…" : laser.appName ? `Open in ${laser.appName}` : "Save cut file"}
          </button>
          <p className="export-step-note">
            {laser.appName
              ? laser.appName === "xTool Studio"
                ? "Open xTool Studio first: it won't start on its own for this. Then this saves an SVG to Downloads at true size and opens it in xTool Studio with cut, score and engrave already set. Pick your material there."
                : `Saves an SVG to Downloads at true size and opens it in ${laser.appName}: red cuts, blue scores, black engraves.`
              : `An SVG for ${laser.style}, at true size: red cuts, blue scores, black engraves.`}
          </p>
          <div className="export-mesh-actions">
            {laser.appName ? (
              <button type="button" onClick={() => laser.onSaveCutFile("svg")} disabled={laser.busy}>
                <Download size={18} />
                Save cut file
              </button>
            ) : null}
            <button type="button" onClick={() => laser.onSaveCutFile("dxf")} disabled={laser.busy}>
              <Download size={18} />
              Save as DXF
            </button>
            <button type="button" onClick={onExportStep} disabled={stepExporting}>
              <ToolbarExportIcon />
              {stepExporting ? "Building STEP…" : "Download STEP"}
            </button>
            <button type="button" onClick={() => onExport("stl")}>
              <Download size={18} />
              Download STL
            </button>
          </div>
        </div>
      ) : null}
      {panel === "export" && !laser ? (
        <div className="top-action-body export-panel-body">
          <p>{shapeCount} {scopeLabel} solid shape{shapeCount === 1 ? "" : "s"} ready to print.</p>
          <TextureExportNote shapes={exportShapes} />
          {slicersHere ? (
            <>
              <button className="export-primary" type="button" onClick={onOpenSlicer} disabled={slicerBusy}>
                <ToolbarExportIcon />
                {slicerBusy ? "Opening…" : slicerLabel}
              </button>
              <p className="export-step-note">{slicerCaption}</p>
            </>
          ) : null}
          <div className="export-mesh-actions export-mesh-actions--pair">
            <button type="button" onClick={() => onExport("3mf")}>
              <Download size={18} />
              Download 3MF
            </button>
            <button type="button" data-lesson-target="download-stl" onClick={() => onExport("stl")}>
              <Download size={18} />
              Download STL
            </button>
          </div>
          <div className="export-mesh-actions">
            <button type="button" onClick={onExportStep} disabled={stepExporting}>
              <ToolbarExportIcon />
              {stepExporting ? "Building STEP…" : "Download STEP"}
            </button>
            <button type="button" onClick={() => onExport("obj")}>
              <ToolbarExportIcon />
              Download OBJ
            </button>
            {onExportBlueprint ? (
              <button type="button" onClick={onExportBlueprint} disabled={blueprintExporting} aria-busy={blueprintExporting}>
                <ToolbarExportIcon />
                {blueprintExporting ? "Building blueprint…" : "Download blueprint"}
              </button>
            ) : null}
            {slicersHere ? (
              <button type="button" onClick={onToggleSlicerList} aria-expanded={slicerListOpen}>
                {slicerListOpen ? "Hide slicers" : "Change slicer"}
              </button>
            ) : null}
          </div>
          {slicersHere && slicerListOpen ? (
            <div className="export-slicer-list" role="listbox" aria-label="Slicer">
              {slicerOptions.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  role="option"
                  aria-selected={option.selected}
                  aria-current={option.selected ? "true" : undefined}
                  onClick={() => onSelectSlicer(option.key)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          ) : null}
          {onSendToLaser ? (
            <div className="export-mesh-actions export-send-laser">
              <button type="button" onClick={onSendToLaser}>
                <ToolbarExportIcon />
                Send to laser
              </button>
            </div>
          ) : null}
          {stepPreflight.length > 0 ? (
            <ul className="export-body-list" aria-label="STEP quality by body">
              {stepPreflight.map((row, index) => (
                <li key={`${row.name}-${row.kind}-${index}`} className="export-body-row">
                  <span className="export-body-row-name">{row.name || "Untitled"}</span>
                  <span
                    className={`cad-ready-badge${row.quality === "faceted" ? " cad-ready-badge--mesh" : ""}${row.quality === "pending" || row.quality === "unsupported" ? " cad-ready-badge--pending" : ""}`}
                    title={row.detail}
                  >
                    {shapeExportQualityLabel(row.quality)}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {panel === "tips" ? (
        <div className="top-action-body">
          <p><strong>CAD path (30 seconds)</strong></p>
          <p>1. Drop a Box. 2. Sketch on a face → draw a circle → Extrude as Hole. 3. Group. 4. Download STEP — look for Exact vs Faceted.</p>
          <p>Round cylinders and boxes export as true CAD. Stretch a cylinder oval and it still exports exact (elliptical). STL imports stay faceted mesh STEP.</p>
          <p>{touchCopy("Click a shape to select it. Use the inspector Model tree for suppress/reorder, and the Edge tools for fillet/chamfer.")}</p>
          <p><strong>Beta tip</strong></p>
          <p>PeakCAD is local-first — no account. Assemblies (Group without holes) export multi-solid STEP. Sketch H/V/coincident and driving dims stick hard; fillet recipes re-apply after remesh when topology allows.</p>
        </div>
      ) : null}
    </div>
    </div>
  );
}

