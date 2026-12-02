/** Web Serial / MicroPython REPL connection and project deployment (xterm-backed). */
const Serial = (() => {
  let port;
  let writer;
  let reader;
  let buffer = '';
  let term = null;
  let fitAddon = null;
  const deployedHashes = new Map();

  const hashBytes = (data) => {
    const str = typeof data === 'string' ? data : String.fromCharCode(...data);
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return h.toString(36) + ':' + str.length;
  };

  const parseTracebacks = (chunk) => {
    const re = /File\s+"([^"]+)",\s+line\s+(\d+)/g;
    let m;
    let added = false;
    while ((m = re.exec(chunk)) !== null) {
      const file = m[1].replace(/^\//, '');
      const line = parseInt(m[2], 10) || 1;
      const problems = State.data.problems || (State.data.problems = []);
      if (!problems.some((p) => p.file === file && p.line === line && p.source === 'device')) {
        problems.unshift({ severity: 'error', file, line, message: 'Device traceback at line ' + line, source: 'device' });
        added = true;
      }
    }
    if (added) {
      if (typeof Status !== 'undefined') Status.setProblems(State.data.problems.length);
      if (typeof CodeWorkspace !== 'undefined' && CodeWorkspace.renderProblems) CodeWorkspace.renderProblems();
    }
  };

  const log = (text) => {
    buffer += text;
    if (buffer.length > 20000) buffer = buffer.slice(-10000);
    parseTracebacks(text);
    if (term) {
      try { term.write(typeof text === 'string' ? text.replace(/\n/g, '\r\n') : text); } catch { /* ignore */ }
    }
    const output = Utils.$('#cout');
    if (output) { output.textContent = buffer.slice(-5000); output.scrollTop = 1e9; }
  };

  const ensureTerm = () => {
    if (term || typeof Terminal === 'undefined') return term;
    const el = Utils.$('#term');
    if (!el) return null;
    term = new Terminal({
      cursorBlink: true,
      fontSize: 12,
      fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      theme: { background: '#111114', foreground: '#d4d4d8', cursor: '#f59e0b', selectionBackground: 'rgba(245,158,11,.25)' },
      convertEol: false,
      scrollback: 5000
    });
    try {
      const FA = window.FitAddon;
      if (FA) { fitAddon = new (FA.FitAddon || FA)(); term.loadAddon(fitAddon); }
    } catch { /* no fit */ }
    term.open(el);
    try { fitAddon && fitAddon.fit(); } catch { /* ignore */ }
    term.onData((data) => { if (port && writer) transmit(data).catch(() => {}); });
    return term;
  };

  const fit = () => { try { fitAddon && fitAddon.fit(); } catch { /* ignore */ } };

  const transmit = async (text) => {
    if (!writer) return;
    const bytes = new TextEncoder().encode(text);
    for (let i = 0; i < bytes.length; i += 128) {
      await writer.write(bytes.subarray(i, i + 128));
      await Utils.sleep(4);
    }
  };

  /** Reveal the REPL dock (kept hidden until a board is connected) and focus its Console tab. */
  const showConsole = () => {
    const dock = Utils.$('#output');
    if (dock) { dock.hidden = false; dock.classList.remove('collapsed'); }
    const separator = Utils.$('#split-bottom');
    if (separator) separator.hidden = false;
    if (typeof Tabs !== 'undefined') Tabs.select(6);
    if (typeof Split !== 'undefined' && Split.set) Split.set('dock', 280);
    ensureTerm();
    requestAnimationFrame(() => fit());
  };

  const connect = async () => {
    if (port) return;
    if (!navigator.serial) throw new Error('Web Serial not available in this browser; use Download .zip');
    showConsole();
    if (typeof Status !== 'undefined') Status.setConnection('connecting');
    try {
      port = await navigator.serial.requestPort();
      await port.open({ baudRate: 115200 });
    } catch (e) {
      port = null;
      if (typeof Status !== 'undefined') Status.setConnection('disconnected');
      throw e;
    }
    if (typeof Status !== 'undefined') Status.setConnection('connected');
    writer = port.writable.getWriter();
    const decoder = new TextDecoderStream();
    port.readable.pipeTo(decoder.writable);
    reader = decoder.readable.getReader();
    (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) log(value);
        }
      } catch { /* disconnect */ }
      port = null; writer = null; reader = null;
      if (typeof Status !== 'undefined') Status.setConnection('disconnected');
    })();
  };

  const waitFor = async (text, from, timeout) => {
    const started = Date.now();
    while (!buffer.slice(from).includes(text)) {
      if (Date.now() - started > timeout) throw new Error('device timeout');
      await Utils.sleep(15);
    }
  };

  const exec = async (command) => {
    const from = buffer.length;
    await transmit(command + '\x04');
    await waitFor('\x04>', from, 20000);
  };

  const writeFile = async (name, data) => {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    await exec(`import binascii\nf=open(${JSON.stringify(name)},'wb')`);
    for (let i = 0; i < bytes.length; i += 768) {
      const chunk = String.fromCharCode(...bytes.subarray(i, i + 768));
      await exec(`f.write(binascii.a2b_base64('${btoa(chunk)}'))`);
    }
    await exec('f.close()');
  };

  const deploy = async (force = false, options = {}) => {
    try {
      await connect();
      Utils.st('connecting');
      await transmit('\x03\x03');
      await Utils.sleep(300);
      const from = buffer.length;
      await transmit('\x01');
      await waitFor('>', from, 4000);
      const files = typeof VFS !== 'undefined' ? Object.entries(VFS.allFiles()) : PythonCodegen.projectFiles();
      let uploaded = 0, skipped = 0;
      for (const [name, data] of files) {
        const h = hashBytes(data);
        if (!force && deployedHashes.get(name) === h) { skipped++; continue; }
        Utils.st('uploading ' + name);
        await writeFile(name, data);
        deployedHashes.set(name, h);
        uploaded++;
      }
      await transmit('\x02');
      await Utils.sleep(150);
      if (options.reboot === false) {
        // Leave the board in the normal REPL; the caller decides how to restart it.
        Utils.st(`synced ${uploaded} file(s), skipped ${skipped} unchanged`);
      } else {
        await transmit('\x04');
        Utils.st(`deployed ${uploaded} file(s), skipped ${skipped} unchanged`);
      }
    } catch (error) {
      Utils.st(error.message || String(error));
    }
  };

  const listDeviceFiles = async () => {
    if (!port) return [];
    const from = buffer.length;
    await transmit('\x03\x03\x01');
    await waitFor('>', from, 3000);
    const execStart = buffer.length;
    await transmit("import os,json;print(json.dumps([[f,os.stat(f)[6]] for f in os.listdir()]))\x04");
    await waitFor('\x04>', execStart, 4000);
    await transmit('\x02');
    const slice = buffer.slice(execStart);
    const m = slice.match(/\[\[.*?\]\]/s);
    try { return m ? JSON.parse(m[0]) : []; } catch { return []; }
  };

  const init = () => {
    const deployBtn = Utils.$('#deploy-board');
    if (deployBtn) deployBtn.onclick = deploy;
    Utils.$('#sync-files') && (Utils.$('#sync-files').onclick = deploy);
    Utils.$('#cn') && (Utils.$('#cn').onclick = () =>
      connect().then(() => { Utils.st('connected'); fit(); term && term.focus(); }).catch((error) => Utils.st(error.message || String(error))));
    Utils.$('#rs') && (Utils.$('#rs').onclick = async () => {
      try { await hardReset(); }
      catch (error) { Utils.st(error.message || String(error)); }
    });
    Utils.$('#ir') && (Utils.$('#ir').onclick = async () => {
      try { await connect(); await transmit('\x03\x03'); }
      catch (error) { Utils.st(error.message || String(error)); }
    });
    Utils.$('#term-clear') && (Utils.$('#term-clear').onclick = () => { if (term) term.clear(); buffer = ''; });
    Utils.$('#ls-files') && (Utils.$('#ls-files').onclick = async () => {
      try { await connect(); await transmit("import os\r\nprint(os.listdir())\r\n"); }
      catch (error) { Utils.st(error.message || String(error)); }
    });
    // fallback input
    const cin = Utils.$('#cin');
    if (cin) cin.onkeydown = (event) => {
      if (event.key === 'Enter' && port) { transmit(event.target.value + '\r\n'); event.target.value = ''; }
    };
    // Fit on resize
    window.addEventListener('resize', () => fit());
    // Init terminal lazily when console tab becomes visible
    const con = Utils.$('#con');
    if (con) {
      new MutationObserver(() => { if (!con.hidden) { ensureTerm(); fit(); } }).observe(con, { attributes: true, attributeFilter: ['hidden'] });
    }
  };

  /** Reset the board so freshly deployed files are executed (hard machine.reset). */
  const reboot = async () => hardReset();

  /**
   * Hard-reset the board with machine.reset(). A full MCU reset clears the SPI
   * bus and every peripheral's state, so a freshly synced project starts from a
   * clean slate instead of inheriting a half-initialised bus (which can raise
   * "invalid conversion to int" style errors while the panel is re-probed).
   */
  const hardReset = async () => {
    await connect();
    await transmit('\x03');
    await Utils.sleep(80);
    // The REPL submits on carriage return; a bare \n is swallowed and the
    // statements would concatenate without ever running.
    await transmit('import machine; machine.reset()\r');
  };

  return { init, connect, deploy, reboot, hardReset, fit, ensureTerm, showConsole, listDeviceFiles, buffer: () => buffer, get connected() { return !!port; } };
})();
