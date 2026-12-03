/**
 * Board Setup wizard: guided detection of a connected board.
 * Reuses Serial module for connection, raw REPL, and hard reset.
 */
const BoardWizard = (() => {
  let state = null; // { step, probe, candidates, currentIdx, results, cancelled }

  const esc = (v) => Utils.esc(String(v ?? ''));

  const openModal = (title, bodyHtml, footHtml) => {
    const body = document.createElement('div');
    body.innerHTML = bodyHtml;
    const foot = document.createElement('div');
    foot.innerHTML = footHtml;
    if (typeof Modal !== 'undefined' && Modal.open) {
      Modal.open({ title, body, foot });
    }
  };

  const closeModal = () => {
    if (typeof Modal !== 'undefined' && Modal.close) Modal.close();
    state = null;
  };

  const body = () => document.querySelector('#modal-body');
  const foot = () => document.querySelector('#modal-foot');

  const setBody = (html) => { const b = body(); if (b) b.innerHTML = html; };
  const setFoot = (html) => { const f = foot(); if (f) f.innerHTML = html; };

  // Step 1: Connect
  const start = async () => {
    state = { step: 1, cancelled: false, probe: null, candidates: [], currentIdx: 0, answers: [] };
    openModal('Board Setup', `
      <p>Connect your board via USB. The wizard will probe it and test display configs.</p>
      <div id="bw-status" style="margin:12px 0;color:var(--mute);font-size:13px">Checking Web Serial support…</div>
    `, `<button class="tutorial-btn tutorial-btn-quiet" id="bw-cancel">Cancel</button>`);
    document.getElementById('bw-cancel').onclick = () => { state.cancelled = true; closeModal(); };

    if (!navigator.serial) {
      setBody(`<p><b>Chromium required.</b> Web Serial is not available in this browser. Use Chrome or Edge, or select a board manually in the Hardware tab.</p>`);
      setFoot(`<button class="tutorial-btn tutorial-btn-primary" id="bw-manual">Select manually</button><button class="tutorial-btn tutorial-btn-quiet" id="bw-cancel">Cancel</button>`);
      document.getElementById('bw-manual').onclick = () => { closeModal(); if (typeof Workspaces !== 'undefined') Workspaces.activate('hardware'); };
      document.getElementById('bw-cancel').onclick = closeModal;
      return;
    }

    setBody(`<p>Click Connect and select your board's serial port.</p><div id="bw-status" style="margin:12px 0;color:var(--mute);font-size:13px">Waiting…</div>`);
    setFoot(`<button class="tutorial-btn tutorial-btn-primary" id="bw-connect">Connect</button><button class="tutorial-btn tutorial-btn-quiet" id="bw-cancel">Cancel</button>`);
    document.getElementById('bw-cancel').onclick = () => { state.cancelled = true; closeModal(); };
    document.getElementById('bw-connect').onclick = async () => {
      try {
        await Serial.connect();
        setBody(`<p>Connected. Probing board…</p><div id="bw-status" style="margin:12px 0;color:var(--mute);font-size:13px">Interrupting and entering raw REPL…</div>`);
        setFoot(`<button class="tutorial-btn tutorial-btn-quiet" id="bw-cancel">Cancel</button>`);
        document.getElementById('bw-cancel').onclick = () => { state.cancelled = true; closeModal(); };
        await probe();
      } catch (e) {
        setBody(`<p>Connect failed: ${esc(e?.message || e)}</p>`);
        setFoot(`<button class="tutorial-btn tutorial-btn-primary" id="bw-retry">Retry</button><button class="tutorial-btn tutorial-btn-quiet" id="bw-cancel">Cancel</button>`);
        document.getElementById('bw-retry').onclick = start;
        document.getElementById('bw-cancel').onclick = closeModal;
      }
    };
  };

  // Step 2: Probe
  const probe = async () => {
    if (state.cancelled) return;
    try {
      await Serial.interrupt(2);
      await new Promise((r) => setTimeout(r, 1000));
      await Serial.enterRaw();
      // Read uname + chip info
      const probeScript = `import os, sys, machine
print('UNAME:', os.uname())
print('CHIP:', machine.chip_id() if hasattr(machine,'chip_id') else 'n/a')
try:
    import esp
    print('FLASH:', esp.flash_size())
except: print('FLASH: n/a')
try:
    print('MEM:', machine.mem_info())
except: pass
`;
      const out = await Serial.rawExec(probeScript);
      state.probe = out;
      // Parse probe output
      const uname = (out.match(/UNAME: (.+)/) || [])[1] || '';
      const chip = (out.match(/CHIP: (.+)/) || [])[1] || '';
      const flash = (out.match(/FLASH: (.+)/) || [])[1] || '';
      const isS3 = /S3/i.test(uname) || /S3/i.test(chip);
      setBody(`<p>Probe result:</p><pre style="font-size:11px;background:var(--panel-2);padding:8px;border-radius:6px;overflow:auto">${esc(out)}</pre>
        <p style="margin-top:8px">Chip family: <b>${isS3 ? 'ESP32-S3' : 'ESP32'}</b></p>`);

      // Build candidate list from registry, filtered by chip family
      const reg = (typeof BoardRegistry !== 'undefined') ? BoardRegistry.all() : [];
      let candidates = reg.filter((b) => {
        if (isS3) return b.chip === 'ESP32-S3';
        return b.chip === 'ESP32';
      });
      if (candidates.length === 0) candidates = reg.filter((b) => b.id !== 'CUSTOM');
      // Sort by popularity
      candidates.sort((a, b) => a.popularity - b.popularity);
      state.candidates = candidates;
      state.currentIdx = 0;

      setFoot(`<button class="tutorial-btn tutorial-btn-primary" id="bw-next">Start display test</button><button class="tutorial-btn tutorial-btn-quiet" id="bw-cancel">Cancel</button>`);
      document.getElementById('bw-cancel').onclick = () => { state.cancelled = true; closeModal(); };
      document.getElementById('bw-next').onclick = () => runDisplayTest();
    } catch (e) {
      setBody(`<p>Probe failed: ${esc(e?.message || e)}</p><p style="color:var(--mute);font-size:12px">The board may need MicroPython flashed. Use the manual selection path.</p>`);
      setFoot(`<button class="tutorial-btn tutorial-btn-primary" id="bw-manual">Select manually</button><button class="tutorial-btn tutorial-btn-quiet" id="bw-cancel">Cancel</button>`);
      document.getElementById('bw-manual').onclick = () => { closeModal(); if (typeof Workspaces !== 'undefined') Workspaces.activate('hardware'); };
      document.getElementById('bw-cancel').onclick = closeModal;
    }
  };

  // Step 3: Display test
  const runDisplayTest = async () => {
    if (state.cancelled) return;
    if (state.currentIdx >= state.candidates.length) {
      showResult(null);
      return;
    }
    const board = state.candidates[state.currentIdx];
    const cfg = board.display;
    const rot = cfg.rot || '0x60';
    const invert = cfg.invert ? 'True' : 'False';
    const colorOrder = cfg.colorOrder === 'BGR' ? 'ili9341.BYTE_ORDER_BGR' : 'ili9341.BYTE_ORDER_RGB';
    const pins = cfg.pins;
    const bl = board.backlight || pins.bl || 21;

    setBody(`<p>Testing: <b>${esc(board.name)}</b></p>
      <p style="color:var(--mute);font-size:12px">Config ${state.currentIdx + 1} of ${state.candidates.length}</p>
      <div id="bw-status" style="margin:12px 0;color:var(--mute);font-size:13px">Running display test…</div>`);
    setFoot(`<button class="tutorial-btn tutorial-btn-quiet" id="bw-stop">Stop</button>`);
    document.getElementById('bw-stop').onclick = () => { state.cancelled = true; closeModal(); };

    const testScript = `
import gc
gc.collect()
import machine, lcd_bus, ili9341
spi = machine.SPI.Bus(host=1, mosi=${pins.mosi}, miso=${pins.miso}, sck=${pins.sck})
bus = lcd_bus.SPIBus(spi_bus=spi, freq=24000000, dc=${pins.dc}, cs=${pins.cs})
d = ili9341.ILI9341(data_bus=bus, display_width=320, display_height=240, backlight_pin=${bl}, backlight_on_state=ili9341.STATE_PWM, color_space=0, color_byte_order=${colorOrder}, rgb565_byte_swap=1)
d.init(1)
d._ORIENTATION_TABLE = (${rot}, 0x0, 0x0, 0x0)
d.set_rotation(0)
d.set_power(True)
d.set_backlight(100)
for c in (0xF800, 0x07E0, 0x001F, 0xFFFF):
    d.fill(c)
    import time; time.sleep(0.4)
gc.collect()
print('DISPLAY_OK')
`;
    try {
await Serial.hardReset();
await new Promise((r) => setTimeout(r, 10000));
await Serial.enterRaw();
await new Promise((r) => setTimeout(r, 500));
const out = await Serial.rawExec(testScript);
      if (state.cancelled) return;
      setBody(`<p>Display test ran. Did the screen show red, green, blue, white in sequence?</p>
        <p style="color:var(--mute);font-size:12px">Board: ${esc(board.name)} | Config ${state.currentIdx + 1} of ${state.candidates.length}</p>
        <div id="bw-status" style="margin:12px 0;color:var(--mute);font-size:12px">${esc(out.slice(-200))}</div>`);
      setFoot(`
        <button class="tutorial-btn tutorial-btn-primary" id="bw-looks-good">Looks normal</button>
        <button class="tutorial-btn tutorial-btn-secondary" id="bw-colors-wrong">Colors wrong</button>
        <button class="tutorial-btn tutorial-btn-secondary" id="bw-mirrored">Mirrored/rotated</button>
        <button class="tutorial-btn tutorial-btn-quiet" id="bw-garbled">Garbled</button>
        <button class="tutorial-btn tutorial-btn-quiet" id="bw-blank">Blank</button>
        <button class="tutorial-btn tutorial-btn-quiet" id="bw-stop">Stop</button>
      `);
      document.getElementById('bw-looks-good').onclick = () => { state.winner = board; state.winnerRot = rot; showResult(board); };
      document.getElementById('bw-colors-wrong').onclick = () => { state.currentIdx++; runDisplayTest(); };
      document.getElementById('bw-mirrored').onclick = () => { state.currentIdx++; runDisplayTest(); };
      document.getElementById('bw-garbled').onclick = () => { state.currentIdx++; runDisplayTest(); };
      document.getElementById('bw-blank').onclick = () => { state.currentIdx++; runDisplayTest(); };
      document.getElementById('bw-stop').onclick = () => { state.cancelled = true; closeModal(); };
    } catch (e) {
      if (state.cancelled) return;
      setBody(`<p>Test failed: ${esc(e?.message || e)}</p>`);
      setFoot(`<button class="tutorial-btn tutorial-btn-primary" id="bw-next">Try next</button><button class="tutorial-btn tutorial-btn-quiet" id="bw-stop">Stop</button>`);
      document.getElementById('bw-next').onclick = () => { state.currentIdx++; runDisplayTest(); };
      document.getElementById('bw-stop').onclick = () => { state.cancelled = true; closeModal(); };
    }
  };

  // Step 5: Result
  const showResult = (board) => {
    if (!board) {
      setBody(`<p>No working config found. Try the Custom board path or check your wiring.</p>`);
      setFoot(`<button class="tutorial-btn tutorial-btn-primary" id="bw-manual">Select manually</button><button class="tutorial-btn tutorial-btn-quiet" id="bw-cancel">Cancel</button>`);
      document.getElementById('bw-manual').onclick = () => { closeModal(); if (typeof Workspaces !== 'undefined') Workspaces.activate('hardware'); };
      document.getElementById('bw-cancel').onclick = closeModal;
      return;
    }
    const rot = state.winnerRot || board.display.rot;
    setBody(`<p><b>Board detected:</b> ${esc(board.name)}</p>
      <p>Driver: ${esc(board.display.driver)} | Rotation: ${esc(rot)} | Touch: ${esc(board.touch.map(t=>t.controller||'None').join(', '))}</p>
      <p style="color:var(--mute);font-size:12px;margin-top:8px">In future projects, select: ${esc(board.name)} / ${esc(board.display.driver)} / ${esc(rot)} / ${esc(board.touch[0]?.controller || 'none')}</p>`);
    setFoot(`<button class="tutorial-btn tutorial-btn-primary" id="bw-save">Save to project</button><button class="tutorial-btn tutorial-btn-quiet" id="bw-cancel">Cancel</button>`);
    document.getElementById('bw-cancel').onclick = closeModal;
    document.getElementById('bw-save').onclick = () => {
      const S = State.data.S;
      if (S && S.board) {
        S.board.profile = board.id;
        S.board.pins = { ...board.display.pins };
        State.commit();
      }
      if (typeof Board !== 'undefined' && Board.settings) {
        Board.settings.override = 0;
        Board.settings.ctrl = board.display.driver;
        Board.settings.rot = rot;
        try { localStorage.setItem('cyd-board', JSON.stringify(Board.settings)); } catch { /* ignore */ }
      }
      if (typeof Status !== 'undefined') Status.setBoard(board.id);
      Utils.st('Board saved: ' + board.name);
      closeModal();
      if (typeof Workspaces !== 'undefined') Workspaces.activate('hardware');
    };
  };

  const launch = () => start();

  return { launch };
})();
if (typeof window !== 'undefined') window.BoardWizard = BoardWizard;