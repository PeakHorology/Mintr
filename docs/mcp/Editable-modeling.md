# Editable modeling with Claude or Codex

Read [Working with AI in Mintr](Working-with-AI-in-Mintr.md) first for the owner's guide. Use the local Mintr model connection. This workflow is shared by both clients. Existing project consent and Stop still apply. No new network service or client SDK is needed.

## The five calls

1. **peakcad_inspect_model**. Call peakcad_list_editors first and keep the editorNumber fixed. Inspect without an id to see the current revision, mode, available assets and a compact list of parts. Inspect with a top-level id for the tree, Values, editable settings, steps and sketch details. Add measure=true for world bounds and volume/area when available. Inspect with asset="box" to learn the settings for a new box. IDs in a sample are illustrative and are not live part IDs.
2. **peakcad_draft_model**. Supply editorNumber, the exact returned revision and bodies. Start with [editable-plate.json](editable-plate.json) for an example of bodies. Inspect the preview, summary, trial measurements and any quality warnings. Only the latest pending draft in an editor is retained. A new draft attempt can clear the previous one.
3. **peakcad_preview_model_draft**. Send editorNumber, token and face (angled, top, bottom, front, back, left or right). This returns a PNG of the proposed parts and shows it over the workplane. Compare the intended openings and orientation from more than one view. Redraft if needed.
4. **peakcad_apply_model_draft**. Send the same editorNumber and returned token once. All draft bodies are committed together. Inspect again and measure the actual result. If a reply times out, inspect the scene before taking further action. Never recreate the body blindly.
5. **peakcad_discard_model_draft**. Send editorNumber and token to abandon a draft. Stopping models clears the pending work. Tokens are temporary and scoped to the editor and calling client name. The model bridge controls access.

The original sketchforge_ aliases are also registered. If these calls do not appear, check whether the client and running Mintr instance are both using the updated code. An installed older release will not pick up source edits by itself.

## Recipe guide

* New body — give it a name, optional values and one or more named parts with an asset ID. Use combine "group" for a joined solid with retained cutters or "tie" for independent solids that move together. Start with a solid. A hole belongs in a group. Keep meaningful names unique.
* Each new part has optional x, z, elevation in mm, rotation (yaw), rotationX, rotationZ in degrees, hole, hex color, links and text for a text part. New compatible plain parts may take reshape with top and bottom percentages, turn, leanX and leanZ in degrees. For slope or narrow, specify side (left, right, front, back), end percent and optional curve. Narrow can also take start percent.
* Existing body — pass its id and edits. Each edit identifies a member by id or a path of exact child names. An empty path selects the body. One edit per member. Update only the Values and links you intend to change. A missing or ambiguous name is an error. Existing locks and pending tools can prevent changes.
* A Value has name and expression, and optional min, max and note. Use short familiar names. Expressions are strings. A bare number follows the workplane unit. Ask inspect_model for unitMm and use explicit length suffixes where needed. Size arrays are width, length, height. Local position arrays are x, z, elevation in mm. The labels returned by the inspector are authoritative. For example, the second box dimension is Length, while expectMm uses depth.
* A link has kind "setting", "dimension" or "step". Use the exact setting label or an inspected driving dimension or replayable step ID as key. Use expression null to unlink while retaining the current number. A Value with expression null removes the definition. Remove its uses in the same edit. Nested parts can use their parent’s Values. Group offsets use the first eligible part as their anchor.
* Optional expectMm compares the finished outer bounds with width, depth, height, centerX, centerZ or bottom. The default tolerance is 0.05 mm. Optional trials name alternative sets of existing body Values and can include their own expectMm. Trial results are returned as measurements. Changing a trial never changes the applied base size. Limits per call are 16 bodies, 64 parts per new body and 8 trials per body. Prefer small independent drafts.
* For a complex operation outside this schema, use the corresponding native tool. Report separate history steps. Never silently replace requested editable geometry with an imported mesh. Check for generated sources and editable children before interpreting an output mesh warning.

### Example of changing a saved plate

Inspect the project, then inspect the plate by its current ID. Substitute its real editor number, ID and current revision below. This example assumes a millimeter workplane.

```json
{
  "editorNumber": 12345,
  "revision": "<current revision>",
  "bodies": [{
    "id": "<plate id>",
    "edits": [{
      "path": [],
      "values": [{"name":"plateWidth","expression":"140"}]
    }],
    "expectMm": {"width":140, "depth":50, "height":6},
    "trials": [{
      "name": "Thicker stock",
      "values": [{"name":"thickness","expression":"12"}],
      "expectMm": {"width":140,"height":12}
    }]
  }]
}
```

The accepted body should be 140 × 50 × 6 mm. Its holes should be 60 mm from the center along the wide direction. The 12 mm trial is temporary. Use the individual child names to confirm all holes are still through, then check a top and side view with peakcad_capture_image. A bounding box alone cannot check a bore.

## Checks and retries

For the supplied plate at its original size set singlePiece to true and throughMm to [[-40,-15],[-40,15],[40,-15],[40,15]] on the body. These are world [x,z] centers in millimeters. The vertical path must be clear with material on four sides in projection. This samples the center, so measure diameter separately. A slot or gap can pass. It does not prove a circular bore. A separate closed piece fails singlePiece. A cavity is not a second solid.

At the top level set overlaps to "report" for intentional overlap, "reject" for separate components or "skip" (default) for no collision test. This checks positive intersecting volume above 0.000001 mm³ for each proposed part against the others and visible existing solids. Hidden existing parts and subtractive tools are excluded. The worker tests final triangle meshes. It can reject a mesh that cannot form a closed solid. Reviews and pictures have limits of 32 bodies and 250,000 triangles. The worker times out after 30 seconds. Review the active draft, not its temporary per-body trials.

A failed required check gives no new token. Use its measured result to adjust the construction, keep the original requirements and draft again. Inspect afresh if anything changed. Do not turn off a failed check to obtain a token.

## Shared sizes

Set shared to true on a top-level Value such as {"name":"diameter","expression":"40mm","shared":true}. Set it on the other bodies too. Each can use its own expression such as diameter - 2 * clearance. The shared input may use units and arithmetic without local Value names. New definitions must agree. Joining an established name adopts its expression. Edit any one member and review all affected bodies before applying. Inspect projectValues for membership. Set shared to false with its current expression to detach. Only the Values workflow propagates changes. Direct geometry changes and old clients can bypass it.

## Picking geometry

Use peakcad_list_edges with query {"rule":"outsideVertical","count":4}. Verify matched and send the same query, without edgeIds, to peakcad_apply_edge_treatment. This remains a separate live undo step. Replaying the saved step resolves the rule again. Check the part orientation first. Rules use world axes. top and bottom mean extreme horizontal planes, outsideVertical means upright at both footprint extremes, and largestUp uses the unique largest horizontal upward face boundary. parallelX, parallelY, parallelZ and length (supply lengthMm, sampled polyline length) also work. topBore and bottomBore look for complete circular inner rims with a surrounding face. Add near [0.25,0.5] with count 1 for a particular rim, measured as fractions from minimum X and Z. Maximum distance in that normalized plane is 0.05. A split rim, tied nearest match, wrong count or ambiguous largest face needs fresh inspection. These rules describe geometry, not permanent physical identities.

## Handoff checklist

State the assumptions, part names, editable controls, any limitations and what was measured. If shape changes matter, save a disposable copy through the normal workflow and verify it can be edited again. The draft report does not certify strength, closed surfaces or manufacturing safety. Keep the source project. An STL or STEP export alone cannot preserve Mintr's full edit tree.

Tests live in tests/unit/modelDrafts.test.ts. They exercise real project packing and parsing, native parameter rebuilds, group offsets, hollow replay, sketches, stale drafts, units, ambiguity, locks and failed trials.
