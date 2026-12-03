/** Board-specific lv_config.py settings and their editor. */
const Board = (() => {
  const settings = { ctrl: 'ili9341', override: 0, rot: '0x80', bgr: 1, swap: 1, cal: 0 };

  const init = () => {
    try { Object.assign(settings, JSON.parse(localStorage.getItem('cyd-board'))); } catch { /* ignore */ }
  };

  /** Board profile owns the display driver until the user picks one by hand. */
  const effectiveController = () => {
    if (settings.override) return settings.ctrl;
    const profile = State?.data?.S?.board?.profile;
    const prof = profile && typeof Hardware !== 'undefined' && Hardware.profileById
      ? Hardware.profileById(profile)
      : null;
    return prof?.ctrl || prof?.display?.driver || settings.ctrl;
  };

  /** Board profile owns the rotation until the user picks one by hand. */
  const effectiveRot = () => {
    if (settings.override) return settings.rot;
    const profile = State?.data?.S?.board?.profile;
    const prof = profile && typeof Hardware !== 'undefined' && Hardware.profileById
      ? Hardware.profileById(profile)
      : null;
    return prof?.rot || prof?.display?.rot || settings.rot;
  };

  const generate = () => {
    const sb = typeof State !== 'undefined' && State.data.S?.board;
    const controller = effectiveController();
    const rot = effectiveRot();
    const pins = sb?.pins || {};
    const mosi = pins.tft_mosi ?? 13, miso = pins.tft_miso ?? 12, sck = pins.tft_sck ?? 14;
    const cs = pins.tft_cs ?? 15, dc = pins.tft_dc ?? 2, bl = pins.tft_bl ?? 21, tcs = pins.touch_cs ?? 33;
    const className = controller === 'st7789' ? 'ST7789' : 'ILI9341';
    const orientation = controller === 'st7789'
      ? ''
      : `display._ORIENTATION_TABLE = (_DISPLAY_ROT, 0x0, 0x0, 0x0)\n`;
    const calibration = settings.cal
      ? 'indev.calibrate()\nindev._cal.save()'
      : 'if not indev.is_calibrated:\n    indev.calibrate()\n    indev._cal.save()';
    const W = (typeof State !== 'undefined' && State.screenW) ? State.screenW() : 320;
    const H = (typeof State !== 'undefined' && State.screenH) ? State.screenH() : 240;

    const supported = controller === 'ili9341' || controller === 'st7789';
    if (!supported) {
      const msg = `Display driver "${controller}" is not supported. Only ili9341 and st7789 are supported.`;
      if (typeof State !== 'undefined' && State.data) {
        State.data.problems = State.data.problems || [];
        if (!State.data.problems.some(p => p.message === msg)) {
          State.data.problems.unshift({ severity: 'error', file: 'lv_config.py', line: 1, message: msg, source: 'codegen' });
        }
      }
      return `# Unsupported display driver: ${controller}\n# Only ili9341 and st7789 are supported by codegen.\n# Please select ili9341 or st7789 in the Hardware tab.\n# task_handler.TaskHandler()\n`;
    }

    const touchList = Array.isArray(sb?.touch) ? sb.touch : (sb?.touch ? [{ type: String(sb.touch) }] : []);
    const hasResistiveTouch = touchList.some(t => t.type === 'resistive' && t.controller === 'XPT2046');
    const hasCapacitiveTouch = touchList.some(t => t.type === 'capacitive');
    let touchImports = '';
    let touchCode = '';
    if (hasResistiveTouch) {
      touchImports = 'import xpt2046\nimport touch_cal_data\n';
      touchCode = `
indev_bus = machine.SPI.Bus(host=2, mosi=32, miso=39, sck=25)
indev_device = machine.SPI.Device(spi_bus=indev_bus, freq=2000000, cs=${tcs})
indev = xpt2046.XPT2046(device=indev_device)
${calibration}
`;
    } else if (hasCapacitiveTouch) {
      const msg = 'Capacitive touch is not yet supported in codegen. Touch input will be disabled.';
      if (typeof State !== 'undefined' && State.data) {
        State.data.problems = State.data.problems || [];
        if (!State.data.problems.some(p => p.message === msg)) {
          State.data.problems.unshift({ severity: 'warning', file: 'lv_config.py', line: 1, message: msg, source: 'codegen' });
        }
      }
    }

    return `from micropython import const
import lvgl as lv
import machine
import lcd_bus
import ${controller}
${touchImports}import task_handler

DISPLAY_WIDTH = const(${W})
DISPLAY_HEIGHT = const(${H})
_DISPLAY_ROT = const(${rot})
_DISPLAY_BGR = const(${settings.bgr})
_DISPLAY_RGB565_BYTE_SWAP = const(${settings.swap})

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
${orientation}display.set_rotation(lv.DISPLAY_ROTATION._0)
display.set_power(True)
display.set_backlight(100)
${touchCode}task_handler.TaskHandler()
`;
  };

  const render = () => {
    const controls = Utils.$('#cfgc');
    if (!controls) return;
    if (!controls.innerHTML) {
      controls.innerHTML = `<label>Controller <select id="bc2"><option>ili9341</option><option>st7789</option></select></label>
<label>Rotation <select id="br"><option value="0x80">0x80 portrait</option><option value="0x40">0x40 portrait 180</option><option value="0xC0">0xC0 mirrored</option><option value="0x00">0x00 mirrored 180</option></select></label>
<label><input type="checkbox" id="bb"> BGR</label>
<label><input type="checkbox" id="bs"> Byte swap</label>
<label><input type="checkbox" id="bk"> Recalibrate on boot</label>`;

      controls.onchange = () => {
        settings.ctrl = Utils.$('#bc2').value;
        settings.override = 1;
        settings.rot = Utils.$('#br').value;
        settings.bgr = +Utils.$('#bb').checked;
        settings.swap = +Utils.$('#bs').checked;
        settings.cal = +Utils.$('#bk').checked;
        try { localStorage.setItem('cyd-board', JSON.stringify(settings)); } catch { /* ignore */ }
        render();
      };
    }

    Utils.$('#bc2').value = effectiveController();
    Utils.$('#br').value = settings.rot;
    Utils.$('#bb').checked = !!settings.bgr;
    Utils.$('#bs').checked = !!settings.swap;
    Utils.$('#bk').checked = !!settings.cal;
    Utils.$('#cfgp').textContent = generate();
  };

  return { settings, init, generate, render, effectiveController, effectiveRot };
})();