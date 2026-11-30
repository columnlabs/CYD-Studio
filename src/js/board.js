/** Board-specific lv_config.py settings and their editor. */
const Board = (() => {
  const settings = { ctrl: 'ili9341', rot: '0x80', bgr: 1, swap: 1, cal: 0 };

  const init = () => {
    try { Object.assign(settings, JSON.parse(localStorage.getItem('cyd-board'))); } catch { /* ignore */ }
  };

  const generate = () => {
    const controller = settings.ctrl;
    const className = controller === 'st7789' ? 'ST7789' : 'ILI9341';
    const calibration = settings.cal
      ? 'indev.calibrate()\nindev._cal.save()'
      : 'if not indev.is_calibrated:\n    indev.calibrate()\n    indev._cal.save()';

    return `from micropython import const
import lvgl as lv
import machine
import lcd_bus
import ${controller}
import xpt2046
import touch_cal_data
import task_handler

DISPLAY_WIDTH = const(240)
DISPLAY_HEIGHT = const(320)
_DISPLAY_ROT = const(${settings.rot})
_DISPLAY_BGR = const(${settings.bgr})
_DISPLAY_RGB565_BYTE_SWAP = const(${settings.swap})

spi_bus = machine.SPI.Bus(host=1, mosi=13, miso=12, sck=14)
indev_bus = machine.SPI.Bus(host=2, mosi=32, miso=39, sck=25)
indev_device = machine.SPI.Device(spi_bus=indev_bus, freq=2000000, cs=33)
display_bus = lcd_bus.SPIBus(spi_bus=spi_bus, freq=24000000, dc=2, cs=15)

display = ${controller}.${className}(
    data_bus=display_bus,
    display_width=DISPLAY_WIDTH,
    display_height=DISPLAY_HEIGHT,
    backlight_pin=21,
    backlight_on_state=${controller}.STATE_PWM,
    color_space=lv.COLOR_FORMAT.RGB565,
    color_byte_order=${controller}.BYTE_ORDER_BGR if _DISPLAY_BGR else ${controller}.BYTE_ORDER_RGB,
    rgb565_byte_swap=_DISPLAY_RGB565_BYTE_SWAP
)
display._ORIENTATION_TABLE = (_DISPLAY_ROT, 0x0, 0x0, 0x0)
display.set_rotation(lv.DISPLAY_ROTATION._0)
display.set_power(True)
display.init(1)
display.set_backlight(100)

indev = xpt2046.XPT2046(device=indev_device)
${calibration}

task_handler.TaskHandler()
`;
  };

  const render = () => {
    const controls = Utils.$('#cfgc');
    if (!controls.innerHTML) {
      controls.innerHTML = `<label>Controller <select id="bc2"><option>ili9341</option><option>st7789</option></select></label>
<label>Rotation <select id="br"><option value="0x80">0x80 portrait</option><option value="0x40">0x40 portrait 180</option><option value="0xC0">0xC0 mirrored</option><option value="0x00">0x00 mirrored 180</option></select></label>
<label><input type="checkbox" id="bb"> BGR</label>
<label><input type="checkbox" id="bs"> Byte swap</label>
<label><input type="checkbox" id="bk"> Recalibrate on boot</label>`;

      controls.onchange = () => {
        settings.ctrl = Utils.$('#bc2').value;
        settings.rot = Utils.$('#br').value;
        settings.bgr = +Utils.$('#bb').checked;
        settings.swap = +Utils.$('#bs').checked;
        settings.cal = +Utils.$('#bk').checked;
        try { localStorage.setItem('cyd-board', JSON.stringify(settings)); } catch { /* ignore */ }
        render();
      };
    }

    Utils.$('#bc2').value = settings.ctrl;
    Utils.$('#br').value = settings.rot;
    Utils.$('#bb').checked = !!settings.bgr;
    Utils.$('#bs').checked = !!settings.swap;
    Utils.$('#bk').checked = !!settings.cal;
    Utils.$('#cfgp').textContent = generate();
  };

  return { settings, init, generate, render };
})();
