# Roadmap (agent: update checkboxes and add notes as you work)

- [x] Phase 0: Audit (written to docs/AUDIT.md)
- [x] Phase 1: Pane/dock system and workspace shell
- [x] Phase 2: Project model (VFS, fenced generation, persistence, snapshots, migrations)
- [x] Phase 3: Code editor and project-aware intelligence
- [x] Phase 4: Logic system and variables
- [x] Phase 5: Simulator, debugger, device manager, incremental deploy
- [x] Phase 6: Hardware config, peripherals, assets, fonts
- [x] Phase 7: Visual editor completeness
- [x] Phase 8: Templates, onboarding, docs, accessibility, performance

## Decisions log
- **Phase 1**: Reused `Split` (`cyd-layout-v2`), `Workspaces` (`design`, `code`, `assets`, `hardware`, `run`, `project`; `storyboard` replaced `logic` later), `CommandPalette`, `ContextMenu`, `Theme`, and wired `t8`/`problems` in `Tabs.PANELS`.
- **Phase 2**: Wired `VFS`, `Store` (IndexedDB + localStorage migration + crash-recovery drafts on `State.commit()`), `Snapshots` (with diff/restore), `FS` (File System Access), and `ProjectPanel` into `src/manifest.json` and `main.js`.
- **Phase 3**: Implemented `CodeWorkspace` using vendored CodeMirror 6 (`window.CM`), multi-file tabs + split view, VFS explorer tree with ownership badges, project-aware autocomplete, go-to-definition (`F12`), symbol rename (`F2`), project search, and Python/model diagnostics with quick fixes. Fixed a `ReferenceError: Diagnostic is not defined` in `src/vendor/codemirror.js` that prevented startup.
- **Phase 4**: Implemented `LogicWorkspace` and `LogicCompiler`. Superseded by the Interface Builder (see the IB migration entry below); both modules, `logic_gen.py` and `S.logic` are deleted.
- **Phase 5**: Implemented `Simulator` (behavioral widget/screen simulator, virtual CYD hardware sliders & GPIO toggles, signal scope, logic debugger trace & watch, RAM/perf panel, device file listing) and upgraded `Serial` with hash-based incremental deploy and traceback-to-problem mapping. Real MicroPython/LVGL WASM is substituted by a behavioral JS simulator because the repo ships offline with no WASM runtime.
- **Phase 6**: Implemented `Hardware` (CYD board profiles, peripherals, touch calibration, GPIO pinout & conflict detector) and `AssetManager` (image/font inventory, conversion settings, flash budget bar, preview).
- **Phase 7**: Added LVGL widgets (`dropdown`, `roller`, `textarea`, `chart`, `line`) across `State`, `Canvas`, `PythonCodegen`, and the Design palette, plus widget position `lock`. The old "Logic graph" jump now opens the Screens workspace.
- **Phase 8**: Populated `#template-gallery` on the Home screen with 6 starter templates, wired `#quick-open` (`Ctrl+P`), and implemented `Modal`, `Docs` (searchable offline API reference), and `SettingsModal` using `#modal-root`.- **IB migration (Steps 4–7)**: Finished the Interface Builder move begun in `NS.md`. Added `IBStoryboard` (Screens workspace: screen thumbnails, control-drag segues, screen/transition inspector, persisted card layout in `cyd-storyboard-layout`), `IBRunner` (Problems gate → regenerate → `Serial.deploy()` → `reboot()` → traceback chips that open `ctl_*.py:line`), and `IBTemplates` (Counter, Toggle Light, Settings, Lock) merged into the Home template gallery. `IBModel.generateWire()` now emits `segue(screen)` helpers for screen-level transitions and generated `ib_wire.py` remains the only wire output. Removed `src/js/workspaces/logic.js`, `LogicWorkspace`/`LogicCompiler` references, `logic_gen.py` and `defaultLogic()`; the `logic` workspace is gone and `S.logic` is no longer part of the model. Also fixed a fatal startup `ReferenceError` (stray top-level simulator reset referencing `page`) that blanked the Home screen, plus a missing `Utils.esc` helper and non-string `pid()` crashes on numeric element ids.
- **Known substitution**: the simulator still models MicroPython behaviourally in JS (no WASM runtime ships offline), and `IBRunner`'s traceback chips parse the live REPL buffer rather than device-side symbol maps.
