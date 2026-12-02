/**
 * IndexedDB persistence with a localStorage fallback.
 *
 * localStorage remains the synchronous source used by the existing project
 * list. IndexedDB mirrors full projects and stores autosave drafts and
 * snapshots, so a crash or quota failure does not silently lose work.
 */
const Store = (() => {
  const DB_NAME = 'cyd-studio';
  const DB_VERSION = 1;
  const STORES = ['projects', 'snapshots', 'drafts'];
  let dbPromise = null;
  let available = true;
  let migrated = false;
  const timers = new Map();

  const localKey = (store, key) => 'cyd-idb:' + store + ':' + key;

  const clone = (value) => {
    try { return structuredClone(value); }
    catch { return JSON.parse(JSON.stringify(value)); }
  };

  const openDB = () => new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      STORES.forEach((name) => {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB open failed'));
    request.onblocked = () => reject(new Error('IndexedDB blocked'));
  });

  const db = () => {
    if (!dbPromise) {
      dbPromise = openDB().catch((error) => {
        available = false;
        throw error;
      });
    }
    return dbPromise;
  };

  const tx = async (store, mode, action) => {
    if (!available) return null;
    try {
      const database = await db();
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction(store, mode);
        const objectStore = transaction.objectStore(store);
        let result;
        try { result = action(objectStore); }
        catch (error) { reject(error); return; }
        transaction.oncomplete = () => resolve(result);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error || new Error('IndexedDB aborted'));
      });
    } catch (error) {
      available = false;
      return null;
    }
  };

  const get = async (store, key) => {
    const id = String(key);
    try {
      const database = await db();
      return await new Promise((resolve, reject) => {
        const request = database.transaction(store, 'readonly').objectStore(store).get(id);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
      });
    } catch {
      try { return JSON.parse(localStorage.getItem(localKey(store, id)) || 'null'); }
      catch { return null; }
    }
  };

  const putNow = async (store, value, key) => {
    const record = clone(value);
    if (key != null && record.id == null) record.id = String(key);
    try {
      const database = await db();
      await new Promise((resolve, reject) => {
        const transaction = database.transaction(store, 'readwrite');
        transaction.objectStore(store).put(record);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
      });
    } catch {
      try { localStorage.setItem(localKey(store, record.id), JSON.stringify(record)); }
      catch { /* quota */ }
    }
    return record;
  };

  const del = async (store, key) => {
    try {
      const database = await db();
      await new Promise((resolve, reject) => {
        const transaction = database.transaction(store, 'readwrite');
        transaction.objectStore(store).delete(String(key));
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
      });
    } catch {
      try { localStorage.removeItem(localKey(store, key)); } catch { /* ignore */ }
    }
  };

  const getAll = async (store) => {
    try {
      const database = await db();
      return await new Promise((resolve, reject) => {
        const request = database.transaction(store, 'readonly').objectStore(store).getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error);
      });
    } catch {
      const out = [];
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (!key || !key.startsWith(localKey(store, ''))) continue;
          const value = JSON.parse(localStorage.getItem(key) || 'null');
          if (value) out.push(value);
        }
      } catch { /* ignore */ }
      return out;
    }
  };

  /** Coalesce frequent autosaves; capture data immediately to avoid mutation races. */
  const schedule = (store, id, value, delay) => {
    const key = store + ':' + id;
    if (timers.has(key)) clearTimeout(timers.get(key));
    const snapshot = clone(value);
    const timer = setTimeout(() => {
      timers.delete(key);
      putNow(store, snapshot, id);
    }, delay);
    timers.set(key, timer);
  };

  const putProject = (id, data, options = {}) => {
    if (!id || !data) return;
    const record = clone(data);
    record.id = String(id);
    record.savedAt = Date.now();
    schedule('projects', String(id), record, options.immediate ? 0 : 350);
    return record;
  };

  const putProjectNow = async (id, data) => {
    if (!id || !data) return null;
    const record = clone(data);
    record.id = String(id);
    record.savedAt = Date.now();
    return putNow('projects', record, String(id));
  };

  const getProject = (id) => get('projects', id);
  const deleteProject = (id) => del('projects', id);

  const setDraft = (id, data) => {
    if (!id || !data) return;
    const record = clone(data);
    record.id = String(id);
    record.savedAt = Date.now();
    schedule('drafts', String(id), record, 180);
  };

  const getDraft = (id) => get('drafts', id);
  const clearDraft = (id) => del('drafts', id);
  const clearDrafts = async () => {
    const drafts = await getAll('drafts');
    await Promise.all(drafts.map((draft) => del('drafts', draft.id)));
  };

  const latestDraft = async () => {
    const drafts = await getAll('drafts');
    return drafts.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))[0] || null;
  };

  const recoveryFor = async (id, savedAt) => {
    const [draft, project] = await Promise.all([getDraft(id), getProject(id)]);
    if (!draft) return null;
    // Compare against the copy the caller actually loaded; localStorage may be
    // newer than the IndexedDB project record.
    const projectSaved = Number(savedAt) || project?.savedAt || 0;
    return (draft.savedAt || 0) > projectSaved + 1200 ? draft : null;
  };

  /** Copy existing localStorage projects into IndexedDB exactly once. */
  const migrateLocalStorage = async () => {
    if (migrated) return { migrated: 0 };
    migrated = true;
    let list = [];
    try { list = JSON.parse(localStorage.getItem('cyd-projects') || '[]'); }
    catch { list = []; }
    let count = 0;
    for (const meta of list) {
      if (!meta || !meta.id) continue;
      const existing = await getProject(meta.id);
      if (existing) continue;
      try {
        const raw = localStorage.getItem('cyd-project:' + meta.id);
        if (!raw) continue;
        const data = JSON.parse(raw);
        await putProjectNow(meta.id, data);
        count++;
      } catch { /* skip corrupt projects */ }
    }
    try { localStorage.setItem('cyd-idb-migrated', '1'); } catch { /* ignore */ }
    return { migrated: count };
  };

  const init = async () => {
    try {
      await db();
      await migrateLocalStorage();
    } catch {
      available = false;
    }
    return available;
  };

  return {
    init, migrateLocalStorage,
    get, put: putNow, del, getAll,
    putProject, putProjectNow, getProject, deleteProject,
    setDraft, getDraft, clearDraft, clearDrafts, latestDraft, recoveryFor,
    get available() { return available; }
  };
})();
