/** Multi-project home screen with localStorage autosave. */
const Projects = (() => {
  const LIST_KEY = 'cyd-projects';
  const CURRENT_KEY = 'cyd-current';
  const OLD_PROJECT = 'cyd-studio';
  const OLD_IMAGES = 'cyd-img';
  const OLD_APP = 'cyd-app';

  let currentId = null;
  let list = [];

  const uid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const projectKey = (id) => 'cyd-project:' + id;

  const readJSON = (key, fallback) => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch { return fallback; }
  };
  const writeJSON = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch { return false; }
  };

  const saveList = () => writeJSON(LIST_KEY, list);
  const meta = (id) => list.find((p) => p.id === id);

  /** Prefer the newer of the localStorage cache and the IndexedDB mirror. */
  const newestData = async (id, local) => {
    if (typeof Store === 'undefined' || !Store.getProject) return local;
    const stored = await Store.getProject(id);
    if (!stored) return local;
    if (!local) return stored;
    // A stamped copy always wins over an unstamped legacy cache. Once both are
    // stamped, compare timestamps: localStorage can be stale after a quota
    // failure, while IndexedDB still has the edit.
    const localStamp = typeof local.savedAt === 'number' ? local.savedAt : -1;
    const storedStamp = typeof stored.savedAt === 'number' ? stored.savedAt : -1;
    return storedStamp > localStamp ? stored : local;
  };

  const projectName = (S) => {
    const page = S?.pages?.[S.cur] || S?.pages?.[0];
    return (S?.name || page?.name || 'Untitled project').replace(/[_-]+/g, ' ').trim() || 'Untitled project';
  };

  const makeMeta = (id, S) => ({
    id,
    name: projectName(S),
    updatedAt: Date.now(),
    screens: (S?.pages || []).length || 1,
    nodes: (S?.pages || []).reduce((n, p) => n + (p.nodes?.length || 0), (S?.nodes?.length || 0))
  });

  const captureProject = () => {
    State.flush();
    if (AppCode.saveCurrent) AppCode.saveCurrent(true);
    const all = (AppCode.allFiles ? AppCode.allFiles() : {});
    const app = all['app.py'] ?? AppCode.source();
    const ufiles = { ...all }; delete ufiles['app.py'];
    return {
      version: 1,
      project: State.data.S,
      images: { ...Images.store },
      app,
      ufiles
    };
  };

  let quotaWarnedAt = 0;

  const saveCurrent = (touch = true) => {
    if (!currentId) return false;
    const data = captureProject();
    const savedAt = Date.now();
    // Stamp every copy so reloads can pick the newest one when localStorage is
    // stale or full (IndexedDB usually has more space).
    data.savedAt = savedAt;
    const local = writeJSON(projectKey(currentId), data);
    if (typeof Store !== 'undefined') {
      // localStorage is synchronous and current, so the IndexedDB mirror can be
      // coalesced. If localStorage is full, write it now — that copy is the only
      // one that can still be read back. Keep the draft too; recoveryFor()
      // ignores it once the project itself is at least as new.
      if (!local && Store.putProjectNow) Store.putProjectNow(currentId, data).catch(() => {});
      else if (Store.putProject) Store.putProject(currentId, data);
    }
    if (!local && typeof Utils !== 'undefined' && savedAt - quotaWarnedAt > 10000) {
      quotaWarnedAt = savedAt;
      Utils.st('Local storage is full — project saved to IndexedDB');
    }
    const m = meta(currentId);
    if (m) {
      if (touch) m.updatedAt = savedAt;
      m.name = projectName(State.data.S);
      m.screens = (State.data.S.pages || []).length;
      m.nodes = (State.data.S.pages || []).reduce((n, p) => n + (p.nodes?.length || 0), 0);
      saveList();
    }
    try { localStorage.setItem(CURRENT_KEY, currentId); } catch { /* ignore */ }
    return local;
  };

  let autoTimer = null;

  /** Debounced autosave for model changes that don't go through Canvas.render. */
  const scheduleAutosave = (delay = 400) => {
    if (!currentId) return;
    if (autoTimer) clearTimeout(autoTimer);
    autoTimer = setTimeout(() => {
      autoTimer = null;
      autosave();
    }, delay);
  };

  // Called frequently by Canvas.render/Images.save/AppCode input.
  const autosave = () => {
    // Home shows an in-memory default model but has no open project. Persisting
    // it here used to manufacture a project the user never created.
    if (!currentId) { Utils.markSaved(); return; }
    saveCurrent(true);
    Utils.markSaved();
  };

  const clearImageRuntime = () => {
    for (const k of Object.keys(Images.store)) delete Images.store[k];
    for (const k of Object.keys(Images.loaded)) delete Images.loaded[k];
  };

  const loadImages = (images) => {
    clearImageRuntime();
    if (images && typeof images === 'object') Object.assign(Images.store, images);
    Images.save();
    Object.keys(Images.store).forEach((k) => Images.load(k));
  };

  const loadApp = (app, ufiles) => {
    const value = typeof app === 'string' ? app : AppCode.DEFAULT;
    if (AppCode.loadApp) AppCode.loadApp(value, ufiles || {});
    else {
      const editor = Utils.$('#app');
      if (editor) { editor.value = value; try { localStorage.setItem(OLD_APP, value); } catch {} }
    }
  };

  const openProjectData = (data, id) => {
    // Never open the editor without a real project; send the user Home instead.
    if (!id) { showHome(); return; }
    const project = data?.project || data?.S || data;
    const images = data?.images || {};
    const app = typeof data?.app === 'string' ? data.app : AppCode.DEFAULT;
    const ufiles = (data?.ufiles && typeof data.ufiles === 'object') ? data.ufiles : (project?.ufiles || {});

    currentId = id;
    localStorage.setItem(CURRENT_KEY, id);
    loadImages(images);
    State.load(JSON.stringify(project));
    loadApp(app, ufiles);
    State.commit();
    saveCurrent(false);
    showEditor();
  };

  const createProject = (name) => {
    // Start from a clean default state.
    State.data.seq = 0;
    State.data.S = State.createDefault();
    State.data.sel = 'scr';
    if (name) State.data.S.pages[0].name = Utils.pid(name) || 'screen';
    State.normalize();
    State.data.hist = [JSON.stringify(State.data.S)];
    State.data.fut = [];

    const id = uid();
    list.unshift(makeMeta(id, State.data.S));
    saveList();
    clearImageRuntime();
    Images.save();
    loadApp(AppCode.DEFAULT);
    currentId = id;
    localStorage.setItem(CURRENT_KEY, id);
    saveCurrent(true);
    openProjectData(captureProject(), id);
    renderList();
    // First-project gate: show the tutorial modal until the user completes or skips it.
    // If a tutorial is already in progress, resume it at the current step.
    if (typeof Tutorial !== 'undefined') {
      if (Tutorial.shouldShowGate()) {
        Tutorial.showGate();
      } else if (Tutorial.shouldAutoStart()) {
        Tutorial.startTutorial();
      }
    }
  };

  const open = async (id) => {
    // localStorage is only a cache; IndexedDB may hold a newer copy after a
    // quota failure, so compare both instead of trusting localStorage blindly.
    let data = await newestData(id, readJSON(projectKey(id), null));
    if (!data) { Utils.st('Project not found'); return; }
    if (typeof Store !== 'undefined') {
      try {
        const draft = await Store.recoveryFor(id, data.savedAt || 0);
        if (draft && confirm('A newer crash-recovery draft was found for this project. Restore it?')) {
          data = draft;
        } else if (draft) {
          await Store.clearDraft(id);
        }
      } catch { /* ignore */ }
    }
    openProjectData(data, id);
  };

  const remove = (id) => {
    const m = meta(id);
    const name = m ? m.name : 'this project';
    if (!confirm('Delete "' + name + '"? This cannot be undone.')) return;
    list = list.filter((p) => p.id !== id);
    saveList();
    try { localStorage.removeItem(projectKey(id)); } catch { /* ignore */ }
    if (typeof Store !== 'undefined') Store.deleteProject(id);
    if (currentId === id) {
      currentId = null;
      try { localStorage.removeItem(CURRENT_KEY); } catch { /* ignore */ }
      showHome();
    }
    renderList();
  };

  const rename = async (id) => {
    const m = meta(id);
    if (!m) return;
    const name = prompt('Project name', m.name);
    if (name === null) return;
    m.name = name.trim() || m.name;
    m.updatedAt = Date.now();
    saveList();
    // Store the name in the project itself too; autosave derives the list
    // label from the model, so a meta-only rename would be overwritten.
    const data = await newestData(id, readJSON(projectKey(id), null));
    if (data) {
      const project = data.project || data.S || data;
      if (project && typeof project === 'object') project.name = m.name;
      data.savedAt = Date.now();
      writeJSON(projectKey(id), data);
      if (typeof Store !== 'undefined' && Store.putProject) Store.putProject(id, data);
    }
    if (id === currentId && State.data.S) {
      State.data.S.name = m.name;
      State.commit();
    }
    renderList();
  };

  const duplicate = async (id) => {
    const data = await newestData(id, readJSON(projectKey(id), null));
    if (!data) return;
    const srcMeta = meta(id);
    const newId = uid();
    const copy = JSON.parse(JSON.stringify(data));
    const project = copy.project || copy.S || copy;
    const m = makeMeta(newId, project);
    m.name = (srcMeta ? srcMeta.name : m.name || 'Project') + ' copy';
    m.updatedAt = Date.now();
    if (project && typeof project === 'object') project.name = m.name;
    list.unshift(m);
    saveList();
    writeJSON(projectKey(newId), copy);
    if (typeof Store !== 'undefined' && Store.putProject) Store.putProject(newId, copy);
    renderList();
    Utils.st('Project duplicated');
  };

  const exportCydProject = async (id) => {
    const data = readJSON(projectKey(id), null);
    if (!data) return;
    const project = data.project || data.S || data;
    const images = data.images || {};
    const app = typeof data.app === 'string' ? data.app : AppCode.DEFAULT;
    const ufiles = (data.ufiles && typeof data.ufiles === 'object') ? data.ufiles : {};
    const entries = [
      ['project.json', JSON.stringify({ version: 1, project, app, ufiles }, null, 2)],
      ['app.py', app]
    ];
    for (const [name, content] of Object.entries(ufiles)) {
      if (name === 'app.py' || typeof content !== 'string') continue;
      entries.push(['user/' + name.replace(/^\/+/, ''), content]);
    }
    for (const [imgId, dataUrl] of Object.entries(images)) {
      const [metaPart, b64] = dataUrl.split(',');
      const ext = /image\/png/i.test(metaPart) ? 'png' : /image\/webp/i.test(metaPart) ? 'webp' : 'jpg';
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      entries.push(['images/' + imgId + '.' + ext, bytes]);
    }
    const name = (projectName(project) || 'project').replace(/\W+/g, '_') + '.cyd';
    const blob = Zip.create(entries);
    try {
      const module = await claude.use('downloads');
      if (!module) throw new Error('unavailable');
      await module.save({ filename: name, data: blob });
    } catch {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    Utils.st('Exported ' + name);
  };

  const importCydFile = async (file) => {
    const entries = await Zip.read(file);
    const map = new Map(entries.map(([name, bytes]) => [name, bytes]));
    const projectEntry = map.get('project.json') || map.get('cyd-project.json');
    if (!projectEntry) throw new Error('Missing project.json');
    const parsed = JSON.parse(new TextDecoder().decode(projectEntry));
    const project = parsed.project || parsed.S || parsed;
    const app = typeof parsed.app === 'string' ? parsed.app : (map.has('app.py') ? new TextDecoder().decode(map.get('app.py')) : AppCode.DEFAULT);
    const ufiles = (parsed.ufiles && typeof parsed.ufiles === 'object') ? { ...parsed.ufiles } : {};
    for (const [name, bytes] of entries) {
      if (!name.startsWith('user/') || !name.endsWith('.py')) continue;
      const fname = name.split('/').pop();
      if (fname && fname !== 'app.py') ufiles[fname] = new TextDecoder().decode(bytes);
    }

    const images = {};
    for (const [name, bytes] of entries) {
      if (!name.startsWith('images/')) continue;
      const base = name.split('/').pop();
      const imgId = base.replace(/\.[^.]+$/, '');
      const ext = (base.split('.').pop() || 'jpg').toLowerCase();
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
      let binary = '';
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
      images[imgId] = 'data:' + mime + ';base64,' + btoa(binary);
    }

    const id = uid();
    const data = { version: 1, project, images, app, ufiles };
    const m = makeMeta(id, project);
    m.name = projectName(project) || file.name.replace(/\.cyd$/i, '') || 'Imported project';
    m.updatedAt = Date.now();
    list.unshift(m);
    saveList();
    writeJSON(projectKey(id), data);
    openProjectData(data, id);
    renderList();
  };

  const STARTER_TEMPLATES = [
    {
      id: 'blank',
      name: 'Blank Project',
      desc: 'Clean 320×240 canvas ready for custom screens.',
      icon: 'screen',
      build: () => ({ orient: 'landscape', cur: 0, pages: [{ name: 'main', scr: { bg: '#0f172a', bg2: '#1e293b', grad: 1, dir: 'v', s1: 0, s2: 100 }, nodes: [] }] })
    },
    {
      id: 'smart-home',
      name: 'Smart Home Control',
      desc: 'Room toggle, dimmer slider, and temperature readout.',
      icon: 'sliders',
      build: () => ({
        orient: 'landscape', cur: 0,
        pages: [{
          name: 'home',
          scr: { bg: '#0b1120', bg2: '#172554', grad: 1, dir: 'v', s1: 0, s2: 100 },
          nodes: [
            { id: 1, t: 'label', name: 'title', x: 16, y: 14, w: 200, h: 24, text: 'Living Room', tc: '#f8fafc', fs: 20, ta: 'left' },
            { id: 2, t: 'box', name: 'card_temp', x: 16, y: 48, w: 138, h: 86, r: 10, bg: '#1e293b', bw: 1, bc: '#334155', op: 100 },
            { id: 3, t: 'label', name: 'temp_val', x: 28, y: 62, w: 110, h: 32, text: '22.4°C', tc: '#38bdf8', fs: 24, ta: 'left' },
            { id: 4, t: 'label', name: 'temp_lbl', x: 28, y: 100, w: 110, h: 18, text: 'Indoor Temp', tc: '#94a3b8', fs: 12, ta: 'left' },
            { id: 5, t: 'switch', name: 'lights_sw', x: 230, y: 54, w: 60, h: 32, chk: 1, bg: '#334155', ic: '#22c55e', kc: '#ffffff', ev: 'value-changed', act: 'call', fn: 'on_lights' },
            { id: 6, t: 'label', name: 'lights_lbl', x: 170, y: 60, w: 56, h: 20, text: 'Lights', tc: '#e2e8f0', fs: 14, ta: 'left' },
            { id: 7, t: 'slider', name: 'brightness', x: 16, y: 168, w: 288, h: 16, min: 0, max: 100, val: 75, bg: '#334155', ic: '#3b82f6', kc: '#ffffff', ev: 'value-changed', act: 'call', fn: 'on_brightness' },
            { id: 8, t: 'label', name: 'brightness_value', x: 16, y: 194, w: 120, h: 20, text: '75%', tc: '#94a3b8', fs: 14, ta: 'left' }
          ]
        }]
      })
    },
    {
      id: 'weather',
      name: 'Weather Station',
      desc: 'Forecast arc gauge, conditions, and chart.',
      icon: 'arc',
      build: () => ({
        orient: 'landscape', cur: 0,
        pages: [{
          name: 'weather',
          scr: { bg: '#0c192c', bg2: '#1d3557', grad: 1, dir: 'v', s1: 0, s2: 100 },
          nodes: [
            { id: 1, t: 'label', name: 'city', x: 16, y: 14, w: 180, h: 24, text: 'San Francisco', tc: '#ffffff', fs: 20, ta: 'left' },
            { id: 2, t: 'arc', name: 'humidity_arc', x: 196, y: 24, w: 104, h: 104, min: 0, max: 100, val: 64, rot: 135, aa: 270, bg: '#1e3a5f', ic: '#38bdf8', kc: '#ffffff' },
            { id: 3, t: 'label', name: 'temp_now', x: 16, y: 50, w: 150, h: 36, text: '18°C', tc: '#38bdf8', fs: 24, ta: 'left' },
            { id: 4, t: 'chart', name: 'trend_chart', x: 16, y: 130, w: 288, h: 92, bg: '#0f2537', ic: '#38bdf8', r: 8, bw: 1, bc: '#1e3a5f', op: 100 }
          ]
        }]
      })
    },
    {
      id: 'sensor-logger',
      name: 'Sensor Logger',
      desc: 'Live telemetry bars, chart, and start/stop button.',
      icon: 'bar',
      build: () => ({
        orient: 'landscape', cur: 0,
        pages: [{
          name: 'logger',
          scr: { bg: '#111827', bg2: '#1f2937', grad: 1, dir: 'v', s1: 0, s2: 100 },
          nodes: [
            { id: 1, t: 'label', name: 'hdr', x: 14, y: 12, w: 180, h: 22, text: 'BME280 Telemetry', tc: '#f9fafb', fs: 16, ta: 'left' },
            { id: 2, t: 'bar', name: 'cpu_bar', x: 14, y: 46, w: 200, h: 14, min: 0, max: 100, val: 42, bg: '#374151', ic: '#10b981', r: 7 },
            { id: 3, t: 'chart', name: 'sensor_chart', x: 14, y: 74, w: 292, h: 106, bg: '#0b1220', ic: '#10b981', r: 6, bw: 1, bc: '#374151', op: 100 },
            { id: 4, t: 'button', name: 'btn_log', x: 14, y: 192, w: 120, h: 34, text: 'Record', bg: '#10b981', bg2: '#059669', grad: 1, tc: '#ffffff', fs: 14, r: 8, ev: 'click', act: 'bounce' }
          ]
        }]
      })
    },
    {
      id: 'clock',
      name: 'Digital Clock',
      desc: 'Large time display, date, and alarm toggle.',
      icon: 'bolt',
      build: () => ({
        orient: 'landscape', cur: 0,
        pages: [{
          name: 'clock',
          scr: { bg: '#09090b', bg2: '#18181b', grad: 1, dir: 'v', s1: 0, s2: 100 },
          nodes: [
            { id: 1, t: 'label', name: 'time_lbl', x: 40, y: 68, w: 240, h: 40, text: '09:41:00', tc: '#f59e0b', fs: 24, ta: 'center' },
            { id: 2, t: 'label', name: 'date_lbl', x: 40, y: 114, w: 240, h: 22, text: 'Tue, Dec 1', tc: '#a1a1aa', fs: 14, ta: 'center' },
            { id: 3, t: 'switch', name: 'alarm_sw', x: 132, y: 158, w: 56, h: 30, chk: 1, bg: '#27272a', ic: '#f59e0b', kc: '#ffffff' }
          ]
        }]
      })
    },
    {
      id: 'settings-ui',
      name: 'Device Settings',
      desc: 'Wi-Fi, brightness, and system info controls.',
      icon: 'sliders',
      build: () => ({
        orient: 'landscape', cur: 0,
        pages: [{
          name: 'settings',
          scr: { bg: '#0f172a', bg2: '#0f172a', grad: 0, dir: 'v', s1: 0, s2: 100 },
          nodes: [
            { id: 1, t: 'label', name: 'hdr', x: 16, y: 14, w: 180, h: 24, text: 'System Settings', tc: '#f8fafc', fs: 18, ta: 'left' },
            { id: 2, t: 'checkbox', name: 'wifi_chk', x: 16, y: 54, w: 180, h: 24, text: 'Enable Wi-Fi', chk: 1, tc: '#e2e8f0', fs: 14, ic: '#3b82f6' },
            { id: 3, t: 'dropdown', name: 'tz_drop', x: 16, y: 92, w: 160, h: 32, opts: 'UTC\nPST\nEST\nCET', bg: '#1e293b', tc: '#ffffff', fs: 14, r: 6, bw: 1, bc: '#475569' },
            { id: 4, t: 'slider', name: 'bl_slider', x: 16, y: 148, w: 288, h: 16, min: 10, max: 100, val: 85, bg: '#334155', ic: '#3b82f6', kc: '#ffffff' }
          ]
        }]
      })
    }
  ];

  /** Built-in canvas starters plus the Interface Builder starter projects. */
  const allTemplates = () => STARTER_TEMPLATES.concat(
    typeof IBTemplates !== 'undefined' ? IBTemplates.list() : []
  );

  const createFromTemplate = (tpl) => {
    const built = tpl.build();
    const id = uid();
    const project = Object.assign(State.createDefault(), built, { name: tpl.name });
    const data = { version: 1, project, images: {}, app: AppCode.DEFAULT, ufiles: { ...(tpl.ufiles || {}) } };
    list.unshift(makeMeta(id, project));
    saveList();
    writeJSON(projectKey(id), data);
    openProjectData(data, id);
    Utils.st('Created from template: ' + tpl.name);
    if (typeof Tutorial !== 'undefined') {
      if (Tutorial.shouldShowGate()) {
        Tutorial.showGate();
      } else if (Tutorial.shouldAutoStart()) {
        Tutorial.startTutorial();
      }
    }
  };

  const renderTemplates = () => {
    const grid = Utils.$('#template-gallery');
    if (!grid) return;
    grid.replaceChildren();
    allTemplates().forEach((tpl) => {
      const btn = document.createElement('button');
      btn.className = 'template-card';
      btn.append(
        Utils.icon(tpl.icon || 'sparkle'),
        Object.assign(document.createElement('b'), { textContent: tpl.name }),
        Object.assign(document.createElement('small'), { textContent: tpl.desc })
      );
      btn.onclick = () => createFromTemplate(tpl);
      grid.appendChild(btn);
    });
  };

  const showHome = () => {
    Utils.$('#home').hidden = false;
    Utils.$('#editor').hidden = true;
    document.title = 'CYD Studio';
    renderList();
    renderTemplates();
  };

  const showEditor = () => {
    if (!currentId) { showHome(); return; }
    Utils.$('#home').hidden = true;
    Utils.$('#editor').hidden = false;
    const m = meta(currentId);
    document.title = (m ? m.name + ' - ' : '') + 'CYD Studio';
    Canvas.render();
    Inspector.render();
    Canvas.scheduleFit();
    if (typeof Serial !== 'undefined' && Serial.refreshPreview) Serial.refreshPreview();
  };

  const fmtDate = (ts) => {
    try { return new Date(ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); }
    catch { return ''; }
  };

  const renderList = () => {
    const grid = Utils.$('#home-projects');
    const empty = Utils.$('#home-empty');
    if (!grid) return;
    grid.replaceChildren();
    empty.hidden = list.length > 0;
    list.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).forEach((p) => {
      const card = document.createElement('article');
      card.className = 'project-card';

      const openBtn = document.createElement('button');
      openBtn.className = 'project-open';
      openBtn.onclick = () => open(p.id);

      const preview = document.createElement('div');
      preview.className = 'project-preview';
      const mini = document.createElement('div');
      mini.className = 'screen-mini';
      // Show a simple color preview from saved project if available.
      const data = readJSON(projectKey(p.id), null);
      const project = data?.project || data?.S;
      const scr = project?.scr || project?.pages?.[0]?.scr;
      const landscape = !project || project.orient !== 'portrait';
      mini.style.width = landscape ? '96px' : '72px';
      mini.style.height = landscape ? '72px' : '96px';
      if (scr) {
        const bg = scr.grad ? `linear-gradient(${scr.dir === 'h' ? 'to right' : 'to bottom'},${scr.bg},${scr.bg2})` : (scr.bg || '#1a2433');
        mini.style.background = bg;
      }
      preview.appendChild(mini);

      const body = document.createElement('div');
      body.className = 'project-body';
      const name = document.createElement('h3');
      name.className = 'project-name';
      name.textContent = p.name || 'Untitled project';
      const metaLine = document.createElement('div');
      metaLine.className = 'project-meta';
      metaLine.textContent = `${p.screens || 1} screen${(p.screens || 1) === 1 ? '' : 's'} · ${p.nodes || 0} elements · ${fmtDate(p.updatedAt)}`;
      body.append(name, metaLine);
      openBtn.append(preview, body);

      const actions = document.createElement('div');
      actions.className = 'project-actions';
      const mkBtn = (label, icon, cls, fn) => {
        const b = document.createElement('button');
        if (cls) b.className = cls;
        b.append(Utils.icon(icon), document.createTextNode(label));
        b.onclick = (e) => { e.stopPropagation(); fn(); };
        return b;
      };
      actions.append(
        mkBtn('Rename', 'tag', '', () => rename(p.id)),
        mkBtn('Duplicate', 'copy', '', () => duplicate(p.id)),
        mkBtn('Export', 'download', '', () => exportCydProject(p.id)),
        mkBtn('Delete', 'trash', 'danger', () => remove(p.id))
      );

      card.append(openBtn, actions);
      grid.appendChild(card);
    });
  };

  /** Rebuild an index entry for every orphaned cyd-project:<id> record. */
  const recoverList = () => {
    const found = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith('cyd-project:')) continue;
        const id = key.slice('cyd-project:'.length);
        if (!id || found.some((p) => p.id === id)) continue;
        const data = readJSON(key, null);
        const project = data?.project || data?.S || data;
        if (!project || typeof project !== 'object') continue;
        const m = makeMeta(id, project);
        m.updatedAt = data?.savedAt || m.updatedAt;
        found.push(m);
      }
    } catch { /* storage blocked */ }
    return found;
  };

  /** True when a legacy blob is only the untouched in-memory Home default. */
  const isPristineLegacy = (project) => {
    if (!project || typeof project !== 'object') return false;
    const name = String(project.name || '').trim();
    if (name && name !== 'Untitled project') return false;
    if ((project.nodes || []).length) return false;
    const pages = Array.isArray(project.pages) ? project.pages : [];
    return pages.every((page) => !page || !Array.isArray(page.nodes) || page.nodes.length === 0);
  };

  const migrateLegacy = () => {
    const old = localStorage.getItem(OLD_PROJECT);
    const hasList = localStorage.getItem(LIST_KEY);
    if (hasList) {
      list = readJSON(LIST_KEY, []);
      if (list.length) return;
    }
    // The index can be lost while the project records survive (quota errors,
    // partial clears). Rebuild it before falling back to a blank project.
    list = recoverList();
    if (list.length) {
      saveList();
      return;
    }
    list = [];
    if (old) {
      try {
        const project = JSON.parse(old);
        // Older builds wrote the default Home model into the legacy key on
        // every render. It is not a saved project, so drop it instead of
        // migrating it into the list.
        if (isPristineLegacy(project)) {
          try { localStorage.removeItem(OLD_PROJECT); } catch { /* ignore */ }
          return;
        }
        const images = readJSON(OLD_IMAGES, {});
        const app = localStorage.getItem(OLD_APP) || AppCode.DEFAULT;
        const id = uid();
        const data = { version: 1, project, images, app };
        const m = makeMeta(id, project);
        m.name = projectName(project) || 'My project';
        list.push(m);
        writeJSON(projectKey(id), data);
        saveList();
      } catch { /* ignore bad legacy data */ }
    }
  };

  const init = () => {
    migrateLegacy();
    // Start on Home with no open project. Restoring currentId here would let an
    // early Canvas autosave overwrite the remembered project with the default
    // in-memory State before the user opens it.
    currentId = null;

    Utils.$('#home-new').onclick = () => createProject();
    Utils.$('#home-import').onclick = () => Utils.$('#home-import-input').click();
    Utils.$('#home-import-input').onchange = async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try { await importCydFile(file); }
      catch (err) { Utils.st('Import failed: ' + err.message); }
    };

    // Empty-state buttons mirror the header actions.
    const emptyNew = Utils.$('#home-empty-new');
    const emptyImport = Utils.$('#home-empty-import');
    if (emptyNew) emptyNew.onclick = () => createProject();
    if (emptyImport) emptyImport.onclick = () => Utils.$('#home-import-input').click();

    const homeBtn = Utils.$('#home-btn');
    if (homeBtn) homeBtn.onclick = () => { saveCurrent(true); showHome(); };

    // A reload or tab close must not depend on pending timers.
    const flush = () => { if (currentId) saveCurrent(false); };
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

    // Always start on home screen as requested.
    showHome();
  };

  return {
    init, autosave, scheduleAutosave, saveCurrent, open, createProject, remove, rename, duplicate,
    importCydFile, exportCydProject, showHome, showEditor, renderList,
    captureProject, openData: openProjectData,
    get currentId() { return currentId; },
    get list() { return list; }
  };
})();