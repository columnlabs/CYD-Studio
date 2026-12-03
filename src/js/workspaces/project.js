/**
 * Project workspace: project settings, named snapshots with diff/restore,
 * storage health, and quick reference.
 */
const ProjectPanel = (() => {
  let bound = false;
  let activeDiffId = null;

  const esc = (v) => Utils.esc(String(v ?? ''));

  const renderSettings = () => {
    const host = Utils.$('#project-settings');
    if (!host || !State.data.S) return;
    const S = State.data.S;
    const name = S.name || S.pages?.[S.cur]?.name || 'CYD Project';
    const orient = S.orient || 'landscape';
    const boardId = S.board?.profile || 'ESP32-2432S028R';

    host.innerHTML = `
      <div class="settings-grid">
        <label>
          <span>Project name</span>
          <input id="proj-name-input" type="text" value="${esc(name)}" placeholder="My CYD App">
        </label>
        <label>
          <span>Orientation</span>
          <select id="proj-orient-select">
            <option value="landscape"${orient === 'landscape' ? ' selected' : ''}>Landscape (320×240)</option>
            <option value="portrait"${orient === 'portrait' ? ' selected' : ''}>Portrait (240×320)</option>
          </select>
        </label>
        <label>
          <span>Board profile</span>
          <input id="proj-board-input" type="text" value="${esc(boardId)}" readonly>
        </label>
      </div>
      <div class="row" style="gap:6px;flex-wrap:wrap">
        <button id="proj-save-now" class="btn pri">Save now</button>
        <button id="proj-export-cyd" class="btn">Export .cyd</button>
        <button id="proj-export-zip" class="btn">Export .zip</button>
        <button id="proj-open-folder" class="btn">Open folder</button>
        <button id="proj-save-folder" class="btn">Save folder</button>
      </div>`;

    const nameIn = Utils.$('#proj-name-input');
    if (nameIn) {
      nameIn.onchange = () => {
        State.data.S.name = nameIn.value.trim() || 'CYD Project';
        State.commit();
        if (typeof Projects !== 'undefined') Projects.autosave();
        if (Utils.$('#project-title')) Utils.$('#project-title').textContent = State.data.S.name;
      };
    }
    const orientSel = Utils.$('#proj-orient-select');
    if (orientSel) {
      orientSel.onchange = () => State.setOrientation(orientSel.value);
    }
    Utils.$('#proj-save-now')?.addEventListener('click', () => {
      if (typeof Projects === 'undefined') return;
      if (!Projects.currentId) { Utils.st('Open a project to save'); return; }
      const ok = Projects.saveCurrent(true);
      Utils.st(ok ? 'Project saved' : 'Local storage full — saved to IndexedDB');
      renderSummary();
    });
    Utils.$('#proj-export-cyd')?.addEventListener('click', () => {
      if (typeof Tabs !== 'undefined') Tabs.exportCyd().catch(() => Utils.st('Export failed'));
    });
    Utils.$('#proj-export-zip')?.addEventListener('click', () => {
      if (typeof Tabs !== 'undefined') Tabs.downloadZip();
    });
    Utils.$('#proj-open-folder')?.addEventListener('click', () => typeof FS !== 'undefined' && FS.openFolder());
    Utils.$('#proj-save-folder')?.addEventListener('click', () => typeof FS !== 'undefined' && FS.saveFolder());
  };

  const renderDiff = async (id) => {
    const box = Utils.$('#snapshot-diff');
    if (!box || typeof Snapshots === 'undefined') return;
    if (!id) { box.hidden = true; box.innerHTML = ''; return; }
    const result = await Snapshots.diff(id);
    if (!result) { box.hidden = true; return; }
    box.hidden = false;
    const modelHtml = result.model.length
      ? `<ul class="diff-model">${result.model.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>`
      : '<div class="hint">No model structure changes.</div>';
    const filesHtml = result.files.length
      ? result.files.map((f) => `
          <div class="diff-file">
            <div class="diff-file-head"><strong>${esc(f.path)}</strong> <span class="badge">${esc(f.status)}</span> <span class="hint">+${f.added} -${f.removed}</span></div>
            <div class="diff-lines">${f.lines.map((l) => `<div class="diff-line ${l.type === '+' ? 'add' : 'del'}">${esc(l.type + ' ' + l.text)}</div>`).join('')}</div>
          </div>`).join('')
      : '<div class="hint">No file content differences.</div>';

    box.innerHTML = `
      <div class="pane-head" style="margin-top:8px">
        <span class="panel-title" style="margin:0">Diff vs "${esc(result.snapshot.name)}"</span>
        <button id="diff-close" class="btn">Close</button>
      </div>
      ${modelHtml}
      ${filesHtml}`;
    Utils.$('#diff-close')?.addEventListener('click', () => {
      activeDiffId = null;
      box.hidden = true;
    });
  };

  const renderSnapshots = async () => {
    const host = Utils.$('#snapshot-list');
    if (!host || typeof Snapshots === 'undefined') return;
    const items = await Snapshots.list();
    if (!items.length) {
      host.innerHTML = '<div class="hint" style="padding:8px 0">No checkpoints yet. Create one before risky edits.</div>';
      return;
    }
    host.innerHTML = items.map((s) => `
      <div class="snapshot-row" data-snap="${esc(s.id)}">
        <div>
          <strong>${esc(s.name)}</strong>
          <div class="meta">${esc(Snapshots.dateLabel(s.at))} · ${s.summary?.screens || 1} scr · ${s.summary?.nodes || 0} widgets · ${s.summary?.files || 0} files</div>
        </div>
        <div class="row" style="margin-left:auto;gap:4px">
          <button data-snap-diff="${esc(s.id)}">Diff</button>
          <button data-snap-restore="${esc(s.id)}">Restore</button>
          <button data-snap-del="${esc(s.id)}" class="danger">×</button>
        </div>
      </div>`).join('');

    host.querySelectorAll('[data-snap-diff]').forEach((b) => {
      b.onclick = () => {
        activeDiffId = b.dataset.snapDiff;
        renderDiff(activeDiffId);
      };
    });
    host.querySelectorAll('[data-snap-restore]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm('Restore this snapshot? A safety checkpoint of your current state will be created first.')) return;
        await Snapshots.restore(b.dataset.snapRestore);
        render();
      };
    });
    host.querySelectorAll('[data-snap-del]').forEach((b) => {
      b.onclick = async () => {
        await Snapshots.remove(b.dataset.snapDel);
        if (activeDiffId === b.dataset.snapDel) { activeDiffId = null; renderDiff(null); }
        renderSnapshots();
      };
    });
  };

  const renderSummary = () => {
    const host = Utils.$('#project-summary');
    if (!host || !State.data.S) return;
    const S = State.data.S;
    const pages = S.pages || [];
    const widgets = pages.reduce((n, p) => n + (p.nodes?.length || 0), 0) || (S.nodes?.length || 0);
    const files = typeof VFS !== 'undefined' ? VFS.list().length : Object.keys(S.ufiles || {}).length + 1;
    const conn = S.connections || {};
    const connections = (conn.outlets?.length || 0) + (conn.actions?.length || 0) + (conn.transitions?.length || 0);
    const problems = (State.data.problems || []).length;
    const idb = typeof Store !== 'undefined' && Store.available ? 'IndexedDB + localStorage' : 'localStorage fallback';
    host.innerHTML = `
      <div class="summary-row"><span>Schema</span><b>v${S.version || 2}</b></div>
      <div class="summary-row"><span>Screens</span><b>${pages.length}</b></div>
      <div class="summary-row"><span>Widgets</span><b>${widgets}</b></div>
      <div class="summary-row"><span>Files</span><b>${files}</b></div>
      <div class="summary-row"><span>IB connections</span><b>${connections}</b></div>
      <div class="summary-row"><span>Problems</span><b>${problems}</b></div>
      <div class="summary-row"><span>Storage</span><b>${esc(idb)}</b></div>`;
  };

  const renderHelp = () => {
    const host = Utils.$('#project-help');
    if (!host) return;
    host.innerHTML = `
      <button id="proj-open-docs" class="help-link"><span>Open Offline API Reference &amp; Shortcuts</span></button>
      <button id="proj-open-settings" class="help-link"><span>Open Studio Settings</span></button>
      <div class="hint" style="margin-top:4px"><kbd>Ctrl+P</kbd> Quick open · <kbd>Ctrl+K</kbd> Commands · <kbd>Space</kbd> Play</div>`;
    Utils.$('#proj-open-docs')?.addEventListener('click', () => typeof Docs !== 'undefined' && Docs.open());
    Utils.$('#proj-open-settings')?.addEventListener('click', () => typeof SettingsModal !== 'undefined' && SettingsModal.open());
  };

  const renderDanger = () => {
    const host = Utils.$('#project-danger');
    if (!host) return;
    host.innerHTML = `
      <div class="proj-actions">
        <button id="proj-clear-drafts">Clear recovery drafts</button>
        <button id="proj-reset-layout">Reset workspace layout</button>
      </div>`;
    Utils.$('#proj-clear-drafts')?.addEventListener('click', async () => {
      if (typeof Store !== 'undefined') await Store.clearDrafts();
      Utils.st('Cleared recovery drafts');
    });
    Utils.$('#proj-reset-layout')?.addEventListener('click', () => {
      if (typeof Workspaces !== 'undefined') Workspaces.reset();
    });
  };

  const render = () => {
    renderSettings();
    renderSnapshots();
    if (activeDiffId) renderDiff(activeDiffId);
    renderSummary();
    renderHelp();
    renderDanger();
  };

  const init = () => {
    if (bound) return;
    bound = true;
    const btn = Utils.$('#snapshot-create');
    if (btn) {
      btn.onclick = async () => {
        if (typeof Snapshots === 'undefined') return;
        const name = prompt('Snapshot name (optional)', '');
        if (name === null) return;
        await Snapshots.create(name);
        renderSnapshots();
      };
    }
  };

  return { init, render };
})();
