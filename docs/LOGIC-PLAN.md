# Interface Builder-Style Logic System Plan (Step 0)

## a. Existing Node/Graph Logic System (to be removed ONLY in Step 7)
- **File**: `src/js/workspaces/logic.js`
  - `LogicCompiler`: `escPy`, `getLogic`, `pyVal`, `compileChain`, `generate`, `trigger`
  - `LogicWorkspace`: `portsOf`, `portPos`, `toGraph`, `addNode`, `removeSelected`, `autoLayout`, `draw`, `renderMinimap`, `renderPalette`, `renderVariables`, `renderScreens`, `renderInspector`, `highlightTrace`, `render`, `init`
- **Manifest / Bootstrap / Shell**:
  - `src/manifest.json`: entry `"src/js/workspaces/logic.js"`
  - `src/js/main.js`: `LogicWorkspace.init();`
  - `src/js/ui/workspaces.js`: `if (name === 'logic') call('LogicWorkspace', 'render');`
  - `src/template.html`: `.ws-view.logic-view[data-ws="logic"]` (and rail button `[data-workspace="logic"]` / preset `[data-layout-preset="logic"]`)
- **State & Other Callers**:
  - `src/js/state.js`: `defaultLogic()`, `S.logic`
  - `src/js/project/vfs.js`: `'logic_gen.py'` in `GENERATED` and `generatedContent('logic_gen.py')`
  - `src/js/editor/inspector.js`: `toLogic` button calling `LogicWorkspace.addNode('on_tap')`
  - `src/js/workspaces/simulator.js`: `LogicWorkspace.highlightTrace`, `LogicCompiler.trigger`, `LogicCompiler.getLogic`
  - `scripts/check.mjs`: `'logic-canvas'` in required IDs

## b. How Events & Handlers Work Today
- **Playback (`src/js/editor/playback.js`)**: `pointerDown`/`pointerMove`/`pointerUp` map clicks to `trigger(node, eventName)` which reads `node.ev`, `node.act`, `node.tgt`, `node.tr`, `node.ms`, `node.fn`. Slide-to-unlock uses `State.rangeFor(node)` and `node.act === 'slide-unlock'`.
- **FX (`src/js/templates.js` -> `fx.py`)**: Provides `ease`, `tween`, `go`, `cancel_all`, `play`, `set_text`, `call(H, name, ids)`, `unlock`, `snapshot`, `morph`, `zoom`.
- **Codegen (`src/js/codegen/python-generator.js`)**: Generates `scr_<name>.py` with `build(scr) -> ids` and `wire(ids, H)`, calling `fx.call(H, node.fn, ids)` or `ui.display(node.tgt, ...)` when `node.ev` fires.
- **User Code (`src/js/app-code.js`)**: Holds `app.py` and extra `ufiles` with flat `def handler(ids):` functions.

## c. Proposed File Layout & 11-Point Xcode IB Mapping
- **New Python Runtime Modules / Extensions**:
  - `src/js/templates.js`: Extend `FX`, `UI`, `MEDIA`, plus add `IB_RUNTIME` (`ib.py`: `Controller`, `outlet()`, `@action`, `WidgetProxy`, `store`, `hw` helpers, safe traceback wrapper).
- **New Studio Modules**:
  - `src/js/ib/model.js` (`IBModel`): Controller file scaffolding (`ctl_<screen>.py` with `class <Screen>Controller(Controller)`), connection data model (`S.connections`: `{ controllers, outlets, actions, transitions }`), `ib_wire.py` generator, broken-connection & diagnostics validator.
  - `src/js/ib/assistant.js` (`IBAssistant`): Design | Code split Assistant Editor (auto-opens `ctl_<screen>.py` beside Design canvas), CodeMirror 6 gutter markers (filled/hollow circles, click-to-jump, drag-from-hollow-circle), `self.<outlet>` + Step 1 API autocomplete & hover docs.
  - `src/js/ib/connections.js` (`IBConnections`): Ctrl-drag / right-mouse-drag rubber-band line from canvas/layers/inspector onto CodeMirror drop target, insertion marker, Xcode Connection Popover (`Connection`, `Object`, `Name`, `Type`, `Event`, `Arguments`, `Cancel`/`Connect`), minimal indentation-aware insertion into `ctl_<screen>.py`, Connections inspector section, right-click Connections popup, double-click jump/connect, Identity controller-class picker.
  - `src/js/ib/storyboard.js` (`IBStoryboard`): Pannable/zoomable Screens overview canvas (240×320 thumbnails, initial screen entry arrow, Control-drag segue arrows, transition style/duration inspector, double-click to open screen in Design).
  - `src/js/ib/runner.js` (`IBRunner`): Problems integration (broken connections, missing targets/methods, syntax errors, duplicate outlets) + 1-click **Run** button (check problems -> regenerate `ib_wire.py` & screens -> incremental Web Serial deploy -> soft reboot -> console output & traceback links).
  - `src/js/ib/templates.js` (`IBTemplates`): Starter templates (Counter, Toggle Light, Settings Screen, Lock Screen) with pre-wired `ctl_<screen>.py` controllers and transitions.

### 11-Point Xcode Mapping
1. **Separate UI & Code**: Storyboard (`S.pages`) holds UI; `ctl_<screen>.py` holds behavior; neither overwrites the other.
2. **One Controller per Screen**: `ctl_<screen>.py` with `<Screen>Controller`, shown in screen Identity section.
3. **Control-Drag**: Ctrl+drag (or right-drag) from canvas/layers/Connections circle to Assistant Editor draws a live SVG line.
4. **Connection Popover**: Exact fields: Connection (`Outlet`/`Action`), Object (controller class, read-only), Name, Type, Event (smart widget default), Arguments (`None`/`Event`), Cancel / Connect.
5. **Code Insertion**: Inserts `name = outlet()` at top of class or `@action` method at drop indentation without reformatting the file.
6. **Gutter Circles**: CodeMirror `gutter` marker beside `outlet()` and `@action`: filled = connected (click to jump/inspect), hollow = unconnected (drag to element to connect).
7. **Connections Inspector**: Shows widget's events with draggable circles, referencing outlets, and yellow warning triangle for broken connections.
8. **Assistant Editor**: Toggleable Design | Code split that automatically opens `ctl_<screen>.py` for the active screen.
9. **Name-based Runtime Binding**: `ib_wire.py` binds outlets & actions by name on screen load and prints readable warnings if missing.
10. **Drawn Navigation**: Control-drag between screens on Storyboard creates a Transition arrow with style & duration inspector and `will_transition(self, destination)` hook.
11. **One Run Button & Issues List**: `Run` validates, regenerates, incremental-deploys, reboots, and maps tracebacks to `ctl_*.py:line`.
