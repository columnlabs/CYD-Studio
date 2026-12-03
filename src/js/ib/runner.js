/**
 * Problems + one-click Run: validate the project, regenerate wiring/screens,
 * then hand off to Serial.run() (connect -> double interrupt -> sync -> hard
 * reset -> reconnect and stream boot output). Stop interrupts without syncing.
 */
const IBRunner = (() => {
  let busy = false;
  let bound = false;
  let restoreTimer = null;
  let traceTimers = [];

  const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const status = (html) => {
    const el = Utils.$('#ib-run-status');
    if (el) el.innerHTML = html;
  };

  const LABELS = {
    idle: 'Run',
    connecting: 'Connecting…',
    interrupting: 'Interrupting…',
    syncing: 'Syncing…',
    resetting: 'Resetting…',
    reconnecting: 'Reconnecting…',
    running: 'Running…',
    stopped: 'Stopped',
    error: 'Run failed'
  };

  const buttonState = (state) => {
    const button = Utils.$('#ib-run-btn');
    if (!button) return;
    const label = button.querySelector('span') || button;
    if (restoreTimer) { clearTimeout(restoreTimer); restoreTimer = null; }
    button.dataset.runState = state;
    button.classList.toggle('busy', ['connecting', 'interrupting', 'syncing', 'resetting', 'reconnecting'].includes(state));
    button.classList.toggle('danger', state === 'error');
    button.title = busy ? 'Stop the current run' : 'Check, build, and deploy to board';
    label.textContent = LABELS[state] || 'Run';
    if (!busy && (state === 'error' || state === 'stopped')) {
      restoreTimer = setTimeout(() => buttonState('idle'), 2500);
    }
  };

  const stateMessage = (state, detail) => {
    if (state === 'connecting') return detail ? 'Connected.' : 'Connecting over Web Serial…';
    if (state === 'interrupting') return 'Interrupting the running program…';
    if (state === 'syncing') return 'Syncing project files (hash manifest)…';
    if (state === 'resetting') return 'Resetting the board with machine.reset()…';
    if (state === 'reconnecting') return 'Waiting for the board to reboot…';
    if (state === 'running') return '<span class="ok">Running</span> — watch the console for boot output.';
    if (state === 'stopped') return 'Stopped. The board was interrupted but not reset.';
    if (state === 'error') return '<span class="bad">Run failed:</span> ' + esc(detail);
    return detail || '';
  };

  const openConsole = () => {
    if (typeof Serial !== 'undefined' && Serial.showConsole) { Serial.showConsole(); return; }
    const dock = Utils.$('#output');
    if (dock) { dock.hidden = false; dock.classList.remove('collapsed'); }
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

  const scheduleTracebackRender = () => {
    traceTimers.forEach((timer) => clearTimeout(timer));
    traceTimers = [setTimeout(renderTracebacks, 1200), setTimeout(renderTracebacks, 3500)];
  };

  const run = async () => {
    // The same button is Stop while a run is active.
    if (busy) {
      status('Stopping the current run…');
      if (typeof Serial !== 'undefined' && Serial.stop) await Serial.stop().catch(() => {});
      return;
    }
    if (typeof Serial === 'undefined') {
      status('<span class="bad">Web Serial is unavailable in this browser.</span>');
      return;
    }

    busy = true;
    buttonState('connecting');
    try {
      status('Validating project…');
      const problems = validate();
      const errors = problems.filter((p) => p.severity === 'error');
      if (errors.length) {
        status(`<span class="bad">${errors.length} error${errors.length === 1 ? '' : 's'}</span> — fix them before deploying.`);
        if (typeof CodeWorkspace !== 'undefined' && CodeWorkspace.showProblems) CodeWorkspace.showProblems();
        Utils.st(errors.length + ' problem(s) block the run');
        busy = false;
        buttonState('error');
        return;
      }

      status('Generating wiring and screens…');
      State.flush();
      if (typeof IBModel !== 'undefined') IBModel.ensureAllControllers();
      if (typeof VFS !== 'undefined' && VFS.syncFromState) VFS.syncFromState();
      if (typeof AppCode !== 'undefined' && AppCode.saveCurrent) AppCode.saveCurrent(true);
      if (typeof Projects !== 'undefined' && Projects.saveCurrent) Projects.saveCurrent(false);

      openConsole();
      const result = await Serial.run({
        onState: (state, detail) => {
          buttonState(state);
          status(stateMessage(state, detail));
        },
        onProgress: (progress) => {
          if (!progress || progress.phase !== 'file') return;
          status('Syncing ' + esc(progress.path) + ' (' + progress.index + '/' + progress.total + ')');
        }
      });

      if (result && result.cancelled) {
        status(stateMessage('stopped'));
      } else {
        status(stateMessage('running'));
        scheduleTracebackRender();
      }
    } catch (error) {
      status(stateMessage('error', error.message || String(error)));
      Utils.st(error.message || String(error));
      buttonState('error');
    } finally {
      busy = false;
      if (Utils.$('#ib-run-btn')?.dataset.runState !== 'error') buttonState('idle');
      else {
        restoreTimer = setTimeout(() => buttonState('idle'), 2500);
      }
    }
  };

  const init = () => {
    if (bound) return;
    bound = true;
    const button = Utils.$('#ib-run-btn');
    if (button) button.onclick = run;
    buttonState('idle');
    renderTracebacks();
  };

  return { init, run, validate, renderTracebacks };
})();
