/**
 * Web Serial / MicroPython REPL connection, hash-manifest file sync, and the
 * one-click Run state machine (connect -> interrupt -> sync -> reset -> stream).
 *
 * Sync only ever reads the small `/.cyd_manifest.json` from the board. Local
 * CRC32 hashes are compared against it, so unchanged files are never uploaded.
 */
const Serial = (() => {
  const MANIFEST = '/.cyd_manifest.json';
  const BAUD = 115200;
  const IGNORE = new Set([
    '.git', '.gitignore', '__pycache__', '.DS_Store', '.pytest_cache',
    'node_modules', '.venv', 'venv', '.idea', '.vscode'
  ]);

  let port = null;
  let lastPort = null;
  let writer = null;
  let reader = null;
  let readGeneration = 0;
  let connecting = null;
  let buffer = '';
  let logged = 0; // total characters ever logged; lets marks survive buffer trimming
  let term = null;
  let fitAddon = null;
  let fitFrame = 0;
  let activeRun = null;
  let runSeq = 0;
  let runState = 'idle';
  let previewTimer = null;

  const sleep = (ms) => Utils.sleep(ms);
  const status = (state) => {
    if (typeof Status !== 'undefined') Status.setConnection(state);
  };

  const cancelled = () => {
    const error = new Error('Run cancelled');
    error.cancelled = true;
    return error;
  };
  const checkRun = (token) => { if (token && token.cancelled) throw cancelled(); };

  const withTimeout = (promise, ms, message) => {
    let timer;
    return Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); })
    ]).finally(() => clearTimeout(timer));
  };

  /** Sleep in small slices so Stop can interrupt the Run state machine promptly. */
  const wait = async (ms, token) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      checkRun(token);
      await sleep(Math.min(100, Math.max(1, end - Date.now())));
    }
    checkRun(token);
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
    const value = String(text ?? '');
    buffer += value;
    logged += value.length;
    if (buffer.length > 40000) buffer = buffer.slice(-20000);
    parseTracebacks(value);
    if (term) {
      try {
        const normalized = value.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n/g, '\r\n');
        term.write(normalized);
      } catch { /* ignore */ }
    }
    const output = Utils.$('#cout');
    if (output) { output.textContent = buffer.slice(-10000); output.scrollTop = 1e9; }
  };

  const fit = () => {
    const wrap = Utils.$('#term-wrap');
    if (!wrap || wrap.clientWidth < 20 || wrap.clientHeight < 20) return;
    try { if (fitAddon) fitAddon.fit(); } catch { /* xterm not measurable yet */ }
  };

  const scheduleFit = () => {
    cancelAnimationFrame(fitFrame);
    fitFrame = requestAnimationFrame(fit);
  };

  const observeTermSize = () => {
    const wrap = Utils.$('#term-wrap');
    if (!wrap || typeof ResizeObserver === 'undefined' || wrap.dataset.termObserved) return;
    wrap.dataset.termObserved = '1';
    // Fit on every content-box change, including while the splitter is dragged.
    new ResizeObserver(() => scheduleFit()).observe(wrap);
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
    observeTermSize();
    scheduleFit();
    term.onData((data) => { if (port && writer) transmit(data).catch(() => {}); });
    if (buffer) {
      try {
        const history = buffer.slice(-12000).replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n/g, '\r\n');
        term.write(history);
      } catch { /* ignore */ }
    }
    return term;
  };

  const transmit = async (text, timeout = 5000) => {
    if (!writer) throw new Error('Board is not connected');
    const bytes = new TextEncoder().encode(text);
    const write = async () => {
      for (let i = 0; i < bytes.length; i += 128) {
        await writer.write(bytes.subarray(i, i + 128));
        await sleep(2);
      }
    };
    await withTimeout(write(), timeout, 'Timed out writing to the board');
  };

  /** A position in the output stream that stays valid even when the log buffer is trimmed. */
  const mark = () => logged;
  const since = (m) => buffer.slice(Math.max(0, buffer.length - (logged - m)));

  const waitFor = async (text, from, timeout, message = 'Board did not respond') => {
    const started = Date.now();
    while (!since(from).includes(text)) {
      if (Date.now() - started > timeout) throw new Error(message);
      await sleep(15);
    }
  };

  const interrupt = async (count = 2, gap = 120) => {
    for (let i = 0; i < count; i++) {
      await transmit('\x03', 2500);
      if (i < count - 1) await sleep(gap);
    }
  };

  /** Send Ctrl-C repeatedly for `ms` milliseconds (awaited). Used right after a reset so a
   * freshly booted program is interrupted before it can finish starting. */
  const interruptBurst = async (ms = 2000, gap = 70) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      try { await transmit('\x03', 2500); } catch { break; }
      await sleep(gap);
    }
  };

  const readLoop = (generation) => {
    (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) log(value);
        }
      } catch { /* disconnect or intentional close */ }
      // Do not clobber a newer connection opened while this loop was unwinding.
      if (generation !== readGeneration) return;
      const wasRunning = runState === 'running';
      port = null;
      writer = null;
      reader = null;
      status('disconnected');
      if (wasRunning) log('\r\n[serial] Board disconnected.\r\n');
    })();
  };

  const openCurrentPort = async () => {
    if (!port) throw new Error('No serial port selected');
    await withTimeout(
      Promise.resolve(port.open({ baudRate: BAUD })),
      8000,
      'Timed out opening the serial port'
    );
    lastPort = port;
    writer = port.writable.getWriter();
    const decoder = new TextDecoderStream();
    port.readable.pipeTo(decoder.writable).catch(() => {});
    reader = decoder.readable.getReader();
    readLoop(++readGeneration);
  };

  const closePort = async () => {
    readGeneration++;
    const oldPort = port;
    const oldReader = reader;
    const oldWriter = writer;
    port = null;
    reader = null;
    writer = null;
    try { if (oldReader) await oldReader.cancel(); } catch { /* ignore */ }
    try { if (oldReader && oldReader.releaseLock) oldReader.releaseLock(); } catch { /* ignore */ }
    try { if (oldWriter) await oldWriter.close(); } catch { /* ignore */ }
    try { if (oldWriter && oldWriter.releaseLock) oldWriter.releaseLock(); } catch { /* ignore */ }
    try { if (oldPort) await oldPort.close(); } catch { /* ignore */ }
    status('disconnected');
  };

  const grantedPort = async () => {
    if (!navigator.serial || !navigator.serial.getPorts) return null;
    try {
      const ports = await navigator.serial.getPorts();
      return ports.find((candidate) => candidate === lastPort) || ports[0] || null;
    } catch {
      return null;
    }
  };

  const connect = async (options = {}) => {
    if (port && writer) return;
    if (connecting) return connecting;
    if (!navigator.serial) throw new Error('Web Serial not available in this browser; use Download .zip');
    showConsole();
    status('connecting');
    connecting = (async () => {
      if (port && !writer) await closePort();
      let selected = await grantedPort();
      if (!selected) {
        if (options.request === false) throw new Error('No serial port has been granted yet');
        selected = await navigator.serial.requestPort();
      }
      port = selected;
      try {
        await openCurrentPort();
      } catch (error) {
        await closePort();
        throw new Error('Could not open the serial port: ' + (error.message || error));
      }
      status('connected');
      log('\r\n[serial] Connected.\r\n');
    })();
    try { await connecting; }
    catch (error) { status('disconnected'); throw error; }
    finally { connecting = null; }
  };

  /** Enter/leave MicroPython's raw REPL (Ctrl-A / Ctrl-B). */
  const enterRaw = async () => {
    // Ctrl-B makes sure a previous interrupted session is not still in raw mode;
    // Ctrl-C clears any half-typed input before Ctrl-A switches modes.
    await transmit('\x02\x03', 2500);
    await sleep(100);
    const from = mark();
    await transmit('\x01', 2500);
    await waitFor('raw REPL; CTRL-B to exit\r\n>', from, 4000, 'Board did not enter the raw REPL');
  };

  /** Retry entering the raw REPL; a booting board or a busy program often needs a second try. */
  const enterRawReliable = async (attempts = 5) => {
    let last = null;
    for (let i = 0; i < attempts; i++) {
      try {
        await interrupt(2, 100);
        await sleep(150 + i * 150);
        await enterRaw();
        return;
      } catch (error) { last = error; }
    }
    throw last || new Error('Board did not enter the raw REPL');
  };

  const leaveRaw = async () => {
    try { await transmit('\x02', 2500); } catch { /* disconnected */ }
    await sleep(80);
  };

  /**
   * Execute one block in the raw REPL. The protocol is:
   *   OK + stdout + \x04 + stderr + \x04 + ">"
   * Returning stdout separately keeps device JSON parseable.
   */
  const rawExec = async (code, timeout = 8000) => {
    if (!writer) throw new Error('Board is not connected');
    const from = mark();
    await transmit(code + '\x04', Math.min(timeout, 6000));
    await waitFor('\x04>', from, timeout, 'Board did not answer the REPL command');
    const slice = since(from);
    const ok = slice.indexOf('OK');
    const start = ok >= 0 ? ok + 2 : 0;
    const first = slice.indexOf('\x04', start);
    const second = slice.indexOf('\x04', first >= 0 ? first + 1 : start);
    const out = first >= 0 ? slice.slice(start, first) : slice.slice(start);
    const errText = (first >= 0 && second > first) ? slice.slice(first + 1, second).trim() : '';
    if (errText) {
      const lastLine = errText.split('\n').map((line) => line.trim()).filter(Boolean).pop() || errText;
      if (/Traceback|Error|Exception/i.test(errText)) {
        const error = new Error(lastLine);
        error.raw = errText;
        throw error;
      }
    }
    return out;
  };

  // ---- content hashes and the on-device manifest ---------------------------
  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let value = i;
      for (let bit = 0; bit < 8; bit++) value = (value & 1) ? (0xEDB88320 ^ (value >>> 1)) : (value >>> 1);
      table[i] = value >>> 0;
    }
    return table;
  })();

  const crc32 = (bytes) => {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  };
  const hexHash = (bytes) => crc32(bytes).toString(16).padStart(8, '0');

  const boardPath = (path) => '/' + String(path || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const localPath = (path) => String(path || '').replace(/^\/+/, '');

  const ignoredPath = (path) => {
    const parts = String(path || '').replace(/^\/+/, '').split('/');
    return parts.some((part) => IGNORE.has(part) || /\.pyc$/i.test(part));
  };

  const projectId = () => (typeof Projects !== 'undefined' && Projects.currentId) ? Projects.currentId : 'scratch';
  const boardName = () => {
    const board = State.data?.S?.board;
    return (board && (board.profile || board.id)) || 'ESP32-2432S028R';
  };

  const cacheKey = () => 'cyd-manifest:' + projectId() + ':' + boardName().replace(/[^\w.-]+/g, '_');

  const readCache = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(cacheKey()) || 'null');
      if (parsed && parsed.version === 1 && parsed.files && typeof parsed.files === 'object') return parsed;
    } catch { /* corrupt/blocked */ }
    return null;
  };

  const writeCache = (manifest) => {
    try { localStorage.setItem(cacheKey(), JSON.stringify(manifest)); } catch { /* quota */ }
  };

  /** Local deployable files -> { '/path': {hash,size,data} }. */
  const localFiles = (source) => {
    const out = {};
    if (typeof VFS === 'undefined' || !VFS.allFiles) return out;
    const files = source || VFS.allFiles() || {};
    for (const [rawPath, data] of Object.entries(files)) {
      if (!rawPath || ignoredPath(rawPath)) continue;
      const path = boardPath(rawPath);
      if (path === '/' || path === MANIFEST) continue;
      const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
      if (!bytes || typeof bytes.length !== 'number') continue;
      out[path] = { hash: hexHash(bytes), size: bytes.length, data: bytes };
    }
    return out;
  };

  const normalizeRemote = (files) => {
    const map = {};
    for (const [path, value] of Object.entries(files || {})) {
      if (!path || path === MANIFEST || ignoredPath(path)) continue;
      const hash = typeof value === 'string' ? value : (value && value.hash) || '';
      if (hash) map[boardPath(path)] = String(hash);
    }
    return map;
  };

  const diffFiles = (local, remote) => {
    const uploaded = [];
    const unchanged = [];
    const deleted = [];
    for (const [path, entry] of Object.entries(local)) {
      if (remote[path] === entry.hash) unchanged.push(path);
      else uploaded.push(path);
    }
    for (const path of Object.keys(remote || {})) {
      if (path === MANIFEST || ignoredPath(path)) continue;
      if (!local[path]) deleted.push(path);
    }
    return { uploaded: uploaded.sort(), unchanged, deleted: deleted.sort() };
  };

  const readBoardManifest = async () => {
    const code = [
      'try:',
      ' f=open(' + JSON.stringify(MANIFEST) + ')',
      ' d=f.read()',
      ' f.close()',
      ' print(d)',
      'except Exception:',
      ' pass'
    ].join('\n');
    let out;
    try { out = await rawExec(code, 6000); }
    catch { return null; }
    const text = String(out || '').trim();
    if (!text) return null;
    try {
      const parsed = JSON.parse(text);
      if (parsed && parsed.version === 1 && parsed.files && typeof parsed.files === 'object') return parsed;
    } catch { /* corrupt manifest */ }
    return null;
  };

  /** Recover hashes from the board without transferring project files. */
  const scanBoardManifest = async () => {
    const code = [
      'import os,binascii,json',
      'res={}',
      'def walk(base):',
      '    for entry in os.ilistdir(base):',
      '        name=entry[0]',
      '        kind=entry[1]',
      '        path=(base+"\/"+name) if base else name',
      '        if name in (".git","__pycache__"):',
      '            continue',
      '        if kind & 0x4000:',
      '            walk(path)',
      '        else:',
      '            if path == ".cyd_manifest.json":',
      '                continue',
      '            try:',
      '                f=open(path,"rb")',
      '                crc=0',
      '                while True:',
      '                    block=f.read(1024)',
      '                    if not block:',
      '                        break',
      '                    crc=binascii.crc32(block,crc)',
      '                f.close()',
      '                res["\/"+path]=("%08x"%(crc & 0xffffffff))',
      '            except Exception:',
      '                pass',
      'walk("")',
      'print(json.dumps(res))'
    ].join('\n');
    const out = await rawExec(code, 30000);
    const parsed = JSON.parse(String(out || '').trim() || '{}');
    return { version: 1, projectId: null, files: parsed };
  };

  const ensureDirs = async (paths, timeout = 12000) => {
    const dirs = new Set();
    paths.forEach((path) => {
      const parts = String(path || '').replace(/^\/+/, '').split('/').slice(0, -1);
      let prefix = '';
      parts.forEach((part) => {
        prefix = prefix ? prefix + '/' + part : part;
        if (prefix) dirs.add('/' + prefix);
      });
    });
    if (!dirs.size) return;
    const ordered = [...dirs].sort((a, b) => a.split('/').length - b.split('/').length);
    const code = [
      'import os',
      'for d in ' + JSON.stringify(ordered) + ':',
      '    try:',
      '        os.mkdir(d)',
      '    except OSError:',
      '        pass'
    ].join('\n');
    await rawExec(code, timeout);
  };

  const writeRemoteFile = async (path, data, token, onProgress) => {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    await ensureDirs([path]);
    await rawExec('import binascii\nf=open(' + JSON.stringify(path) + ",'wb')", 6000);
    try {
      const chunkSize = 1024;
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        checkRun(token);
        const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + chunkSize));
        let binary = '';
        for (let i = 0; i < chunk.length; i++) binary += String.fromCharCode(chunk[i]);
        await rawExec('f.write(binascii.a2b_base64(' + JSON.stringify(btoa(binary)) + '))', 15000);
        if (onProgress) onProgress({ phase: 'bytes', path, offset: offset + chunk.length, total: bytes.length });
      }
      await rawExec('f.close()', 6000);
    } catch (error) {
      try { await rawExec('f.close()', 2000); } catch { /* already closed/disconnected */ }
      throw error;
    }
  };

  const removeRemoteFile = async (path) => {
    const code = [
      'import os',
      'try:',
      '    os.remove(' + JSON.stringify(path) + ')',
      'except OSError:',
      '    pass'
    ].join('\n');
    await rawExec(code, 6000);
  };

  const removeEmptyDirs = async (paths) => {
    const dirs = new Set();
    paths.forEach((path) => {
      const parts = String(path || '').replace(/^\/+/, '').split('/').slice(0, -1);
      let prefix = '';
      parts.forEach((part) => {
        prefix = prefix ? prefix + '/' + part : part;
        if (prefix) dirs.add('/' + prefix);
      });
    });
    if (!dirs.size) return;
    const ordered = [...dirs].sort((a, b) => b.split('/').length - a.split('/').length);
    const code = [
      'import os',
      'for d in ' + JSON.stringify(ordered) + ':',
      '    try:',
      '        os.rmdir(d)',
      '    except OSError:',
      '        pass'
    ].join('\n');
    await rawExec(code, 8000);
  };

  const summarize = (result, elapsed) => {
    const seconds = (elapsed / 1000).toFixed(1);
    return result.uploaded + ' uploaded, ' + result.unchanged + ' unchanged, ' +
      result.deleted + ' deleted (' + seconds + 's)';
  };

  /**
   * Diff local files against the board manifest, upload changes, delete
   * removed files and write the manifest last.
   */
  const sync = async (options = {}) => {
    if (activeRun && !options.token) throw new Error('A run is already in progress');
    const token = options.token || null;
    const force = !!options.force;
    const onProgress = options.onProgress || null;
    const started = Date.now();
    const source = typeof VFS !== 'undefined' && VFS.allFiles ? VFS.allFiles() : {};
    const local = localFiles(source);
    const project = projectId();
    let entered = false;

    try {
      await enterRaw();
      entered = true;
      let remote = await readBoardManifest();
      let recovered = false;
      if (!remote) {
        log('[sync] No readable manifest; hashing files already on the board…\r\n');
        try {
          remote = await scanBoardManifest();
          recovered = true;
        } catch (error) {
          log('[sync] Board hash scan unavailable (' + (error.message || error) + '); uploading everything.\r\n');
          remote = null;
        }
      }

      const remoteFiles = normalizeRemote(remote?.files);
      const plan = diffFiles(local, remoteFiles);
      if (force) {
        plan.uploaded = Object.keys(local).sort();
        plan.unchanged = [];
      }

      log('[sync] ' + plan.uploaded.length + ' to upload, ' + plan.unchanged.length +
        ' unchanged, ' + plan.deleted.length + ' to delete' + (recovered ? ' (recovered board hashes)' : '') + '\r\n');
      if (onProgress) onProgress({
        phase: 'start', uploaded: plan.uploaded.length, unchanged: plan.unchanged.length,
        deleted: plan.deleted.length, recovered
      });

      await ensureDirs(plan.uploaded);
      for (let index = 0; index < plan.uploaded.length; index++) {
        checkRun(token);
        const path = plan.uploaded[index];
        if (onProgress) onProgress({ phase: 'file', path, index: index + 1, total: plan.uploaded.length });
        Utils.st('Syncing ' + path + ' (' + (index + 1) + '/' + plan.uploaded.length + ')');
        try {
          await writeRemoteFile(path, local[path].data, token,
            (progress) => onProgress && onProgress({ ...progress, index: index + 1, total: plan.uploaded.length }));
        } catch (error) {
          throw new Error('Sync failed on ' + localPath(path) + ': ' + (error.message || error));
        }
      }

      for (const path of plan.deleted) {
        checkRun(token);
        await removeRemoteFile(path);
      }
      if (plan.deleted.length) await removeEmptyDirs(plan.deleted);

      const manifest = { version: 1, projectId: project, board: boardName(), files: {} };
      for (const [path, entry] of Object.entries(local)) manifest.files[path] = entry.hash;
      await writeRemoteFile(MANIFEST, JSON.stringify(manifest), token);
      writeCache(manifest);

      const result = {
        uploaded: plan.uploaded.length,
        unchanged: plan.unchanged.length,
        deleted: plan.deleted.length,
        recovered
      };
      const summary = summarize(result, Date.now() - started);
      log('[sync] ' + summary + '\r\n');
      Utils.st('Sync complete — ' + summary);
      schedulePreview();
      return { ...result, elapsed: Date.now() - started, summary };
    } finally {
      if (entered) {
        try { await leaveRaw(); } catch { /* disconnected */ }
      }
    }
  };

  const syncNow = async (force = false) => {
    try {
      await connect();
      const result = await sync({ force });
      return result;
    } catch (error) {
      log('\r\n[sync] ' + (error.message || error) + '\r\n');
      Utils.st(error.message || String(error));
      throw error;
    }
  };

  const reconnectAfterReset = async (token) => {
    const previous = lastPort;
    status('connecting');
    await closePort();
    const started = Date.now();
    let delay = 250;
    let lastError = null;
    while (Date.now() - started < 15000) {
      checkRun(token);
      await wait(delay, token);
      try {
        let candidate = null;
        if (navigator.serial && navigator.serial.getPorts) {
          const ports = await navigator.serial.getPorts();
          candidate = ports.find((entry) => entry === previous) || ports[0] || null;
        }
        if (!candidate) {
          delay = Math.min(1500, delay + 250);
          continue;
        }
        port = candidate;
        await openCurrentPort();
        status('connected');
        log('\r\n[run] Reconnected; streaming boot output.\r\n');
        return;
      } catch (error) {
        lastError = error;
        try { await closePort(); } catch { /* ignore */ }
        delay = Math.min(1500, delay + 250);
      }
    }
    throw new Error('Board did not reconnect after reset' +
      (lastError ? ': ' + (lastError.message || lastError) : '') +
      '. Unplug/replug the board and press Run again.');
  };

  const run = async (options = {}) => {
    if (activeRun) return { ok: false, busy: true };
    const token = { cancelled: false, id: ++runSeq };
    activeRun = token;
    runState = 'connecting';
    const onState = (state, detail) => {
      runState = state;
      if (options.onState) {
        try { options.onState(state, detail || ''); } catch { /* listener */ }
      }
    };
    try {
      log('\r\n[run] Connecting…\r\n');
      await connect();
      onState('connecting', 'Connected');

      onState('interrupting');
      await interrupt(2);
      log('[run] Interrupted; waiting for the board to settle…\r\n');
      await wait(1000, token);

      onState('syncing');
      log('[run] Syncing project files…\r\n');
      const summary = await sync({ token, onProgress: options.onProgress });

      onState('resetting');
      log('[run] Resetting the board (machine.reset)…\r\n');
      await transmit('import machine; machine.reset()\r', 4000);
      await wait(500, token);

      onState('reconnecting');
      await reconnectAfterReset(token);
      onState('running', 'Streaming board output');
      log('[run] Running — watch the console for boot output.\r\n');
      return { ok: true, summary };
    } catch (error) {
      if (error && error.cancelled) {
        runState = 'stopped';
        log('\r\n[run] Stopped.\r\n');
        if (options.onState) options.onState('stopped');
        return { ok: false, cancelled: true };
      }
      runState = 'error';
      if (options.onState) options.onState('error', error.message || String(error));
      throw error;
    } finally {
      if (activeRun === token) activeRun = null;
    }
  };

  /** Interrupt the board without syncing or resetting it. */
  const stop = async () => {
    if (activeRun) activeRun.cancelled = true;
    if (!port || !writer) {
      runState = 'stopped';
      log('\r\n[run] Stopped.\r\n');
      return { cancelled: true };
    }
    try {
      await interrupt(2);
      await transmit('\x02', 2500);
    } catch { /* disconnected */ }
    runState = 'stopped';
    log('\r\n[run] Stopped.\r\n');
    return { cancelled: true };
  };

  /** Reveal the console dock and fit xterm to its real size. */
  const showConsole = () => {
    const dock = Utils.$('#output');
    if (dock) { dock.hidden = false; dock.classList.remove('collapsed'); }
    const separator = Utils.$('#split-bottom');
    if (separator) separator.hidden = false;
    if (typeof Tabs !== 'undefined' && Tabs.select) Tabs.select(6);
    if (typeof Split !== 'undefined' && Split.set) Split.set('dock', 280);
    ensureTerm();
    scheduleFit();
    schedulePreview();
  };

  const listDeviceFiles = async () => {
    if (activeRun) throw new Error('Stop the run before listing files');
    await connect();
    let entered = false;
    try {
      await enterRaw();
      entered = true;
      const out = await rawExec("import os,json;print(json.dumps([[f,os.stat(f)[6]] for f in os.listdir()]))", 6000);
      const match = String(out).match(/\[\[.*?\]\]/s);
      return match ? JSON.parse(match[0]) : [];
    } finally {
      if (entered) { try { await leaveRaw(); } catch { /* ignore */ } }
    }
  };

  /** Hard-reset the board with machine.reset(); a full MCU reset. */
  const hardReset = async () => {
    await connect();
    try { await leaveRaw(); } catch { /* not in raw mode */ }
    await interrupt(2);
    await sleep(150);
    await transmit('import machine; machine.reset()\r', 4000);
    log('\r\n[serial] Reset sent. Waiting for the board to reboot…\r\n');
    await sleep(400);
    await reconnectAfterReset(null);
  };

  /** Reset, interrupt whatever boots, and land in the raw REPL ready for rawExec(). */
  const resetToRaw = async (burstMs = 1800) => {
    await hardReset();
    await interruptBurst(burstMs);
    await enterRawReliable();
  };

  /** Connect (if needed), settle, and land in the raw REPL without resetting. */
  const connectToRaw = async () => {
    await connect();
    await sleep(900); // USB-UART bridges often pulse reset on open
    await interruptBurst(900);
    await enterRawReliable();
  };

  /** Write one file to the board (must already be in raw REPL). */
  const writeFile = async (path, data) => writeRemoteFile(path, data, null);

  const reboot = async () => hardReset();

  const computePreview = () => {
    if (typeof Projects !== 'undefined' && !Projects.currentId) {
      return { project: false, cached: false, uploaded: 0, deleted: 0, unchanged: 0 };
    }
    const local = localFiles();
    const cached = readCache();
    if (!cached) return { project: true, cached: false, uploaded: Object.keys(local).length, deleted: 0, unchanged: 0 };
    const plan = diffFiles(local, normalizeRemote(cached.files));
    return {
      project: true, cached: true,
      uploaded: plan.uploaded.length,
      deleted: plan.deleted.length,
      unchanged: plan.unchanged.length
    };
  };

  const paintPreview = () => {
    const el = Utils.$('#sync-state');
    if (!el) return;
    const preview = computePreview();
    if (!preview.project) {
      el.textContent = 'Open a project to sync';
      el.title = '';
      return;
    }
    if (!preview.cached) {
      el.textContent = 'First sync';
      el.title = 'No local manifest history for this board/project yet';
      return;
    }
    const changed = preview.uploaded + preview.deleted;
    el.textContent = changed
      ? changed + ' file' + (changed === 1 ? '' : 's') + ' changed since last sync'
      : 'Up to date since last sync';
    el.title = preview.uploaded + ' to upload, ' + preview.deleted + ' to delete, ' +
      preview.unchanged + ' unchanged';
  };

  const schedulePreview = () => {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(paintPreview, 300);
  };

  const init = () => {
    const on = (id, handler) => {
      const element = Utils.$('#' + id);
      if (element) element.onclick = handler;
    };

    on('deploy-board', () => syncNow(false).catch(() => {}));
    on('sync-files', () => syncNow(false).catch(() => {}));
    on('sync-force', () => syncNow(true).catch(() => {}));
    on('cn', () => connect().then(() => {
      Utils.st('connected');
      scheduleFit();
      if (term) term.focus();
    }).catch((error) => Utils.st(error.message || String(error))));
    on('rs', () => Serial.hardReset().catch((error) => Utils.st(error.message || String(error))));
    on('ir', () => connect().then(() => interrupt(2)).catch((error) => Utils.st(error.message || String(error))));
    on('run-stop', () => stop().catch((error) => Utils.st(error.message || String(error))));
    on('term-clear', () => { if (term) term.clear(); buffer = ''; });

    const listButton = Utils.$('#ls-files');
    if (listButton) listButton.onclick = async () => {
      try {
        const files = await listDeviceFiles();
        log('\r\n[device] ' + (files.length ? files.map(([name, size]) => name + ' (' + size + 'B)').join(', ') : 'no files') + '\r\n');
      } catch (error) {
        Utils.st(error.message || String(error));
      }
    };

    const cin = Utils.$('#cin');
    if (cin) cin.onkeydown = (event) => {
      if (event.key === 'Enter' && port) { transmit(event.target.value + '\r\n'); event.target.value = ''; }
    };

    window.addEventListener('resize', scheduleFit);
    window.addEventListener('cyd:resize', scheduleFit);

    const dock = Utils.$('#output');
    if (dock && typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => {
        if (!dock.hidden && !dock.classList.contains('collapsed')) {
          ensureTerm();
          scheduleFit();
        }
      }).observe(dock, { attributes: true, attributeFilter: ['hidden', 'class'] });
    }
    observeTermSize();

    if (typeof VFS !== 'undefined' && VFS.subscribe) VFS.subscribe(schedulePreview);
    schedulePreview();
  };

  return {
    init, connect, run, stop, sync, syncNow, deploy: syncNow, reboot, hardReset,
    interrupt, interruptBurst, bootInterruptBurst: interruptBurst, enterRaw, enterRawReliable, rawExec, leaveRaw,
    resetToRaw, connectToRaw, writeFile, isConnected: () => !!(port && writer),
    fit, ensureTerm, showConsole, listDeviceFiles, refreshPreview: schedulePreview,
    preview: computePreview, crc32,
    get running() { return !!activeRun; },
    get state() { return runState; },
    buffer: () => buffer,
    get connected() { return !!(port && writer); }
  };
})();
