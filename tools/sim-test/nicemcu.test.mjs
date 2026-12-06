import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { boot, sleep } from './run.mjs';
const { w, errors } = await boot();
const ok = (name, cond) => { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) process.exitCode = 1; };
w.eval(`Workspaces.activate('hardware')`); await sleep(300);
const d = w.document;
const card = d.querySelector('[data-board-id="NICEMCU-32S-DEV-2.8IPS"]');
ok('board card listed in Hardware tab', !!card);
ok('registry still has <= 8 boards', w.eval('BoardRegistry.BOARDS.length') <= 8);
card.click(); await sleep(150);
const pins = JSON.parse(w.eval('JSON.stringify(State.data.S.board.pins)'));
ok('pins: mosi13 sck14 cs15 dc12 bl25 rst2 miso-1', pins.tft_mosi === 13 && pins.tft_sck === 14 && pins.tft_cs === 15 && pins.tft_dc === 12 && pins.tft_bl === 25 && pins.tft_rst === 2 && pins.tft_miso === -1);
ok('touch pins: sda33 scl32, no resistive CS claim', pins.touch_sda === 33 && pins.touch_scl === 32 && pins.touch_cs === null);
const g = w.eval('Board.generate()');
fs.writeFileSync('/tmp/lv_config_nicemcu.py', g);
ok('st7789 driver', /^import st7789$/m.test(g) && /st7789\.ST7789\(/.test(g));
ok('SPI bus uses miso=-1', /machine\.SPI\.Bus\(host=1, mosi=13, miso=-1, sck=14\)/.test(g));
ok('dc=12 cs=15 backlight=25', /dc=12, cs=15/.test(g) && /backlight_pin=25/.test(g));
ok('INVON emitted by default', /set_params\(0x21\)/.test(g));
ok('RGB order, byte swap on', /_DISPLAY_BGR = const\(0\)/.test(g) && /_DISPLAY_RGB565_BYTE_SWAP = const\(1\)/.test(g));
ok('shared reset pulse on GPIO2 before SPI init', g.indexOf('machine.Pin(2, machine.Pin.OUT)') > 0 && g.indexOf('machine.Pin(2, machine.Pin.OUT)') < g.indexOf('machine.SPI.Bus'));
ok('CST816D touch: SoftI2C 33/32 addr 0x15 reg 0x02', /SoftI2C\(scl=machine\.Pin\(32\), sda=machine\.Pin\(33\)/.test(g) && /0x15/.test(g) && /readfrom_mem\(_TOUCH_ADDR, 0x02, 5\)/.test(g));
ok('portrait: identity touch mapping, no xpt2046', /lx, ly = x, y/.test(g) && !/xpt2046/.test(g));
ok('no capacitive Problem emitted', !(w.eval('State.data.problems') || []).some((p) => /Capacitive/.test(p.message)));
w.eval(`Board.setProject({ rot: '0x60' })`);
const g90 = w.eval('Board.generate()');
ok('rotation 90 maps touch (y, 239-x)', /lx, ly = y, 239 - x/.test(g90));
w.eval(`Board.setProject({ rot: '0xA0' })`);
ok('rotation 270 maps touch (319-y, x)', /lx, ly = 319 - y, x/.test(w.eval('Board.generate()')));
// other boards untouched: S032 (st7789, resistive) has no reset/touch-i2c, keeps its pins
d.querySelector('[data-board-id="ESP32-2432S032"]').click(); await sleep(100);
const g2 = w.eval('Board.generate()');
ok('other boards unchanged (no reset, no i2c, xpt2046 kept)', !/_reset/.test(g2) && !/SoftI2C/.test(g2) && /xpt2046/.test(g2) && /miso=12/.test(g2) && !/set_params\(0x21\)/.test(g2));
// unsupported capacitive controller (JC2432W328 ships CST820) still reports a Problem
d.querySelector('[data-board-id="JC2432W328"]').click(); await sleep(100);
w.eval('Board.generate()');
ok('CST820 still warns (not generated)', (w.eval('State.data.problems') || []).some((p) => /CST820/.test(p.message)));
// orientation mismatch warning, scoped to the NiceMCU board
d.querySelector('[data-board-id="NICEMCU-32S-DEV-2.8IPS"]').click(); await sleep(100);
w.eval('Board.generate()');
ok('landscape project on portrait panel warns', (w.eval('State.data.problems') || []).some((p) => /does not match display rotation/.test(p.message)));
w.eval(`State.data.S.orient = 'portrait'`);
const gp = w.eval('Board.generate()');
ok('portrait project: no warning, 240x320', !(w.eval('State.data.problems') || []).some((p) => /does not match/.test(p.message)) && /DISPLAY_WIDTH = const\(240\)/.test(gp) && /DISPLAY_HEIGHT = const\(320\)/.test(gp));
fs.writeFileSync('/tmp/lv_config_nicemcu.py', gp);
try { execFileSync('python3', ['-m', 'py_compile', '/tmp/lv_config_nicemcu.py']); ok('generated lv_config.py is valid Python', true); } catch (e) { ok('generated lv_config.py is valid Python: ' + e.message, false); }
console.log('errors', errors.filter((e) => !/getClientRects/.test(e)));
process.exit(process.exitCode || 0);
