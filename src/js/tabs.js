/**
 * Project archive/export helpers plus the console copy action.
 *
 * The bottom dock is console-only now; file browsing/editing lives in the Code
 * workspace. These functions stay here because the top bar, project workspace
 * and command palette all share the same .cyd/zip implementation.
 */
const Tabs = (() => {
  let current = 6;

  const setButtonLabel = (button, message) => {
    if (!button) return;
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

  /** Kept for callers that used to switch bottom-panel tabs; only Console exists. */
  const select = (number) => {
    current = number;
    if (number !== 6) return;
    const dock = Utils.$('#output');
    if (dock) dock.hidden = false;
  };

  const currentText = () => (typeof Serial !== 'undefined' && Serial.buffer ? Serial.buffer() : '');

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
    } else if (Object.keys(ufiles).length && AppCode.loadApp) {
      AppCode.loadApp(AppCode.getAppPy ? AppCode.getAppPy() : AppCode.DEFAULT, ufiles);
    }
    if (button) setButtonLabel(button, 'Imported');
    Utils.st('Imported ' + file.name);
  };

  const importDialog = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.cyd,.zip';
    input.hidden = true;
    input.onchange = async () => {
      const file = input.files && input.files[0];
      input.remove();
      if (!file) return;
      try { await importCyd(file); }
      catch (error) { Utils.st('Import failed: ' + (error.message || error)); }
    };
    document.body.appendChild(input);
    input.click();
  };

  const downloadZip = async (button) => {
    try {
      await saveBlob('cyd-project.zip', Zip.create(PythonCodegen.projectFiles()));
      setButtonLabel(button, 'Downloaded');
      Utils.st('Downloaded cyd-project.zip');
    } catch {
      setButtonLabel(button, 'Download failed');
      Utils.st('Download failed');
    }
  };

  const init = () => {
    const copy = Utils.$('#cp');
    if (copy) copy.onclick = async (event) => {
      const button = event.currentTarget;
      try {
        await navigator.clipboard.writeText(currentText());
        setButtonLabel(button, 'Copied');
      } catch {
        setButtonLabel(button, 'Select manually');
      }
    };

    const topExport = Utils.$('#expcyd-top');
    if (topExport) topExport.onclick = async () => {
      try { await exportCyd(topExport); }
      catch { setButtonLabel(topExport, 'Export failed'); Utils.st('Export failed'); }
    };
  };

  return {
    init, select, currentText, exportCyd, importCyd, importDialog, downloadZip,
    get current() { return current; }
  };
})();
