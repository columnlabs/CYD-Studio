/** User-editable app.py and extra user Python files (preserved across visual edits). */
const AppCode = (() => {
  const DEFAULT = `# app.py - your application logic (Storyboard + code architecture)
# Visual layout lives in generated scr_*.py files; keep your logic here.
# This file is preserved across visual edits and exports.
#
# Event handlers referenced by widgets receive (ids):
#   def on_brightness(ids): ...
#
# Lifecycle hooks (optional):
#   def on_main_load(ids): ...            # when a screen is built/shown
#   def on_screen_load(screen, ids): ...  # any screen load
#
# ids is a dict of widget names -> LVGL objects, e.g. ids["my_label"].

def on_brightness(ids):
    # Example: update a label when the brightness slider changes.
    slider = ids.get("brightness")
    label = ids.get("brightness_value")
    if slider and label:
        label.set_text(str(slider.get_value()) + "%")
`;

  let currentFile = 'app.py';

  const editor = () => Utils.$('#app');
  const fileSelect = () => Utils.$('#app-file');

  const ufiles = () => {
    if (!State.data.S.ufiles || typeof State.data.S.ufiles !== 'object') State.data.S.ufiles = {};
    return State.data.S.ufiles;
  };

  const source = () => {
    // Always return app.py content (canonical for exports)
    if (currentFile === 'app.py') return editor()?.value || DEFAULT;
    // if viewing another file, app.py is in ufiles? no - app.py is primary.
    return ufiles()['app.py'] ?? editor()?.value ?? DEFAULT;
  };

  const getAppPy = () => {
    if (currentFile === 'app.py') return editor()?.value || DEFAULT;
    return ufiles()['app.py'] ?? DEFAULT;
  };

  const setAppPy = (value) => {
    if (currentFile === 'app.py') { const e = editor(); if (e) e.value = value; }
    else ufiles()['app.py'] = value;
  };

  const currentContent = () => editor()?.value || '';

  const saveCurrent = (silent = false) => {
    const name = currentFile;
    const val = currentContent();
    if (name === 'app.py') {
      try { localStorage.setItem('cyd-app', val); } catch { /* ignore */ }
      ufiles()['app.py'] = val;
    } else {
      ufiles()[name] = val;
    }
    if (typeof VFS !== 'undefined' && VFS.write) {
      VFS.write(name, val, { owner: name === 'app.py' ? 'hybrid' : 'user', commit: false });
    }
    if (!silent && typeof Projects !== 'undefined' && Projects.currentId) Projects.autosave();
  };

  const refreshSelect = () => {
    const sel = fileSelect();
    if (!sel) return;
    const files = ['app.py', ...Object.keys(ufiles()).filter(f => f !== 'app.py').sort()];
    sel.replaceChildren(...files.map(f => new Option(f, f, false, f === currentFile)));
    if (!files.includes(currentFile)) currentFile = 'app.py';
    sel.value = currentFile;
  };

  const loadFile = (name) => {
    // save previous
    saveCurrent();
    currentFile = name;
    const e = editor();
    if (!e) return;
    if (name === 'app.py') {
      e.value = ufiles()['app.py'] ?? localStorage.getItem('cyd-app') ?? DEFAULT;
      // if ufiles has app.py, prefer it; but keep backward compat
      try { const v = localStorage.getItem('cyd-app'); if (v && !ufiles()['app.py']) e.value = v; } catch {}
      if (ufiles()['app.py'] != null) e.value = ufiles()['app.py'];
      else e.value = e.value || DEFAULT;
    } else {
      e.value = ufiles()[name] ?? '';
    }
    refreshSelect();
  };

  const loadApp = (app, extraFiles) => {
    const appVal = typeof app === 'string' ? app : DEFAULT;
    const files = (extraFiles && typeof extraFiles === 'object') ? { ...extraFiles } : {};
    // normalize: app.py is primary; don't duplicate in ufiles except as source of truth
    State.data.S.ufiles = files;
    State.data.S.ufiles['app.py'] = appVal;
    currentFile = 'app.py';
    const e = editor();
    if (e) e.value = appVal;
    try { localStorage.setItem('cyd-app', appVal); } catch { /* ignore */ }
    if (typeof VFS !== 'undefined' && VFS.syncFromState) {
      VFS.write('app.py', appVal, { owner: 'hybrid', commit: false });
      for (const [k, v] of Object.entries(files)) {
        if (k !== 'app.py' && typeof v === 'string') VFS.write(k, v, { owner: 'user', commit: false });
      }
      VFS.syncFromState();
    }
    refreshSelect();
  };

  const allFiles = () => {
    saveCurrent(true);
    const out = { ...ufiles() };
    out['app.py'] = getAppPy();
    return out;
  };

  const init = () => {
    let value = DEFAULT;
    try { value = localStorage.getItem('cyd-app') || DEFAULT; } catch { /* ignore */ }
    const e = editor();
    if (e) {
      e.value = value;
      e.oninput = () => { saveCurrent(); };
    }
    if (!State.data.S.ufiles) State.data.S.ufiles = {};
    State.data.S.ufiles['app.py'] = value;
    refreshSelect();

    const sel = fileSelect();
    if (sel) sel.onchange = () => loadFile(sel.value);

    const newBtn = Utils.$('#app-new-file');
    if (newBtn) newBtn.onclick = () => {
      let name = prompt('New Python file name (e.g. helpers.py):', 'helpers.py');
      if (!name) return;
      name = name.trim().replace(/[^a-zA-Z0-9_.-]/g, '_');
      if (!name.endsWith('.py')) name += '.py';
      if (name === 'app.py') return;
      const files = ufiles();
      if (files[name] != null) { Utils.st('File already exists'); return; }
      files[name] = '# ' + name + '\n';
      refreshSelect();
      loadFile(name);
      Utils.st('Created ' + name);
    };

    const delBtn = Utils.$('#app-del-file');
    if (delBtn) delBtn.onclick = () => {
      if (currentFile === 'app.py') { Utils.st('app.py cannot be deleted'); return; }
      if (!confirm('Delete ' + currentFile + '?')) return;
      delete ufiles()[currentFile];
      currentFile = 'app.py';
      loadFile('app.py');
      Utils.st('Deleted file');
    };

    const stub = Utils.$('#stub');
    if (stub) stub.onclick = () => {
      State.flush();
      const handlers = new Set();
      State.data.S.pages.forEach((page) => page.nodes.forEach((node) => {
        if (node.act === 'call') handlers.add(node.fn || node.name);
        if (node.act === 'slide-unlock') handlers.add(node.fn || 'unlock');
      }));
      // also include lifecycle hooks
      State.data.S.pages.forEach((page) => { handlers.add('on_' + Utils.pid(page.name) + '_load'); });
      handlers.add('on_screen_load');
      let text = getAppPy();
      handlers.forEach((name) => {
        const identifier = Utils.pid(name);
        if (!text.includes('def ' + identifier + '(')) {
          const args = identifier === 'on_screen_load' ? 'screen, ids' : 'ids';
          text += `\ndef ${identifier}(${args}):\n    pass\n`;
        }
      });
      setAppPy(text);
      if (currentFile === 'app.py') { const e = editor(); if (e) e.value = text; }
      saveCurrent();
      refreshSelect();
    };
  };

  const refresh = () => { refreshSelect(); if (currentFile === 'app.py') loadFile('app.py'); };

  return { DEFAULT, source, init, loadApp, allFiles, refresh, getAppPy, saveCurrent };
})();
