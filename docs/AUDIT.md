# CYD Studio — Architecture Audit (Phase 0)

## Build & Packaging
- **Entry**: `src/manifest.json` lists stylesheets and non-module IIFE scripts in dependency order (`src/js/main.js` last).
- **Bundler**: `scripts/build.mjs` concatenates CSS and JS into `dist/CYD Studio.html` using replacer functions (`() => js`) so `$&` / `$'` in vendored `codemirror.js` are preserved.
- **Verification**: `scripts/check.mjs` validates unresolved markers, required DOM IDs, and syntax-checks the inlined `<script>` via `new Function(script)`.

## Vendored Libraries (`src/vendor/`)
- `codemirror.js`: Prebuilt CodeMirror 6 IIFE exposing `window.CM`.
- `xterm.js`, `xterm.css`, `addon-fit.js`: Prebuilt xterm.js terminal for Web Serial REPL.

## Core Modules (`src/js/`)
- `state.js`: Schema v2 project model (`State.data.S`) with `migrate()` / `normalize()`, undo/redo JSON stacks (`hist`/`fut`), `commit()` boundary, and `problems` list.
- `projects.js`: Multi-project home screen and localStorage persistence (`cyd-projects`, `cyd-project:<id>`, `cyd-current`).
- `codegen/python-generator.js`, `codegen/assets.js`, `codegen/zip.js`: Generates `main.py`, `lv_config.py`, `ui.py`, `fx.py`, `media.py`, `scr_*.py`, `assets.py`, and `.cyd`/`.zip` archives.
- `app-code.js`, `board.js`, `serial.js`, `images.js`, `templates.js`, `tabs.js`.
- `editor/`: `canvas.js`, `inspector.js`, `interaction.js`, `navigation.js`, `playback.js`, `screens.js`, `shortcuts.js`, `skeuomorphism.js`, `toolbar.js`, `resize.js`.
- `ui/`: `split.js` (resizable panes + `cyd:resize`), `workspaces.js` (7 workspaces + layout presets + focus mode + `Status`), `commands.js`, `command-palette.js`, `context-menu.js`, `theme.js`.
- `project/` (created, pending Phase 2 wiring): `vfs.js`, `store.js`, `snapshots.js`, `fsaccess.js`.

## Gaps Identified
1. `Tabs.PANELS` in `src/js/tabs.js` was missing `8: 'problems'` for `#t8` / `#problems` (fixed in Phase 1).
2. `src/js/project/*` modules are not yet wired into `src/manifest.json`, `src/js/main.js`, `Projects`, or a `ProjectPanel` UI.
3. Workspace modules `CodeWorkspace`, `LogicWorkspace`, `AssetManager`, `Hardware`, `Simulator`, `ProjectPanel` are unimplemented.
