/**
 * Hardware workspace: board profiles, display/touch/peripheral configuration,
 * pin-out map, pin conflict detection, and touch calibration.
 */
const Hardware = (() => {
  let bound = false;

  const esc = (v) => Utils.esc(String(v ?? ''));

  const ensureBoard = () => {
    const S = State.data.S;
    if (!S) return {};
    if (!S.board || typeof S.board !== 'object') S.board = State.defaultBoard();
    if (!S.board.profile) S.board.profile = 'ESP32-2432S028R';
    if (!S.board.pins) {
      const prof = BoardRegistry.byId(S.board.profile);
      S.board.pins = prof ? BoardRegistry.studioPins(prof) : { tft_mosi: 13, tft_miso: 12, tft_sck: 14, tft_cs: 15, tft_dc: 2, tft_bl: 21, touch_cs: 33, touch_irq: 36, rgb_r: 4, rgb_g: 16, rgb_b: 17, ldr: 34, speaker: 26, sd_cs: 5 };
    }
    if (!S.board.peripherals) S.board.peripherals = { rgb: true, ldr: true, sd: false, speaker: false, i2c: false };
    return S.board;
  };

  const detectConflicts = (pins) => {
    const used = new Map();
    const conflicts = [];
    for (const [role, gpio] of Object.entries(pins || {})) {
      if (gpio === '' || gpio == null || isNaN(Number(gpio))) continue;
      const g = Number(gpio);
      if (used.has(g)) conflicts.push(`GPIO ${g} assigned to both "${used.get(g)}" and "${role}"`);
      else used.set(g, role);
      if ([6, 7, 8, 9, 10, 11].includes(g)) conflicts.push(`GPIO ${g} (${role}) is reserved for internal SPI flash`);
    }
    return conflicts;
  };

  const profileById = (id) => {
    if (typeof BoardRegistry !== 'undefined') {
      const b = BoardRegistry.byId(id);
      if (b) {
        const touchTypes = b.touch?.map(t => t.controller || 'None').join('/') || 'None';
        return {
          id: b.id,
          name: b.name,
          res: b.resolution.w + '\u00d7' + b.resolution.h,
          display: b.display.driver.toUpperCase() + ' (' + b.display.bus + ')',
          ctrl: b.display.driver,
          rot: b.display.rot || '0x60',
          touch: touchTypes,
          pins: BoardRegistry.studioPins(b),
          status: b.status,
          popularity: b.popularity
        };
      }
    }
    return null;
  };

  const renderBoards = () => {
    const host = Utils.$('#board-list');
    if (!host) return;
    const board = ensureBoard();
    const list = (typeof BoardRegistry !== 'undefined') ? BoardRegistry.all() : [];
    host.innerHTML = list.map((p) => {
      const res = p.resolution ? (p.resolution.w + '\u00d7' + p.resolution.h) : '320x240';
      const display = p.display ? (p.display.driver.toUpperCase() + ' (' + p.display.bus + ')') : 'Unknown';
      const touch = p.touch ? p.touch.map((t) => t.controller || 'None').join('/') : 'None';
      const name = p.name || p.id;
      const status = p.status === 'experimental' ? ' [experimental]' : '';
      return `
      <button class="${String(board.profile).toLowerCase() === p.id.toLowerCase() ? ' on' : ''}" data-board-id="${esc(p.id)}">
        <b>${esc(name)}${esc(status)}</b>
        <small>${esc(res)} \u00b7 ${esc(display)}</small>
        <small>${esc(touch)}</small>
      </button>`;
    }).join('');
    host.querySelectorAll('[data-board-id]').forEach((b) => {
      b.onclick = () => {
        const prof = BoardRegistry.byId(b.dataset.boardId);
        if (!prof) return;
        board.profile = prof.id;
        board.pins = BoardRegistry.studioPins(prof);
        // Picking a profile hands control back to the profile defaults.
        board.configured = false;
        board.controller = prof.display.driver;
        board.rot = prof.display.rot || '0x60';
        board.touch = (prof.touch || []).slice(0, 1).map((t) => ({ type: t.type, controller: t.controller }));
        if (typeof Board !== 'undefined' && Board.settings) Board.settings.override = 0;
        if (typeof Status !== 'undefined') Status.setBoard(prof.id);
        if (typeof Board !== 'undefined' && Board.SUPPORTED && !Board.SUPPORTED.includes(prof.display.driver)) {
          Utils.st(`${prof.name}: code generation for the ${prof.display.driver} driver is not supported yet. Pick a supported board to deploy.`);
        }
        State.commit();
        render();
      };
    });
  };

  const PERIPHERAL_CATALOG = [
    { id: 'bme280', name: 'BME280 Temp/Humidity/Pressure', wiring: 'I2C: SDA=27, SCL=22 (CN1)', code: 'from machine import I2C, Pin\ni2c = I2C(0, sda=Pin(27), scl=Pin(22))\n' },
    { id: 'dht22', name: 'DHT22 Temp/Humidity', wiring: 'Data: GPIO 22 (CN1)', code: 'import dht, machine\nsensor = dht.DHT22(machine.Pin(22))\n' },
    { id: 'buzzer', name: 'Piezo Buzzer (PWM)', wiring: 'Signal: GPIO 26 (P3)', code: 'from machine import Pin, PWM\nbuzzer = PWM(Pin(26), freq=2000, duty=0)\n' },
    { id: 'neopixel', name: 'NeoPixel / WS2812 Strip', wiring: 'Data: GPIO 27 (CN1)', code: 'import neopixel, machine\nnp = neopixel.NeoPixel(machine.Pin(27), 8)\n' }
  ];

  const renderConfig = () => {
    const host = Utils.$('#board-config');
    if (!host) return;
    const board = ensureBoard();
    const periph = board.peripherals || {};
    const cal = board.touchCal || { xMin: 200, xMax: 3800, yMin: 200, yMax: 3800 };
    const curRot = (typeof Board !== 'undefined' && Board.effectiveRot) ? Board.effectiveRot() : '0x60';
    const cur = Board.resolve();
    const touchNow = Board.touchKind();

    host.innerHTML = `
      <div class="cfg-group">
        <h3>Detect board</h3>
        <div>
          <button id="hw-detect-board" class="tutorial-btn tutorial-btn-primary" style="width:100%">Detect my board (runs test on device)</button>
          <small style="color:var(--mute);display:block;margin-top:6px">Connects via USB, probes the board, and cycles through display configs until you tap "this looks right."</small>
        </div>
      </div>
      <div class="cfg-group">
        <h3>Display driver &amp; touch</h3>
        <div>
          <label><span>Driver</span><select id="hw-ctrl">
            ${['ili9341', 'st7789'].map((d) => `<option value="${d}"${cur.controller === d ? ' selected' : ''}>${d.toUpperCase()}</option>`).join('')}
            ${['ili9341', 'st7789'].includes(cur.controller) ? '' : `<option value="${esc(cur.controller)}" selected>${esc(cur.controller)} (unsupported)</option>`}
          </select></label>
          <label><input type="checkbox" id="hw-bgr"${cur.bgr ? ' checked' : ''}> BGR colour order <small style="color:var(--mute)">(red and blue look swapped)</small></label>
          <label><input type="checkbox" id="hw-inv"${cur.invert ? ' checked' : ''}> Invert colours <small style="color:var(--mute)">(picture looks like a negative)</small></label>
          <label><input type="checkbox" id="hw-swap"${cur.swap ? ' checked' : ''}> RGB565 byte swap <small style="color:var(--mute)">(turn off if the picture is garbled)</small></label>
          <label><span>Touch</span><select id="hw-touch">
            ${[['resistive', 'Resistive (XPT2046)'], ['capacitive', 'Capacitive (CST816D only for now)'], ['none', 'None']].map(([v, l]) => `<option value="${v}"${touchNow === v ? ' selected' : ''}>${l}</option>`).join('')}
          </select></label>
        </div>
      </div>
      <div class="cfg-group">
        <h3>Display orientation (MADCTL)</h3>
        <div>
          <label><span>Orientation</span><select id="hw-rot-select">
            <option value="0x00"${curRot === '0x00' ? ' selected' : ''}>${BoardRegistry.madctlLabel(0x00)} (0x00)</option>
            <option value="0x60"${curRot === '0x60' ? ' selected' : ''}>${BoardRegistry.madctlLabel(0x60)} (0x60)</option>
            <option value="0xC0"${curRot === '0xC0' ? ' selected' : ''}>${BoardRegistry.madctlLabel(0xC0)} (0xC0)</option>
            <option value="0xA0"${curRot === '0xA0' ? ' selected' : ''}>${BoardRegistry.madctlLabel(0xA0)} (0xA0)</option>
          </select></label>
          <label><span>Manual MADCTL hex</span><input type="text" id="hw-rot-hex" value="${esc(curRot)}" placeholder="0x60"></label>
        </div>
      </div>
      <div class="cfg-group">
        <h3>Peripherals</h3>
        <div>
          <label><input type="checkbox" data-periph="rgb"${periph.rgb ? ' checked' : ''}> On-board RGB LED <small style="color:var(--mute)">(Not applied to generated code yet)</small></label>
          <label><input type="checkbox" data-periph="ldr"${periph.ldr ? ' checked' : ''}> LDR Light Sensor <small style="color:var(--mute)">(Not applied to generated code yet)</small></label>
          <label><input type="checkbox" data-periph="sd"${periph.sd ? ' checked' : ''}> MicroSD Card <small style="color:var(--mute)">(Not applied to generated code yet)</small></label>
          <label><input type="checkbox" data-periph="speaker"${periph.speaker ? ' checked' : ''}> Audio / Speaker <small style="color:var(--mute)">(Not applied to generated code yet)</small></label>
          <label><input type="checkbox" data-periph="i2c"${periph.i2c ? ' checked' : ''}> External I2C (CN1) <small style="color:var(--mute)">(Not applied to generated code yet)</small></label>
        </div>
      </div>
      <div class="cfg-group">
        <h3>Touch calibration</h3>
        <div>
          <label><span>X Min</span><input type="number" data-cal="xMin" value="${cal.xMin}"></label>
          <label><span>X Max</span><input type="number" data-cal="xMax" value="${cal.xMax}"></label>
          <label><span>Y Min</span><input type="number" data-cal="yMin" value="${cal.yMin}"></label>
          <label><span>Y Max</span><input type="number" data-cal="yMax" value="${cal.yMax}"></label>
          <button id="hw-cal-reset" style="align-self:end">Reset default</button>
          <small style="color:var(--mute);display:block;margin-top:4px">(Not applied to generated code yet)</small>
        </div>
      </div>
      <div class="cfg-group">
        <h3>Pin assignments</h3>
        <div>
          ${Object.entries(board.pins).map(([role, gpio]) => `
            <label><span>${esc(role)}</span><input type="number" data-pin="${esc(role)}" value="${gpio === '' || gpio == null ? '' : esc(gpio)}"></label>
          `).join('')}
        </div>
      </div>
      <div class="cfg-group">
        <h3>Peripheral catalog</h3>
        <div>
          ${PERIPHERAL_CATALOG.map((item) => `
            <div class="peripheral-card">
              <b>${esc(item.name)}</b>
              <small style="color:var(--mute)">${esc(item.wiring)}</small>
              <button data-add-periph="${esc(item.id)}">Add init to app.py</button>
            </div>
          `).join('')}
        </div>
      </div>`;

    host.querySelectorAll('[data-add-periph]').forEach((b) => {
      b.onclick = () => {
        const item = PERIPHERAL_CATALOG.find((x) => x.id === b.dataset.addPeriph);
        if (!item || typeof VFS === 'undefined') return;
        const cur = VFS.read('app.py') || '';
        if (!cur.includes(item.code.trim())) {
          VFS.write('app.py', cur.trimEnd() + '\n\n# ' + item.name + '\n' + item.code, { owner: 'hybrid' });
          if (typeof AppCode !== 'undefined' && AppCode.loadApp) {
            const u = VFS.userMap(); const app = u['app.py'] || ''; delete u['app.py'];
            AppCode.loadApp(app, u);
          }
          Utils.st('Added ' + item.name + ' init to app.py');
        } else {
          Utils.st(item.name + ' already in app.py');
        }
      };
    });

    host.querySelectorAll('[data-periph]').forEach((el) => {
      el.onchange = () => {
        board.peripherals[el.dataset.periph] = el.checked;
        State.commit();
      };
    });
    host.querySelectorAll('[data-cal]').forEach((el) => {
      el.onchange = () => {
        board.touchCal = board.touchCal || { ...cal };
        board.touchCal[el.dataset.cal] = parseInt(el.value, 10) || 0;
        State.commit();
      };
    });
    Utils.$('#hw-cal-reset')?.addEventListener('click', () => {
      board.touchCal = { xMin: 200, xMax: 3800, yMin: 200, yMax: 3800 };
      State.commit();
      renderConfig();
    });
    host.querySelectorAll('[data-pin]').forEach((el) => {
      el.onchange = () => {
        const val = el.value.trim();
        board.pins[el.dataset.pin] = val === '' ? null : parseInt(val, 10);
        State.commit();
        renderPinout();
      };
    });
    const bindDisplay = () => {
      const ctrl = Utils.$('#hw-ctrl');
      if (ctrl) ctrl.onchange = () => { Board.setProject({ controller: ctrl.value }); Utils.st('Display driver: ' + ctrl.value); renderConfig(); };
      [['#hw-bgr', 'bgr'], ['#hw-inv', 'invert'], ['#hw-swap', 'swap']].forEach(([sel, key]) => {
        const el = Utils.$(sel);
        if (el) el.onchange = () => { Board.setProject({ [key]: el.checked ? 1 : 0 }); Utils.st('Saved display option: ' + key); };
      });
      const touch = Utils.$('#hw-touch');
      if (touch) touch.onchange = () => {
        const t = touch.value;
        // Prefer the controller the selected board profile declares for this touch type.
        const prof = typeof BoardRegistry !== 'undefined' ? BoardRegistry.byId(board.profile) : null;
        const entry = prof && (prof.touch || []).find((x) => x.type === t);
        board.touch = [{ type: t, controller: entry ? entry.controller : (t === 'resistive' ? 'XPT2046' : (t === 'capacitive' ? 'CST820' : null)) }];
        State.commit();
        Utils.st('Touch: ' + t);
      };
    };
    bindDisplay();
    const rotSelect = Utils.$('#hw-rot-select');
    if (rotSelect) rotSelect.onchange = () => {
      if (typeof Board !== 'undefined' && Board.setProject) Board.setProject({ rot: rotSelect.value });
      const hexInput = Utils.$('#hw-rot-hex');
      if (hexInput) hexInput.value = rotSelect.value;
      Utils.st('Display orientation: ' + rotSelect.options[rotSelect.selectedIndex].text);
    };
    const rotHex = Utils.$('#hw-rot-hex');
    if (rotHex) rotHex.onchange = () => {
      const hex = String(rotHex.value || '').trim();
      if (!/^0x[0-9a-fA-F]{1,2}$/.test(hex)) { Utils.st('MADCTL must look like 0x60'); rotHex.value = Board.effectiveRot(); return; }
      if (typeof Board !== 'undefined' && Board.setProject) Board.setProject({ rot: hex });
      Utils.st('MADCTL set to ' + hex);
    };
    const detectBtn = Utils.$('#hw-detect-board');
    if (detectBtn) detectBtn.onclick = () => {
      if (typeof BoardWizard !== 'undefined' && BoardWizard.launch) {
        BoardWizard.launch();
      } else if (typeof Serial !== 'undefined' && Serial.connect) {
        Serial.connect().then(() => { Utils.st('Connected.'); }).catch((err) => { Utils.st('Connect failed: ' + (err?.message || err)); });
      } else {
        Utils.st('Serial unavailable in this browser');
      }
    };
  };

  const renderPinout = () => {
    const host = Utils.$('#pinout');
    const confEl = Utils.$('#pin-conflicts');
    if (!host) return;
    const board = ensureBoard();
    const conflicts = detectConflicts(board.pins);
    host.innerHTML = Object.entries(board.pins).map(([role, gpio]) => `
      <div class="pinout-row"><code>GPIO ${gpio ?? ''}</code><span>${esc(role)}</span></div>
    `).join('');
    if (confEl) {
      confEl.innerHTML = conflicts.length
        ? conflicts.map((c) => `<div class="pin-conflict">${esc(c)}</div>`).join('')
        : '<div class="hint" style="padding:8px;color:#4ade80">No GPIO pin conflicts</div>';
    }
  };

  const render = () => {
    renderBoards();
    renderConfig();
    renderPinout();
  };

  const init = () => {
    if (bound) return;
    bound = true;
  };

  return { profileById, init, render };
})();