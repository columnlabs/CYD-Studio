/**
 * Board Setup wizard: connect, probe, and walk through display configs on the real board.
 *
 * Session rules (these are what keep the board safe):
 *  - One session object per run. Every async step checks it is still the live session.
 *  - The user's main.py is parked as main.py.cydwiz so the board boots clean (no resident LVGL
 *    display eating the heap). It is ALWAYS restored in teardown(), which runs however the dialog
 *    closes (buttons, Esc, backdrop). A localStorage flag + a start-up check recover a crashed run.
 *  - The display test mirrors what Board.generate() emits (same driver, pins, dims, rotation rules).
 */
const BoardWizard = (() => {
  const FLAG = 'cyd-wizard-parked';
  const MAIN = 'main.py';
  const HOLD = 'main.py.cydwiz';
  let sess = null;

  const esc = (v) => Utils.esc(String(v ?? ''));
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const alive = (s) => !!s && sess === s && !s.closed;
  const msg = (e) => (e && (e.message || e)) || 'Unknown error';

  // ---- view helpers ----------------------------------------------------------------------
  const pre = (text) => `<details open><summary>Device output</summary><pre style="font-size:11px;max-height:220px;background:var(--panel-2);padding:8px;border-radius:6px;overflow:auto;white-space:pre-wrap">${esc(String(text).trim() || '(no output)')}</pre></details>`;

  const setView = (s, { body, buttons = [] }) => {
    if (!alive(s)) return;
    const b = document.querySelector('#modal-body');
    const f = document.querySelector('#modal-foot');
    if (b) b.innerHTML = body;
    if (!f) return;
    f.innerHTML = '';
    buttons.forEach(({ label, kind = 'quiet', run }) => {
      const btn = document.createElement('button');
      btn.className = 'tutorial-btn tutorial-btn-' + kind;
      btn.textContent = label;
      // Exit buttons must work even while a step is running.
      const exits = ['Cancel', 'Close', 'Stop', 'Select manually'];
      btn.onclick = () => { if (!alive(s)) return; if (exits.includes(label)) run(); else act(s, run); };
      f.appendChild(btn);
    });
  };

  const busyView = (s, text, detail = '') => setView(s, {
    body: `<p>${text}</p><p style="color:var(--mute);font-size:12px;margin:12px 0">${detail}</p>`,
    buttons: [{ label: 'Cancel', run: () => closeWizard() }]
  });

  /** Run a step; any thrown error becomes a visible error view instead of a dead dialog. */
  const act = (s, fn) => {
    if (s.running) return s.inflight; // ignore clicks while a step is already running
    s.running = true;
    s.inflight = Promise.resolve().then(fn)
      .catch((error) => { if (alive(s)) failView(s, error); })
      .finally(() => { s.running = false; });
    return s.inflight;
  };

  const failView = (s, error) => setView(s, {
    body: `<p><b>Something went wrong:</b> ${esc(msg(error))}</p>${error && error.raw ? pre(error.raw) : ''}
      <p style="color:var(--mute);font-size:12px">If the board was flashed with MicroPython but this keeps happening, unplug it, plug it back in, and retry.</p>`,
    buttons: [
      { label: 'Retry', kind: 'primary', run: () => begin(s) },
      { label: 'Select manually', run: () => manual() },
      { label: 'Close', run: () => closeWizard() }
    ]
  });

  const manual = () => {
    closeWizard();
    if (typeof Workspaces !== 'undefined') Workspaces.activate('hardware');
  };

  // ---- main.py parking ----------------------------------------------------------------------
  const setFlag = (on) => { try { if (on) localStorage.setItem(FLAG, '1'); else localStorage.removeItem(FLAG); } catch { /* ignore */ } };

  const restoreScript = [
    'import os',
    'f = os.listdir()',
    "if '" + HOLD + "' in f:",
    "    if '" + MAIN + "' in f:",
    "        os.remove('" + HOLD + "')",
    '    else:',
    "        os.rename('" + HOLD + "', '" + MAIN + "')",
    "print('LS:', os.listdir())"
  ].join('\n');

  const holdScript = [
    'import os',
    'f = os.listdir()',
    "if '" + MAIN + "' in f:",
    "    if '" + HOLD + "' in f:",
    "        os.remove('" + HOLD + "')",
    "    os.rename('" + MAIN + "', '" + HOLD + "')",
    "print('LS:', os.listdir())"
  ].join('\n');

  const listing = (out) => (String(out).match(/LS: (\[.*\])/) || [])[1] || '';

  const restoreMain = async () => {
    const out = await Serial.rawExec(restoreScript, 8000);
    if (listing(out).includes(HOLD)) throw new Error('main.py.cydwiz could not be restored');
    setFlag(false);
  };

  // ---- device scripts --------------------------------------------------------------------------
  const probeScript = `import gc, os, sys
gc.collect()
print('UNAME:', os.uname())
print('FREE:', gc.mem_free())
try:
    import esp
    print('FLASH:', esp.flash_size())
except Exception:
    print('FLASH: n/a')
try:
    import esp32
    print('PSRAM:', esp32.idf_heap_info(esp32.HEAP_SPIRAM))
except Exception:
    print('PSRAM: n/a')
try:
    import lvgl, lcd_bus
    print('LVGL: yes')
except Exception as e:
    print('LVGL: no', e)
`;

  const dims = () => ({ W: State.screenW(), H: State.screenH() });
  const landscape = () => State.screenW() > State.screenH();

  /** Rotation values to cycle. ST7789 rotation is index-based (see Board.ST7789_ROT). */
  const rotList = (driver) => {
    if (driver === 'st7789') return ['0x60', '0xA0', '0x00', '0xC0'];
    return landscape()
      ? ['0x60', '0xA0', '0xE0', '0x20', '0x00', '0xC0', '0x40', '0x80']
      : ['0x00', '0xC0', '0x40', '0x80', '0x60', '0xA0', '0xE0', '0x20'];
  };

  const startVariant = (board) => {
    const d = board.display.defaults || {};
    return {
      bgr: d.bgr !== undefined ? d.bgr : (board.display.colorOrder === 'BGR' ? 1 : 0),
      swap: d.swap !== undefined ? d.swap : 1,
      invert: d.invert !== undefined ? d.invert : 0,
      rot: d.rot || (board.display.defaults ? board.display.rot : null) || rotList(board.display.driver)[0]
    };
  };

  const testScript = (board, v) => {
    const pins = BoardRegistry.studioPins(board);
    const driver = board.display.driver;
    const cls = driver === 'st7789' ? 'ST7789' : 'ILI9341';
    const { W, H } = dims();
    const order = v.bgr ? `${driver}.BYTE_ORDER_BGR` : `${driver}.BYTE_ORDER_RGB`;
    const deg = driver === 'st7789' ? (Board.ST7789_ROT[v.rot] ?? 0) : 0;
    const rotLine = driver === 'ili9341' ? `d._ORIENTATION_TABLE = (${v.rot}, 0x0, 0x0, 0x0)` : 'pass';
    const invLine = v.invert ? 'd.set_params(0x21)' : 'pass';
    return `import gc, sys, time, machine, lcd_bus, lvgl as lv
import ${driver}
gc.collect()
def _fb(bus):
    for n in (28800, 14400, 7200):
        try:
            return bus.allocate_framebuffer(n, lcd_bus.MEMORY_INTERNAL | lcd_bus.MEMORY_DMA)
        except MemoryError:
            gc.collect()
    return None
try:
${pins.tft_rst != null ? `    _rst = machine.Pin(${pins.tft_rst}, machine.Pin.OUT)\n    _rst.value(0)\n    time.sleep_ms(20)\n    _rst.value(1)\n    time.sleep_ms(50)\n` : ''}    spi = machine.SPI.Bus(host=1, mosi=${pins.tft_mosi}, miso=${pins.tft_miso}, sck=${pins.tft_sck})
    bus = lcd_bus.SPIBus(spi_bus=spi, freq=24000000, dc=${pins.tft_dc}, cs=${pins.tft_cs})
    fb = _fb(bus)
    print('FB:', fb is not None and len(fb))
    d = ${driver}.${cls}(data_bus=bus, display_width=${W}, display_height=${H}, frame_buffer1=fb, backlight_pin=${pins.tft_bl}, backlight_on_state=${driver}.STATE_PWM, color_space=lv.COLOR_FORMAT.RGB565, color_byte_order=${order}, rgb565_byte_swap=${v.swap})
    d.init(1)
    ${invLine}
    ${rotLine}
    d.set_rotation(lv.DISPLAY_ROTATION._${deg})
    d.set_power(True)
    d.set_backlight(100)
    scr = lv.screen_active()
    name = lv.label(scr)
    try:
        name.set_style_text_font(lv.font_montserrat_24, 0)
    except Exception:
        pass
    name.center()
    for c, n, tc in ((0xFF0000, 'RED', 0xFFFFFF), (0x00FF00, 'GREEN', 0x000000), (0x0000FF, 'BLUE', 0xFFFFFF), (0xFFFFFF, 'WHITE', 0x000000)):
        scr.set_style_bg_color(lv.color_hex(c), 0)
        name.set_text(n)
        name.set_style_text_color(lv.color_hex(tc), 0)
        name.center()
        lv.refr_now(None)
        t = time.ticks_ms()
        while time.ticks_diff(time.ticks_ms(), t) < 600:
            lv.timer_handler()
            time.sleep_ms(5)
    name.add_flag(lv.obj.FLAG.HIDDEN)
    scr.set_style_bg_color(lv.color_hex(0xFFFFFF), 0)
    def _box(i, c, n):
        x = ${Math.round(W / 2) - 95} + i * 65
        y = ${Math.round(H / 2) - 20}
        o = lv.obj(scr)
        o.set_size(60, 40)
        o.set_pos(x, y)
        o.set_style_bg_color(lv.color_hex(c), 0)
        o.set_style_border_width(0, 0)
        l = lv.label(scr)
        l.set_text(n)
        l.set_width(60)
        l.set_style_text_align(lv.TEXT_ALIGN.CENTER, 0)
        l.set_style_text_color(lv.color_hex(0x000000), 0)
        l.set_pos(x, y + 44)
    _box(0, 0xFF0000, 'RED')
    _box(1, 0x00FF00, 'GREEN')
    _box(2, 0x0000FF, 'BLUE')
    a = lv.label(scr)
    a.set_text('TOP LEFT')
    a.set_style_text_color(lv.color_hex(0x000000), 0)
    a.align(lv.ALIGN.TOP_LEFT, 4, 4)
    b = lv.label(scr)
    b.set_text('BOTTOM RIGHT')
    b.set_style_text_color(lv.color_hex(0x000000), 0)
    b.align(lv.ALIGN.BOTTOM_RIGHT, -4, -4)
    lv.refr_now(None)
    t = time.ticks_ms()
    while time.ticks_diff(time.ticks_ms(), t) < 400:
        lv.timer_handler()
        time.sleep_ms(5)
    print('DISPLAY_OK free', gc.mem_free())
except Exception as e:
    sys.print_exception(e)
    print('FREE_AT_FAIL', gc.mem_free())
`;
  };

  const touchScript = (pins) => `import gc, sys, time, machine
import lvgl as lv
import xpt2046
import touch_cal_data
try:
    ibus = machine.SPI.Bus(host=2, mosi=32, miso=39, sck=25)
    idev = machine.SPI.Device(spi_bus=ibus, freq=2000000, cs=${pins.touch_cs ?? 33})
    indev = xpt2046.XPT2046(device=idev)
    print('CALIBRATED:', indev.is_calibrated)
    if not indev.is_calibrated:
        indev.calibrate()
        indev._cal.save()
    hits = []
    def _cb(e):
        p = lv.point_t()
        lv.indev_active().get_point(p)
        hits.append((p.x, p.y))
    scr = lv.screen_active()
    scr.add_flag(lv.obj.FLAG.CLICKABLE)
    scr.add_event_cb(_cb, lv.EVENT.PRESSED, None)
    t = time.ticks_ms()
    while time.ticks_diff(time.ticks_ms(), t) < 12000:
        lv.timer_handler()
        time.sleep_ms(5)
    print('TOUCH_HITS:', len(hits), hits[:5])
except Exception as e:
    sys.print_exception(e)
`;

  /** Capacitive (CST816D) touch test: same generated pointer code as lv_config.py, then count PRESSED events. */
  const capTouchScript = (board, v) => {
    const pins = BoardRegistry.studioPins(board);
    const res = board.resolution || { w: 240, h: 320 };
    const entry = (board.touch || []).find((t) => t.type === 'capacitive') || {};
    const cap = Board.cst816dCode({
      sda: pins.touch_sda, scl: pins.touch_scl, rst: pins.tft_rst ?? null,
      deg: board.display.driver === 'st7789' ? (Board.ST7789_ROT[v.rot] ?? 0) : 0,
      nw: Math.min(res.w, res.h), nh: Math.max(res.w, res.h), addr: entry.address || 0x15
    });
    return `import gc, sys, time, machine
import lvgl as lv
${cap.reset}${cap.init}
try:
    print('I2C:', _touch_bus.scan() if hasattr(_touch_bus, 'scan') else 'n/a')
    hits = []
    def _cb(e):
        p = lv.point_t()
        lv.indev_active().get_point(p)
        hits.append((p.x, p.y))
    scr = lv.screen_active()
    scr.add_flag(lv.obj.FLAG.CLICKABLE)
    scr.add_event_cb(_cb, lv.EVENT.PRESSED, None)
    t = time.ticks_ms()
    while time.ticks_diff(time.ticks_ms(), t) < 12000:
        lv.timer_handler()
        time.sleep_ms(5)
    print('TOUCH_HITS:', len(hits), hits[:5])
except Exception as e:
    sys.print_exception(e)
`;
  };

  // ---- flow --------------------------------------------------------------------------------------
  const launch = () => {
    if (sess && !sess.closed) return;
    const s = { closed: false, parked: false, inflight: null, probe: '', candidates: [], idx: 0, variant: null, winner: null, uploaded: false };
    sess = s;
    if (typeof Modal === 'undefined') return;
    Modal.open({
      title: 'Board Setup',
      body: '',
      foot: '',
      onClose: () => { teardown(s); }
    });
    if (!navigator.serial) {
      setView(s, {
        body: '<p><b>Chromium required.</b> Web Serial is not available in this browser. Use Chrome or Edge, or select a board manually in the Hardware tab.</p>',
        buttons: [{ label: 'Select manually', kind: 'primary', run: () => manual() }, { label: 'Close', run: () => closeWizard() }]
      });
      return;
    }
    const leftover = (() => { try { return !!localStorage.getItem(FLAG); } catch { return false; } })();
    setView(s, {
      body: `<p>Plug the board in over USB, then press <b>Connect</b> and pick its serial port.</p>
        <p style="color:var(--mute);font-size:12px">The wizard resets the board a few times and temporarily parks <code>main.py</code> so nothing else is using the display. It is put back when you finish or close this dialog.${leftover ? ' <b>A previous setup was interrupted; main.py will be restored first.</b>' : ''}</p>`,
      buttons: [{ label: 'Connect', kind: 'primary', run: () => begin(s) }, { label: 'Cancel', run: () => closeWizard() }]
    });
  };

  const closeWizard = () => { if (typeof Modal !== 'undefined') Modal.close(); else teardown(sess); };

  const begin = async (s) => {
    busyView(s, 'Connecting…', 'Pick your board in the browser\u2019s serial port prompt.');
    await Serial.connect();
    if (!alive(s)) return;
    busyView(s, 'Connected. Getting the board\u2019s attention…', 'Interrupting whatever is running and entering the REPL.');
    await Serial.connectToRaw();
    if (!alive(s)) return;

    busyView(s, 'Preparing a clean boot…', 'Parking main.py so the display is free.');
    const out = await Serial.rawExec(restoreScript, 8000); // heals a previous crashed run
    s.hadMain = listing(out).includes("'" + MAIN + "'");
    if (s.hadMain) {
      setFlag(true);
      await Serial.rawExec(holdScript, 8000);
      s.parked = true;
    }
    if (!alive(s)) return;
    await Serial.resetToRaw();
    if (!alive(s)) return;

    busyView(s, 'Probing the board…');
    s.probe = await Serial.rawExec(probeScript, 10000);
    if (!alive(s)) return;
    showProbe(s);
  };

  const showProbe = (s) => {
    const out = s.probe;
    const uname = (out.match(/UNAME: (.+)/) || [])[1] || '';
    const isS3 = /S3/i.test(uname);
    const lvgl = /LVGL: yes/.test(out);
    const free = parseInt((out.match(/FREE: (\d+)/) || [])[1], 10) || 0;

    let list = BoardRegistry.all().filter((b) => b.id !== 'CUSTOM' && b.display && b.display.bus === 'SPI' && Board.SUPPORTED.includes(b.display.driver) && b.chip === (isS3 ? 'ESP32-S3' : 'ESP32'));
    const custom = BoardRegistry.byId('CUSTOM');
    if (custom) list.push(custom);
    s.candidates = list;
    s.idx = 0;
    s.variant = startVariant(list[0]);

    setView(s, {
      body: `<p><b>Board found.</b> Chip family: <b>${isS3 ? 'ESP32-S3' : 'ESP32'}</b>, free heap after clean boot: <b>${free ? Math.round(free / 1024) + ' KB' : 'unknown'}</b>.</p>
        ${lvgl ? '' : '<p style="color:#f87171"><b>This firmware has no LVGL.</b> CYD Studio needs a lvgl_micropython build; flash one, then run setup again. You can still pick a board by hand.</p>'}
        ${pre(out)}`,
      buttons: lvgl
        ? [{ label: 'Start display test', kind: 'primary', run: () => runTest(s) }, { label: 'Cancel', run: () => closeWizard() }]
        : [{ label: 'Select manually', kind: 'primary', run: () => manual() }, { label: 'Close', run: () => closeWizard() }]
    });
  };

  const uploadDriver = async (s) => {
    if (s.uploaded || !Templates.ST7789) return;
    busyView(s, 'Copying the ST7789 driver to the board…', 'Needed once; the firmware does not include it.');
    await Serial.writeFile('st7789.py', Templates.ST7789);
    if (Templates.ST7789_INIT) {
      await Serial.writeFile('_st7789_init_type1.py', Templates.ST7789_INIT);
      await Serial.writeFile('_st7789_init.py', Templates.ST7789_INIT);
    }
    s.uploaded = true;
  };

  const nextBoard = (s) => {
    s.idx++;
    s.variant = s.candidates[s.idx] ? startVariant(s.candidates[s.idx]) : null;
    return runTest(s);
  };

  const runTest = async (s) => {
    if (!alive(s)) return;
    if (s.idx >= s.candidates.length) return showResult(s, null);
    const board = s.candidates[s.idx];
    const v = s.variant;
    const label = `${esc(board.name)} \u00b7 ${esc(board.display.driver)} \u00b7 rot ${esc(v.rot)} \u00b7 ${v.bgr ? 'BGR' : 'RGB'}${v.invert ? ' \u00b7 inverted' : ''}${v.swap ? '' : ' \u00b7 no byte-swap'}`;
    busyView(s, `Testing <b>${label}</b>`, `Config ${s.idx + 1} of ${s.candidates.length}. The board resets, then flashes red, green, blue and white.`);
    if (board.display.driver === 'st7789') {
      // Driver upload needs the raw REPL; we are in it from the previous step.
      await uploadDriver(s);
      if (!alive(s)) return;
    }
    await Serial.resetToRaw();
    if (!alive(s)) return;
    let out;
    try {
      out = await Serial.rawExec(testScript(board, v), 25000);
    } catch (error) {
      out = (error && error.raw) || msg(error);
    }
    if (!alive(s)) return;

    const ok = /DISPLAY_OK/.test(out);
    if (!ok) {
      const mem = /MemoryError/.test(out);
      const imp = /ImportError|no module named/i.test(out);
      const why = mem
        ? 'The board ran out of RAM even with a small frame buffer. Check the free-heap numbers below; if free heap is under ~60 KB something else is using memory.'
        : imp ? 'A required module is missing from the firmware (lvgl_micropython build with this display driver).'
          : 'The test did not finish. The traceback below says where.';
      return setView(s, {
        body: `<p><b>Test failed</b> for ${label}.</p><p style="color:${mem ? '#f87171' : 'var(--mute)'};font-size:13px">${why}</p>${pre(out)}`,
        buttons: [
          { label: 'Retry', kind: 'primary', run: () => runTest(s) },
          { label: 'Try next board', run: () => nextBoard(s) },
          { label: 'Stop', run: () => closeWizard() }
        ]
      });
    }

    const cycle = (key) => { s.variant = { ...v, [key]: v[key] ? 0 : 1 }; return runTest(s); };
    setView(s, {
      body: `<p>${label}</p>
        <p><b>Look at the board.</b> It should show a white screen with a <b>red, green, blue</b> row in the middle, <b>TOP LEFT</b> text in the top-left corner and <b>BOTTOM RIGHT</b> in the bottom-right, all readable (not mirrored).</p>
        ${pre(out)}`,
      buttons: [
        { label: 'Looks right', kind: 'primary', run: () => { s.winner = { board, v }; return showTouch(s); } },
        { label: 'Red/blue swapped', kind: 'secondary', run: () => cycle('bgr') },
        { label: 'Colours inverted', kind: 'secondary', run: () => cycle('invert') },
        { label: 'Mirrored / rotated', kind: 'secondary', run: () => { const l = rotList(board.display.driver); s.variant = { ...v, rot: l[(l.indexOf(v.rot) + 1) % l.length] }; return runTest(s); } },
        { label: 'Garbled', run: () => cycle('swap') },
        { label: 'Blank', run: () => nextBoard(s) },
        { label: 'Stop', run: () => closeWizard() }
      ]
    });
  };

  const showTouch = (s) => {
    const { board } = s.winner;
    const kinds = [...new Set((board.touch || []).map((t) => t.type))].filter((t) => t !== 'none');
    if (!kinds.length) { s.winner.touch = 'none'; return showResult(s, s.winner); }
    const opts = kinds.concat('none');
    setView(s, {
      body: `<p>Display confirmed. What touch panel does this board have?</p>
        <select id="bw-touch-type">${opts.map((t) => `<option value="${esc(t)}">${t === 'none' ? 'None / skip' : esc(t[0].toUpperCase() + t.slice(1))}</option>`).join('')}</select>
        <p style="color:var(--mute);font-size:12px;margin-top:8px">Resistive (XPT2046) and capacitive CST816D can be tested now; other capacitive controllers are saved but not generated yet.</p>`,
      buttons: [
        { label: 'Test touch', kind: 'secondary', run: () => { const t = document.getElementById('bw-touch-type').value; const c = ((board.touch || []).find((x) => x.type === t) || {}).controller; return (t === 'resistive' || (t === 'capacitive' && Board.CAP_SUPPORTED.includes(c))) ? runTouch(s, t) : saveTouch(s, t); } },
        { label: 'Save & continue', kind: 'primary', run: () => saveTouch(s, document.getElementById('bw-touch-type').value) },
        { label: 'Cancel', run: () => closeWizard() }
      ]
    });
  };

  const saveTouch = (s, type) => { s.winner.touch = type; return showResult(s, s.winner); };

  const runTouch = async (s, kind = 'resistive') => {
    busyView(s, '<b>Touch test running for ~12 seconds.</b>', kind === 'capacitive' ? 'Tap the screen now.' : 'Tap the screen now. If it asks you to calibrate, tap each crosshair.');
    let out;
    if (kind === 'capacitive' && Templates.CST816S) await Serial.writeFile('cst816s.py', Templates.CST816S);
    const script = kind === 'capacitive' ? capTouchScript(s.winner.board, s.winner.v) : touchScript(BoardRegistry.studioPins(s.winner.board));
    try { out = await Serial.rawExec(script, 90000); } catch (error) { out = (error && error.raw) || msg(error); }
    if (!alive(s)) return;
    const hits = parseInt((out.match(/TOUCH_HITS: (\d+)/) || [])[1], 10);
    setView(s, {
      body: `<p>${hits > 0 ? `<b>Touch works</b>: ${hits} touch event${hits === 1 ? '' : 's'} detected.` : 'No touch events were detected.'}</p>
        <p style="color:var(--mute);font-size:12px">This test is best-effort. A traceback below usually means the touch driver differs on your firmware.</p>${pre(out)}`,
      buttons: [
        { label: kind === 'capacitive' ? 'Use capacitive touch' : 'Use resistive touch', kind: 'primary', run: () => saveTouch(s, kind) },
        { label: 'Run again', kind: 'secondary', run: () => runTouch(s, kind) },
        { label: 'Save without touch', run: () => saveTouch(s, 'none') }
      ]
    });
  };

  const showResult = (s, win) => {
    if (!win) {
      return setView(s, {
        body: '<p><b>No working config found.</b> Check the USB cable and that the firmware is a lvgl_micropython build. You can still pick your board by hand and adjust the pins in the Hardware tab.</p>',
        buttons: [{ label: 'Select manually', kind: 'primary', run: () => manual() }, { label: 'Close', run: () => closeWizard() }]
      });
    }
    const { board, v, touch } = win;
    setView(s, {
      body: `<p><b>Board detected:</b> ${esc(board.name)}</p>
        <p>Driver ${esc(board.display.driver)} \u00b7 rotation ${esc(v.rot)} \u00b7 ${v.bgr ? 'BGR' : 'RGB'} \u00b7 ${v.invert ? 'inverted' : 'normal'} colours \u00b7 touch ${esc(touch || 'none')}</p>
        <p style="color:var(--mute);font-size:12px">Saving applies this to the current project. When you close this dialog the board is reset back to your app.</p>`,
      buttons: [{ label: 'Save to project', kind: 'primary', run: () => save(s, win) }, { label: 'Cancel', run: () => closeWizard() }]
    });
  };

  const save = (s, win) => {
    const { board, v, touch } = win;
    const S = State.data.S;
    if (S) {
      if (!S.board || typeof S.board !== 'object') S.board = State.defaultBoard();
      S.board.profile = board.id;
      S.board.pins = BoardRegistry.studioPins(board);
      const entry = (board.touch || []).find((t) => t.type === touch);
      S.board.touch = entry ? [{ type: entry.type, controller: entry.controller }] : [{ type: 'none' }];
      Board.setProject({ controller: board.display.driver, rot: v.rot, bgr: v.bgr, swap: v.swap, invert: v.invert });
    }
    if (typeof Status !== 'undefined') Status.setBoard(board.id);
    Utils.st('Board saved: ' + board.name);
    closeWizard();
    if (typeof Workspaces !== 'undefined') Workspaces.activate('hardware');
  };

  // ---- teardown (always runs) ------------------------------------------------------------------
  const teardown = async (s) => {
    if (!s || s.tornDown) return;
    s.tornDown = true;
    s.closed = true;
    if (sess === s) sess = null;
    try { await Promise.race([Promise.resolve(s.inflight).catch(() => {}), sleep(15000)]); } catch { /* ignore */ }
    try {
      if (!Serial.isConnected()) await Serial.connect({ request: false });
    } catch { /* board unplugged */ }
    if (!Serial.isConnected()) {
      if (s.parked) Utils.st('Board disconnected: reconnect it and open Board Setup once to restore main.py');
      return;
    }
    try {
      if (s.parked) {
        await Serial.enterRawReliable();
        await restoreMain();
      }
    } catch (error) {
      Utils.st('Could not restore main.py (' + msg(error) + '). Open Board Setup once to retry.');
      return;
    }
    try { await Serial.hardReset(); } catch { /* user can press Run */ }
  };

  return { launch };
})();
if (typeof window !== 'undefined') window.BoardWizard = BoardWizard;
