/**
 * Named project snapshots with a readable diff and non-destructive restore.
 * Snapshots live in IndexedDB (via Store) with a small localStorage fallback.
 */
const Snapshots = (() => {
  const LIMIT = 12;
  const cache = new Map(); // id -> snapshot

  const projectId = () => (typeof Projects !== 'undefined' ? Projects.currentId : null) || 'local';
  const localKey = (id) => 'cyd-snaps:' + id;

  const readLocal = (id) => {
    try { return JSON.parse(localStorage.getItem(localKey(id)) || '[]'); }
    catch { return []; }
  };

  const writeLocal = (id, list) => {
    try { localStorage.setItem(localKey(id), JSON.stringify(list.slice(0, LIMIT))); }
    catch { /* quota */ }
  };

  const clone = (value) => {
    try { return structuredClone(value); }
    catch { return JSON.parse(JSON.stringify(value)); }
  };

  const uid = () => 'snap-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);

  const filesOf = (data) => {
    const project = data?.project || data?.S || {};
    const files = {};
    for (const [path, record] of Object.entries(project.files || {})) {
      if (record && typeof record.content === 'string') files[path] = record.content;
    }
    for (const [name, content] of Object.entries(data?.ufiles || project.ufiles || {})) {
      if (typeof content === 'string' && !(name in files)) files[name] = content;
    }
    if (typeof data?.app === 'string') files['app.py'] = data.app;
    return files;
  };

  const modelOf = (data) => data?.project || data?.S || {};

  const summarize = (data) => {
    const project = modelOf(data);
    const pages = project.pages || [];
    const files = filesOf(data);
    return {
      screens: pages.length || 1,
      nodes: pages.reduce((total, page) => total + (page.nodes?.length || 0), 0) || (project.nodes?.length || 0),
      files: Object.keys(files).length,
      logic: project.logic?.nodes?.length || 0,
      bytes: Object.values(files).reduce((total, text) => total + text.length, 0)
    };
  };

  /** Line-level diff. Falls back to counts for very large files. */
  const diffLines = (before, after) => {
    const a = String(before || '').split('\n');
    const b = String(after || '').split('\n');
    if (a.length * b.length > 250000) {
      const setA = new Set(a), setB = new Set(b);
      let added = 0, removed = 0;
      b.forEach((line) => { if (!setA.has(line)) added++; });
      a.forEach((line) => { if (!setB.has(line)) removed++; });
      return { lines: [], added, removed, coarse: true };
    }
    const width = b.length + 1;
    const table = new Uint32Array((a.length + 1) * width);
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) {
        table[i * width + j] = a[i] === b[j]
          ? table[(i + 1) * width + j + 1] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
      }
    }
    const lines = [];
    let added = 0, removed = 0;
    let i = 0, j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) {
        lines.push({ type: ' ', text: a[i] });
        i++; j++;
      } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
        lines.push({ type: '-', text: a[i++] });
        removed++;
      } else {
        lines.push({ type: '+', text: b[j++] });
        added++;
      }
    }
    while (i < a.length) { lines.push({ type: '-', text: a[i++] }); removed++; }
    while (j < b.length) { lines.push({ type: '+', text: b[j++] }); added++; }
    return { lines, added, removed, coarse: false };
  };

  const dateLabel = (ts) => {
    try {
      return new Date(ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    } catch { return String(ts); }
  };

  const list = async (id = projectId()) => {
    const local = readLocal(id);
    local.forEach((snapshot) => cache.set(snapshot.id, snapshot));
    let remote = [];
    if (typeof Store !== 'undefined') remote = await Store.getAll('snapshots');
    remote.filter((snapshot) => snapshot.projectId === id).forEach((snapshot) => cache.set(snapshot.id, snapshot));
    return [...cache.values()]
      .filter((snapshot) => snapshot.projectId === id)
      .sort((a, b) => b.at - a.at);
  };

  const create = async (name) => {
    if (typeof Projects === 'undefined' || !Projects.currentId) {
      if (typeof Utils !== 'undefined') Utils.st('Open a project before creating a snapshot');
      return null;
    }
    State.flush();
    if (typeof AppCode !== 'undefined' && AppCode.saveCurrent) AppCode.saveCurrent(true);
    const id = projectId();
    const data = clone(Projects.captureProject());
    const snapshot = {
      id: uid(),
      projectId: id,
      name: String(name || '').trim() || 'Checkpoint ' + dateLabel(Date.now()),
      at: Date.now(),
      data,
      summary: summarize(data)
    };
    cache.set(snapshot.id, snapshot);

    const local = readLocal(id).filter((entry) => entry.id !== snapshot.id);
    local.unshift(snapshot);
    writeLocal(id, local);
    if (typeof Store !== 'undefined') await Store.put('snapshots', snapshot, snapshot.id);
    if (typeof Utils !== 'undefined') Utils.st('Snapshot created: ' + snapshot.name);
    return snapshot;
  };

  const get = async (id) => {
    if (cache.has(id)) return cache.get(id);
    if (typeof Store !== 'undefined') {
      const snapshot = await Store.get('snapshots', id);
      if (snapshot) { cache.set(id, snapshot); return snapshot; }
    }
    return null;
  };

  const remove = async (id) => {
    cache.delete(id);
    const idOfProject = projectId();
    const local = readLocal(idOfProject).filter((entry) => entry.id !== id);
    writeLocal(idOfProject, local);
    if (typeof Store !== 'undefined') await Store.del('snapshots', id);
    if (typeof Utils !== 'undefined') Utils.st('Snapshot deleted');
  };

  /** Create a safety snapshot, then replace the project with the checkpoint. */
  const restore = async (id) => {
    const snapshot = await get(id);
    if (!snapshot || !snapshot.data) {
      if (typeof Utils !== 'undefined') Utils.st('Snapshot not found');
      return false;
    }
    await create('Before restore');
    if (typeof Projects === 'undefined' || !Projects.openData) {
      if (typeof Utils !== 'undefined') Utils.st('Project loader unavailable');
      return false;
    }
    Projects.openData(snapshot.data, snapshot.projectId === 'local' ? Projects.currentId : snapshot.projectId);
    if (typeof Utils !== 'undefined') Utils.st('Restored snapshot: ' + snapshot.name);
    return true;
  };

  const diff = async (id) => {
    const snapshot = await get(id);
    if (!snapshot) return null;
    State.flush();
    if (typeof AppCode !== 'undefined' && AppCode.saveCurrent) AppCode.saveCurrent(true);
    const current = clone(Projects.captureProject());
    const before = filesOf(snapshot.data);
    const after = filesOf(current);
    const paths = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
    const files = [];
    let totalAdded = 0, totalRemoved = 0;
    let budget = 500;
    for (const path of paths) {
      if (before[path] === after[path]) continue;
      const status = before[path] == null ? 'added' : after[path] == null ? 'removed' : 'changed';
      const result = diffLines(before[path] || '', after[path] || '');
      totalAdded += result.added;
      totalRemoved += result.removed;
      const shown = result.lines.filter((line) => line.type !== ' ').slice(0, budget);
      budget -= shown.length;
      files.push({ path, status, added: result.added, removed: result.removed, lines: shown, coarse: result.coarse });
      if (budget <= 0) break;
    }
    const oldModel = modelOf(snapshot.data);
    const newModel = current.project || current.S || {};
    const model = [];
    if ((oldModel.orient || 'landscape') !== (newModel.orient || 'landscape')) {
      model.push('Orientation: ' + (oldModel.orient || 'landscape') + ' → ' + (newModel.orient || 'landscape'));
    }
    const oldScreens = (oldModel.pages || []).map((page) => page.name).join(', ');
    const newScreens = (newModel.pages || []).map((page) => page.name).join(', ');
    if (oldScreens !== newScreens) model.push('Screens: ' + oldScreens + ' → ' + newScreens);
    const oldNodes = summarize(snapshot.data).nodes;
    const newNodes = summarize(current).nodes;
    if (oldNodes !== newNodes) model.push('Widgets: ' + oldNodes + ' → ' + newNodes);
    const oldLogic = oldModel.logic?.nodes?.length || 0;
    const newLogic = newModel.logic?.nodes?.length || 0;
    if (oldLogic !== newLogic) model.push('Logic blocks: ' + oldLogic + ' → ' + newLogic);
    return {
      snapshot, files, model,
      summary: { added: totalAdded, removed: totalRemoved, files: files.length }
    };
  };

  return { create, list, get, remove, restore, diff, summarize, filesOf, diffLines, dateLabel };
})();
