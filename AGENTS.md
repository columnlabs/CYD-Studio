# AGENTS.md — CYD Studio

Browser-only LVGL/MicroPython UI designer. `src/` is multi-file; `scripts/build.mjs`
concatenates it into the single deployable `dist/CYD Studio.html`.

## Mission

CYD Studio is becoming a full development environment for Cheap Yellow Display boards
(ESP32, 240x320, LVGL/MicroPython). A user should build an ENTIRE device project in it: UI,
logic, custom Python, assets, hardware config, simulation, and deployment. The visual editor,
logic system, and code editor are three views of ONE project model (`State.data.S`).
Progress is tracked in `docs/ROADMAP.md`.

## Commands

- `npm run build` — write the artifact (no dependencies, no install step).
- `npm test` — build, then `scripts/check.mjs`; this is the only test suite.
- `npm run watch` — rebuild on `src/` changes.
- Targeted check: `node scripts/build.mjs && node scripts/check.mjs`.
- No lint, typecheck, bundler, or JS test runner. Runtime/DOM behaviour is not tested:
  `npm test` only syntax-checks the concatenated JS, so open the artifact in Chrome for
  real verification.

## Hard constraints

- Ships as ONE self-contained HTML file. `npm run build` stays dependency-free.
- No runtime network access, no CDNs. The only external URL is the optional Montserrat webfont.
- Generated MicroPython contract must stay valid and deployable over Web Serial. No contract
  change without a migration.
- Saved projects and project JSON must keep loading (see State and persistence).
- Hand-written user code is sacred. Never overwrite or silently discard it.
- Target desktop Chrome/Chromium (Web Serial, File System Access API, IndexedDB). Keep narrow
  viewports and touch usable.
- `npm run build && npm test` must pass before any phase is considered done. Extend
  `scripts/check.mjs` with new shell IDs and checks for every new feature.

## Build pipeline gotchas

- Every new CSS/JS file must be added to `src/manifest.json`. Order is dependency order;
  `src/js/main.js` must stay last so all globals exist before bootstrap.
- `build.mjs` deliberately uses replacer **functions** (`replace(marker, () => js)`). Do not
  change them to string replacements: the vendored CodeMirror bundle contains `$&`/`$'`
  sequences that would be interpreted as replacement patterns and corrupt the output.
- Inline JS must never contain a literal `</script>`. `check.mjs` extracts the first
  `<script>…</script>` block and `new Function`s it.
- `dist/` is generated and gitignored. Never edit it by hand.

## Source conventions

- `src/js/*` files are **not** ES modules. Each file defines one global IIFE:
  `const Foo = (() => { ... return { ... }; })();`. There are no imports/exports.
- Cross-module calls happen at runtime through globals. Optional features are guarded with
  `typeof X !== 'undefined'`; new workspace modules should follow that pattern.
- Top-level `const Foo` bindings are **not** `window.Foo` properties. Never resolve modules
  with `window[name]` (that is why workspace dispatch must keep its explicit `MODULES`
  resolver). Direct `typeof Foo !== 'undefined'` guards are correct.
- Register initialisation in `src/js/main.js` in dependency order.
- Critical template element IDs are asserted in `scripts/check.mjs`; add new IDs there when
  they are part of the shell contract.
- One concern per file, clear names, comments only where intent isn't obvious. Refactor
  foundations rather than layering hacks on top.

## State and persistence

- `State.data.S` is the project model (schema 2). It carries legacy fields (`orient`, `scr`,
  `nodes`, `pages`, `cur`, `ufiles`) plus newer `name`, `version`, `board`, `settings`,
  `styles`, `connections` (Interface Builder), `assets`, `files`.
- Saved v1 projects and `.cyd`/project JSON must keep loading. Extend
  `State.migrate()`/`State.normalize()` instead of assuming the new shape. Bump the schema
  version for any model change and write the migration.
- `State.data` also holds undo/redo JSON stacks, selection, `fitMode`, clipboard and
  `problems`. `State.commit()` is the model-change boundary. All views read from and write to
  the model through it; selection and undo/redo are shared across views.
- `Projects` persists to localStorage (`cyd-projects`, `cyd-project:<id>`, `cyd-current`)
  and mirrors projects/drafts/snapshots through `Store` into IndexedDB; `Images` keeps image
  data URLs; `Split` persists layout under `cyd-layout-v2`. Any storage move must migrate
  existing localStorage projects, not orphan them.
- Startup must stay on Home with no open project (`currentId = null`). Restoring the last
  `cyd-current` project before the user opens it lets an early Canvas autosave overwrite the
  real project with the default in-memory model. `Store.putProject()` may be coalesced;
  `Store.putProjectNow()` is the immediate path used when localStorage is full.

## Generated Python and file ownership

- Generated Python contract: `main.py`, `lv_config.py`, `ui.py`, `fx.py`, `media.py`,
  `scr_<name>.py`, `assets.py`, `app.py`. `codegen/python-generator.js` generates Python; it is
  not imported by Python.
- Display bring-up is fragile: `lv_config.py` owns the only LVGL tick
  (`task_handler.TaskHandler()`), so `main.py` must never start `lv_utils.event_loop`.
  Keep `display.init(1)` before rotation/power/backlight, and keep ST7789 `SLPOUT`
  before `DISPON`. Hardware profile selection must clear the legacy `cyd-board`
  controller override so an ST7789 profile really generates `st7789.py`.
- `scr_*.py` and `assets.py` are regenerated. `app.py` and extra user `.py` files are
  user-owned and must never be overwritten.
- The Interface Builder adds `ib.py`, `ib_wire.py` and one hand-written, never-overwritten
  `ctl_<screen>.py` per screen. `ib_wire.py` is regenerated from `S.connections`; controllers
  are user-owned. There is no compiled logic file: the old node/graph `LogicCompiler`,
  `logic_gen.py` and `S.logic` were removed. Generated code must never be injected into
  `app.py` or into `ctl_*.py`.
- MicroPython function objects have no `__dict__`: never attach markers such as
  `fn._ib_action` to them. `@action` keeps its registry in `_ACTIONS` inside `ib.py`.

## Shell / workspaces

- The IDE shell is `#editor[data-workspace=…]` plus `.ws-view[data-ws=…]`. Workspaces:
  `design`, `storyboard`, `code`, `assets`, `hardware`, `run`, `project`.
- `Workspaces.renderFor()` calls optional globals `CodeWorkspace`, `IBStoryboard`,
  `AssetManager`, `Hardware`, `Simulator`, `ProjectPanel`. Keep new dispatches guarded the
  same way. `IBStoryboard` is the Screens workspace; the old node/graph logic view is gone.
- `Split` owns all resizable panes. Every pane's content must react to size changes
  (ResizeObserver), including artboard fit, editors, storyboard canvas, and the simulator. `Tabs.PANELS`
  maps dock tab IDs to panels (currently `1–7`; `t8`/Problems exists in the template but has no
  mapping yet). Add a mapping when adding a dock tab.
- Hidden workspace views measure as 0px. After switching views/showing the editor, call
  `Canvas.scheduleFit()` (see `Projects.showEditor()` and `Workspaces.renderFor()`).

## Vendor / network

- `src/vendor/codemirror.js` is a prebuilt minified IIFE exposing `window.CM`; `xterm.js`
  and `addon-fit.js` are likewise generated. Do not hand-edit them; rebuild externally and
  replace the file. Use CodeMirror for the code editor (already vendored); don't write a
  custom one.

## Product pillars (status in docs/ROADMAP.md)

1. Workspace shell: reusable pane/dock system, presets (Design, Code, Logic, Debug, Split),
   focus mode, persisted layout, command palette, quick-open (Ctrl+P).
2. Project model: virtual file system with generated/hybrid/user-owned badges, autosave and
   recovery, File System Access folder open/save, zip/JSON export, named snapshots with diff and
   restore, shared undo/redo.
3. Code editor: multi-file tabs, project-aware completion (IDs, screens, handlers, variables,
   fx/ui/media/LVGL APIs), go-to-definition, rename, quick fixes, diagnostics, Problems panel.
4. Logic: visual event -> action graph, typed validated connections, variables and bindings,
   Play-mode execution with trace, compiled to readable MicroPython.
5. Run/debug: simulator with virtual hardware, logic debugger, Web Serial REPL (xterm),
   device file manager, incremental deploy, device tracebacks mapped to source lines.
6. Hardware: board profiles, pin map and conflicts, touch calibration wizard, peripheral catalog.
7. Assets: asset manager with memory budgets, fonts, conversion settings.
8. Visual editor: full LVGL widget set, styles/themes, components, containers.
9. Onboarding: templates, walkthrough, offline docs, accessibility, polish.

## Working method

- Work ONE phase at a time. Read `docs/ROADMAP.md` first and update its checklist and
  decisions log as you go. Never start the next phase before finishing the current one.
- Verify for real: `npm test` only syntax-checks, so also open the built artifact in Chrome.
  Resize panes aggressively, round-trip edits across views, reload to check persistence, load an
  old v1 project, and deploy a generated project and inspect it.
- Commit at the end of each completed subtask with a small, descriptive message.
- If something isn't exactly feasible (e.g. running real MicroPython/LVGL in the browser), use
  the closest practical equivalent and say so explicitly, including what you substituted and why.
- Prefer deciding over asking. Ask only if something is truly ambiguous.
- End every phase with a report: what changed, what was substituted or skipped and why, known
  limitations, and the next step.

## Stale documentation

- `README.md` predates the workspace shell (it still describes Insert/Style/Layers) and
  references `docs/FEATURE_ANALYSIS.md`, which does not exist. Trust `src/manifest.json`,
  `scripts/check.mjs`, and the current `src/` over the README's layout/UI sections.