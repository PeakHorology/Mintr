import type { SurfaceTexture } from "@/lib/texture/surfaceTexture";
import type { SketchDoc } from "@/lib/sketch/types";
import type { ThreeMfSourcePackage } from "@/lib/threeMfSource";

export type ShapeKind =
  | "box"
  | "cylinder"
  | "sphere"
  | "sketch"
  | "scribble"
  | "cone"
  | "pyramid"
  | "roof"
  | "text"
  | "roundRoof"
  | "halfSphere"
  | "torus"
  | "tube"
  | "ring"
  | "wedge"
  | "polygon"
  | "icosahedron"
  | "mesh"
  | "thread"
  | "gear"
  | "gridfinityBin"
  | "gridfinityBaseplate"
  | "loft";

export type LoftPoint = [number, number];
export type LoftStep = { kind: "line"; to: LoftPoint } | { kind: "bezier"; c1: LoftPoint; c2: LoftPoint; to: LoftPoint };
/** One closed outline in the X / Z plane, drawn from `start` by each step in turn. */
export type LoftLoop = { start: LoftPoint; steps: LoftStep[] };
/** An outline at height `y`. Lofts store them fitted to a unit box: x and z run -0.5..0.5, y 0..1. */
export type LoftSection = { y: number; loop: LoftLoop };
export type LoftOutline = "circle" | "square" | "polygon";
/** The Shapes palette loft: one outline at the bottom, one at the top. */
export type LoftStarter = {
  bottom: LoftOutline;
  top: LoftOutline;
  /** Sides of a polygon outline. */
  sides: number;
  /** Top outline size, percent of the bottom. */
  topScale: number;
  /** Turn of the top against the bottom, degrees. */
  twist: number;
};
export type LoftSpec = {
  sections: LoftSection[];
  /** Bend smoothly through the outlines, rather than run straight between them. */
  smooth: boolean;
  /** Wall thickness in mm for a hollow loft, open at both ends. 0 is solid. */
  wall: number;
  /** Size in mm of the box the outlines fill, as last built. */
  span: [number, number, number];
  starter?: LoftStarter;
  /** The sketches a sketch loft was made from, so Separate Parts can bring them back. */
  sources?: WorkplaneShape[];
};

export type GridfinitySide = "left" | "right" | "front" | "back";

/**
 * Gridfinity bin on the 42 mm grid (7 mm height units). The body is built by the
 * CAD kernel from this spec; `importedMesh` and `cadBrep` are its build cache.
 */
export type GridfinityBinSpec = {
  unitsX: number;
  unitsZ: number;
  heightUnits: number;
  stackingLip: boolean;
  wallThickness: number;
  /** Solid floor above the feet, in mm (the spec floor sits at 7 mm → 2.25). */
  floorThickness: number;
  compartmentsX: number;
  compartmentsZ: number;
  magnets: boolean;
  screws: boolean;
  scoop: "none" | GridfinitySide;
  /** 0 = automatic (fills the cavity height). */
  scoopRadius: number;
  openSides: GridfinitySide[];
  /** No cavity — a blank to carve with Push Pull or Hollow. */
  solid: boolean;
};

export type GridfinityConnector = "tab" | "slot" | "dovetail" | "groove";

/** Gridfinity baseplate (the rails bins click into). */
export type GridfinityBaseplateSpec = {
  unitsX: number;
  unitsZ: number;
  padLeft: number;
  padRight: number;
  padFront: number;
  padBack: number;
  /** Drawer inner size that chose the units and padding, or 0 when sized by units. */
  drawerWidth: number;
  drawerLength: number;
  /** 0 = open frame. Magnets or screws need a floor. */
  floorThickness: number;
  magnets: boolean;
  screws: boolean;
  /** Set by Split for print bed: alignment tabs / slots on the cut edges. */
  connectors?: Partial<Record<GridfinitySide, GridfinityConnector>>;
};

export type ToolboxLabelMagnetSize = "6x2" | "8x3" | "10x3" | "12x3" | "custom";

/**
 * A set of name plates (shown as "Name Plate"; first made as magnetic toolbox drawer labels): a
 * plate, raised letters in a second colour, and optional magnet pockets on the back. Kept on the Tie that holds the set, which is rebuilt from it.
 */
export type ToolboxLabelSpec = {
  /** One label per entry; `letterHeight` overrides the set's for a long name. */
  labels: { text: string; letterHeight?: number }[];
  allCaps: boolean;
  font: string;
  /** Lean of the letters, in degrees. */
  slant: number;
  /** Height of a capital letter, in mm. */
  letterHeight: number;
  /** Extra space between letters, in mm. */
  letterSpacing: number;
  /** How far the letters stand above the plate, in mm. */
  raise: number;
  /** A rounded rectangle, or an outline that follows the letters `padEnds` out. */
  plateShape: "rounded" | "follow";
  cornerRadius: number;
  /** Space left and right of the letters, in mm. */
  padSides: number;
  /** Space above and below the letters, in mm. */
  padEnds: number;
  thickness: number;
  sameHeight: boolean;
  sameWidth: boolean;
  /** Round on the plate's top edge, in mm. */
  edgeRound: number;
  /** Off makes a plain name plate with no pockets in the back. */
  magnets: boolean;
  magnetSize: ToolboxLabelMagnetSize;
  magnetDiameter: number;
  magnetDepth: number;
  /** Extra room around and under the magnet, in mm. */
  fitAcross: number;
  fitDeep: number;
  /** 0 = automatic. */
  magnetCount: number;
  pocket: "open" | "hidden";
  preset: "usGeneral" | "custom";
  plateColor: string;
  letterColor: string;
};

export type ShapeAsset = {
  id: string;
  name: string;
  src: string;
  kind: ShapeKind;
  color: string;
  hole?: boolean;
  /** A shape built from settings by lib/generatedShapes.ts. */
  generated?: GeneratedSpec;
  /** A set of magnetic toolbox labels, built by lib/toolboxLabel.ts. */
  toolboxLabel?: boolean;
  /** A keychain traced from a picture: dropping it opens Trace a drawing first. */
  pictureKeychain?: boolean;
};

/**
 * A keychain, plaque or plain drawing traced from a picture (lib/pictureKeychain.ts). The
 * drawing is kept, not the picture, so it can be resized and rebuilt.
 */
export type PictureKeychainSpec = {
  /**
   * The traced drawing in mm, y running down, at `drawingWidth` × `drawingHeight`. Pieces are
   * split by ";", a piece's outline and its holes by "|", points by " ", each "x,y".
   */
  drawing: string;
  drawingWidth: number;
  drawingHeight: number;
  /** How wide it comes out, in mm; the height follows. */
  width: number;
  /** A plate behind the drawing that follows its outline, or the drawing on its own. */
  backing: "follow" | "none";
  /** Lines standing up off the plate (a second colour), or cut into it (one colour). */
  lines: "raised" | "inset";
  /** Where the keyring hole goes, or none for a plaque or magnet. */
  hole: "top" | "left" | "right" | "none";
  holeDiameter: number;
  /** How far the plate reaches out from the drawing. */
  pad: number;
  thickness: number;
  /** How high raised lines stand, or how deep inset ones go. */
  raise: number;
  /** Extra width added to every line, so thin strokes print. */
  thicken: number;
  plateColor: string;
  lineColor: string;
};

/** The same sizes Threads offers, so a screw hole or nut pocket can match any thread. */
export const SCREW_SIZES = [
  "M1", "M1.2", "M1.6", "M2", "M2.5", "M3", "M4", "M5", "M6", "M8", "M10",
  "M12", "M14", "M16", "M18", "M20", "M24", "M30", "M36",
] as const;
export type ScrewSize = (typeof SCREW_SIZES)[number];
/**
 * Any size Threads offers: a metric size, a UNC, UNF or pipe thread id, or "Custom", whose
 * diameter (and pitch, for a tapped hole) the spec carries.
 */
export type ScrewThreadSize = ScrewSize | (string & {});
export type ScrewHead = "none" | "counterbore" | "countersink";

/** The end a Slope or Narrow runs toward: right and left along X, front (+Z) and back along Z. */
export type ShapeReshapeSide = "right" | "left" | "front" | "back";

/**
 * Reshape (lib/shapeReshape.ts). Left out, every value means "no change", and a part with no
 * reshape is built exactly as before. Sizes are percent of the part's Length and Width.
 */
export type ShapeReshape = {
  /** Size of the top, percent. */
  top?: number;
  /** Size of the bottom, percent. */
  bottom?: number;
  /** Turn of the top against the bottom, degrees. Positive turns counter-clockwise from above. */
  turn?: number;
  /** Lean toward +X (right), degrees from upright. */
  leanX?: number;
  /** Lean toward +Z (front), degrees from upright. */
  leanZ?: number;
  /** The top runs down toward one end. `end`: height left there, percent. */
  slope?: { side: ShapeReshapeSide; end: number; curve?: number };
  /** Seen from above, the part gets thinner toward one end. `end`: width left there, percent; `start`: where it begins, percent along. */
  narrow?: { side: ShapeReshapeSide; end: number; start?: number; curve?: number };
};

/** The settings a generated shape is rebuilt from when it changes. */
export type GeneratedSpec =
  | { form: "plate"; cornerRadius: number }
  | { form: "slot" }
  | { form: "star"; points: number; inner: number }
  | { form: "heart" }
  | { form: "paraboloid" }
  /** A die resting on a face: 4, 6, 8, 10, 12 or 20 sides (lib/diceShape.ts). */
  | { form: "dice"; sides: number }
  /** `threaded`: a tapped hole the screw bites into, as Threads makes. Otherwise it slides through. */
  | { form: "screwHole"; size: ScrewThreadSize; head: ScrewHead; threaded?: boolean; diameter?: number; pitch?: number }
  | { form: "nutPocket"; size: ScrewThreadSize; diameter?: number }
  | { form: "qr"; text: string };

export type GridSize = "Off" | "0.1 mm" | "0.25 mm" | "0.5 mm" | "1.0 mm" | "2.0 mm" | "5.0 mm";
export type MeasurementAccuracy = 1 | 2 | 3;
/** Viewport / CSG curve density. Smooth is the default for PeakCAD. */
export type DisplayQuality = "draft" | "standard" | "smooth";

export type WorkplaneWorkspaceSettings = {
  width: number;
  depth: number;
  sizePreset: string;
  gridBlockSize: number;
  gridBlockPreset: string;
  background: string;
  showShadows: boolean;
  showGrid: boolean;
  cruiseShapes: boolean;
  zoomSpeed: number;
  units: string;
  scale: string;
  accuracy: MeasurementAccuracy;
  displayQuality: DisplayQuality;
  /**
   * Advanced tools such as sketch constraints. The live value is this
   * computer's global choice; a project file does not turn it on or off.
   */
  peakcadPro: boolean;
  /** Printer preset id. "custom" keeps the three sizes below. */
  printerPreset: string;
  /** Filament or resin. Named presets set this; Custom keeps the last choice. */
  printerKind: "filament" | "resin";
  /** Build-plate width along X, in millimetres. */
  printerWidth: number;
  /** Build-plate depth along Z, in millimetres. */
  printerDepth: number;
  /** Usable height above the bed, in millimetres. */
  printerHeight: number;
  /** Overhang marks start past this many degrees from vertical. */
  overhangAngle: number;
  /** Draw the printer bed frame on the workplane. */
  showPrinterBed: boolean;
  /** Draw overhang marks on faces that lean out past the overhang angle. */
  showOverhangStripes: boolean;
  /** Nozzle diameter in millimetres. Walls thinner than this are marked. */
  nozzleMm: number;
  /** Draw marks on walls thinner than the nozzle. */
  showThinWalls: boolean;
  /** Draw marks on holes and slots narrower than the nozzle. */
  showSmallHoles: boolean;
  /** Draw marks on sealed cavities that cannot drain. */
  showTrappedResin: boolean;
  /** Hide coaching and refusal toasts. A command that fails still shows. */
  failureNoticesOnly: boolean;
  /** Made for a 3D printer, or flat parts cut on a laser. Older files are print designs. */
  designKind: "print" | "laser";
  /** Laser preset id. "custom" keeps the two sizes below. */
  laserPreset: string;
  laserType: "diode" | "co2" | "infrared" | "uv";
  /** Laser work area along X and Z, in millimetres. */
  laserWidth: number;
  laserDepth: number;
  /** Width the beam burns away, in millimetres. */
  kerfMm: number;
  /** Space Nest leaves between parts, in millimetres. */
  nestGapMm: number;
  /** Sheet material id. "custom" keeps the thickness below. */
  materialPreset: string;
  materialThickness: number;
  /** The software the cut files are made for. */
  cutFileStyle: "lightburn" | "xtool" | "glowforge";
  /** Draw the laser's work area on the workplane. */
  showLaserBed: boolean;
  /** The K9 crystal blank a crystal design is engraved inside. */
  crystal: {
    shape: "block" | "ball";
    width: number;
    depth: number;
    height: number;
    diameter: number;
    margin: number;
  };
};

export type AlignAxis = "x" | "y" | "z";
export type AlignTarget = "min" | "center" | "max";
export type AlignHandleStatus = {
  axis: AlignAxis;
  target: AlignTarget;
  disabled: boolean;
  aligned: boolean;
  title: string;
};

export type SketchPoint = {
  id: string;
  x: number;
  z: number;
  handleIn?: { x: number; z: number };
  handleOut?: { x: number; z: number };
  mode?: "corner" | "smooth" | "split";
};

export type SketchSegment = {
  id: string;
  startId: string;
  endId: string;
  kind?: "line" | "bezier" | "smooth";
  /** Dashed guide. It snaps, and it is left out of extrude and revolve. */
  construction?: boolean;
  /**
   * Closed loops nest into holes only within one region.
   * An offset copy gets its own region so it stays a separate shape.
   */
  regionId?: string;
  /** Drawn thickness in screen pixels. Absent is the standard line. The shape is unchanged. */
  weight?: number;
};

export type SketchImage = {
  id: string;
  name: string;
  dataUrl: string;
  mimeType: string;
  pixelWidth: number;
  pixelHeight: number;
  x: number;
  z: number;
  width: number;
  depth: number;
  opacity?: number;
  lockAspect?: boolean;
};

/**
 * Cylindrical host surface for barrel sketches.
 * UV: U = R·θ (mm arc length from `radial0`), V = height along `axisDir` from mid.
 */
export type SketchCylinderSurface = {
  kind: "cylinder";
  axisOrigin: { x: number; y: number; z: number };
  axisDir: { x: number; y: number; z: number };
  /** World direction of U = 0 (unit, ⊥ axis). */
  radial0: { x: number; y: number; z: number };
  radius: number;
  height: number;
  /** Extra seam offset in radians (usually 0; baked into radial0 on pick). */
  theta0: number;
};

/** World-space frame for a sketch. Profile `x`/`z` are plane-local U/V. */
export type SketchPlane = {
  origin: { x: number; y: number; z: number };
  normal: { x: number; y: number; z: number };
  /** In-plane X (U). V = normal × uAxis. */
  uAxis: { x: number; y: number; z: number };
  /** When set, the plane was picked from this shape’s face. */
  hostShapeId?: string;
  /** Present when the sketch is unwrapped onto a cylinder barrel. */
  surface?: SketchCylinderSurface;
};

export type SketchProfile = {
  points: SketchPoint[];
  segments: SketchSegment[];
  images?: SketchImage[];
  sketchPlane?: SketchPlane;
  /** UV outline of the host face being sketched on (plane-local x/z). */
  faceReferenceLoops?: Array<Array<{ x: number; z: number }>>;
};

/** Where an edge is, by geometry, so it can be found again after the part changes. */
export type EdgeQuery = {
  rule: "outsideVertical" | "top" | "bottom" | "topBore" | "bottomBore" | "parallelX" | "parallelY" | "parallelZ" | "length" | "largestUp";
  count: number;
  near?: [number,number];
  lengthMm?: number;
};

export type EdgeFingerprint = {
  mid: [number, number, number];
  length: number;
  angle: number;
  /**
   * Arc-length weighted centroid. `mid` is only the chord midpoint of the polyline's
   * endpoints, which collapses to an arbitrary point on the curve for a closed edge:
   * a cylinder rim fingerprints to wherever the tessellation seam happens to fall. The
   * centroid is independent of both the seam and the tessellation density.
   * Optional: recipes saved before this field existed carry `mid` only.
   */
  centroid?: [number, number, number];
  /** Unit chord direction, sign-canonicalized so vertex order cannot flip it. */
  direction?: [number, number, number];
};

/**
 * Where the solid a step was applied to sat: the bottom centre of its bounding box and its
 * size, in millimetres. A step's edges and faces are measured from `origin`, so they can be
 * found again after the part moves, and scaled by `size` after it is resized.
 */
/** How a Split piece was cut (`WorkplaneShape.splitFrom`). */
export type SplitRecord = {
  /** Shared by every piece of the same cut. */
  id: string;
  axis: "x" | "y" | "z";
  offset: number;
  joint: "none" | "dovetail" | "plug" | "snap" | "thread";
  clearance: number;
  /** The part before the cut, kept on the first piece only. */
  source?: WorkplaneShape;
};

export type PartFeatureFrame = {
  origin: [number, number, number];
  size: [number, number, number];
};

/**
 * One step applied to a part, in the order it was applied. See docs/FEATURE-HISTORY.md.
 * `suppressed` steps are skipped when the part is rebuilt; `failed` holds why a step no
 * longer fits the part.
 */
export type PartFeature =
  | {
      id: string;
      kind: "fillet" | "chamfer";
      amount: number;
      chamferAngle?: number;
      filletProfile?: "round" | "cove";
      edges:
        | { rule: "allSharp"; sharpAngle: number }
        | { rule: "picked"; sharpAngle: number; fingerprints: EdgeFingerprint[]; query?: EdgeQuery };
      frame?: PartFeatureFrame;
      quality?: "draft" | "standard" | "fine" | "ultra";
      suppressed?: boolean;
      failed?: string;
      /** Where the part's bounding box bottom centre was right after the step, in world space. */
      appliedAt?: [number, number, number];
      /** Mintr Pro: the sum this step's size follows (`wall / 2`), worked out from the part's values. */
      sizeFollows?: string;
    }
  | {
      id: string;
      kind: "hollow";
      thickness: number;
      openings: Array<"top" | "bottom" | "front" | "back" | "left" | "right">;
      corners: "sharp" | "round";
      cornerRadius: number;
      frame?: PartFeatureFrame;
      suppressed?: boolean;
      failed?: string;
      /** Where the part's bounding box bottom centre was right after the step, in world space. */
      appliedAt?: [number, number, number];
      /** Mintr Pro: the sum this step's size follows (`wall / 2`), worked out from the part's values. */
      sizeFollows?: string;
    }
  | {
      id: string;
      kind: "pushPull";
      face: { origin: [number, number, number]; normal: [number, number, number]; area: number };
      distance: number;
      frame?: PartFeatureFrame;
      suppressed?: boolean;
      failed?: string;
      /** Where the part's bounding box bottom centre was right after the step, in world space. */
      appliedAt?: [number, number, number];
      /** Mintr Pro: the sum this step's size follows (`wall / 2`), worked out from the part's values. */
      sizeFollows?: string;
    };

export type EdgeTreatmentFeature = {
  query?: EdgeQuery;
  kind: "fillet" | "chamfer";
  amount: number;
  edgeCount: number;
  chamferAngle?: number;
  /** Fillet only. `cove` is a concave groove cut into the edge; absent means the convex round. */
  filletProfile?: "round" | "cove";
  /** Durable recipe so remesh can re-apply after edge IDs change. */
  edgeIds?: number[];
  /** Geometric fingerprints for rematch after remesh, in world space at the time of the fillet. */
  edgeFingerprints?: EdgeFingerprint[];
  allEdges?: boolean;
  sharpAngle?: number;
  quality?: "draft" | "standard" | "fine" | "ultra";
};

export type EdgeTreatmentHistoryEntry = {
  id: string;
  createdAt: number;
  feature: EdgeTreatmentFeature;
  before: WorkplaneShape;
  appliedFrame?: {
    x: number;
    z: number;
    elevation: number;
    width: number;
    depth: number;
    height: number;
    rotation: number;
    rotationX: number;
    rotationZ: number;
    mirrorX: boolean;
    mirrorY: boolean;
    mirrorZ: boolean;
  };
};

export type ThreadFeature = {
  side: "external" | "internal";
  /** ISO metric designation when applied from a preset (e.g. "M3"). */
  designation?: string;
  majorDiameter: number;
  pitch: number;
  length: number;
  depth: number;
  handedness: "right" | "left";
  faceId: number;
};

export type ThreadHistoryEntry = {
  id: string;
  createdAt: number;
  feature: ThreadFeature;
  before: WorkplaneShape;
  appliedFrame?: EdgeTreatmentHistoryEntry["appliedFrame"];
};

export type CadDisplayEdge = {
  points: number[];
};

export type CadBrepFrame = {
  x: number;
  z: number;
  elevation: number;
  width: number;
  depth: number;
  height: number;
  sourceTransform?: number[];
};

/**
 * Analytic primitive identity carried through a bake so the body can still export as an exact
 * solid. Cylinders record their diameter in `width`/`depth`; a bake that leaves the two unequal is
 * an elliptic cylinder and no longer qualifies.
 */
export type CadPrimitiveFrame = {
  kind: "box" | "cylinder";
  width: number;
  depth: number;
  height: number;
  frame: CadBrepFrame;
};

/** Live CSG / feature-tree op on a body. Mesh cache is derived; children are truth. */
/** `hull` is Shrink Wrap: one convex skin around the solids, holes cut after. */
/** `smooth` is Smooth: the solids joined and rounded off (Catmull-Clark), holes cut after. */
export type CsgOp = "union" | "subtract" | "intersect" | "assemble" | "hull" | "smooth";

/** A pulled point on a Smooth body. Group frame, like the children: x and z from the centre, y up from the bottom. */
export type SmoothTug = {
  /** Which detail level the point belongs to. */
  detail: number;
  /** The point's place in the net before it was pulled: how it is found again after a rebuild. */
  at: [number, number, number];
  /** Where the smooth surface now passes. */
  to: [number, number, number];
  /**
   * Where the surface was before this pull, for pulls at a finer detail. The pull is then
   * kept as the step from here to `to`, so it rides along when the rough shape changes.
   */
  from?: [number, number, number];
};

/** A sharp edge on a Smooth body: the net edge between two points at one detail level, found by their unpulled places. */
export type SmoothCrease = {
  detail: number;
  a: [number, number, number];
  b: [number, number, number];
  /** Set: the edge is made smooth instead, for an edge the shape started out sharp. */
  smooth?: boolean;
};

export type SmoothSpec = {
  /** How many times the surface is subdivided after the net: 1 to 3. */
  level: number;
  /** Extra subdivisions of the net before pulling: more points to grab, less shrink. 0 to 2. */
  detail?: number;
  /** The part's own edges start sharp, so the shape stays as it was until it is pulled. */
  keepEdges?: boolean;
  /** Faces on the bed stay flat (their rim is a crease). On unless turned off. */
  keepBottomFlat?: boolean;
  /** Pulling a point also pulls the points this close to it, fading out. Millimetres; 0 is off. */
  softRadius?: number;
  /** Pulls are copied across the body's middle, left to right (x) or front to back (z). */
  mirror?: "x" | "z";
  tugs?: SmoothTug[];
  creases?: SmoothCrease[];
  /** Flat faces of the parts that stay exactly as they are, each found by a spot on it. */
  keepFaces?: [number, number, number][];
  /** Pulls and sharp edges made on the other "Start from" shape, kept for switching back. */
  parked?: { keepEdges: boolean; tugs: SmoothTug[]; creases: SmoothCrease[] };
};

export type CsgBodyMeta = {
  op: CsgOp;
  /** Bumps when operands change so caches can be invalidated. */
  version: number;
  /** True when importedMesh may not match groupedShapes. */
  dirty?: boolean;
  /** When true, this body/feature is skipped during evaluate and export. */
  suppressed?: boolean;
};

/** A named value on a part. `expression` may use other values: `wall * 2`. */
export type ShapeValue = {
  /** Link this top-level input to other opted-in inputs of the same name. */
  shared?: boolean;
  name: string;
  expression: string;
  /** Optional range and note, so a shared design can be changed with sliders. */
  min?: number;
  max?: number;
  note?: string;
};

/** How a 3D part becomes laser parts: its outline from above, flat parts to glue or slot together, or unchanged. */
export type LaserSendMode = "outline" | "stack" | "interlock" | "asis";

/** Where a laser part came from, so Update from model can make it again from the edited 3D design. */
export type LaserLink = {
  designId: string;
  designName: string;
  /** The top-level parts in the 3D design that were sent. */
  sourceIds: string[];
  mode: LaserSendMode;
  /** Interlocking slices across and along, when chosen. */
  across?: number;
  along?: number;
  /** Every laser part made in one send shares this, so an update replaces them together. */
  batch: string;
  /** The 3D design's revision when the parts were made. */
  revision: number;
  /** Still the 3D part as sent; the laser design turns it into sheet parts when it opens. */
  pending?: boolean;
  /** The 3D part this laser part was made from. Older designs lack it. */
  sourceId?: string;
  /** Which of that 3D part's pieces this is, such as its layer; 0 for Outline and As it is. */
  piece?: number;
};

export type WorkplaneShape = {
  id: string;
  name: string;
  kind: ShapeKind;
  color: string;
  hole?: boolean;
  /** Color to restore when a hole is toggled back to a solid. */
  solidColor?: string;
  x: number;
  z: number;
  elevation?: number;
  size: number;
  width: number;
  depth: number;
  height: number;
  rotation: number;
  rotationX?: number;
  rotationZ?: number;
  mirrorX?: boolean;
  mirrorY?: boolean;
  mirrorZ?: boolean;
  radius?: number;
  steps?: number;
  sides?: number;
  bevel?: number;
  segments?: number;
  topRadius?: number;
  baseRadius?: number;
  /** When set, a cone keeps Length and Width as well as the two radii. */
  coneFreeRange?: boolean;
  /** Triangle/roof left slope angle in degrees from horizontal. */
  leftAngle?: number;
  /** Triangle/roof right slope angle in degrees from horizontal. */
  rightAngle?: number;
  text?: string;
  font?: string;
  /** Face-up bow across the page. 0 is flat, ±100 is a full circle. Negative bows outward, positive bows inward. */
  textCircumference?: number;
  /** Rod bent through the letters. 0 is flat, ±100 is a full circle. Letters turn with the rod. Negative bows outward, positive bows inward. */
  textWrap?: number;
  /** Lean of the letters, in degrees (0 upright, up to 20). */
  textSlant?: number;
  /** Top and bottom size, turn, lean, slope and narrow (lib/shapeReshape.ts). */
  reshape?: ShapeReshape;
  /** The reshaped part's exact body (OCCT BREP text), centred on its base, from the engine. */
  reshapeBrep?: string;
  /** Key of the reshape `reshapeBrep` was built from (lib/reshapeSolid.ts). */
  reshapeBuilt?: string;
  importedMesh?: {
    positions: number[];
    /** Optional indexed triangles into `positions` (shared verts). Prefer when present. */
    indices?: number[];
    normals?: number[];
    baseWidth: number;
    baseDepth: number;
    baseHeight: number;
    triangleCount: number;
    sourceFormat: "stl" | "obj" | "svg" | "json" | "step" | "3mf";
    // Exact OpenCascade B-Rep of the body (single-shape STEP text) in the same
    // local frame as `positions`. Set for STEP imports, sketch OCCT bakes, and
    // CSG boolean bakes so the exporter can re-emit analytic geometry.
    brepStep?: string;
    /** Set when the stored corners ("mesh") or exact body ("exact") could not be found on opening. */
    lost?: "mesh" | "exact";
  };
  imagePlate?: {
    dataUrl: string;
    mimeType: string;
    pixelWidth: number;
    pixelHeight: number;
  };
  sketchProfile?: SketchProfile;
  /**
   * Parametric sketch document (Fusion-like). When present, preferred over
   * reconstructing from `sketchProfile` alone. Kept in sync on finish/edit.
   */
  sketchDoc?: SketchDoc;
  /** Stable id linking Extrude/Revolve features back to a sketch document. */
  sketchId?: string;
  /** Closed profile ids from the sketch that were used for this feature. */
  sketchProfileIds?: string[];
  /** Plane the sketch was drawn on (defaults to workplane when missing). */
  sketchPlane?: SketchPlane;
  /** How the stored sketch profile was turned into this solid. */
  sketchFinish?: "extrude" | "revolve" | "sweep";
  /** Axis used for `sketchFinish: "revolve"` (sketch-plane XZ coordinates). */
  sketchRevolveAxis?: { x1: number; z1: number; x2: number; z2: number };
  /**
   * Outline and path chosen for `sketchFinish: "sweep"`.
   * Stored so a later edit cannot silently switch to a different chain.
   */
  sketchSweep?: {
    outlineSegmentIds: string[];
    holeSegmentIds: string[];
    pathSegmentIds: string[];
    outlineCurveId?: string;
    holeCurveId?: string;
    pathCurveId?: string;
    pathClosed: boolean;
    /**
     * Profile drawn on a sheet of its own. When set, the outline ids above point into this sketch,
     * not the path sheet. A flat profile (the Sweep steps) is stood up on the path start, centred
     * on it and resting on the sheet. `standing` means it was drawn on the sheet standing across
     * the path start (see sweepSectionPlane) and is used exactly where it was drawn.
     * Absent: the older one-sheet sweep.
     */
    section?: { profile: SketchProfile; doc?: SketchDoc; standing?: boolean };
  };
  edgeTreatments?: EdgeTreatmentFeature[];
  /** The steps applied to this part, oldest first, written alongside `edgeTreatments`. */
  features?: PartFeature[];
  /**
   * The part as it was before its first step, so the steps can be replayed on it. A group
   * rebuilds this from its pieces instead, so a group never stores one.
   */
  featureBase?: WorkplaneShape;
  /**
   * On a piece made by Split: how it was cut. The first piece also keeps the part as it was
   * before the cut, so the pieces can be joined back or cut again somewhere else.
   */
  splitFrom?: SplitRecord;
  /** Built from settings: changing them, or the part's size, rebuilds it instead of stretching it. */
  generated?: GeneratedSpec;
  /**
   * Mintr Pro: named values for this part (`wall = 2`). Sizes on the part, and on the parts
   * grouped inside it, can be written in terms of them.
   */
  values?: ShapeValue[];
  /** Mintr Pro: settings worked out from values, by inspector label (`{ Width: "length / 2" }`). */
  drivenBy?: Record<string, string>;
  /** A finish on the part: the body stays exact, and the textured triangles are rebuilt from it. */
  surfaceTexture?: SurfaceTexture;
  /** A texture turned off in the Parts tree: kept, but not applied, until it is turned back on. */
  surfaceTextureOff?: SurfaceTexture;
  /** In a laser design, what the laser does along this part: cut through (the default), score a line, or engrave its area. */
  laserJob?: "cut" | "score" | "engrave";
  /** In a laser design, the 3D design this part was brought over from, so it can be updated after the model changes. */
  laserLink?: LaserLink;
  edgeTreatmentHistory?: EdgeTreatmentHistoryEntry[];
  /**
   * Involute gear. Size follows the module and tooth count.
   * Spur and ring are exact solids. Helical, herringbone, and rack use the same tooth.
   */
  gearSpec?: {
    form?: "spur" | "helical" | "herringbone" | "ring" | "rack";
    teeth?: number;
    module?: number;
    pressureAngle?: number;
    backlash?: number;
    bore?: number;
    helixAngle?: number;
    rim?: number;
  };
  /** Metric coarse size / style for `kind: "thread"` solids. */
  threadSpec?: {
    designation: string;
    majorDiameter: number;
    pitch: number;
    /** screw = fastener; hole = clearance cutter for a receiving hole. */
    style?: "screw" | "hole";
    /** Radial clearance in mm for nuts and tapped holes. */
    clearance?: number;
    /** screw | shaft | threads after Separate. */
    part?: "screw" | "shaft" | "threads";
    /** rod, headed screw, nut, or tapped hole. */
    role?: "rod" | "screw" | "nut" | "bore";
    head?: "cylinder" | "countersunk" | "hex";
    hand?: "right" | "left";
    series?: "metric" | "unc" | "unf" | "g" | "custom";
    profile?: "v" | "whitworth" | "trapezoid" | "round";
    /** 45° chamfer at the thread ends, in mm. */
    chamfer?: number;
    /** Threaded length, or nut thickness. The shape height includes a screw head. */
    length?: number;
    /**
     * Exact: Group, cuts and STEP files use a true helical solid. Otherwise (Print-ready) they use
     * the print mesh, which is quicker and prints the same.
     */
    exact?: boolean;
  };
  threadFeatures?: ThreadFeature[];
  threadHistory?: ThreadHistoryEntry[];
  /** `kind: "gridfinityBin"` parameters. */
  gridfinityBin?: GridfinityBinSpec;
  /** `kind: "gridfinityBaseplate"` parameters. */
  gridfinityBaseplate?: GridfinityBaseplateSpec;
  /**
   * Spec key the stored Gridfinity mesh / B-Rep was built from. A mismatch with
   * the current spec means the kernel build is still pending.
   */
  gridfinityBuilt?: string;
  /** On the Tie holding a set of toolbox labels: the settings it is rebuilt from. */
  toolboxLabel?: ToolboxLabelSpec;
  /** On a keychain, plaque or drawing traced from a picture: the drawing and settings it is rebuilt from. */
  pictureKeychain?: PictureKeychainSpec;
  /** `kind: "loft"` outlines and settings. */
  loftSpec?: LoftSpec;
  /** Key of the loft the stored exact body was built from. A mismatch means a build is pending. */
  loftBuilt?: string;
  cadDisplayEdges?: CadDisplayEdge[];
  cadDisplayEdgesVersion?: 2;
  edgeResizeMode?: "scale" | "preserve";
  cadBrep?: string;
  cadBrepFrame?: CadBrepFrame;
  cadPrimitiveFrame?: CadPrimitiveFrame;
  /**
   * Live CSG body metadata. When present with `groupedShapes`, children are the
   * source of truth and `importedMesh` is an evaluation cache.
   */
  csg?: CsgBodyMeta;
  /** Smooth settings and pulled points; only on a `smooth` body. */
  smooth?: SmoothSpec;
  groupedShapes?: WorkplaneShape[];
  groupedBaseWidth?: number;
  groupedBaseDepth?: number;
  groupedBaseHeight?: number;
  locked?: boolean;
  hidden?: boolean;
  /** When true, skipped during CSG evaluate / STEP (feature suppress). */
  suppressed?: boolean;
  /**
   * Linked linear/circular pattern. The source keeps this feature; copies are
   * regenerated when count/spacing (or the source) changes.
   */
  patternFeature?: PatternFeature;
  /** Thin reference plane — sketched on, skipped in export/Group. */
  construction?: boolean;
  /** Parametric hole cutter (diameter / through / counterbore). */
  holeSpec?: HoleSpec;
  /**
   * Original 3MF package, minus the triangle mesh. Export writes the edited
   * model back into this package and leaves the other files alone.
   */
  source3mf?: ThreeMfSourcePackage;
  /** Short id used to reattach `source3mf` after undo, without copying the package into every history step. */
  source3mfKey?: string;
};

export type LinearPatternFeatureParams = {
  countX: number;
  countZ: number;
  countY?: number;
  spacingX: number;
  spacingZ: number;
  spacingY?: number;
  /** Degrees the rows and columns turn around the original. */
  turn?: number;
};

export type CircularPatternFeatureParams = {
  count: number;
  center: { x: number; z: number };
  radius: number;
  rotationOffset: number;
  seatElevation?: number;
};

export type PatternFeature = {
  id: string;
  kind: "linear" | "circular";
  role: "source" | "instance";
  sourceId: string;
  instanceIndex?: number;
  linear?: LinearPatternFeatureParams;
  circular?: CircularPatternFeatureParams;
};

export type HoleStyle = "simple" | "counterbore" | "countersink";
export type HoleDepthMode = "through" | "blind";

export type HoleSpec = {
  diameter: number;
  depth: number;
  depthMode: HoleDepthMode;
  style: HoleStyle;
  counterboreDiameter?: number;
  counterboreDepth?: number;
  countersinkDiameter?: number;
  countersinkAngle?: number;
};
