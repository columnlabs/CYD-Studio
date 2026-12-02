/**
 * Workspace shell: activity rail, named workspaces, layout presets, focus mode.
 * A workspace is a projection of the same project model, never a separate state.
 */
const Workspaces = (() => {
  const KEY = 'cyd-workspace';
  const NAMES = ['design', 'storyboard', 'code', 'assets', 'hardware', 'run', 'project'];
  let current = 'design';
  let focused = false;

  const views = () => [...document.querySelectorAll('.ws-view')];
  const rail = () => [...document.querySelectorAll('.activity-rail [data-workspace]')];

  /**
   * Modules are declared as top-level `const`, which makes them lexical globals
   * rather than `window` properties. Resolve them explicitly so workspace
   * switching actually renders each view.
   */
  const MODULES = {
    Canvas: () => (typeof Canvas !== 'undefined' ? Canvas : null),
    CodeWorkspace: () => (typeof CodeWorkspace !== 'undefined' ? CodeWorkspace : null),
    IBStoryboard: () => (typeof IBStoryboard !== 'undefined' ? IBStoryboard : null),
    AssetManager: () => (typeof AssetManager !== 'undefined' ? AssetManager : null),
    Hardware: () => (typeof Hardware !== 'undefined' ? Hardware : null),
    Simulator: () => (typeof Simulator !== 'undefined' ? Simulator : null),
    ProjectPanel: () => (typeof ProjectPanel !== 'undefined' ? ProjectPanel : null)
  };

  const renderFor = (name) => {
    const call = (module, method) => {
      const api = MODULES[module] ? MODULES[module]() : null;
      if (api && typeof api[method] === 'function') {
        try { api[method](); } catch (error) { console.error(module + '.' + method, error); }
      }
    };
    if (name === 'design') call('Canvas', 'render');
    if (name === 'code') call('CodeWorkspace', 'render');
    if (name === 'storyboard') call('IBStoryboard', 'render');
    if (name === 'assets') call('AssetManager', 'render');
    if (name === 'hardware') call('Hardware', 'render');
    if (name === 'run') call('Simulator', 'render');
    if (name === 'project') call('ProjectPanel', 'render');
    window.dispatchEvent(new CustomEvent('cyd:workspace', { detail: { name } }));
    // Let the newly visible DOM settle before measuring.
    requestAnimationFrame(() => {
      if (name === 'design' && typeof Canvas !== 'undefined' && State.data.fitMode) Canvas.fitZoom();
      window.dispatchEvent(new CustomEvent('cyd:resize', { detail: { source: 'workspace', name } }));
    });
  };

  const activate = (name, options = {}) => {
    if (!NAMES.includes(name)) name = 'design';
    current = name;
    const editor = Utils.$('#editor');
    if (!editor) return;
    editor.dataset.workspace = name;
    views().forEach((view) => view.classList.toggle('active', view.dataset.ws === name));
    rail().forEach((button) => {
      const on = button.dataset.workspace === name;
      button.classList.toggle('on', on);
      button.setAttribute('aria-selected', String(on));
    });
    try { localStorage.setItem(KEY, name); } catch { /* storage disabled */ }
    if (options.focus) setFocus(true);
    renderFor(name);
  };

  const setFocus = (on) => {
    focused = on === undefined ? !focused : !!on;
    Utils.$('#editor')?.classList.toggle('focus-mode', focused);
    const button = Utils.$('#focus-toggle');
    if (button) button.classList.toggle('on', focused);
    window.dispatchEvent(new CustomEvent('cyd:resize', { detail: { source: 'focus', focused } }));
    if (focused) Utils.st('Focus mode — Esc to exit');
  };

  /** Named layouts; every one is just a combination of proven panes. */
  const preset = (name) => {
    // The bottom dock is REPL-only now; presets only arrange workspaces.
    if (name === 'logic' || name === 'storyboard') {
      activate('storyboard');
    } else if (name === 'debug') {
      activate('run');
    } else if (name === 'split') {
      activate('code');
    } else {
      activate('design');
    }
    Utils.st('Layout: ' + name);
  };

  const reset = () => {
    Split.reset();
    if (Utils.$('#output')) Utils.$('#output').classList.add('collapsed');
    setFocus(false);
    activate('design');
    Utils.st('Layout reset');
  };

  const init = () => {
    rail().forEach((button) => {
      button.onclick = () => activate(button.dataset.workspace);
    });

    document.querySelectorAll('[data-layout-preset]').forEach((button) => {
      button.onclick = () => preset(button.dataset.layoutPreset);
    });
    Utils.$('#focus-toggle') && (Utils.$('#focus-toggle').onclick = () => setFocus());
    Utils.$('#layout-reset') && (Utils.$('#layout-reset').onclick = reset);

    let saved = 'design';
    try { saved = localStorage.getItem(KEY) || 'design'; } catch { /* ignore */ }
    activate(NAMES.includes(saved) ? saved : 'design', { focus: false });
  };

  return { init, activate, preset, reset, setFocus, renderFor, get current() { return current; }, get focused() { return focused; } };
})();

/** Status bar: board, connection, problems, save state. */
const Status = (() => {
  let board = 'ESP32-2432S028R';
  let connection = 'disconnected';
  let problems = 0;

  const paint = () => {
    const set = (id, text) => {
      const element = Utils.$('#' + id);
      if (element) element.textContent = text;
    };
    set('status-board', board);
    set('status-conn', connection === 'connected' ? 'Serial connected'
      : connection === 'connecting' ? 'Connecting…' : 'Not connected');
    set('status-problems', problems ? problems + ' problem' + (problems === 1 ? '' : 's') : 'No problems');
    const conn = Utils.$('#status-conn');
    conn?.classList.toggle('ok', connection === 'connected');
    conn?.classList.toggle('busy', connection === 'connecting');
    const problemsEl = Utils.$('#status-problems');
    problemsEl?.classList.toggle('bad', problems > 0);
  };

  const setConnection = (state) => {
    connection = state;
    paint();
    const button = Utils.$('#connect-btn');
    if (button) {
      const label = button.querySelector('span');
      if (label) label.textContent = connection === 'connected' ? 'Connected'
        : connection === 'connecting' ? 'Connecting…' : 'Connect';
      button.classList.toggle('on', connection === 'connected');
    }
  };
  const setProblems = (count) => { problems = count; paint(); };
  const setBoard = (name) => { board = name; paint(); };

  const init = () => {
    paint();
    Utils.$('#status-problems')?.addEventListener('click', () => {
      if (typeof CodeWorkspace !== 'undefined') CodeWorkspace.showProblems();
    });
    Utils.$('#status-conn')?.addEventListener('click', () => {
      if (typeof Serial !== 'undefined') { Workspaces.activate('run'); Serial.connect?.().catch(() => {}); }
    });
  };

  return { init, setConnection, setProblems, setBoard, paint };
})();
