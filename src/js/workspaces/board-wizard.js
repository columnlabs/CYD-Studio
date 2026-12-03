/**
 * Board Setup wizard: guided detection of a connected board.
 * Reuses Serial module for connection, raw REPL, and hard reset.
 */
const BoardWizard = (() => {
  let state; // { step, probe, candidates, currentIdx, variant, results, closed, renamed }

  const esc = (v) => Utils.esc(String(v ?? ''));
  const ROTATIONS = ['0x60', '0xA0', '0x00', '0xC0', '0x40', '0x80'];

  const openModal = (title, bodyHtml, footHtml) => {
    const body = document.createElement('div');
    body.innerHTML = bodyHtml;
    const foot = document.createElement('div');
    foot.innerHTML = footHtml;
    if (typeof Modal !== 'undefined' && Modal.open) {
      Modal.open({ title, body, foot, onClose: () => { if (state) cleanup(); } });
    }
  };

  const closeModal = () => {
    if (typeof Modal !== 'undefined' && Modal.close) Modal.close();
    state = undefined;
  };

  const cleanup = async () => {
    if (!state) return;
    if (state.renamed) {
      try {
        await Serial.rawExec("import os; os.rename('main.py.cydwiz', 'main.py')");
      } catch { /* ignore */ }
    }
    try { await Serial.leaveRaw(); } catch { /* ignore */ }
    try { await Serial.hardReset(); } catch { /* ignore */ }
    state = undefined;
  };

  const body = () => document.querySelector('#modal-body');
  const foot = () => document.querySelector('#modal-foot');
  const setBody = (html) => { const b = body(); if (b) b.innerHTML = html; };
  const setFoot = (html) => { const f = foot(); if (f) f.innerHTML = html; };

  const checkClosed = () => state && state.closed;

  // --- Probe script ---
  const buildProbeScript = () => `
import gc, os, sys, machine
gc.collect()
print('UNAME:', os.uname())
print('CHIP:', machine.chip_id() if hasattr(machine,'chip_id') else 'n/a')
print('FREE:', gc.mem_free())
print('LV_CONFIG:', 'lv_config' in sys.modules)
try:
    import esp
    print('FLASH:', esp.flash_size())
except: print('FLASH: n/a')
try:
    import esp32
    print('PSRAM:', esp32.idf_heap_info(esp32.HEAP_SPIRAM))
except: print('PSRAM: n/a')
`;

  // --- Per-variant display test script ---
  const buildTestScript = (board, variant) => {
    const cfg = board.display;
    const pins = BoardRegistry.studioPins(board);
    const driver = cfg.driver;
    const className = driver === 'st7789' ? 'ST7789' : 'ILI9341';
    const ORDER = variant.bgr ? `${driver}.BYTE_ORDER_BGR` : `${driver}.BYTE_ORDER_RGB`;
    const W = variant.rot === '0x60' || variant.rot === '0xA0' ? 320 : 240;
    const H = variant.rot === '0x60' || variant.rot === '0xA0' ? 240 : 320;
    const rotLine = driver === 'ili9341' ? `d._ORIENTATION_TABLE = (${variant.rot}, 0x0, 0x0, 0x0)` : '';
    return `
import gc, sys, time, machine, lcd_bus, lvgl as lv
import ${driver}
gc.collect()
try:
    spi = machine.SPI.Bus(host=1, mosi=${pins.tft_mosi}, miso=${pins.tft_miso}, sck=${pins.tft_sck})
    bus = lcd_bus.SPIBus(spi_bus=spi, freq=24000000, dc=${pins.tft_dc}, cs=${pins.tft_cs})
    fb = bus.allocate_framebuffer(28800, lcd_bus.MEMORY_INTERNAL | lcd_bus.MEMORY_DMA)
    d = ${driver}.${className}(data_bus=bus, display_width=${W}, display_height=${H}, frame_buffer1=fb,
        backlight_pin=${pins.tft_bl}, backlight_on_state=${driver}.STATE_PWM,
        color_space=lv.COLOR_FORMAT.RGB565, color_byte_order=${ORDER}, rgb565_byte_swap=${variant.swap})
    d.init(1)
    ${rotLine}
    d.set_rotation(lv.DISPLAY_ROTATION._0)
    d.set_power(True)
    d.set_backlight(100)
    scr = lv.screen_active()
    for c in (0xFF0000, 0x00FF00, 0x0000FF, 0xFFFFFF):
        scr.set_style_bg_color(lv.color_hex(c), 0)
        lv.refr_now(None)
        t = time.ticks_ms()
        while time.ticks_diff(time.ticks_ms(), t) < 600:
            lv.timer_handler(); time.sleep_ms(5)
    print('DISPLAY_OK free', gc.mem_free())
except Exception as e:
    sys.print_exception(e)
    print('FREE_AT_FAIL', gc.mem_free())
`;
  };

  // --- Flow steps ---
  const start = async () => {
    state = { step: 1, cancelled: false, probe: null, candidates: [], currentIdx: 0, variant: { bgr: false, swap: 1, rot: '0x60' }, closed: false, renamed: false };
    openModal('Board Setup', `
      <p>Connect your board via USB. The wizard will probe it and test display configs.</p>
      <div id="bw-status" style="margin:12px 0;color:var(--mute);font-size:13px">Checking Web Serial support…</div>
    `, `<button class="tutorial-btn tutorial-btn-quiet" id="bw-cancel">Cancel</button>`);
    document.getElementById('bw-cancel').onclick = () => { state.cancelled = true; cleanup(); };

    if (!navigator.serial) {
      setBody(`<p><b>Chromium required.</b> Web Serial is not available in this browser. Use Chrome or Edge, or select a board manually in the Hardware tab.</p>`);
      setFoot(`<button class="tutorial-btn tutorial-btn-primary" id="bw-manual">Select manually</button><button class="tutorial-btn tutorial-btn-quiet" id="bw-cancel">Cancel</button>`);
      document.getElementById('bw-manual').onclick = () => { cleanup(); if (typeof Workspaces !== 'undefined') Workspaces.activate('hardware'); };
      document.getElementById('bw-cancel').onclick = cleanup;
      return;
    }

    // Check for leftover main.py.cydwiz
    try {
      const out = await Serial.rawExec("import os; print('HAS_MAIN:', 'main.py' in os.listdir()); print('HAS_PATCH:', 'main.py.cydwiz' in os.listdir())");
      if (out.includes('HAS_MAIN: False') && out.includes('HAS_PATCH: True')) {
        await Serial.rawExec("import os; os.rename('main.py.cydwiz', 'main.py')");
        Utils.st('Restored main.py from main.py.cydwiz');
      }
    } catch { /* ignore */ }

    setBody(`<p>Click Connect and select your board's serial port.</p><div id="bw-status" style="margin:12px 0;color:var(--mute);font-size:13px">Waiting…</div>`);
    setFoot(`<button class="tutorial-btn tutorial-btn-primary" id="bw-connect">Connect</button><button class="tutorial-btn tutorial-btn-quiet" id="bw-cancel">Cancel</button>`);
    document.getElementById('bw-cancel').onclick = () => { state.cancelled = true; cleanup(); };
    document.getElementById('bw-connect').onclick = async () => {
      try {
        await Serial.connect();
        // Clean boot: check main.py and rename if exists
        const mainCheck = await Serial.rawExec("import os; print('MAIN:', 'main.py' in os.listdir())");
        if (mainCheck.includes('MAIN: True')) {
          await Serial.rawExec("import os; os.rename('main.py', 'main.py.cydwiz')");
          state.renamed = true;
        }
        await Serial.hardReset();
        await Serial.bootInterruptBurst(2500);
        await Serial.enterRaw();
        await probe();
      } catch (e) {
        setBody(`<p>Connect failed: ${esc(e?.message || e)}</p>`);
        setFoot(`<button class="tutorial-btn tutorial-btn-primary" id="bw-retry">Retry</button><button class="tutorial-btn tutorial-btn-quiet" id="bw-cancel">Cancel</button>`);
        document.getElementById('bw-retry').onclick = start;
        document.getElementById('bw-cancel').onclick = cleanup;
      }
    };
  };

  const probe = async () => {
    if (checkClosed()) return;
    try {
      const out = await Serial.rawExec(buildProbeScript());
      state.probe = out;
      const uname = (out.match(/UNAME: (.+)/) || [])[1] || '';
      const chip = (out.match(/CHIP: (.+)/) || [])[1] || '';
      const isS3 = /S3/i.test(uname) || /S3/i.test(chip);

      setBody(`<p>Probe result:</p><details open><summary>Full output</summary><pre style="font-size:11px;background:var(--panel-2);padding:8px;border-radius:6px;overflow:auto">${esc(out)}</pre></details>
        <p style="margin-top:8px">Chip family: <b>${isS3 ? 'ESP32-S3' : 'ESP32'}</b></p>`);

      const reg = (typeof BoardRegistry !== 'undefined') ? BoardRegistry.all() : [];
      let candidates = reg.filter((b) => {
        if (b.id === 'CUSTOM') return false;
        if (!b.display || b.display.bus !== 'SPI') return false;
        if (b.display.driver !== 'ili9341' && b.display.driver !== 'st7789') return false;
        if (isS3) return b.chip === 'ESP32-S3';
        return b.chip === 'ESP32';
      });
      candidates.sort((a, b) => a.popularity - b.popularity);
      // Add CUSTOM last
      const custom = BoardRegistry.byId('CUSTOM');
      if (custom) candidates.push(custom);

      state.candidates = candidates;
      state.currentIdx = 0;
      state.variant = { bgr: candidates[0]?.display?.invert || false, swap: 1, rot: candidates[0]?.display?.rot || '0x60' };

      setFoot(`<button class="tutorial-btn tutorial-btn-primary" id="bw-next">Start display test</button><button class="tutorial-btn tutorial-btn-quiet" id="bw-cancel">Cancel</button>`);
      document.getElementById('bw-cancel').onclick = () => { state.cancelled = true; cleanup(); };
      document.getElementById('bw-next').onclick = () => runDisplayTest();
    } catch (e) {
      setBody(`<p>Probe failed: ${esc(e?.message || e)}</p><p style="color:var(--mute);font-size:12px">The board may need MicroPython flashed. Use the manual selection path.</p>`);
      setFoot(`<button class="tutorial-btn tutorial-btn-primary" id="bw-manual">Select manually</button><button class="tutorial-btn tutorial-btn-quiet" id="bw-cancel">Cancel</button>`);
      document.getElementById('bw-manual').onclick = () => { cleanup(); if (typeof Workspaces !== 'undefined') Workspaces.activate('hardware'); };
      document.getElementById('bw-cancel').onclick = cleanup;
    }
  };

  const getCurrentVariant = () => state.variant || { bgr: false, swap: 1, rot: '0x60' };
  const nextRotation = (rot) => {
    const i = ROTATIONS.indexOf(rot);
    return ROTATIONS[(i + 1) % ROTATIONS.length];
  };

  const runDisplayTest = async () => {
    if (checkClosed()) return;
    if (state.currentIdx >= state.candidates.length) {
      showResult(null);
      return;
    }
    const board = state.candidates[state.currentIdx];
    const variant = getCurrentVariant();

    setBody(`<p>Testing: <b>${esc(board.name)}</b> (variant: bgr=${variant.bgr}, swap=${variant.swap}, rot=${variant.rot})</p>
      <p style="color:var(--mute);font-size:12px">Config ${state.currentIdx + 1} of ${state.candidates.length}</p>
      <div id="bw-status" style="margin:12px 0;color:var(--mute);font-size:13px">Running display test…</div>`);
    setFoot(`<button class="tutorial-btn tutorial-btn-quiet" id="bw-stop">Stop</button>`);
    document.getElementById('bw-stop').onclick = () => { state.cancelled = true; cleanup(); };

    const testScript = buildTestScript(board, variant);
    try {
      await Serial.hardReset();
      await Serial.bootInterruptBurst(2500);
      await Serial.enterRaw();
      const out = await Serial.rawExec(testScript);
      if (checkClosed()) return;
      const hasMemError = out.includes('MemoryError');
      setBody(`<p>Display test for <b>${esc(board.name)}</b> (bgr=${variant.bgr}, swap=${variant.swap}, rot=${variant.rot})</p>
        <details open><summary>Full device output</summary><pre style="font-size:11px;background:var(--panel-2);padding:8px;border-radius:6px;overflow:auto">${esc(out)}</pre></details>
        ${hasMemError ? `<p style="color:#f87171"><b>MemoryError</b> - free heap: see output above. Try a different config or board.</p>` : ''}`);
      setFoot(`
        <button class="tutorial-btn tutorial-btn-primary" id="bw-looks-good">Looks normal</button>
        <button class="tutorial-btn tutorial-btn-secondary" id="bw-colors-wrong">Colors wrong</button>
        <button class="tutorial-btn tutorial-btn-secondary" id="bw-mirrored">Mirrored/rotated</button>
        <button class="tutorial-btn tutorial-btn-quiet" id="bw-garbled">Garbled</button>
        <button class="tutorial-btn tutorial-btn-quiet" id="bw-blank">Blank</button>
        <button class="tutorial-btn tutorial-btn-quiet" id="bw-stop">Stop</button>
      `);
      document.getElementById('bw-looks-good').onclick = () => { state.winner = board; state.winnerVariant = variant; showTouchStep(board); };
      document.getElementById('bw-colors-wrong').onclick = () => { state.variant.bgr = !variant.bgr; runDisplayTest(); };
      document.getElementById('bw-mirrored').onclick = () => { state.variant.rot = nextRotation(variant.rot); runDisplayTest(); };
      document.getElementById('bw-garbled').onclick = () => { state.variant.swap = variant.swap === 1 ? 0 : 1; runDisplayTest(); };
      document.getElementById('bw-blank').onclick = () => { state.currentIdx++; state.variant = { bgr: false, swap: 1, rot: '0x60' }; runDisplayTest(); };
      document.getElementById('bw-stop').onclick = () => { state.cancelled = true; cleanup(); };
    } catch (e) {
      if (checkClosed()) return;
      const out = e?.raw || e?.message || String(e);
      const hasMemError = out.includes('MemoryError');
      setBody(`<p>Test failed for <b>${esc(board.name)}</b>: ${esc(e?.message || e)}</p>
        <details open><summary>Full device output</summary><pre style="font-size:11px;background:var(--panel-2);padding:8px;border-radius:6px;overflow:auto">${esc(out)}</pre></details>
        ${hasMemError ? `<p style="color:#f87171"><b>MemoryError</b> - free heap: see output above.</p>` : ''}`);
      setFoot(`<button class="tutorial-btn tutorial-btn-primary" id="bw-next">Try next</button><button class="tutorial-btn tutorial-btn-quiet" id="bw-stop">Stop</button>`);
      document.getElementById('bw-next').onclick = () => { state.currentIdx++; state.variant = { bgr: false, swap: 1, rot: '0x60' }; runDisplayTest(); };
      document.getElementById('bw-stop').onclick = () => { state.cancelled = true; cleanup(); };
    }
  };

  const showTouchStep = async (board) => {
    if (checkClosed()) return;
    const touchOptions = board.touch || [];
    const hasRealTouch = touchOptions.some(t => t.type !== 'none');
    if (!hasRealTouch) {
      showResult(board);
      return;
    }
    const types = [...new Set(touchOptions.map(t => t.type))].filter(t => t !== 'none');
    const defaultType = types[0] || 'resistive';
    setBody(`<p>Display OK for <b>${esc(board.name)}</b>.</p>
      <p>Select touch type:</p>
      <select id="bw-touch-type">
        ${types.map(t => `<option value="${t}"${t === defaultType ? ' selected' : ''}>${t.charAt(0).toUpperCase() + t.slice(1)}</option>`).join('')}
        <option value="none">None / Skip</option>
      </select>
      <p style="color:var(--mute);font-size:12px;margin-top:8px">On-device touch test is not yet implemented; selection will be saved for codegen.</p>`);
    setFoot(`<button class="tutorial-btn tutorial-btn-primary" id="bw-touch-save">Save & Continue</button><button class="tutorial-btn tutorial-btn-quiet" id="bw-cancel">Cancel</button>`);
    document.getElementById('bw-touch-save').onclick = () => {
      state.winnerTouch = document.getElementById('bw-touch-type').value;
      showResult(board);
    };
    document.getElementById('bw-cancel').onclick = () => { state.cancelled = true; cleanup(); };
  };

  const showResult = (board) => {
    if (!board) {
      setBody(`<p>No working config found. Try the Custom board path or check your wiring.</p>`);
      setFoot(`<button class="tutorial-btn tutorial-btn-primary" id="bw-manual">Select manually</button><button class="tutorial-btn tutorial-btn-quiet" id="bw-cancel">Cancel</button>`);
      document.getElementById('bw-manual').onclick = () => { cleanup(); if (typeof Workspaces !== 'undefined') Workspaces.activate('hardware'); };
      document.getElementById('bw-cancel').onclick = cleanup;
      return;
    }
    const variant = state.winnerVariant || { bgr: false, swap: 1, rot: board.display.rot || '0x60' };
    const touchType = state.winnerTouch || board.touch[0]?.type || 'none';
    setBody(`<p><b>Board detected:</b> ${esc(board.name)}</p>
      <p>Driver: ${esc(board.display.driver)} | Rotation: ${esc(variant.rot)} | BGR: ${variant.bgr} | Swap: ${variant.swap} | Touch: ${esc(touchType)}</p>
      <p style="color:var(--mute);font-size:12px;margin-top:8px">In future projects, select: ${esc(board.name)} / ${esc(board.display.driver)} / ${esc(variant.rot)} / ${esc(touchType)}</p>`);
    setFoot(`<button class="tutorial-btn tutorial-btn-primary" id="bw-save">Save to project</button><button class="tutorial-btn tutorial-btn-quiet" id="bw-cancel">Cancel</button>`);
    document.getElementById('bw-cancel').onclick = cleanup;
    document.getElementById('bw-save').onclick = () => {
      const S = State.data.S;
      if (S && S.board) {
        S.board.profile = board.id;
        S.board.pins = BoardRegistry.studioPins(board);
        S.board.controller = board.display.driver;
        S.board.rot = variant.rot;
        S.board.bgr = variant.bgr ? 1 : 0;
        S.board.swap = variant.swap;
        S.board.touch = touchType;
        S.board.configured = true;
        State.commit();
      }
      if (typeof Board !== 'undefined' && Board.settings) {
        Board.settings.override = 0;
        Board.settings.ctrl = board.display.driver;
        Board.settings.rot = variant.rot;
      }
      if (typeof Status !== 'undefined') Status.setBoard(board.id);
      Utils.st('Board saved: ' + board.name);
      cleanup();
      if (typeof Workspaces !== 'undefined') Workspaces.activate('hardware');
    };
  };

  const launch = () => start();

  return { launch };
})();
if (typeof window !== 'undefined') window.BoardWizard = BoardWizard;