# CYD Studio

A browser-based visual UI designer for **Cheap Yellow Display** (ESP32 + ILI9341/ST7789)
boards. Design a 240×320 LVGL interface by dragging elements, then export a complete
MicroPython project (or deploy it straight to a board over Web Serial).

The application is developed as a small multi-file project, but ships as **one self-contained
HTML file** so it can be opened from disk or hosted anywhere.

## Quick start

```sh
npm run build      # writes dist/CYD Studio.html
npm test           # builds and sanity-checks the artifact
npm run watch      # rebuilds automatically while editing src/
```

Open `dist/CYD Studio.html` in a browser. No install step, dependencies or network access
are required for the build (the only external reference is the optional Montserrat webfont).

## Project layout

```
src/
  template.html          HTML shell with <!-- INLINE_CSS --> / <!-- INLINE_JS --> markers
  manifest.json          Ordered list of source files used by the bundler
  styles/
    base.css             Design tokens, dark mode, global element styles
    layout.css           Top bar, activity rail, workspace and status bar
    editor.css           Canvas, node elements, resize handles
    panels.css           Grouped inspector, output dock, code editors, console
  js/
    utils.js             DOM/colour/format helpers
    templates.js         Static Python files (fx.py, media.py, ui.py, main.py)
    state.js             Data model, element defaults, presets, persistence, undo/redo
    images.js            Image import, storage and RGB565 download
    codegen/
      assets.js          Image -> base64 RGB565 conversion
      python-generator.js .py generator and project file assembly
      zip.js             Dependency-free ZIP writer
    editor/
      canvas.js          Live 240×320 preview, layers list
      inspector.js       Property editor
      screens.js         Screen tabs (add/rename/delete/switch)
      skeuomorphism.js   Gloss, bevel, inset, etched text, textures
      playback.js        Event/animation preview and slide-to-unlock gesture
      interaction.js     Pointer move/resize handling
      shortcuts.js       Keyboard shortcuts
      toolbar.js         Palette, presets, zoom, alignment and view controls
      navigation.js      Activity rail, sidebar stages and output dock focus
    ui/
      theme.js           Light/dark theme preference
      commands.js        Shared command registry
      command-palette.js Searchable actions palette
      context-menu.js    Right-click quick actions
    board.js             lv_config.py settings and editor
    app-code.js          User's app.py and handler stubs
    serial.js            Web Serial REPL connection and deploy
    tabs.js              Code panel tabs, copy, JSON load, ZIP download
    main.js              Bootstrap / module initialisation
scripts/
  build.mjs              Concatenates sources into the single HTML artifact
  check.mjs              Verifies the generated artifact
dist/
  CYD Studio.html        Generated deployment file (do not edit by hand)
docs/
  FEATURE_ANALYSIS.md    UX patterns evaluated and what was implemented
```

Note: `codegen/python-generator.js` is a JavaScript module whose *output* is Python source;
it is not imported by Python itself.

## How the build works

`scripts/build.mjs` reads `src/manifest.json`, concatenates each CSS and JS file in order
(with a comment naming its origin), compiles the combined script once to catch syntax errors,
and replaces the two markers in `src/template.html`. The result is a single HTML file with
inline CSS and JS. There is no npm dependency, transpiler or bundler framework involved —
adding a file only requires adding it to the manifest.

Each JS file defines one top-level module object (`Utils`, `State`, `Canvas`, …) using an
IIFE with an explicit returned API. Cross-module calls happen at runtime (for example
`State.select()` calls `Canvas.render()`), so modules can reference each other without a
dependency-injection framework. `src/js/main.js` initialises them in a safe order.

## Interface

The shell follows the pattern of a conventional design/IDE tool:

- **Top bar** — grouped history/selection actions, command palette, theme toggle and the
  primary Play/Deploy commands.
- **Activity rail** — Insert → Style → Layers stages switch the left panel; the code icon
  focuses the Output dock.
- **Canvas centre** — screen tabs, stepped zoom with zoom-to-fit, parent alignment controls,
  a toggleable pixel grid and the scrollable 240×320 artboard. Narrow viewports start fitted
  so the whole screen is visible without horizontal scrolling.
- **Layers** — type icons, live text filtering and right-click quick actions.
- **Properties right** — fields are grouped into collapsible sections so only the relevant
  settings are in view.
- **Output dock** — resizable file tabs, JSON/app editors and the device console stay docked
  below the workspace.
- **Status bar** — screen size, transient messages, saved state and the target platform.

All controls use inline SVG icons with text labels or tooltips; there are no external icon
assets or runtime dependencies.

## Generated MicroPython project

Deploying or downloading `.zip` produces:

| File | Purpose |
| --- | --- |
| `main.py` | Starts the LVGL event loop and calls `ui.start(app)` |
| `lv_config.py` | Display, touch and task-handler setup for the selected board |
| `ui.py` | Screen manager with native and Python-driven transitions |
| `fx.py` | Easing, tweens, animations, handlers and slide-to-unlock |
| `media.py` | Reads image chunks from `assets.py` into RGB565 descriptors |
| `scr_<name>.py` | One `build(scr)` / `wire(ids, H)` pair per screen |
| `assets.py` | Base64 RGB565 image chunks (plus a screen background per page) |
| `app.py` | Your handler functions, looked up by name at runtime |

Screens generated by the Studio are marked "safe to edit by hand": the generator writes
LVGL style/position code and event wiring, while application logic lives in `app.py`.

## Controls

- The left activity rail walks through the usual design flow: **Insert → Style → Layers**.
  The code icon focuses the resizable **Output** dock; **Properties** stays visible on the right.
- Drag an element to move it; drag the eight handles to resize. Arrow keys nudge by 1px
  (Shift: 8px), Delete removes, `Ctrl+Z` / `Ctrl+Y` undo/redo, `Ctrl+D` duplicates.
- `Ctrl+K` opens the command palette; type `?` to see all commands and shortcuts.
- `Alt+A/H/D` and `Alt+W/V/S` align the selection to the screen; `Ctrl+=` / `Ctrl+-` zoom,
  `Shift+1` zooms to fit, and `Ctrl+'` toggles the pixel grid.
- Right-click a layer or canvas element for duplicate, arrange, alignment and delete actions.
- Click empty canvas space to edit the screen background. Use **Play** to preview events,
  animations and slide-to-unlock behavior.
- **Download .zip** exports the whole project; **Deploy to board** sends it over Web Serial
  into the board's REPL and reboots.
