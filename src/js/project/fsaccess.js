/**
 * File System Access integration: import a real folder into the VFS and write
 * the generated project back to disk. Chrome/Chromium only; every entry point
 * degrades to a clear message when the API is unavailable.
 */
const FS = (() => {
  const SKIP = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv', 'dist', '.idea', '.vscode']);
  const TEXT = new Set(['py', 'json', 'md', 'txt', 'html', 'css', 'js', 'csv', 'ini', 'cfg', 'toml', 'yaml', 'yml', 'h']);

  const supported = () => typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

  const relPath = (prefix, name) => (prefix ? prefix + '/' + name : name);

  const readTree = async (directory, prefix = '', out = {}, limit = 400) => {
    for await (const [name, handle] of directory.entries()) {
      if (SKIP.has(name) || name.startsWith('.') && name !== '.env') continue;
      const path = relPath(prefix, name);
      if (handle.kind === 'directory') {
        if (Object.keys(out).length < limit) await readTree(handle, path, out, limit);
        continue;
      }
      if (Object.keys(out).length >= limit) break;
      const ext = (name.split('.').pop() || '').toLowerCase();
      if (!TEXT.has(ext)) continue;
      try {
        const file = await handle.getFile();
        if (file.size > 512 * 1024) continue;
        out[path] = await file.text();
      } catch { /* unreadable file */ }
    }
    return out;
  };

  const writeFile = async (root, path, content) => {
    const parts = path.split('/');
    let directory = root;
    for (const part of parts.slice(0, -1)) {
      directory = await directory.getDirectoryHandle(part, { create: true });
    }
    const name = parts[parts.length - 1];
    const handle = await directory.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    await writable.write(content);
    await writable.close();
  };

  const openFolder = async () => {
    if (!supported()) {
      const message = 'Folder access needs desktop Chrome or Edge.';
      if (typeof Utils !== 'undefined') Utils.st(message);
      return { ok: false, error: message };
    }
    try {
      const directory = await window.showDirectoryPicker({ mode: 'readwrite', id: 'cyd-project' });
      const files = await readTree(directory);
      const count = Object.keys(files).length;
      if (!count) {
        if (typeof Utils !== 'undefined') Utils.st('No text/Python files found in that folder');
        return { ok: false, error: 'No readable files.' };
      }
      const result = VFS.importFiles(files, 'user', { overwrite: true });
      if (typeof AppCode !== 'undefined' && AppCode.refresh) AppCode.refresh();
      if (typeof CodeWorkspace !== 'undefined' && CodeWorkspace.render) CodeWorkspace.render();
      if (typeof ProjectPanel !== 'undefined' && ProjectPanel.render) ProjectPanel.render();
      if (typeof Utils !== 'undefined') {
        Utils.st('Imported ' + result.imported.length + ' file' + (result.imported.length === 1 ? '' : 's') + ' from folder');
      }
      return { ok: true, imported: result.imported, skipped: result.skipped };
    } catch (error) {
      if (error && error.name === 'AbortError') return { ok: false, cancelled: true };
      if (typeof Utils !== 'undefined') Utils.st('Open folder failed: ' + error.message);
      return { ok: false, error: error.message };
    }
  };

  const saveFolder = async () => {
    if (!supported()) {
      const message = 'Folder access needs desktop Chrome or Edge.';
      if (typeof Utils !== 'undefined') Utils.st(message);
      return { ok: false, error: message };
    }
    try {
      const directory = await window.showDirectoryPicker({ mode: 'readwrite', id: 'cyd-project-save' });
      const files = VFS.allFiles();
      const names = Object.keys(files);
      if (!names.length) return { ok: false, error: 'Nothing to save.' };
      if (typeof confirm === 'function' &&
          !confirm('Write ' + names.length + ' files into the selected folder?\nExisting files with the same names will be replaced.')) {
        return { ok: false, cancelled: true };
      }
      for (const [path, content] of Object.entries(files)) await writeFile(directory, path, content);
      if (typeof Utils !== 'undefined') Utils.st('Saved ' + names.length + ' files to folder');
      return { ok: true, count: names.length };
    } catch (error) {
      if (error && error.name === 'AbortError') return { ok: false, cancelled: true };
      if (typeof Utils !== 'undefined') Utils.st('Save folder failed: ' + error.message);
      return { ok: false, error: error.message };
    }
  };

  const saveSingle = async (path, content) => {
    if (!supported()) return false;
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: path.split('/').pop() });
      const writable = await handle.createWritable();
      await writable.write(content);
      await writable.close();
      return true;
    } catch (error) {
      return false;
    }
  };

  const init = () => {
    const open = Utils.$('#open-project-folder');
    if (open) open.onclick = () => openFolder();
    const save = Utils.$('#save-project-folder');
    if (save) save.onclick = () => saveFolder();
    [open, save].forEach((button) => {
      if (!button) return;
      button.disabled = !supported();
      if (!supported()) button.title = 'Requires desktop Chrome/Edge File System Access API';
    });
  };

  return { supported, init, openFolder, saveFolder, saveSingle, readTree };
})();
