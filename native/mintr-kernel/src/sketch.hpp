#pragma once

#include <TopoDS_Shape.hxx>
#include <nlohmann/json.hpp>

#include <string>

nlohmann::json handleSketchExtrude(const nlohmann::json& job);
nlohmann::json handleSketchSweep(const nlohmann::json& job);
nlohmann::json handleImportStep(const nlohmann::json& job);
nlohmann::json handleBuildLoft(const nlohmann::json& job);
nlohmann::json handleBuildRevolve(const nlohmann::json& job);
nlohmann::json handleBuildReshape(const nlohmann::json& job);
bool buildReshapeLocal(const nlohmann::json& reshape, double height, TopoDS_Shape& out, std::string& error);
bool buildLoftLocal(const nlohmann::json& loft, TopoDS_Shape& out, std::string& error);
