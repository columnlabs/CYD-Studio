/** Sanity checks for the generated single-file artifact. */
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = await readFile(join(ROOT, 'dist/CYD Studio.html'), 'utf8');
const problems = [];

if (html.includes('<!-- INLINE_CSS -->') || html.includes('<!-- INLINE_JS -->')) {
  problems.push('unresolved inline marker');
}
if (!html.startsWith('<!DOCTYPE html>')) problems.push('missing document type');
for (const id of [
  'home', 'home-new', 'home-projects', 'home-import-input', 'editor', 'home-btn',
  'scr', 'cl', 'ov', 'insp', 'layers', 'pages', 'expcyd-top', 'output',
  'cmd', 'command-palette', 'palette-input', 'context-menu', 'layer-filter',
  'grid-toggle', 'zoom-fit', 'save-state', 'orient-toggle', 'drawer-toggle', 'connect-btn',
  'project-title', 'cursor-coords', 'code-editor-host', 'file-tree', 'sim-screen',
  'sb-canvas', 'sb-nodes', 'sb-edges', 'sb-inspector',
  'ib-run-btn', 'ib-run-status', 'ib-run-traces',
  'board-list', 'asset-list', 'snapshot-list', 'project-settings',
  'template-gallery', 'quick-open', 'modal-root',
  'sync-state', 'sync-files', 'sync-force', 'run-stop', 'term-wrap', 'term', 'cout'
]) {
  if (!html.includes(`id="${id}"`)) problems.push(`missing element #${id}`);
}

// The bottom dock is console-only; file browsing/editing lives in Code.
for (const id of ['t1', 't6', 't8', 'fsel', 'appw', 'pjt', 'mainpy', 'asp', 'cfg', 'problems']) {
  if (html.includes(`id="${id}"`)) problems.push(`bottom dock still contains #${id}`);
}
if (html.includes('height:calc(var(--dock-h')) {
  problems.push('terminal must not use an inline dock-height calculation');
}
if (html.includes('id="term-wrap" style=')) {
  problems.push('terminal wrapper must be sized by flex/grid, not inline styles');
}
if (!html.includes('data-ws="storyboard"')) problems.push('missing storyboard workspace');
if (!html.includes('data-panel-body=')) problems.push('missing sidebar panels');
if (html.includes('Guide.init')) problems.push('stale guide bootstrap');

const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
if (!script) problems.push('missing inlined script');
else new Function(script); // syntax only

// Generated display bring-up: TaskHandler in lv_config.py must be the only LVGL
// loop, and the panel must be initialised before rotation/power/backlight.
if (html.includes('lv_utils.event_loop')) {
  problems.push('generated main.py starts a second LVGL loop');
}
const boardStart = html.indexOf('DISPLAY_WIDTH = const(');
const boardEnd = html.indexOf('task_handler.TaskHandler()', boardStart);
if (boardStart >= 0 && boardEnd > boardStart) {
  const board = html.slice(boardStart, boardEnd);
  const initAt = board.indexOf('display.init(1)');
  const rotationAt = board.indexOf('display.set_rotation(');
  if (initAt < 0 || rotationAt < 0 || initAt > rotationAt) {
    problems.push('lv_config.py must call display.init(1) before set_rotation');
  }
}
const st7789Start = html.indexOf('ST7789_INIT:');
const st7789End = html.indexOf('`,', st7789Start);
if (st7789Start >= 0 && st7789End > st7789Start) {
  const sequence = html.slice(st7789Start, st7789End);
  const sleepOut = sequence.lastIndexOf('self.set_params(_SLPOUT)');
  const displayOn = sequence.lastIndexOf('self.set_params(_DISPON)');
  if (sleepOut > displayOn) problems.push('ST7789 init must exit sleep before display-on');
}

// MicroPython function objects do not support arbitrary attributes.
if (html.includes('fn._ib_action')) {
  problems.push('ib.py must not set attributes on a function (MicroPython has no function __dict__)');
}

// Top-level modules are `const`, so `window[module]` is always undefined.
if (html.includes('window[module]')) {
  problems.push('workspace dispatch must resolve const globals, not window properties');
}
if (!html.includes('Projects.scheduleAutosave')) {
  problems.push('State.commit must schedule a project autosave');
}

// Connection kind only has two choices; keep it a radio group so both options
// are readable at a glance (especially during the tutorial).
if (!html.includes('class="ib-radio-group"') || !html.includes('name="ibp-kind"')) {
  problems.push('connection popover must use an Action/Outlet radio group');
}
if (html.includes('id="ibp-kind"')) {
  problems.push('connection popover must not fall back to an Action/Outlet select');
}

// The tutorial must reuse mask holes and coalesce updates; otherwise its
// MutationObserver reacts to its own writes and spins every frame.
if (!html.includes('syncMaskHoles') || !html.includes('scheduleUpdate')) {
  problems.push('tutorial overlay must cache layout and coalesce updates');
}
// Late tutorial steps run without dimming/cutouts, and the outlet step must
// explicitly call out the OUTLET choice in the connection popover.
if (!html.includes('spotlight: false')) {
  problems.push('tutorial steps after the outlet step must disable the spotlight');
}
if (!html.includes('tutorial-hint') || !html.includes('select OUTLET')) {
  problems.push('the outlet tutorial step must emphasize selecting OUTLET');
}
if (html.includes('stepIndex = phase.dropBackStep')) {
  problems.push('tutorial dropBackStep must assign the returned step index');
}
if (!html.includes('recoverList')) {
  problems.push('project list must recover orphaned cyd-project records');
}

// Empty storage must stay empty. Home renders an in-memory default model, so
// autosave must never persist it as a project or as a legacy blob.
if (html.includes("localStorage.setItem('cyd-studio'")) {
  problems.push('autosave must not persist the in-memory Home default as a project');
}
if (!html.includes('isPristineLegacy')) {
  problems.push('legacy migration must discard the pristine default project blob');
}
if (!html.includes('id="home-empty"') || !html.includes('No projects here')) {
  problems.push('home must render an empty-projects state');
}

// Board files that are not part of the frozen framework must be deployed too.
if (!html.includes("files.push(['st7789.py'")) {
  problems.push('deployment must ship st7789.py when the board uses ST7789');
}
if (!html.includes("'_st7789_init_type1.py'")) {
  problems.push('deployment must ship the ST7789 init module used by display.init(1)');
}
if (!html.includes('Serial.hardReset')) {
  problems.push('IB Run must hard-reset the board after deploying');
}

if (!html.includes('<style>')) problems.push('missing inlined stylesheet');

if (problems.length) {
  console.error('FAILED:', problems.join('; '));
  process.exitCode = 1;
} else {
  console.log('Artifact checks passed.');
}
