#include "sketch.hpp"
#include "occtio.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepBuilderAPI_TransitionMode.hxx>
#include <BRepCheck_Analyzer.hxx>
#include <BRepGProp.hxx>
#include <BRepOffsetAPI_MakeOffset.hxx>
#include <BRepOffsetAPI_MakePipeShell.hxx>
#include <BRepOffsetAPI_ThruSections.hxx>
#include <Standard_Failure.hxx>
#include <GProp_GProps.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepPrimAPI_MakeRevol.hxx>
#include <GC_MakeArcOfCircle.hxx>
#include <Geom_BezierCurve.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <TColgp_HArray1OfPnt.hxx>
#include <gp_Trsf.hxx>
#include <TColgp_Array1OfPnt.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Wire.hxx>
#include <GeomAbs_JoinType.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Circ.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <string>
#include <vector>

namespace {

gp_Pnt jsonPnt(const nlohmann::json& value) {
  if (value.is_array() && value.size() >= 3) {
    return gp_Pnt(value[0].get<double>(), value[1].get<double>(), value[2].get<double>());
  }
  return gp_Pnt(value.value("x", 0.0), value.value("y", 0.0), value.value("z", 0.0));
}

gp_Dir jsonDir(const nlohmann::json& value) {
  gp_Vec vec(jsonPnt(value).XYZ());
  if (vec.Magnitude() < 1e-12) return gp_Dir(0, 1, 0);
  return gp_Dir(vec);
}

gp_Pnt planeAt(const nlohmann::json& plane, double u, double v) {
  const gp_Pnt origin = jsonPnt(plane["origin"]);
  const gp_Vec uu(jsonDir(plane["uAxis"]));
  const gp_Vec vv(jsonDir(plane["vAxis"]));
  return origin.Translated(uu * u + vv * v);
}

bool wireFromLoop(const nlohmann::json& loop, const nlohmann::json& plane, TopoDS_Wire& wire) {
  const std::string kind = loop.value("kind", "wire");
  if (kind == "circle") {
    const gp_Pnt center = planeAt(plane, loop.value("cx", 0.0), loop.value("cz", 0.0));
    const gp_Circ circ(gp_Ax2(center, jsonDir(plane["normal"])), std::max(0.05, loop.value("radius", 1.0)));
    const TopoDS_Edge edge = BRepBuilderAPI_MakeEdge(circ).Edge();
    wire = BRepBuilderAPI_MakeWire(edge).Wire();
    return true;
  }
  BRepBuilderAPI_MakeWire maker;
  gp_Pnt start;
  if (loop.contains("start") && loop["start"].is_array() && loop["start"].size() >= 2) {
    start = planeAt(plane, loop["start"][0].get<double>(), loop["start"][1].get<double>());
  } else {
    return false;
  }
  gp_Pnt current = start;
  if (!loop.contains("steps") || !loop["steps"].is_array()) return false;
  for (const auto& step : loop["steps"]) {
    const std::string stepKind = step.value("kind", "line");
    const auto& toUv = step["to"];
    const gp_Pnt to = planeAt(plane, toUv[0].get<double>(), toUv[1].get<double>());
    if (current.Distance(to) < 1e-8) continue;
    if (stepKind == "arc" && step.contains("mid")) {
      const gp_Pnt mid = planeAt(plane, step["mid"][0].get<double>(), step["mid"][1].get<double>());
      GC_MakeArcOfCircle arc(current, mid, to);
      if (!arc.IsDone()) return false;
      maker.Add(BRepBuilderAPI_MakeEdge(arc.Value()).Edge());
    } else if (stepKind == "bezier" && step.contains("c1") && step.contains("c2")) {
      const gp_Pnt c1 = planeAt(plane, step["c1"][0].get<double>(), step["c1"][1].get<double>());
      const gp_Pnt c2 = planeAt(plane, step["c2"][0].get<double>(), step["c2"][1].get<double>());
      TColgp_Array1OfPnt poles(1, 4);
      poles.SetValue(1, current);
      poles.SetValue(2, c1);
      poles.SetValue(3, c2);
      poles.SetValue(4, to);
      Handle(Geom_BezierCurve) curve = new Geom_BezierCurve(poles);
      maker.Add(BRepBuilderAPI_MakeEdge(curve).Edge());
    } else {
      maker.Add(BRepBuilderAPI_MakeEdge(current, to).Edge());
    }
    current = to;
  }
  if (current.Distance(start) > 1e-6) maker.Add(BRepBuilderAPI_MakeEdge(current, start).Edge());
  if (!maker.IsDone()) return false;
  wire = maker.Wire();
  return true;
}

bool prismFromWire(const TopoDS_Wire& wire, const gp_Vec& dir, TopoDS_Shape& out) {
  const TopoDS_Face face = BRepBuilderAPI_MakeFace(wire, true).Face();
  if (face.IsNull()) return false;
  out = BRepPrimAPI_MakePrism(face, dir).Shape();
  return !out.IsNull();
}

bool pointInXzLoop(const nlohmann::json& loop, double x, double z) {
  std::vector<std::pair<double, double>> pts;
  if (loop.value("kind", "") == "circle") {
    const double cx = loop.value("cx", 0.0);
    const double cz = loop.value("cz", 0.0);
    const double r = loop.value("radius", 0.0);
    return (x - cx) * (x - cx) + (z - cz) * (z - cz) <= r * r;
  }
  if (loop.contains("start") && loop["start"].is_array()) {
    pts.emplace_back(loop["start"][0].get<double>(), loop["start"][1].get<double>());
  }
  if (loop.contains("steps")) {
    for (const auto& step : loop["steps"]) {
      if (step.contains("to") && step["to"].is_array()) {
        pts.emplace_back(step["to"][0].get<double>(), step["to"][1].get<double>());
      }
    }
  }
  bool inside = false;
  // Even-odd ray cast over consecutive edges (i, j = i-1). The previous loop
  // paired vertex i with vertex n-1-i — chords, not edges — so every chord was
  // visited twice, parity cancelled, and wire loops never counted as "inside".
  const size_t count = pts.size();
  if (count < 3) return false;
  for (size_t i = 0, j = count - 1; i < count; j = i++) {
    const double xi = pts[i].first;
    const double zi = pts[i].second;
    const double xj = pts[j].first;
    const double zj = pts[j].second;
    const bool hit = ((zi > z) != (zj > z)) && (x < (xj - xi) * (z - zi) / ((zj - zi) + 1e-18) + xi);
    if (hit) inside = !inside;
  }
  return inside;
}

// Mesh settings are the browser kernel's for the same job: an extrude meshes at
// 0.12 / 0.28 (sketchExtrusionSolid), a sweep at brepjs's 0.01 chord (sketchSweep).
nlohmann::json okShape(const TopoDS_Shape& shape, double linear, double angular) {
  if (!kernelShapeIsValid(shape)) {
    return kernelFail("native sketch solid failed validation", true);
  }
  nlohmann::json positions, normals, indices;
  if (!kernelTessellateIndexed(shape, positions, normals, indices, linear, angular, sharedCorners())) {
    return kernelFail("native tessellation failed", true);
  }
  return {
    { "ok", true },
    { "positions", positions },
    { "normals", normals },
    { "indices", indices },
    { "cadBrep", kernelExportBrep(shape) },
    { "brepStep", kernelExportStep(shape, false) },
    { "quality", "exact" },
  };
}

gp_Pnt jsonPlaced(const nlohmann::json& value) {
  return jsonPnt(value);
}

bool edgeFromPlaced(const nlohmann::json& edge, TopoDS_Edge& out) {
  const std::string kind = edge.value("kind", "line");
  const gp_Pnt from = jsonPlaced(edge["from"]);
  const gp_Pnt to = jsonPlaced(edge["to"]);
  if (kind == "arc" && edge.contains("mid")) {
    GC_MakeArcOfCircle arc(from, jsonPlaced(edge["mid"]), to);
    if (!arc.IsDone()) return false;
    out = BRepBuilderAPI_MakeEdge(arc.Value()).Edge();
    return true;
  }
  if (kind == "bezier" && edge.contains("c1") && edge.contains("c2")) {
    TColgp_Array1OfPnt poles(1, 4);
    poles.SetValue(1, from);
    poles.SetValue(2, jsonPlaced(edge["c1"]));
    poles.SetValue(3, jsonPlaced(edge["c2"]));
    poles.SetValue(4, to);
    Handle(Geom_BezierCurve) curve = new Geom_BezierCurve(poles);
    out = BRepBuilderAPI_MakeEdge(curve).Edge();
    return true;
  }
  if (from.Distance(to) < 1e-8) return false;
  out = BRepBuilderAPI_MakeEdge(from, to).Edge();
  return true;
}

bool wireFromPlaced(const nlohmann::json& loop, bool closed, TopoDS_Wire& wire) {
  if (loop.contains("circle") && loop["circle"].is_object()) {
    const auto& circle = loop["circle"];
    const gp_Pnt center = jsonPlaced(circle["center"]);
    gp_Dir axis = jsonDir(circle.contains("axis") ? circle["axis"] : nlohmann::json::array({ 0, 1, 0 }));
    const gp_Circ circ(gp_Ax2(center, axis), std::max(0.05, circle.value("radius", 1.0)));
    wire = BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(circ).Edge()).Wire();
    return true;
  }
  if (!loop.contains("edges") || !loop["edges"].is_array() || loop["edges"].empty()) return false;
  BRepBuilderAPI_MakeWire maker;
  for (const auto& edge : loop["edges"]) {
    TopoDS_Edge built;
    if (!edgeFromPlaced(edge, built)) return false;
    maker.Add(built);
  }
  if (!maker.IsDone()) return false;
  wire = maker.Wire();
  (void)closed;
  return true;
}

// A capped solid. The plain pipe (BRepOffsetAPI_MakePipe) builds only the walls, so the part was an
// open skin. Sharp bends become a rounded joint: the mitred and "transformed" joints build an invalid
// corner or silently drop the leg after it. Matches sweepWires in apps/web/src/lib/sketchSweep.ts.
bool pipeSolid(const TopoDS_Wire& profile, const TopoDS_Wire& path, TopoDS_Shape& out) {
  BRepOffsetAPI_MakePipeShell pipe(path);
  pipe.SetTransitionMode(BRepBuilderAPI_RoundCorner);
  pipe.Add(profile, false, true);
  pipe.Build();
  if (!pipe.IsDone() || !pipe.MakeSolid()) return false;
  out = pipe.Shape();
  if (out.IsNull() || !BRepCheck_Analyzer(out).IsValid()) return false;
  GProp_GProps props;
  BRepGProp::VolumeProperties(out, props);
  return std::abs(props.Mass()) > 1e-6;
}


// A flat outline moved inward by distance, or false once it would vanish.
bool shrinkWire(const TopoDS_Wire& wire, double distance, TopoDS_Wire& out) {
  const TopoDS_Face face = BRepBuilderAPI_MakeFace(wire, true).Face();
  if (face.IsNull()) return false;
  GProp_GProps whole;
  BRepGProp::SurfaceProperties(face, whole);
  const double area = std::abs(whole.Mass());
  for (double sign : { -1.0, 1.0 }) {
    try {
      BRepOffsetAPI_MakeOffset offset(face, GeomAbs_Arc);
      offset.Perform(sign * distance);
      if (!offset.IsDone()) continue;
      TopExp_Explorer explore(offset.Shape(), TopAbs_WIRE);
      if (!explore.More()) continue;
      const TopoDS_Wire candidate = TopoDS::Wire(explore.Current());
      explore.Next();
      if (explore.More()) continue;
      const TopoDS_Face shrunk = BRepBuilderAPI_MakeFace(candidate, true).Face();
      if (shrunk.IsNull()) continue;
      GProp_GProps props;
      BRepGProp::SurfaceProperties(shrunk, props);
      const double inner = std::abs(props.Mass());
      if (inner > 1e-6 && inner < area * (1 - 1e-6)) {
        out = candidate;
        return true;
      }
    } catch (const Standard_Failure&) {
      // Tries the other side.
    }
  }
  return false;
}

} // namespace

// A loft skins two or more outlines stacked up the part's Y axis. Each section is
// {y, loop} in the part's own millimetres, y from the floor up; the loop is a sketch
// loop (circle, or a wire of line / arc / bezier steps) in the X / Z plane. Straight
// lofts run flat faces between sections; smooth ones bend through them. A wall over
// zero hollows it, open at both ends.
bool buildLoftLocal(const nlohmann::json& loft, TopoDS_Shape& out, std::string& error) {
  if (!loft.contains("sections") || !loft["sections"].is_array() || loft["sections"].size() < 2) {
    error = "A loft needs two or more outlines";
    return false;
  }
  const bool smooth = loft.value("smooth", false);
  const double wall = loft.value("wall", 0.0);
  BRepOffsetAPI_ThruSections maker(true, !smooth, 1e-6);
  maker.CheckCompatibility(true);
  maker.SetSmoothing(false);
  std::vector<TopoDS_Wire> wires;
  for (const auto& section : loft["sections"]) {
    if (!section.contains("loop")) {
      error = "A loft outline is missing";
      return false;
    }
    const double y = section.value("y", 0.0);
    const nlohmann::json plane = {
      { "origin", { 0.0, y, 0.0 } },
      { "uAxis", { 1.0, 0.0, 0.0 } },
      { "vAxis", { 0.0, 0.0, 1.0 } },
      { "normal", { 0.0, 1.0, 0.0 } },
    };
    TopoDS_Wire wire;
    if (!wireFromLoop(section["loop"], plane, wire)) {
      error = "A loft outline could not be traced";
      return false;
    }
    maker.AddWire(wire);
    wires.push_back(wire);
  }
  try {
    maker.Build();
  } catch (const Standard_Failure&) {
    error = "The loft could not join these outlines";
    return false;
  }
  if (!maker.IsDone() || maker.Shape().IsNull()) {
    error = "The loft could not join these outlines";
    return false;
  }
  out = maker.Shape();
  if (wall <= 1e-6) return true;
  // The wall is measured across each outline, as the preview draws it: every outline
  // is shrunk by the wall, those are lofted the same way, and that core is cut out.
  BRepOffsetAPI_ThruSections core(true, !smooth, 1e-6);
  core.CheckCompatibility(true);
  core.SetSmoothing(false);
  for (const auto& wire : wires) {
    TopoDS_Wire inner;
    if (!shrinkWire(wire, wall, inner)) {
      error = "This wall is too thick for the loft";
      return false;
    }
    core.AddWire(inner);
  }
  try {
    core.Build();
  } catch (const Standard_Failure&) {
    error = "This wall is too thick for the loft";
    return false;
  }
  TopoDS_Shape hollowed;
  if (!core.IsDone() || !kernelBoolean(KernelBooleanOp::Cut, out, core.Shape(), hollowed) || !kernelShapeIsValid(hollowed, 20000)) {
    error = "This wall is too thick for the loft";
    return false;
  }
  out = hollowed;
  return true;
}

namespace {

// Outlines up a reshaped part joined into a solid. Each section is {y, loop} or {y, point}
// for an end sized down to nothing; y is in the part's frame (base at -height/2).
bool reshapeThruSections(const nlohmann::json& sections, bool smooth, TopoDS_Shape& out) {
  if (!sections.is_array() || sections.size() < 2) return false;
  BRepOffsetAPI_ThruSections maker(true, !smooth, 1e-6);
  maker.CheckCompatibility(false);
  maker.SetSmoothing(false);
  for (const auto& section : sections) {
    const double y = section.value("y", 0.0);
    if (section.contains("point") && section["point"].is_array() && section["point"].size() >= 2) {
      const gp_Pnt tip(section["point"][0].get<double>(), y, section["point"][1].get<double>());
      maker.AddVertex(BRepBuilderAPI_MakeVertex(tip).Vertex());
      continue;
    }
    if (!section.contains("loop")) return false;
    const nlohmann::json plane = {
      { "origin", { 0.0, y, 0.0 } },
      { "uAxis", { 1.0, 0.0, 0.0 } },
      { "vAxis", { 0.0, 0.0, 1.0 } },
      { "normal", { 0.0, 1.0, 0.0 } },
    };
    TopoDS_Wire wire;
    if (!wireFromLoop(section["loop"], plane, wire)) return false;
    maker.AddWire(wire);
  }
  try {
    maker.Build();
  } catch (const Standard_Failure&) {
    return false;
  }
  if (!maker.IsDone() || maker.Shape().IsNull()) return false;
  out = maker.Shape();
  return true;
}

// The slope's cutter: the top line seen from the side, closed well below the part, pushed
// straight across it. Keeping what lies under it leaves the sloped top. A curving slope
// runs one smooth curve through its points, so the top is one face and not strips.
bool reshapeSlopeCutter(const nlohmann::json& cut, double height, TopoDS_Shape& out) {
  if (!cut.contains("points") || !cut["points"].is_array() || cut["points"].size() < 2) return false;
  const bool alongX = cut.value("axis", "x") == "x";
  const bool smooth = cut.value("smooth", false);
  std::vector<std::pair<double, double>> line;
  for (const auto& point : cut["points"]) {
    if (!point.is_array() || point.size() < 2) return false;
    line.emplace_back(point[0].get<double>(), point[1].get<double>());
  }
  // Points are [along the axis, y]. Along X they lie in the X / Y plane; along Z, in Z / Y.
  auto at = [&](double along, double y) { return alongX ? gp_Pnt(along, y, 0.0) : gp_Pnt(0.0, y, along); };
  const double span = std::abs(line.back().first - line.front().first);
  const double reach = std::max(1.0, span) * 0.25 + 1.0;
  const double low = -height / 2.0 - reach;
  const double dir = line.back().first >= line.front().first ? 1.0 : -1.0;
  // Past each end the line runs on level, so the part's end faces are not cut.
  const gp_Pnt before = at(line.front().first - dir * reach, line.front().second);
  const gp_Pnt after = at(line.back().first + dir * reach, line.back().second);
  BRepBuilderAPI_MakeWire wire;
  wire.Add(BRepBuilderAPI_MakeEdge(at(line.front().first - dir * reach, low), before).Edge());
  wire.Add(BRepBuilderAPI_MakeEdge(before, at(line.front().first, line.front().second)).Edge());
  if (smooth && line.size() > 2) {
    Handle(TColgp_HArray1OfPnt) poles = new TColgp_HArray1OfPnt(1, static_cast<int>(line.size()));
    for (size_t index = 0; index < line.size(); ++index) poles->SetValue(static_cast<int>(index) + 1, at(line[index].first, line[index].second));
    GeomAPI_Interpolate interpolate(poles, false, 1e-7);
    interpolate.Perform();
    if (!interpolate.IsDone()) return false;
    wire.Add(BRepBuilderAPI_MakeEdge(interpolate.Curve()).Edge());
  } else {
    for (size_t index = 1; index < line.size(); ++index) {
      const gp_Pnt from = at(line[index - 1].first, line[index - 1].second);
      const gp_Pnt to = at(line[index].first, line[index].second);
      if (from.Distance(to) < 1e-8) continue;
      wire.Add(BRepBuilderAPI_MakeEdge(from, to).Edge());
    }
  }
  wire.Add(BRepBuilderAPI_MakeEdge(at(line.back().first, line.back().second), after).Edge());
  wire.Add(BRepBuilderAPI_MakeEdge(after, at(line.back().first + dir * reach, low)).Edge());
  wire.Add(BRepBuilderAPI_MakeEdge(at(line.back().first + dir * reach, low), at(line.front().first - dir * reach, low)).Edge());
  if (!wire.IsDone()) return false;
  const TopoDS_Face face = BRepBuilderAPI_MakeFace(wire.Wire(), true).Face();
  if (face.IsNull()) return false;
  // Wide enough for any lean or turn: the part never reaches past its height plus its size.
  const double across = 4.0 * (span + height) + 10.0;
  const gp_Vec push = alongX ? gp_Vec(0, 0, across) : gp_Vec(across, 0, 0);
  gp_Trsf back;
  back.SetTranslation(push * -0.5);
  const TopoDS_Face placed = TopoDS::Face(BRepBuilderAPI_Transform(face, back, true).Shape());
  out = BRepPrimAPI_MakePrism(placed, push).Shape();
  return !out.IsNull();
}

} // namespace

// A reshaped box, cylinder, polygon, tube, ring or cone (apps/web/src/lib/reshapeSolid.ts):
// its outlines joined up the part, a tube's hole joined the same way and cut out, and the
// slope cut along its top line. Built in the part's own frame, centred on its base.
bool buildReshapeLocal(const nlohmann::json& reshape, double height, TopoDS_Shape& out, std::string& error) {
  const bool smooth = reshape.value("smooth", false);
  if (!reshapeThruSections(reshape.value("sections", nlohmann::json()), smooth, out)) {
    error = "This shape could not be reshaped that far";
    return false;
  }
  if (reshape.contains("core")) {
    TopoDS_Shape core;
    TopoDS_Shape hollowed;
    if (!reshapeThruSections(reshape["core"], smooth, core) || !kernelBoolean(KernelBooleanOp::Cut, out, core, hollowed)) {
      error = "The tube's hole could not be reshaped";
      return false;
    }
    out = hollowed;
  }
  if (reshape.contains("cut") && reshape["cut"].is_object()) {
    TopoDS_Shape cutter;
    TopoDS_Shape kept;
    if (!reshapeSlopeCutter(reshape["cut"], height, cutter) || !kernelBoolean(KernelBooleanOp::Common, out, cutter, kept)) {
      error = "The slope could not be cut";
      return false;
    }
    out = kept;
  }
  out = kernelUnify(out);
  if (!kernelShapeIsValid(out, 20000)) {
    error = "The reshaped shape came out invalid";
    return false;
  }
  return true;
}

nlohmann::json handleBuildReshape(const nlohmann::json& job) {
  if (!job.contains("reshape")) return kernelFail("buildReshape is missing its outlines", true);
  TopoDS_Shape shape;
  std::string error;
  const auto& sections = job["reshape"].value("sections", nlohmann::json::array());
  double height = 0.0;
  if (sections.is_array() && sections.size() >= 2) height = sections.back().value("y", 0.0) - sections.front().value("y", 0.0);
  try {
    if (!buildReshapeLocal(job["reshape"], height, shape, error)) return kernelFail(error, false);
  } catch (const Standard_Failure& failure) {
    return kernelFail(failure.what() ? failure.what() : "OCCT failed", true);
  }
  return {
    { "ok", true },
    { "cadBrep", kernelExportBrep(shape) },
    { "quality", "exact" },
    { "key", job.value("key", "") },
  };
}

nlohmann::json handleBuildLoft(const nlohmann::json& job) {
  if (!job.contains("loft")) return kernelFail("buildLoft is missing its loft", true);
  TopoDS_Shape shape;
  std::string error;
  try {
    if (!buildLoftLocal(job["loft"], shape, error)) return kernelFail(error, false);
  } catch (const Standard_Failure& failure) {
    return kernelFail(failure.what() ? failure.what() : "OCCT failed", true);
  }
  if (!kernelShapeIsValid(shape, 20000)) return kernelFail("The loft came out invalid", true);
  nlohmann::json positions, normals, indices;
  if (!kernelTessellateIndexed(shape, positions, normals, indices, 0.06, 0.25, sharedCorners())) {
    return kernelFail("native tessellation failed", true);
  }
  return {
    { "ok", true },
    { "positions", positions },
    { "normals", normals },
    { "indices", indices },
    { "cadBrep", kernelExportBrep(shape) },
    { "quality", "exact" },
    { "key", job.value("key", "") },
  };
}

namespace {

bool revolvePoint(const nlohmann::json& value, gp_Pnt& out) {
  if (!value.is_array() || value.size() < 2 || !value[0].is_number() || !value[1].is_number()) return false;
  out = gp_Pnt(value[0].get<double>(), value[1].get<double>(), 0.0);
  return true;
}

} // namespace

// A generated turned shape (Threaded Hole, Paraboloid): its half outline, [radius, height] from
// the axis at the bottom round to the axis at the top, in the X / Y plane, closed back down the
// axis and spun a full turn round Y. Steps are straight, or cubic curves when they carry c1 and
// c2. scaleZ stretches a round part to an oval footprint. Same solid as the browser engine turns.
nlohmann::json handleBuildRevolve(const nlohmann::json& job) {
  if (!job.contains("revolve") || !job["revolve"].is_object()) return kernelFail("buildRevolve is missing its outline", true);
  const nlohmann::json& revolve = job["revolve"];
  gp_Pnt start;
  if (!revolvePoint(revolve.value("start", nlohmann::json()), start) || !revolve.contains("steps") || !revolve["steps"].is_array()) {
    return kernelFail("buildRevolve outline is malformed", true);
  }
  TopoDS_Shape shape;
  try {
    BRepBuilderAPI_MakeWire wire;
    gp_Pnt from = start;
    auto addLine = [&](const gp_Pnt& to) {
      if (from.Distance(to) < 1e-7) return true;
      BRepBuilderAPI_MakeEdge edge(from, to);
      if (!edge.IsDone()) return false;
      wire.Add(edge.Edge());
      from = to;
      return true;
    };
    for (const auto& step : revolve["steps"]) {
      gp_Pnt to;
      if (!revolvePoint(step.value("to", nlohmann::json()), to)) return kernelFail("buildRevolve step is malformed", true);
      gp_Pnt c1;
      gp_Pnt c2;
      if (revolvePoint(step.value("c1", nlohmann::json()), c1) && revolvePoint(step.value("c2", nlohmann::json()), c2)) {
        TColgp_Array1OfPnt poles(1, 4);
        poles.SetValue(1, from);
        poles.SetValue(2, c1);
        poles.SetValue(3, c2);
        poles.SetValue(4, to);
        Handle(Geom_BezierCurve) curve = new Geom_BezierCurve(poles);
        BRepBuilderAPI_MakeEdge edge(curve);
        if (!edge.IsDone()) return kernelFail("buildRevolve curve failed", true);
        wire.Add(edge.Edge());
        from = to;
      } else if (!addLine(to)) {
        return kernelFail("buildRevolve line failed", true);
      }
    }
    if (!addLine(start) || !wire.IsDone()) return kernelFail("buildRevolve outline does not close", true);
    BRepBuilderAPI_MakeFace face(wire.Wire(), true);
    if (!face.IsDone()) return kernelFail("buildRevolve outline is not flat", true);
    BRepPrimAPI_MakeRevol turned(face.Face(), gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 1, 0)), 2.0 * 3.14159265358979323846);
    turned.Build();
    if (!turned.IsDone() || turned.Shape().IsNull()) return kernelFail("buildRevolve could not turn the outline", true);
    shape = kernelScale(turned.Shape(), 1.0, 1.0, std::max(1e-6, revolve.value("scaleZ", 1.0)));
  } catch (const Standard_Failure& failure) {
    return kernelFail(failure.what() ? failure.what() : "OCCT failed", true);
  }
  if (!kernelShapeIsValid(shape, 20000)) return kernelFail("The turned shape came out invalid", true);
  nlohmann::json positions, normals, indices;
  if (!kernelTessellateIndexed(shape, positions, normals, indices, 0.05, 0.2, sharedCorners())) {
    return kernelFail("native tessellation failed", true);
  }
  return {
    { "ok", true },
    { "positions", positions },
    { "normals", normals },
    { "indices", indices },
    { "cadBrep", kernelExportBrep(shape) },
    { "quality", "exact" },
  };
}

nlohmann::json handleSketchExtrude(const nlohmann::json& job) {
  if (!job.contains("plane") || !job.contains("loops") || !job["loops"].is_array() || job["loops"].empty()) {
    return kernelFail("native sketch extrude is missing loops", true);
  }
  const double distance = std::max(0.05, job.value("distance", 1.0));
  const bool cutIntoFace = job.value("cutIntoFace", false);
  const nlohmann::json& plane = job["plane"];
  const gp_Vec dir(jsonDir(plane["normal"]));
  const auto& loops = job["loops"];
  TopoDS_Shape acc;
  bool have = false;
  for (size_t i = 0; i < loops.size(); ++i) {
    TopoDS_Wire wire;
    if (!wireFromLoop(loops[i], plane, wire)) continue;
    TopoDS_Shape prism;
    if (!prismFromWire(wire, dir * distance, prism)) continue;
    int depth = 0;
    double sampleX = loops[i].value("cx", 0.0);
    double sampleZ = loops[i].value("cz", 0.0);
    if (loops[i].contains("start") && loops[i]["start"].is_array()) {
      sampleX = loops[i]["start"][0].get<double>();
      sampleZ = loops[i]["start"][1].get<double>();
    }
    for (size_t j = 0; j < i; ++j) {
      if (pointInXzLoop(loops[j], sampleX, sampleZ)) depth += 1;
    }
    if (!have) {
      acc = prism;
      have = true;
      continue;
    }
    if (depth % 2 == 1) {
      TopoDS_Shape next;
      if (!kernelBoolean(KernelBooleanOp::Cut, acc, prism, next)) return kernelFail("native sketch hole cut failed", true);
      acc = next;
    } else {
      TopoDS_Shape next;
      if (!kernelBoolean(KernelBooleanOp::Fuse, acc, prism, next)) return kernelFail("native sketch fuse failed", true);
      acc = next;
    }
  }
  if (!have) return kernelFail("native sketch extrude built nothing", true);
  if (cutIntoFace) {
    const double overshoot = std::max(0.5, distance * 0.02);
    const double pull = std::max(0.0, distance - overshoot);
    gp_Trsf move;
    move.SetTranslation(dir * -pull);
    acc = BRepBuilderAPI_Transform(acc, move, true).Shape();
  }
  return okShape(kernelUnify(acc), 0.12, 0.28);
}

nlohmann::json handleSketchSweep(const nlohmann::json& job) {
  if (!job.contains("outer") || !job.contains("path")) {
    return kernelFail("native sketch sweep is missing profile or path", true);
  }
  TopoDS_Wire outer;
  TopoDS_Wire path;
  if (!wireFromPlaced(job["outer"], true, outer)) return kernelFail("native sweep profile failed", true);
  if (!wireFromPlaced(job["path"], job.value("pathClosed", false), path)) {
    return kernelFail("native sweep path failed", true);
  }
  TopoDS_Shape solid;
  if (!pipeSolid(outer, path, solid)) return kernelFail("Sweep could not follow that curve.", true);
  if (job.contains("hole") && job["hole"].is_object()) {
    // A hole that cannot be swept fails the sweep, so the part never comes back without it.
    TopoDS_Wire hole;
    TopoDS_Shape inner;
    if (!wireFromPlaced(job["hole"], true, hole) || !pipeSolid(hole, path, inner)) {
      return kernelFail("Sweep could not cut the hole in this outline.", true);
    }
    TopoDS_Shape hollowed;
    if (!kernelBoolean(KernelBooleanOp::Cut, solid, inner, hollowed)) return kernelFail("Sweep could not cut the hole in this outline.", true);
    solid = hollowed;
  }
  return okShape(kernelUnify(solid), 0.01, 0.1);
}

nlohmann::json handleImportStep(const nlohmann::json& job) {
  const std::string text = job.value("step", job.value("text", ""));
  if (text.empty()) return kernelFail("STEP import is missing file text", true);
  TopoDS_Shape imported;
  if (!kernelReadStep(text, imported)) return kernelFail("Could not read STEP", false);
  gp_Trsf rot;
  rot.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 0)), -90.0 * kKernelDeg);
  imported = BRepBuilderAPI_Transform(imported, rot, true).Shape();

  std::vector<TopoDS_Shape> solids;
  for (TopExp_Explorer exp(imported, TopAbs_SOLID); exp.More(); exp.Next()) {
    solids.push_back(exp.Current());
  }
  if (solids.empty()) solids.push_back(imported);

  const std::string stem = job.value("fileName", "Imported STEP");
  nlohmann::json bodies = nlohmann::json::array();
  const size_t total = solids.size();
  for (size_t i = 0; i < solids.size(); ++i) {
    const TopoDS_Shape& part = solids.size() > 1 ? solids[i] : imported;
    nlohmann::json positions, normals, indices;
    // Chord scales with the part, as the browser import does (stepMeshTolerance.ts):
    // a 400 mm part meshes at 1 mm, a 20 mm part near 0.05 mm.
    double xmin = 0, ymin = 0, zmin = 0, xmax = 0, ymax = 0, zmax = 0;
    const double span = kernelBounds(part, xmin, ymin, zmin, xmax, ymax, zmax)
      ? std::max({ xmax - xmin, ymax - ymin, zmax - zmin }) : 10.0;
    const double chord = std::min(1.0, std::max(0.05, (span > 0.0 ? span : 10.0) / 400.0));
    if (!kernelTessellateIndexed(part, positions, normals, indices, chord, 0.35, sharedCorners())) continue;
    std::string name = stem;
    if (solids.size() > 1) name += " " + std::to_string(i + 1);
    bodies.push_back({
      { "name", name },
      { "stepText", kernelExportStep(part, false) },
      { "positions", positions },
      { "normals", normals },
      { "indices", indices },
    });
    (void)total;
  }
  if (bodies.empty()) return kernelFail("STEP file has no solid geometry to import", false);
  return { { "ok", true }, { "bodies", bodies } };
}
