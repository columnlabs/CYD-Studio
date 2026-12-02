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
  'scr', 'cl', 'ov', 'insp', 'code', 'layers', 'pages', 'expcyd-top', 'output',
  'cmd', 'command-palette', 'palette-input', 'context-menu', 'layer-filter',
  'grid-toggle', 'zoom-fit', 'save-state', 'orient-toggle', 'drawer-toggle', 'connect-btn',
  'expcyd', 'impcyd', 'cydin', 'deploy-board', 'project-title', 'cursor-coords',
  't8', 'problems', 'code-editor-host', 'file-tree', 'sim-screen',
  'sb-canvas', 'sb-nodes', 'sb-edges', 'sb-inspector',
  'ib-run-btn', 'ib-run-status', 'ib-run-traces',
  'board-list', 'asset-list', 'snapshot-list', 'project-settings',
  'template-gallery', 'quick-open', 'modal-root'
]) {
  if (!html.includes(`id="${id}"`)) problems.push(`missing element #${id}`);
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
if (!html.includes('recoverList')) {
  problems.push('project list must recover orphaned cyd-project records');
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
