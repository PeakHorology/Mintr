# Working with AI in Mintr

## What a good result looks like

You can open the finished design without a chat, select the part you recognize, change the measurement you care about, and see the related parts follow. You can work on it next week with another assistant or by yourself.

**A prompt to try**

> Make a rounded mounting plate 100 × 50 × 6 mm with four 5 mm through holes. Keep their centers 10 mm from the edges. Give me controls for width, length, thickness, hole diameter, edge margin and corner radius. Check a 140 mm wide version before applying the 100 mm one. Leave every part editable in Mintr. Tell me what you checked and what you had to assume.

Open the [example plate](Adjustable%20mounting%20plate.mintr) with the updated Mintr code. In free Mintr Pro, select the plate and change plateWidth from 100 to 140 in Values. The left and right holes should move 20 mm farther from the center. Changing thickness should keep all four holes through. The example uses a rounded plate generator and four named cylinder cutters. The combined display is a mesh. The five source parts and six Values are saved inside the project. For parts that require exact STEP surfaces, review the geometry warning and use a suitable exact modeling route.

## A simple working agreement

1. **Describe the purpose.** “This holder has to fit my drawer” tells the assistant which dimension must stay fixed. Give units, the critical fit and the intended process. Ask it to list any guesses.
2. **Name the parts.** Use the maker's vocabulary. “Front left hole” works better than “Cylinder 17.” Keep independently moving pieces separate. Use a real cut for a hole and an editable pattern for repeats when supported.
3. **Choose what should follow.** If the tray grows, do you want wider slots or more slots? Put the decision into a named measurement, position rule, sketch constraint or pattern. Keep the number of everyday controls small.
4. **Try it before keeping it.** Check one normal size and one meaningful alternative. Check the actual outside size after turning or leaning. Verify the holes and clearances too. A matching outside box alone cannot prove the interior is right.
5. **Apply once.** Draft changes can be reviewed together. If the project changed in the meantime, read it again before applying. For greater freedom, use the existing project approval when you trust the assistant. Keep the Stop control available.
6. **Hand it back.** Ask for a short list of what to select, which controls to change, what was verified and any limitations. Save, reopen, change a Value and Undo. The chat should be optional from here.

## What I learned from open-source projects

This is a review of public documentation and project approaches. Mintr uses its own implementation. No external modeling engine, code interpreter or AI subscription was added.

| Principle | Reference | Mintr decision |
|---|---|---|
| Keep one understandable source for the model | [Zoo Design Studio](https://github.com/KittyCAD/modeling-app) describes how direct edits and code share a representation. | AI writes the same shapes, group members and formulas that Mintr can reopen and edit. The preview and chat are disposable. |
| Preserve relationships | [CadQuery design principles](https://cadquery.readthedocs.io/en/stable/designprinciples.html) emphasizes design intent. [SolveSpace’s constraints tutorial](https://solvespace.com/constraints.pl) illustrates why a few well-chosen constraints matter. | Prefer a hole margin over four fixed coordinates. Let one dimension drive several features. Reject conflicting or circular formulas. |
| Give humans meaningful handles | [FreeCAD’s spreadsheet tutorial](https://blog.freecad.org/2025/04/08/tutorialgetting-started-with-spreadsheets-and-parametric-design/) connects model dimensions to named inputs. [CadQuery examples](https://cadquery.readthedocs.io/en/latest/examples.html) illustrate tagged references. | Values have names, ranges and notes. A nested edit can use the exact visible part names along a path. If names repeat, use the unique part ID. This is for parts, not persistent face tagging. |
| Test a small family of designs | [OpenSCAD Customizer](https://en.wikibooks.org/wiki/OpenSCAD_User_Manual/Customizer) documents reusable parameter sets. | A draft can try named alternative sizes in isolation. Only the chosen base design is applied. Trials are checks, not saved presets. |
| Explain the measurement | [build123d’s guide to centers](https://build123d.readthedocs.io/en/latest/center.html) distinguishes geometric reference points. | Report part dimensions and world-space bounds separately. The center of the bounding box and center of mass have different meanings. Report units and measurement source. |
| Make assistant actions inspectable | [FreeCAD MCP](https://github.com/neka-nat/freecad-mcp) documents scoped CAD tools. The [Model Context Protocol tool specification](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) describes tool schemas, errors and user control. | Give assistants a small number of typed actions. Expose more detail on demand, reject stale edits and keep approval and Undo. The model draft tools do not run arbitrary code. |

## How an assistant should behave

| Situation | Useful response |
|---|---|
| “Make it stronger” | Identify which load or weak point matters. Propose thicker walls or a rib and say which clearances stay fixed. Do not claim tested strength. |
| “Move that hole” | Identify the part by selection, name path or ID. Ask only if the target is ambiguous. Tell the owner if a pattern controls it. |
| “Make the same thing bigger” | Keep hardware sizes and fit allowances independent from overall size unless asked to scale them. |
| “That is the wrong version” | Stop, inspect the open project and check the revision. Never silently apply an old draft over newer work. |
| “Here is an STL” | Explain what the imported geometry contains. Preserve it and build named editable additions. Original sketch history cannot be inferred reliably from triangles. |
| “Just do it” | Use the approved project and make the reversible edits together. Stop on a missing critical dimension or an unsupported operation that would lose editability. |

## Scope today

The new draft workflow is for the existing local desktop model connection and 3D designs with Mintr Pro on. Settings → Models controls access. Both Claude and Codex can use the same tools once connected to the updated server. The app's existing modeling commands still work separately. Some operations such as new sketches, edge selection and threading use those commands and have their own undo steps.

Ask the assistant to show the draft. Pick any of seven angles in the preview over the workplane. Close hides the picture and leaves the draft available. You can ask the assistant to check for separate pieces, blocked vertical holes at specific points and parts that overlap. These checks are optional. The assistant can correct the draft and try again before committing a change. Trials check finished extents and successful rebuilds. They cannot certify strength, printability or arbitrary interior geometry. The assistant can inspect the applied scene, measure a body and capture views using the existing tools. Direct connections from the native iPad and Mac shells are outside this change.

## How to share a measurement

Give two parts a Value with the same name, such as diameter. Check Share across parts on both. The second part picks up the first number. Each part can still have its own clearance. Uncheck it to keep an independent copy. If a linked part cannot rebuild, the last working design stays in place.

## What I would explore next

1. A Before/After control in the draft viewer. Keep failures and the approval decision next to it.
2. A “What follows this?” view for the selected Value. Highlight the affected parts and show the reason in one sentence.
3. A visual picker to repair a geometric reference when a rim splits or disappears.
4. Optional named presets stored in a project, including a small set of owner-approved fit checks. Allow an author to turn a verified sequence into tutorial steps without including the private conversation.

Success test for every future addition — someone unfamiliar with the original chat can open the project, understand the parts, make a meaningful change and undo it without help.
