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

// Task 8 checks
// board-wizard.js must not contain hardcoded ili9341.ILI9341, d.fill, or state = null
if (html.includes('ili9341.ILI9341(')) {
  problems.push('board-wizard.js must not hardcode ili9341.ILI9341(');
}
// Check for d.fill( specifically in board-wizard context (exclude vendor minified code)
const wizardMatch = html.match(/const BoardWizard = \(\(\) => \{[\s\S]*?\}\)\(\);/);
if (wizardMatch && wizardMatch[0].includes('d.fill(')) {
  problems.push('board-wizard.js must not use d.fill()');
}
if (html.includes('state = null')) {
  problems.push('board-wizard.js must not set state = null (use state.closed = true)');
}

// board-wizard.js must contain key strings
if (!html.includes('main.py.cydwiz')) {
  problems.push('board-wizard.js must reference main.py.cydwiz for clean-boot logic');
}
if (!html.includes('allocate_framebuffer')) {
  problems.push('board-wizard.js must use lcd_bus.allocate_framebuffer');
}
if (!html.includes('bootInterruptBurst')) {
  problems.push('board-wizard.js must call Serial.bootInterruptBurst');
}

// serial.js must contain exact raw REPL banner text
if (!html.includes('raw REPL; CTRL-B to exit')) {
  problems.push('serial.js must wait for "raw REPL; CTRL-B to exit" banner');
}

// BoardRegistry validation (evaluate in new Function)
try {
  const regMatch = html.match(/const BoardRegistry = \(\(\) => \{[\s\S]*?\}\)\(\);/);
  if (!regMatch) {
    problems.push('BoardRegistry module not found in artifact');
  } else {
    const regScript = regMatch[0];
    // The script is: const BoardRegistry = (() => { ... })();
    // We need to evaluate it and get the return value of the IIFE.
    const BoardRegistry = new Function(regScript + ' return BoardRegistry;')();
    const boards = BoardRegistry.BOARDS;
    if (!Array.isArray(boards)) {
      problems.push('BoardRegistry.BOARDS must be an array');
    } else {
      if (boards.length > 8) {
        problems.push(`BoardRegistry.BOARDS length ${boards.length} must be <= 8`);
      }
      for (const b of boards) {
        if (b.display?.bus === 'SPI') {
          const pins = b.display.pins || {};
          if (pins.tft_mosi === undefined) problems.push(`Board ${b.id} missing tft_mosi`);
          if (pins.tft_cs === undefined) problems.push(`Board ${b.id} missing tft_cs`);
          if (pins.tft_dc === undefined) problems.push(`Board ${b.id} missing tft_dc`);
          if (pins.tft_bl === undefined) problems.push(`Board ${b.id} missing tft_bl`);
        }
      }
      // NiceMCU-32S-DEV 2.8 IPS: ST7789 SPI + CST816D I2C, GPIO12 is DC so MISO must be unused (-1).
      const nice = boards.find((b) => b.id === 'NICEMCU-32S-DEV-2.8IPS');
      if (!nice) problems.push('BoardRegistry is missing NICEMCU-32S-DEV-2.8IPS');
      else {
        const np = nice.display.pins;
        if (nice.display.driver !== 'st7789' || np.tft_dc !== 12 || np.tft_miso !== -1 || np.tft_bl !== 25 || np.tft_rst !== 2) problems.push('NiceMCU display pins/driver do not match include/nicemcu/board_config.h');
        const nt = (nice.touch || [])[0] || {};
        if (nt.controller !== 'CST816D' || nt.pins?.touch_sda !== 33 || nt.pins?.touch_scl !== 32 || nt.address !== 0x15) problems.push('NiceMCU touch must be CST816D on I2C SDA33/SCL32 @0x15');
      }
      // Check alias resolution
      const byId = BoardRegistry.byId;
      const resolved = byId('ESP32-2432S028');
      if (!resolved) {
        problems.push('BoardRegistry.byId("ESP32-2432S028") must resolve via ALIASES');
      }
    }
  }
} catch (e) {
  problems.push('BoardRegistry evaluation failed: ' + e.message);
}

if (!html.includes('cst816dCode') || !html.includes('class _Touch(cst816s.CST816S)') || !html.includes('self.auto_sleep = False')) {
  problems.push('Board.generate must emit CST816D capacitive touch code');
}

// Generated lv_config for unsupported driver must not contain ILI9341(
if (html.includes("driver 'unsupported'") || html.includes('Unsupported display driver')) {
  if (html.includes('ILI9341(')) {
    problems.push('generated lv_config for unsupported driver must not contain ILI941(');
  }
}

if (!html.includes('<style>')) problems.push('missing inlined stylesheet');


// Wizard/serial safety nets (see tools/sim-test for the behavioural tests).
for (const needle of ['bootInterruptBurst', 'resetToRaw', 'connectToRaw', 'enterRawReliable', 'isConnected']) {
  if (!/return \{[\s\S]*?\n  \};\n\}\)\(\);/.test(html) || !html.includes(needle)) problems.push('Serial is missing ' + needle);
}
if (!/Serial\.resetToRaw\(/.test(html)) problems.push('board wizard must reset through Serial.resetToRaw');
if (!/onClose: \(\) => \{ teardown\(s\); \}/.test(html)) problems.push('board wizard must clean up via Modal onClose');
if (/const cfg = settings\.override/.test(html)) problems.push('Board.generate must read per-project S.board');

if (problems.length) {
  console.error('FAILED:', problems.join('; '));
  process.exitCode = 1;
} else {
  console.log('Artifact checks passed.');
}