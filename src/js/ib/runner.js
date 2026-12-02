/**
 * Problems + one-click Run: validate the Interface Builder model, regenerate
 * the wiring/screens, deploy incrementally over Web Serial, hard-reset with
 * machine.reset(), and turn device tracebacks into clickable `ctl_*.py:line` links.
 */
const IBRunner = (() => {
  let busy = false;
  let bound = false;

  const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const status = (html) => {
    const el = Utils.$('#ib-run-status');
    if (el) el.innerHTML = html;
  };

  const openConsole = () => {
    if (typeof Serial !== 'undefined' && Serial.showConsole) { Serial.showConsole(); return; }
    const dock = Utils.$('#output');
    if (dock) { dock.hidden = false; dock.classList.remove('collapsed'); }
    if (typeof Tabs !== 'undefined') Tabs.select(6);
  };

  /** Collect `File "x", line N` entries from the live REPL buffer. */
  const tracebackLinks = () => {
    if (typeof Serial === 'undefined' || !Serial.buffer) return [];
    const text = Serial.buffer();
    const re = /File\s+"([^"]+)",\s+line\s+(\d+)/g;
    const seen = new Set();
    const hits = [];
    let m;
    while ((m = re.exec(text)) !== null) {
      const file = m[1].replace(/^\/+/, '');
      const line = parseInt(m[2], 10) || 1;
      const k = file + ':' + line;
      if (seen.has(k)) continue;
      seen.add(k);
      hits.push({ file, line });
    }
    return hits.slice(-8);
  };

  const renderTracebacks = () => {
    const host = Utils.$('#ib-run-traces');
    if (!host) return;
    const hits = tracebackLinks();
    if (!hits.length) { host.innerHTML = ''; host.hidden = true; return; }
    host.hidden = false;
    host.innerHTML = '<div class="ib-trace-head">Device tracebacks</div>' + hits.map((h, i) =>
      `<button class="ib-trace" data-trace="${i}">${esc(h.file)}:${h.line}</button>`).join('');
    host.querySelectorAll('[data-trace]').forEach((btn) => {
      btn.onclick = () => {
        const hit = hits[+btn.dataset.trace];
        if (!hit) return;
        if (typeof CodeWorkspace === 'undefined') return;
        if (typeof Workspaces !== 'undefined') Workspaces.activate('code');
        CodeWorkspace.openFile(hit.file, { line: hit.line });
      };
    });
  };

  const validate = () => {
    const problems = typeof CodeWorkspace !== 'undefined' && CodeWorkspace.runDiagnostics
      ? CodeWorkspace.runDiagnostics()
      : (typeof IBModel !== 'undefined' ? IBModel.validate() : []);
    return problems || [];
  };

  const run = async () => {
    if (busy) return;
    busy = true;
    const button = Utils.$('#ib-run-btn');
    const label = button?.querySelector('span');
    const previous = label ? label.textContent : '';
    if (label) label.textContent = 'Running…';
    try {
      status('Validating project…');
      const problems = validate();
      const errors = problems.filter((p) => p.severity === 'error');
      if (errors.length) {
        status(`<span class="bad">${errors.length} error${errors.length === 1 ? '' : 's'}</span> — fix them before deploying.`);
        if (typeof CodeWorkspace !== 'undefined' && CodeWorkspace.showProblems) CodeWorkspace.showProblems();
        Utils.st(errors.length + ' problem(s) block the run');
        return;
      }

      status('Generating wiring and screens…');
      State.flush();
      if (typeof IBModel !== 'undefined') IBModel.ensureAllControllers();
      if (typeof VFS !== 'undefined' && VFS.syncFromState) VFS.syncFromState();
      if (typeof AppCode !== 'undefined' && AppCode.saveCurrent) AppCode.saveCurrent(true);
      if (typeof Projects !== 'undefined' && Projects.saveCurrent) Projects.saveCurrent(false);

      openConsole();
      if (typeof Serial === 'undefined') {
        status('<span class="bad">Web Serial is unavailable in this browser.</span>');
        return;
      }

      status('Deploying over Web Serial (incremental)…');
      await Serial.deploy(false, { reboot: false });
      status('Resetting board (machine.reset)…');
      await Serial.hardReset();
      await Utils.sleep(1200);
      status('<span class="ok">Running</span> — watch the console for output.');
      renderTracebacks();
    } catch (error) {
      status('<span class="bad">Run failed:</span> ' + esc(error.message || String(error)));
      Utils.st(error.message || String(error));
    } finally {
      busy = false;
      if (label) label.textContent = previous || 'Run';
    }
  };

  const init = () => {
    if (bound) return;
    bound = true;
    const button = Utils.$('#ib-run-btn');
    if (button) button.onclick = run;
    renderTracebacks();
  };

  return { init, run, validate, renderTracebacks };
})();
