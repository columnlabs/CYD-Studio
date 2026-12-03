/**
 * User-editable app.py and extra user Python files (preserved across visual edits).
 *
 * There is no bottom-panel editor any more: app.py is edited in the Code
 * workspace and stored in the project model/VFS. This module remains the
 * canonical bridge used by generators, exports, snapshots and the Interface
 * Builder, so it must keep working headlessly.
 */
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

  const ufiles = () => {
    if (!State.data.S.ufiles || typeof State.data.S.ufiles !== 'object') State.data.S.ufiles = {};
    return State.data.S.ufiles;
  };

  const vfsRecord = () => {
    if (typeof VFS === 'undefined' || !VFS.get) return null;
    return VFS.get('app.py');
  };

  const legacy = () => {
    try { return localStorage.getItem('cyd-app'); } catch { return null; }
  };

  const getAppPy = () => {
    const record = vfsRecord();
    if (record) {
      const value = VFS.read('app.py');
      if (typeof value === 'string') return value;
    }
    const stored = ufiles()['app.py'];
    if (typeof stored === 'string') return stored;
    return legacy() || DEFAULT;
  };

  const source = () => getAppPy();

  const setAppPy = (value) => {
    const text = typeof value === 'string' ? value : String(value ?? '');
    ufiles()['app.py'] = text;
    try { localStorage.setItem('cyd-app', text); } catch { /* quota */ }
    if (typeof VFS !== 'undefined' && VFS.write) {
      VFS.write('app.py', text, { owner: 'hybrid', commit: false });
    }
  };

  /** Persist the in-memory app.py into the project model/VFS. */
  const saveCurrent = (silent = false) => {
    const text = getAppPy();
    ufiles()['app.py'] = text;
    try { localStorage.setItem('cyd-app', text); } catch { /* quota */ }
    if (typeof VFS !== 'undefined' && VFS.write) {
      VFS.write('app.py', text, { owner: 'hybrid', commit: false });
    }
    if (!silent && typeof Projects !== 'undefined' && Projects.currentId) Projects.autosave();
  };

  const loadApp = (app, extraFiles) => {
    const appVal = typeof app === 'string' ? app : DEFAULT;
    const files = (extraFiles && typeof extraFiles === 'object') ? { ...extraFiles } : {};
    State.data.S.ufiles = files;
    State.data.S.ufiles['app.py'] = appVal;
    try { localStorage.setItem('cyd-app', appVal); } catch { /* ignore */ }
    if (typeof VFS !== 'undefined' && VFS.write) {
      VFS.write('app.py', appVal, { owner: 'hybrid', commit: false });
      for (const [k, v] of Object.entries(files)) {
        if (k !== 'app.py' && typeof v === 'string') VFS.write(k, v, { owner: 'user', commit: false });
      }
      if (VFS.syncFromState) VFS.syncFromState();
    }
  };

  const allFiles = () => {
    saveCurrent(true);
    const out = { ...ufiles() };
    out['app.py'] = getAppPy();
    return out;
  };

  /** Reload app.py after a folder import or an external VFS change. */
  const refresh = () => {
    const record = vfsRecord();
    if (!record) return;
    const text = VFS.read('app.py');
    if (typeof text !== 'string') return;
    ufiles()['app.py'] = text;
    try { localStorage.setItem('cyd-app', text); } catch { /* ignore */ }
  };

  const init = () => {
    if (!State.data.S.ufiles) State.data.S.ufiles = {};
    if (typeof State.data.S.ufiles['app.py'] !== 'string') {
      State.data.S.ufiles['app.py'] = legacy() || DEFAULT;
    }
    if (typeof VFS !== 'undefined' && VFS.write) {
      VFS.write('app.py', State.data.S.ufiles['app.py'], { owner: 'hybrid', commit: false });
    }
  };

  return { DEFAULT, source, init, loadApp, allFiles, refresh, getAppPy, saveCurrent, setAppPy };
})();
