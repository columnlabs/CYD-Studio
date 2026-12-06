// Simulated MicroPython board + Web Serial port for driving CYD Studio headlessly.
export class SimBoard {
  constructor({ files = { 'boot.py': '', 'main.py': 'generated' }, firmware = {} } = {}) {
    this.fs = new Map(Object.entries(files));
    this.fw = { lvgl: true, ...firmware };
    this.mode = 'normal'; this.rawBuf = ''; this.port = null; this.pending = '';
    this.running = false; this.displayActive = false; this.bootGen = 0; this.resets = 0;
    this.tests = []; this.openFile = null; this.log = [];
  }
  out(text) { if (this.port && this.port.ctl && this.port.opened) { try { this.port.ctl.enqueue(new TextEncoder().encode(text)); } catch {} } }
  boot() {
    (this.log = this.log || []).push((Date.now()%100000)+' BOOT'); this.resets++; this.mode = 'normal'; this.rawBuf = ''; this.running = false; this.displayActive = false;
    const gen = ++this.bootGen;
    this.out('\r\nets Jun  8 2016 00:22:57\r\nrst:0xc (SW_CPU_RESET)\r\n');
    setTimeout(() => {
      if (gen !== this.bootGen) return;
      this.out('MicroPython v1.25 on ESP32\r\n');
      if (this.fs.has('main.py')) {
        this.running = true;
        this.out('main: importing lv_config\r\n');
        setTimeout(() => { if (gen === this.bootGen && this.running) { this.displayActive = true; this.out('main: display up\r\n'); } }, 900);
      } else this.out('>>> ');
    }, 250);
  }
  ls() { return '[' + [...this.fs.keys()].map((k) => `'${k}'`).join(', ') + ']'; }
  onBytes(chunk) {
    const text = new TextDecoder().decode(chunk);
    for (const ch of text) this.onChar(ch);
  }
  onChar(ch) {
    if (/[\x01-\x04]/.test(ch)) (this.ev = this.ev || []).push([Date.now() % 100000, 'ctl' + ch.charCodeAt(0), this.mode]);
    if (ch === '\x03') {
      if (this.mode === 'normal') { if (this.running) { this.running = false; this.out('\r\nKeyboardInterrupt\r\n'); } this.pending = ''; this.out('>>> '); }
      return;
    }
    if (ch === '\x01') { this.mode = 'raw'; this.rawBuf = ''; this.out('raw REPL; CTRL-B to exit\r\n>'); return; }
    if (ch === '\x02') { if (this.mode === 'raw') { this.mode = 'normal'; this.out('\r\nMicroPython v1.25 on ESP32\r\n>>> '); } return; }
    if (ch === '\x04') { if (this.mode === 'raw') this.exec(this.rawBuf); this.rawBuf = ''; return; }
    if (this.mode === 'raw') { this.rawBuf += ch; return; }
    if (ch === '\r') {
      const line = this.pending; this.pending = '';
      if (/machine\.reset\(\)/.test(line)) { this.boot(); } else this.out('\r\n>>> ');
    } else if (ch !== '\n') this.pending += ch;
  }
  reply(stdout = '', stderr = '', delay = 20) {
    setTimeout(() => this.out('OK' + stdout + '\x04' + stderr + '\x04>'), delay);
  }
  exec(code) {
    this.log.push((Date.now()%100000)+' '+code.split('\n')[0].slice(0, 40));
    if (!this.mode === 'raw') return;
    if (/f=open\("([^"]+)",'wb'\)/.test(code)) { const p = code.match(/f=open\("([^"]+)",'wb'\)/)[1]; this.openFile = p.replace(/^\//, ''); this.fs.set(this.openFile, ''); return this.reply(); }
    if (/f\.write\(binascii\.a2b_base64\("([^"]*)"\)\)/.test(code)) { const b = code.match(/a2b_base64\("([^"]*)"\)/)[1]; this.fs.set(this.openFile, this.fs.get(this.openFile) + Buffer.from(b, 'base64').toString()); return this.reply(); }
    if (/^f\.close\(\)/.test(code)) return this.reply();
    if (/os\.mkdir/.test(code)) return this.reply();
    if (code.includes("'main.py.cydwiz'")) {
      // hold or restore script
      const f = this.fs;
      if (code.includes("os.rename('main.py', 'main.py.cydwiz')")) {
        if (f.has('main.py')) { if (f.has('main.py.cydwiz')) f.delete('main.py.cydwiz'); f.set('main.py.cydwiz', f.get('main.py')); f.delete('main.py'); }
      } else if (f.has('main.py.cydwiz')) {
        if (f.has('main.py')) f.delete('main.py.cydwiz'); else { f.set('main.py', f.get('main.py.cydwiz')); f.delete('main.py.cydwiz'); }
      }
      return this.reply('LS: ' + this.ls() + '\r\n');
    }
    if (code.includes('UNAME:')) return this.reply(`UNAME: (sysname='esp32', machine='ESP32 module with ESP32')\r\nFREE: ${this.displayActive ? 18000 : 112000}\r\nFLASH: 4194304\r\nPSRAM: n/a\r\nLVGL: ${this.fw.lvgl ? 'yes' : 'no ImportError'}\r\n`);
    if (code.includes('DISPLAY_OK')) {
      const g = (re) => (code.match(re) || [])[1];
      const t = { driver: g(/^import (ili9341|st7789)$/m), bgr: /BYTE_ORDER_BGR/.test(code), swap: g(/rgb565_byte_swap=(\d)/), inv: /d\.set_params\(0x21\)/.test(code), rot: g(/_ORIENTATION_TABLE = \((0x[0-9A-F]+)/i), deg: g(/DISPLAY_ROTATION\._(\d+)/), W: g(/display_width=(\d+)/), H: g(/display_height=(\d+)/) };
      this.tests.push(t);
      if (this.displayActive) return this.reply('', '', 40), setTimeout(() => {}, 0), void this.replyRaw('Traceback (most recent call last):\r\nMemoryError: memory allocation failed, allocating 153600 bytes\r\nFREE_AT_FAIL 18000\r\n');
      if (t.driver === 'st7789' && !this.fs.has('st7789.py')) return this.replyRaw("Traceback (most recent call last):\r\nImportError: no module named 'st7789'\r\n");
      return setTimeout(() => this.out('OKFB: 28800\r\nDISPLAY_OK free 91000\r\n\x04\x04>'), 700);
    }
    if (code.includes('TOUCH_HITS')) return setTimeout(() => this.out('OKCALIBRATED: True\r\nTOUCH_HITS: 3 [(10, 20), (30, 40), (50, 60)]\r\n\x04\x04>'), 600);
    return this.reply();
  }
  replyRaw(text) { setTimeout(() => this.out('OK' + text + '\x04\x04>'), 40); }
}

export class SimPort {
  constructor(board, { resetOnOpen = true } = {}) { this.board = board; this.opened = false; this.resetOnOpen = resetOnOpen; board.port = this; }
  async open() {
    this.opened = true;
    this.readable = new ReadableStream({ start: (c) => { this.ctl = c; } });
    this.writable = new WritableStream({ write: (chunk) => this.board.onBytes(chunk) });
    if (this.resetOnOpen) this.board.boot();
  }
  async close() { this.opened = false; try { this.ctl.close(); } catch {} this.readable = null; this.writable = null; }
}
