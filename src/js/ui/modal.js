/**
 * Shared modal dialog, searchable offline MicroPython/LVGL API docs,
 * and Studio settings modal.
 */
const Modal = (() => {
  let bound = false;
  let onCloseCb = null;

  const open = ({ title = 'Dialog', body = '', foot = '', onClose = null } = {}) => {
    onCloseCb = typeof onClose === 'function' ? onClose : null;
    const root = Utils.$('#modal-root');
    if (!root) return;
    const t = Utils.$('#modal-title');
    const b = Utils.$('#modal-body');
    const f = Utils.$('#modal-foot');
    if (t) t.textContent = title;
    if (b) {
      if (typeof body === 'string') b.innerHTML = body;
      else { b.replaceChildren(body); }
    }
    if (f) {
      if (typeof foot === 'string') f.innerHTML = foot;
      else { f.replaceChildren(foot); }
    }
    root.hidden = false;
  };

  const close = () => {
    const root = Utils.$('#modal-root');
    if (root) root.hidden = true;
    // Run the owner's cleanup exactly once, whichever way the dialog was closed.
    const cb = onCloseCb;
    onCloseCb = null;
    if (cb) { try { cb(); } catch (error) { console.error(error); } }
  };

  const init = () => {
    if (bound) return;
    bound = true;
    Utils.$('#modal-close')?.addEventListener('click', close);
    Utils.$('.modal-backdrop')?.addEventListener('click', close);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !Utils.$('#modal-root')?.hidden) close();
    });
  };

  return { init, open, close };
})();

const Docs = (() => {
  const ENTRIES = [
    { title: 'ui.goto(screen_name, transition)', cat: 'Navigation', body: 'Switch to another generated screen (e.g. ui.goto("settings", "fade")).' },
    { title: 'ids["widget_id"]', cat: 'Widgets', body: 'Every handler in app.py receives an ids dict mapping widget IDs to LVGL objects.' },
    { title: 'label.set_text(text)', cat: 'LVGL', body: 'Update text on a label or button label.' },
    { title: 'slider.get_value() / bar.set_value(v, anim)', cat: 'LVGL', body: 'Read or set numeric value on slider, bar, or arc widgets.' },
    { title: 'fx.bounce(obj, ms) / fx.shake / fx.pulse', cat: 'Effects', body: 'Built-in non-blocking LVGL animations from fx.py.' },
    { title: 'fx.fade_in(obj, ms) / fx.fade_out(obj, ms)', cat: 'Effects', body: 'Animate widget opacity smoothly.' },
    { title: 'media.play(path)', cat: 'Media', body: 'Play an audio asset on boards with DAC/speaker support.' },
    { title: 'machine.Pin(n, machine.Pin.OUT)', cat: 'Hardware', body: 'Control ESP32 GPIO pins (e.g. RGB LED on pins 4, 16, 17).' },
    { title: 'machine.I2C(0, sda=Pin(27), scl=Pin(22))', cat: 'Hardware', body: 'Communicate with external I2C sensors on the CYD CN1 header.' },
    { title: 'Keyboard Shortcuts', cat: 'Studio', body: 'Ctrl+K: Command Palette · Ctrl+P: Quick Open File · Ctrl+Z/Y: Undo/Redo · Space: Play Preview · F12: Go to Definition · F2: Rename Symbol.' }
  ];

  const open = () => {
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <input class="doc-search" type="search" placeholder="Search API, LVGL, hardware, shortcuts…">
      <div class="doc-results"></div>`;
    const input = wrap.querySelector('.doc-search');
    const results = wrap.querySelector('.doc-results');

    const render = (q = '') => {
      const needle = q.trim().toLowerCase();
      const hits = ENTRIES.filter((e) =>
        !needle || e.title.toLowerCase().includes(needle) || e.body.toLowerCase().includes(needle) || e.cat.toLowerCase().includes(needle)
      );
      results.innerHTML = hits.map((e) => `
        <div class="doc-result">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <b><code>${Utils.esc(e.title)}</code></b>
            <span class="badge">${Utils.esc(e.cat)}</span>
          </div>
          <p style="margin:4px 0 0">${Utils.esc(e.body)}</p>
        </div>`).join('') || '<p>No matching documentation.</p>';
    };

    input.oninput = () => render(input.value);
    render('');
    Modal.open({ title: 'CYD Studio — Offline Reference', body: wrap, foot: '<button id="docs-ok" class="pri">Close</button>' });
    Utils.$('#docs-ok')?.addEventListener('click', Modal.close);
    setTimeout(() => input.focus(), 20);
  };

  return { open };
})();

const SettingsModal = (() => {
  const open = () => {
    const isLight = document.documentElement.dataset.theme === 'light';
    const grid = State.data.grid || 4;
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <div class="settings-grid">
        <label>
          <span>Theme</span>
          <select id="set-theme">
            <option value="dark"${!isLight ? ' selected' : ''}>Dark</option>
            <option value="light"${isLight ? ' selected' : ''}>Light</option>
          </select>
        </label>
        <label>
          <span>Snap grid (px)</span>
          <input id="set-grid" type="number" min="1" max="32" value="${grid}">
        </label>
      </div>
      <div style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap">
        <button id="set-reset-layout">Reset workspace layout</button>
        <button id="set-clear-drafts">Clear crash-recovery drafts</button>
      </div>`;

    Modal.open({ title: 'Studio Settings', body: wrap, foot: '<button id="set-done" class="pri">Done</button>' });
    Utils.$('#set-theme')?.addEventListener('change', (e) => {
      if (typeof Theme !== 'undefined' && Theme.set) Theme.set(e.target.value);
    });
    Utils.$('#set-grid')?.addEventListener('change', (e) => {
      State.data.grid = Math.max(1, Math.min(32, parseInt(e.target.value, 10) || 4));
    });
    Utils.$('#set-reset-layout')?.addEventListener('click', () => {
      if (typeof Workspaces !== 'undefined') Workspaces.reset();
    });
    Utils.$('#set-clear-drafts')?.addEventListener('click', async () => {
      if (typeof Store !== 'undefined') await Store.clearDrafts();
      Utils.st('Recovery drafts cleared');
    });
    Utils.$('#set-done')?.addEventListener('click', Modal.close);
  };

  return { open };
})();
