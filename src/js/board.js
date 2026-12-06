/** Board-specific lv_config.py generation. Project settings (S.board) win over the legacy global defaults. */
const Board = (() => {
  // Legacy global defaults (localStorage 'cyd-board'); only used by projects that were never configured.
  const settings = { ctrl: 'ili9341', override: 0, rot: '0x80', bgr: 1, swap: 1, cal: 0 };
  const SUPPORTED = ['ili9341', 'st7789'];
  // ST7789 rotation comes from the driver's own table: index -> LVGL rotation.
  const ST7789_ROT = { '0x00': 0, '0x60': 90, '0xC0': 180, '0xA0': 270 };

  const init = () => {
    try { Object.assign(settings, JSON.parse(localStorage.getItem('cyd-board'))); } catch { /* ignore */ }
  };

  const sb = () => (typeof State !== 'undefined' && State.data && State.data.S && State.data.S.board) || {};
  const profile = () => {
    const id = sb().profile;
    return id && typeof BoardRegistry !== 'undefined' ? BoardRegistry.byId(id) : null;
  };

  /** Resolved display configuration for the current project. */
  const resolve = () => {
    const b = sb();
    const prof = profile();
    const configured = !!b.configured;
    const num = (v, d) => (v === 0 || v === 1 ? v : (v === true ? 1 : (v === false ? 0 : d)));
    let controller;
    let rot;
    if (configured && b.controller) controller = b.controller;
    else if (settings.override) controller = settings.ctrl;
    else controller = prof?.display?.driver || settings.ctrl;
    if (configured && b.rot) rot = b.rot;
    else if (settings.override) rot = settings.rot;
    else rot = prof?.display?.rot || settings.rot;
    return {
      controller,
      rot: String(rot),
      bgr: configured ? num(b.bgr, 0) : num(settings.bgr, 1),
      swap: configured ? num(b.swap, 1) : num(settings.swap, 1),
      invert: configured ? num(b.invert, 0) : 0,
      configured
    };
  };

  const effectiveController = () => resolve().controller;
  const effectiveRot = () => resolve().rot;

  /** Freeze the current effective configuration into the project, then apply `patch`. */
  const setProject = (patch) => {
    const S = State.data.S;
    if (!S) return;
    if (!S.board || typeof S.board !== 'object') S.board = State.defaultBoard();
    const cur = resolve();
    Object.assign(S.board, { controller: cur.controller, rot: cur.rot, bgr: cur.bgr, swap: cur.swap, invert: cur.invert }, patch, { configured: true });
    State.commit();
  };

  const problem = (severity, message) => {
    if (typeof State === 'undefined' || !State.data) return;
    State.data.problems = State.data.problems || [];
    if (!State.data.problems.some((p) => p.message === message)) {
      State.data.problems.unshift({ severity, file: 'lv_config.py', line: 1, message, source: 'board' });
    }
  };

  /** Normalise S.board.touch (string from older projects, or a registry-style array). */
  const touchKind = () => {
    const t = sb().touch;
    const list = Array.isArray(t) ? t : (t ? [{ type: String(t) }] : []);
    // The first entry is the configured panel; further entries are only alternatives.
    const first = list[0] && list[0].type;
    return first === 'resistive' || first === 'capacitive' ? first : 'none';
  };

  const generate = () => {
    // Board problems describe the current config only; drop any from an earlier selection.
    if (typeof State !== 'undefined' && State.data && Array.isArray(State.data.problems)) {
      State.data.problems = State.data.problems.filter((p) => p.source !== 'board');
    }
    const b = sb();
    const cfg = resolve();
    const controller = cfg.controller;
    const pins = b.pins || {};
    const pin = (v, d) => (v === null || v === undefined || v === '' ? d : v);
    const mosi = pin(pins.tft_mosi, 13), miso = pin(pins.tft_miso, 12), sck = pin(pins.tft_sck, 14);
    const cs = pin(pins.tft_cs, 15), dc = pin(pins.tft_dc, 2), bl = pin(pins.tft_bl, 21), tcs = pin(pins.touch_cs, 33);
    const W = (typeof State !== 'undefined' && State.screenW) ? State.screenW() : 320;
    const H = (typeof State !== 'undefined' && State.screenH) ? State.screenH() : 240;

    if (!SUPPORTED.includes(controller)) {
      problem('error', `Display driver "${controller}" is not supported. Only ili9341 and st7789 are supported.`);
      return `# Unsupported display driver: ${controller}\n# Only ili9341 and st7789 are supported by codegen.\n# Pick ili9341 or st7789 in the Hardware tab.\n`;
    }

    const className = controller === 'st7789' ? 'ST7789' : 'ILI9341';
    const orientation = controller === 'st7789'
      ? ''
      : 'display._ORIENTATION_TABLE = (_DISPLAY_ROT, 0x0, 0x0, 0x0)\n';
    const deg = controller === 'st7789' && cfg.configured ? (ST7789_ROT[cfg.rot] ?? 0) : 0;
    const invert = cfg.invert ? 'display.set_params(0x21)  # INVON: panel needs inverted colours\n' : '';

    const kind = touchKind();
    let touchImports = '';
    let touchCode = '';
    if (kind === 'resistive') {
      const calibration = settings.cal
        ? 'indev.calibrate()\nindev._cal.save()'
        : 'if not indev.is_calibrated:\n    indev.calibrate()\n    indev._cal.save()';
      touchImports = 'import xpt2046\nimport touch_cal_data\n';
      touchCode = `\nindev_bus = machine.SPI.Bus(host=2, mosi=32, miso=39, sck=25)\nindev_device = machine.SPI.Device(spi_bus=indev_bus, freq=2000000, cs=${tcs})\nindev = xpt2046.XPT2046(device=indev_device)\n${calibration}\n`;
    } else if (kind === 'capacitive') {
      problem('warning', 'Capacitive touch is not supported by codegen yet. Touch input is disabled in lv_config.py.');
    }

    return `from micropython import const
import lvgl as lv
import machine
import lcd_bus
import ${controller}
${touchImports}import task_handler

DISPLAY_WIDTH = const(${W})
DISPLAY_HEIGHT = const(${H})
_DISPLAY_ROT = const(${cfg.rot})
_DISPLAY_BGR = const(${cfg.bgr})
_DISPLAY_RGB565_BYTE_SWAP = const(${cfg.swap})

spi_bus = machine.SPI.Bus(host=1, mosi=${mosi}, miso=${miso}, sck=${sck})
display_bus = lcd_bus.SPIBus(spi_bus=spi_bus, freq=24000000, dc=${dc}, cs=${cs})

display = ${controller}.${className}(
    data_bus=display_bus,
    display_width=DISPLAY_WIDTH,
    display_height=DISPLAY_HEIGHT,
    backlight_pin=${bl},
    backlight_on_state=${controller}.STATE_PWM,
    color_space=lv.COLOR_FORMAT.RGB565,
    color_byte_order=${controller}.BYTE_ORDER_BGR if _DISPLAY_BGR else ${controller}.BYTE_ORDER_RGB,
    rgb565_byte_swap=_DISPLAY_RGB565_BYTE_SWAP
)
display.init(1)
${invert}${orientation}display.set_rotation(lv.DISPLAY_ROTATION._${deg})
display.set_power(True)
display.set_backlight(100)
${touchCode}task_handler.TaskHandler()
`;
  };

  const render = () => { /* legacy editor removed; the Hardware workspace owns board settings */ };

  return { settings, init, generate, render, resolve, setProject, touchKind, effectiveController, effectiveRot, SUPPORTED, ST7789_ROT };
})();
