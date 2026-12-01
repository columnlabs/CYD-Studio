/** Code panel tabs, JSON project loading, clipboard copy and ZIP download. */
const Tabs = (() => {
  const PANELS = { 1: 'code', 2: 'pj', 3: 'appw', 4: 'mainpy', 5: 'cfg', 6: 'con', 7: 'asp', 8: 'problems' };
  let current = 1;

  const setButtonLabel = (button, message) => {
    const label = button.querySelector('span') || button;
    const previous = label.dataset.label || label.textContent;
    label.dataset.label = previous;
    label.textContent = message;
    clearTimeout(button._labelTimer);
    button._labelTimer = setTimeout(() => { label.textContent = previous; }, 1500);
  };

  const dataUrlToBytes = (dataUrl) => {
    const [meta, b64] = dataUrl.split(',');
    const ext = /image\/png/i.test(meta) ? 'png' : /image\/webp/i.test(meta) ? 'webp' : 'jpg';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { bytes, ext };
  };

  const saveBlob = async (filename, blob) => {
    try {
      const module = await claude.use('downloads');
      if (!module) throw new Error('unavailable');
      await module.save({ filename, data: blob });
      return true;
    } catch {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    }
  };

  const select = (number) => {
    current = number;
    for (const key in PANELS) {
      Utils.$('#' + PANELS[key]).hidden = +key !== number;
      Utils.$('#t' + key).className = +key === number ? 'on' : '';
    }
    if (number === 2) Utils.$('#pjt').value = JSON.stringify(State.data.S, null, 1);
    if (number === 4) Utils.$('#mainpy').textContent = Templates.MAIN;
    if (number === 7) Utils.$('#asp').textContent = PythonCodegen.assetSource();
    if (number === 5) Board.render();
    if (number === 8) {
      if (typeof CodeWorkspace !== 'undefined' && CodeWorkspace.renderProblems) {
        CodeWorkspace.renderProblems();
      } else {
        const el = Utils.$('#problems');
        if (el) {
          const list = State.data.problems || [];
          el.innerHTML = list.length
            ? list.map((p) => `<div class="problem-row ${p.severity || 'error'}"><strong>${Utils.esc(p.file || 'project')}:${p.line || 1}</strong> ${Utils.esc(p.message || '')}</div>`).join('')
            : '<div class="hint" style="padding:10px">No problems detected.</div>';
        }
      }
    }
  };

  const currentText = () => ({
    1: () => Utils.$('#code').textContent,
    2: () => Utils.$('#pjt').value,
    3: () => AppCode.source(),
    4: () => Templates.MAIN,
    5: () => Board.generate(),
    6: () => Utils.$('#cout').textContent,
    7: () => PythonCodegen.assetSource(),
    8: () => (State.data.problems || []).map((p) => `${p.file || 'project'}:${p.line || 1}: ${p.message || ''}`).join('\n')
  })[current]();

  const exportCyd = async (button) => {
    State.flush();
    if (AppCode.saveCurrent) AppCode.saveCurrent();
    const all = AppCode.allFiles ? AppCode.allFiles() : { 'app.py': AppCode.source() };
    const app = all['app.py'] ?? AppCode.source();
    const ufiles = { ...all }; delete ufiles['app.py'];
    const entries = [
      ['project.json', JSON.stringify({ version: 1, project: State.data.S, app, ufiles }, null, 2)],
      ['app.py', app]
    ];
    for (const [name, content] of Object.entries(ufiles)) {
      if (typeof content === 'string') entries.push(['user/' + name.replace(/^\/+/, ''), content]);
    }
    for (const [id, dataUrl] of Object.entries(Images.store)) {
      const { bytes, ext } = dataUrlToBytes(dataUrl);
      entries.push(['images/' + id + '.' + ext, bytes]);
    }
    const name = (State.data.S.pages?.[State.data.S.cur]?.name || 'cyd-project').replace(/\W+/g, '_') + '.cyd';
    await saveBlob(name, Zip.create(entries));
    if (button) setButtonLabel(button, 'Exported');
    Utils.st('Exported ' + name);
  };

  const importCyd = async (file, button) => {
    const entries = await Zip.read(file);
    const map = new Map(entries.map(([name, bytes]) => [name, bytes]));
    const projectEntry = map.get('project.json') || map.get('cyd-project.json');
    if (!projectEntry) throw new Error('Missing project.json');

    const parsed = JSON.parse(new TextDecoder().decode(projectEntry));
    const project = parsed.project || parsed.S || parsed;
    const app = typeof parsed.app === 'string' ? parsed.app : (map.has('app.py') ? new TextDecoder().decode(map.get('app.py')) : null);
    const ufiles = (parsed.ufiles && typeof parsed.ufiles === 'object') ? { ...parsed.ufiles } : {};
    for (const [name, bytes] of entries) {
      if (!name.startsWith('user/') || !name.endsWith('.py')) continue;
      const fname = name.split('/').pop();
      if (fname && fname !== 'app.py') ufiles[fname] = new TextDecoder().decode(bytes);
    }

    // Restore images before loading project so canvas can render them.
    for (const [name, bytes] of entries) {
      if (!name.startsWith('images/')) continue;
      const base = name.split('/').pop();
      const id = base.replace(/\.[^.]+$/, '');
      const ext = (base.split('.').pop() || 'jpg').toLowerCase();
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
      let binary = '';
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
      Images.store[id] = 'data:' + mime + ';base64,' + btoa(binary);
      Images.load(id);
    }
    Images.save();

    State.load(JSON.stringify(project));
    State.commit();
    if (app !== null) {
      if (AppCode.loadApp) AppCode.loadApp(app, ufiles);
      else { Utils.$('#app').value = app; Utils.$('#app').oninput(); }
    } else if (Object.keys(ufiles).length && AppCode.loadApp) {
      AppCode.loadApp(AppCode.getAppPy ? AppCode.getAppPy() : AppCode.DEFAULT, ufiles);
    }
    if (button) setButtonLabel(button, 'Imported');
    Utils.st('Imported ' + file.name);
  };

  const init = () => {
    for (const key in PANELS) Utils.$('#t' + key).onclick = () => select(+key);

    Utils.$('#ap').onclick = () => {
      const button = Utils.$('#ap');
      try {
        State.load(Utils.$('#pjt').value);
        State.commit();
        setButtonLabel(button, 'Loaded');
      } catch {
        setButtonLabel(button, 'Invalid JSON');
      }
    };

    Utils.$('#cp').onclick = async (event) => {
      const button = event.currentTarget;
      try {
        await navigator.clipboard.writeText(currentText());
        setButtonLabel(button, 'Copied');
      } catch {
        setButtonLabel(button, 'Select manually');
      }
    };

    Utils.$('#zp').onclick = async (event) => {
      const button = event.currentTarget;
      try {
        await saveBlob('cyd-project.zip', Zip.create(PythonCodegen.projectFiles()));
        setButtonLabel(button, 'Downloaded');
        Utils.st('Downloaded cyd-project.zip');
      } catch (e) {
        setButtonLabel(button, 'Download failed');
        Utils.st('Download failed');
      }
    };

    const bindExport = (id) => {
      const b = Utils.$('#' + id);
      if (b) b.onclick = async () => {
        try { await exportCyd(b); }
        catch (e) { setButtonLabel(b, 'Export failed'); Utils.st('Export failed'); }
      };
    };
    bindExport('expcyd');
    bindExport('expcyd-top');
    const impBtn = Utils.$('#impcyd');
    const impIn = Utils.$('#cydin');
    if (impBtn && impIn) {
      impBtn.onclick = () => impIn.click();
      impIn.onchange = async () => {
        const file = impIn.files[0];
        impIn.value = '';
        if (!file) return;
        try { await importCyd(file, impBtn); }
        catch (e) { setButtonLabel(impBtn, 'Import failed'); Utils.st('Import failed: ' + e.message); }
      };
    }
  };

  return { init, select, currentText };
})();
