/**
 * Code workspace: multi-file CodeMirror 6 IDE, explorer tree, tabs, split editor,
 * quick-open (Ctrl+P), outline, project search, diagnostics, quick fixes,
 * project-aware autocomplete, go-to-definition, and symbol rename.
 */
const CodeWorkspace = (() => {
  const openTabs = [];
  let activePath = 'app.py';
  let splitOpen = false;
  let splitPath = null;
  let primaryView = null;
  let secondaryView = null;
  let bound = false;
  let searchTimer = null;
  let diagTimer = null;
  let syncingDoc = false;
  const collapsedDirs = new Set();

  const esc = (v) => Utils.esc(String(v ?? ''));

  const langExtension = (lang) => {
    if (typeof CM === 'undefined') return [];
    if (lang === 'python' && CM.python) return [CM.python()];
    if (lang === 'json' && CM.json) return [CM.json()];
    if (lang === 'markdown' && CM.markdown) return [CM.markdown()];
    if (lang === 'html' && CM.html) return [CM.html()];
    if (lang === 'ini' && CM.ini) return [CM.ini];
    return [];
  };

  /** Collect project symbols (widget IDs, screens, handlers, variables, Studio APIs). */
  const collectSymbols = () => {
    const S = State.data.S || {};
    const widgetIds = new Set();
    const screens = [];
    const missingHandlers = [];
    const allPages = S.pages?.length ? S.pages : [{ name: 'main', nodes: S.nodes || [] }];

    allPages.forEach((p) => {
      if (p.name) screens.push(p.name);
      (p.nodes || []).forEach((n) => {
        if (n.name) widgetIds.add(n.name);
        if (n.ev && n.ev !== 'none' && n.act === 'call' && n.fn) {
          missingHandlers.push({ fn: n.fn, widget: n.name || n.t, screen: p.name || 'main' });
        }
      });
    });

    const vars = (S.logic?.variables || []).map((v) => v.name).filter(Boolean);
    const defs = []; // { name, path, line }
    if (typeof VFS !== 'undefined') {
      VFS.list({ generated: true }).forEach((rec) => {
        if (rec.lang !== 'python') return;
        const lines = String(rec.content || '').split('\n');
        lines.forEach((text, idx) => {
          const m = text.match(/^\s*(?:def|class)\s+([A-Za-z_]\w*)/);
          if (m) defs.push({ name: m[1], path: rec.path, line: idx + 1 });
        });
      });
    }
    return { widgetIds: [...widgetIds], screens, vars, defs, missingHandlers };
  };

  /** Project-aware CodeMirror completion source. */
  const projectCompletion = (context) => {
    const word = context.matchBefore(/[\w."']*/);
    if (!word || (word.from === word.to && !context.explicit)) return null;
    const { widgetIds, screens, vars, defs } = collectSymbols();
    const options = [];
    widgetIds.forEach((id) => options.push({ label: id, type: 'property', detail: 'widget ID' }));
    screens.forEach((s) => options.push({ label: 'scr_' + s, type: 'variable', detail: 'screen' }));
    vars.forEach((v) => options.push({ label: v, type: 'variable', detail: 'logic var' }));
    defs.forEach((d) => options.push({ label: d.name, type: 'function', detail: d.path + ':' + d.line }));
    [
      { label: 'ids.get', type: 'method', detail: 'dict.get(id)' },
      { label: 'ui.goto', type: 'function', detail: 'switch screen' },
      { label: 'fx.bounce', type: 'function', detail: 'bounce animation' },
      { label: 'fx.shake', type: 'function', detail: 'shake animation' },
      { label: 'fx.pulse', type: 'function', detail: 'pulse animation' },
      { label: 'fx.fade_in', type: 'function', detail: 'fade in' },
      { label: 'fx.fade_out', type: 'function', detail: 'fade out' },
      { label: 'media.play', type: 'function', detail: 'play audio' },
      { label: 'lv.obj', type: 'class', detail: 'LVGL object' },
      { label: 'set_text', type: 'method', detail: 'label.set_text(s)' },
      { label: 'get_value', type: 'method', detail: 'slider/arc.get_value()' },
      { label: 'set_value', type: 'method', detail: 'slider/bar.set_value(v, anim)' },
      { label: 'has_state', type: 'method', detail: 'lv.STATE.CHECKED' }
    ].forEach((api) => options.push(api));

    const cleanFrom = word.text.replace(/^["']/, '');
    const from = word.from + (word.text.length - cleanFrom.length);
    return { from, options, validFor: /^\w*$/ };
  };

  /** Run lightweight Python & project diagnostics. */
  const runDiagnostics = () => {
    if (typeof VFS === 'undefined') return [];
    const problems = [];
    const { widgetIds, defs, missingHandlers } = collectSymbols();
    const defNames = new Set(defs.map((d) => d.name));
    const widgetSet = new Set(widgetIds);

    // 1. Check missing handlers referenced by widgets
    const seenMissing = new Set();
    missingHandlers.forEach((h) => {
      if (!defNames.has(h.fn) && !seenMissing.has(h.fn)) {
        seenMissing.add(h.fn);
        problems.push({
          severity: 'warning',
          file: 'app.py',
          line: 1,
          message: `Handler "${h.fn}" (used by ${h.screen}.${h.widget}) is not defined`,
          fix: { label: `Create def ${h.fn}(ids)`, type: 'add-handler', fn: h.fn }
        });
      }
    });

    // 2. Check Python files for syntax-like issues & unknown ids["..."]
    VFS.list({ generated: false }).forEach((rec) => {
      if (rec.lang !== 'python') return;
      const lines = String(rec.content || '').split('\n');
      let parens = 0, brackets = 0, braces = 0;
      lines.forEach((line, i) => {
        const lineNo = i + 1;
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) return;
        // Check ids["foo"] references
        const idRe = /\bids\s*(?:\[\s*["']([^"']+)["']\s*\]|\.get\(\s*["']([^"']+)["'])/g;
        let m;
        while ((m = idRe.exec(line)) !== null) {
          const id = m[1] || m[2];
          if (id && !widgetSet.has(id)) {
            problems.push({
              severity: 'warning',
              file: rec.path,
              line: lineNo,
              message: `Unknown widget ID "${id}"`
            });
          }
        }
        // Simple bracket balance outside strings
        const stripped = line.replace(/(["'])(?:\\.|(?!\1).)*\1/g, '').replace(/#.*$/, '');
        for (const ch of stripped) {
          if (ch === '(') parens++;
          else if (ch === ')') parens--;
          else if (ch === '[') brackets++;
          else if (ch === ']') brackets--;
          else if (ch === '{') braces++;
          else if (ch === '}') braces--;
        }
        if (parens < 0 || brackets < 0 || braces < 0) {
          problems.push({ severity: 'error', file: rec.path, line: lineNo, message: 'Unexpected closing bracket' });
          parens = Math.max(0, parens); brackets = Math.max(0, brackets); braces = Math.max(0, braces);
        }
      });
      if (parens > 0 || brackets > 0 || braces > 0) {
        problems.push({ severity: 'error', file: rec.path, line: lines.length, message: 'Unclosed parenthesis or bracket' });
      }
    });

    if (typeof IBModel !== 'undefined') {
      problems.push(...IBModel.validate());
    }

    State.data.problems = problems;
    if (typeof Status !== 'undefined') Status.setProblems(problems.length);
    renderProblems();
    applyCMDiagnostics();
    return problems;
  };

  const applyCMDiagnostics = () => {
    if (typeof CM === 'undefined' || !CM.setDiagnostics || !primaryView) return;
    const doc = primaryView.state.doc;
    const diags = (State.data.problems || [])
      .filter((p) => p.file === activePath)
      .map((p) => {
        const lineNum = Math.max(1, Math.min(doc.lines, p.line || 1));
        const line = doc.line(lineNum);
        return {
          from: line.from,
          to: line.to,
          severity: p.severity === 'error' ? 'error' : 'warning',
          message: p.message
        };
      });
    primaryView.dispatch(CM.setDiagnostics(primaryView.state, diags));
  };

  const applyQuickFix = (fix) => {
    if (!fix || typeof VFS === 'undefined') return;
    if (fix.type === 'add-handler' && fix.fn) {
      const current = VFS.read('app.py') || '';
      const stub = `\n\ndef ${fix.fn}(ids):\n    # TODO: handle ${fix.fn}\n    pass\n`;
      VFS.write('app.py', current.trimEnd() + stub, { owner: 'hybrid' });
      if (typeof AppCode !== 'undefined' && AppCode.loadApp) {
        const u = VFS.userMap();
        const app = u['app.py'] || '';
        delete u['app.py'];
        AppCode.loadApp(app, u);
      }
      openFile('app.py', { line: (current.trimEnd() + stub).split('\n').length });
      runDiagnostics();
      Utils.st('Added stub ' + fix.fn);
    }
  };

  const renderProblems = () => {
    const list = State.data.problems || [];
    const html = list.length
      ? list.map((p, idx) => `
          <div class="problem-item ${esc(p.severity || 'error')}" data-prob-idx="${idx}">
            <span class="prob-loc">${esc(p.file)}:${p.line || 1}</span>
            <span class="prob-msg">${esc(p.message)}</span>
            ${p.fix ? `<button class="prob-fix" data-fix-idx="${idx}">${esc(p.fix.label)}</button>` : ''}
          </div>`).join('')
      : '<div class="hint" style="padding:8px">No problems detected.</div>';

    ['#problem-list', '#problems', '#code-problems-panel'].forEach((sel) => {
      const el = Utils.$(sel);
      if (!el) return;
      el.innerHTML = html;
      el.querySelectorAll('[data-prob-idx]').forEach((row) => {
        row.onclick = (e) => {
          if (e.target.closest('[data-fix-idx]')) return;
          const p = list[+row.dataset.probIdx];
          if (p && p.file) {
            if (typeof Workspaces !== 'undefined' && Workspaces.current !== 'code') Workspaces.activate('code');
            openFile(p.file, { line: p.line || 1 });
          }
        };
      });
      el.querySelectorAll('[data-fix-idx]').forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const p = list[+btn.dataset.fixIdx];
          if (p?.fix) applyQuickFix(p.fix);
        };
      });
    });
  };

  const showProblems = () => {
    if (typeof Workspaces !== 'undefined' && Workspaces.current !== 'code') Workspaces.activate('code');
    const panel = Utils.$('#code-problems-panel');
    if (panel) panel.hidden = false;
    renderProblems();
  };

  const buildEditorState = (path, content, readonly, isPrimary) => {
    if (typeof CM === 'undefined') return null;
    const record = typeof VFS !== 'undefined' ? VFS.get(path) : null;
    const lang = record?.lang || 'python';
    const isDark = document.documentElement.dataset.theme !== 'light';
    const extensions = [
      CM.lineNumbers(),
      CM.highlightActiveLineGutter(),
      CM.highlightSpecialChars(),
      CM.history(),
      CM.foldGutter(),
      CM.drawSelection(),
      CM.indentOnInput(),
      CM.syntaxHighlighting(CM.defaultHighlightStyle, { fallback: true }),
      CM.bracketMatching(),
      CM.closeBrackets(),
      CM.highlightActiveLine(),
      CM.highlightSelectionMatches(),
      CM.search(),
      CM.EditorState.readOnly.of(!!readonly),
      CM.keymap.of([
        ...CM.closeBracketsKeymap,
        ...CM.defaultKeymap,
        ...CM.searchKeymap,
        ...CM.historyKeymap,
        ...CM.foldKeymap,
        ...CM.completionKeymap,
        CM.indentWithTab,
        { key: 'F12', run: () => { gotoDefinition(); return true; } },
        { key: 'F2', run: () => { renameSymbol(); return true; } }
      ]),
      ...langExtension(lang),
      CM.autocompletion({ override: [projectCompletion] }),
      CM.EditorView.updateListener.of((update) => {
        if (update.docChanged && !syncingDoc && !readonly) {
          const text = update.state.doc.toString();
          const targetPath = isPrimary ? activePath : splitPath;
          if (targetPath && typeof VFS !== 'undefined') {
            VFS.write(targetPath, text, { owner: targetPath === 'app.py' ? 'hybrid' : 'user', commit: false });
            if (targetPath === 'app.py' || !targetPath.includes('/')) {
              if (typeof AppCode !== 'undefined' && AppCode.loadApp) {
                const u = VFS.userMap();
                const app = u['app.py'] ?? AppCode.source();
                delete u['app.py'];
                AppCode.loadApp(app, u);
              }
            }
            if (typeof Projects !== 'undefined' && Projects.autosave) Projects.autosave();
          }
          clearTimeout(diagTimer);
          diagTimer = setTimeout(() => {
            renderOutline();
            runDiagnostics();
          }, 350);
        }
        if (update.selectionSet && isPrimary) {
          updateBreadcrumbs(update.state);
        }
      })
    ];
    if (isDark && CM.oneDark) extensions.push(CM.oneDark);
    if (CM.linter) extensions.push(CM.linter(() => []));
    return CM.EditorState.create({ doc: content, extensions });
  };

  const mountEditor = (hostEl, path, isPrimary) => {
    if (!hostEl || typeof CM === 'undefined' || typeof VFS === 'undefined') return;
    const rec = VFS.get(path) || { content: '', readonly: false };
    const state = buildEditorState(path, rec.content || '', rec.readonly, isPrimary);
    if (!state) return;
    const existing = isPrimary ? primaryView : secondaryView;
    let view;
    if (existing) {
      syncingDoc = true;
      existing.setState(state);
      syncingDoc = false;
      view = existing;
    } else {
      view = new CM.EditorView({ state, parent: hostEl });
      if (isPrimary) primaryView = view;
      else secondaryView = view;
    }
    // A CodeMirror mounted while its workspace is still hidden measures 0×0 and
    // paints nothing until a later remeasure; force one once layout has settled.
    requestAnimationFrame(() => { try { view.requestMeasure(); } catch { /* ignore */ } });
  };

  const updateBreadcrumbs = (state) => {
    const el = Utils.$('#code-breadcrumbs');
    if (!el) return;
    const pos = state ? state.selection.main.head : 0;
    const line = state ? state.doc.lineAt(pos).number : 1;
    const rec = typeof VFS !== 'undefined' ? VFS.get(activePath) : null;
    const owner = rec?.owner || 'user';
    let symbol = '';
    if (state) {
      for (let l = line; l >= 1; l--) {
        const m = state.doc.line(l).text.match(/^\s*(?:def|class)\s+([A-Za-z_]\w*)/);
        if (m) { symbol = m[1]; break; }
      }
    }
    el.innerHTML = `<span class="bc-path">${esc(activePath)}</span>` +
      `<span class="badge owner-${esc(owner)}">${esc(owner)}</span>` +
      (symbol ? `<span class="bc-sep">›</span><span class="bc-sym">${esc(symbol)}</span>` : '') +
      `<span class="hint" style="margin-left:auto">Ln ${line}</span>`;
  };

  const renderTabs = () => {
    const host = Utils.$('#code-tabs');
    if (!host) return;
    if (!openTabs.includes(activePath)) openTabs.push(activePath);
    host.innerHTML = openTabs.map((path) => {
      const rec = typeof VFS !== 'undefined' ? VFS.get(path) : null;
      const ro = rec?.readonly ? ' title="Generated (read-only)"' : '';
      return `<button class="code-tab${path === activePath ? ' on' : ''}" data-tab-path="${esc(path)}"${ro} role="tab">
        <span>${esc(path.split('/').pop())}</span>
        ${rec?.readonly ? '<span class="tab-lock">RO</span>' : ''}
        <span class="close" data-close-path="${esc(path)}" title="Close">×</span>
      </button>`;
    }).join('');
    host.querySelectorAll('[data-tab-path]').forEach((btn) => {
      btn.onclick = (e) => {
        const closeEl = e.target.closest('[data-close-path]');
        if (closeEl) { closeTab(closeEl.dataset.closePath); return; }
        openFile(btn.dataset.tabPath);
      };
    });
  };

  const closeTab = (path) => {
    const idx = openTabs.indexOf(path);
    if (idx < 0) return;
    openTabs.splice(idx, 1);
    if (!openTabs.length) openTabs.push('app.py');
    if (activePath === path) activePath = openTabs[Math.max(0, idx - 1)];
    renderTabs();
    openFile(activePath);
  };

  const renderTree = () => {
    const host = Utils.$('#file-tree');
    if (!host || typeof VFS === 'undefined') return;
    const root = VFS.tree({ generated: true });

    const renderNode = (node, depth = 0) => {
      let html = '';
      const dirs = [...node.dirs.values()].sort((a, b) => a.name.localeCompare(b.name));
      dirs.forEach((d) => {
        const closed = collapsedDirs.has(d.path);
        html += `<button class="ft-row depth-${Math.min(2, depth)}" data-dir="${esc(d.path)}" style="padding-left:${8 + depth * 12}px">
          <span class="tree-caret">${closed ? '▸' : '▾'}</span><span>${esc(d.name)}</span>
        </button>`;
        if (!closed) html += renderNode(d, depth + 1);
      });
      node.files.forEach((f) => {
        html += `<button class="ft-row depth-${Math.min(2, depth)}${f.path === activePath ? ' on' : ''}" data-file="${esc(f.path)}" style="padding-left:${18 + depth * 12}px">
          <span class="tree-name">${esc(f.name)}</span>
          <span class="badge ${esc(f.owner)}">${esc(f.owner === 'generated' ? 'gen' : f.owner)}</span>
        </button>`;
      });
      return html;
    };

    host.innerHTML = renderNode(root);
    host.querySelectorAll('[data-dir]').forEach((el) => {
      el.onclick = () => {
        const dir = el.dataset.dir;
        if (collapsedDirs.has(dir)) collapsedDirs.delete(dir);
        else collapsedDirs.add(dir);
        renderTree();
      };
    });
    host.querySelectorAll('[data-file]').forEach((el) => {
      el.onclick = () => openFile(el.dataset.file);
    });
  };

  const renderOutline = () => {
    const host = Utils.$('#code-outline');
    if (!host || typeof VFS === 'undefined') return;
    const text = VFS.read(activePath) || '';
    const items = [];
    text.split('\n').forEach((line, i) => {
      const m = line.match(/^\s*(def|class)\s+([A-Za-z_]\w*)/);
      if (m) items.push({ kind: m[1], name: m[2], line: i + 1 });
      const f = line.match(/^\s*#\s*<cyd:gen\s+id=([\w.-]+)>/);
      if (f) items.push({ kind: 'gen', name: f[1], line: i + 1 });
    });
    host.innerHTML = items.length
      ? items.map((it) => `<button class="outline-item" data-line="${it.line}"><span class="badge">${esc(it.kind)}</span><span>${esc(it.name)}</span><span class="loc" style="margin-left:auto;color:var(--mute);font-size:10px">:${it.line}</span></button>`).join('')
      : '<div class="hint" style="padding:8px">No symbols</div>';
    host.querySelectorAll('[data-line]').forEach((b) => {
      b.onclick = () => jumpToLine(+b.dataset.line);
    });
  };

  const jumpToLine = (lineNum, col = 1) => {
    if (!primaryView) return;
    const doc = primaryView.state.doc;
    const ln = Math.max(1, Math.min(doc.lines, lineNum || 1));
    const line = doc.line(ln);
    const pos = Math.min(line.to, line.from + Math.max(0, col - 1));
    primaryView.dispatch({
      selection: { anchor: pos },
      scrollIntoView: true
    });
    primaryView.focus();
  };

  const gotoDefinition = () => {
    if (!primaryView) return;
    const pos = primaryView.state.selection.main.head;
    const word = primaryView.state.wordAt(pos);
    if (!word) return;
    const name = primaryView.state.doc.sliceString(word.from, word.to);
    const { defs } = collectSymbols();
    const match = defs.find((d) => d.name === name);
    if (match) {
      openFile(match.path, { line: match.line });
      Utils.st(`Jumped to ${match.path}:${match.line}`);
    } else {
      Utils.st(`No definition found for "${name}"`);
    }
  };

  const renameSymbol = () => {
    if (!primaryView || typeof VFS === 'undefined') return;
    const pos = primaryView.state.selection.main.head;
    const word = primaryView.state.wordAt(pos);
    const oldName = word ? primaryView.state.doc.sliceString(word.from, word.to) : '';
    const from = prompt('Rename symbol:', oldName);
    if (!from) return;
    const to = prompt(`Rename "${from}" to:`, from);
    if (!to || to === from) return;
    if (!/^[A-Za-z_]\w*$/.test(to)) { Utils.st('Invalid Python identifier'); return; }

    const re = new RegExp(`\\b${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
    let count = 0;
    VFS.list({ generated: false }).forEach((rec) => {
      if (rec.lang !== 'python') return;
      const next = rec.content.replace(re, () => { count++; return to; });
      if (next !== rec.content) VFS.write(rec.path, next, { owner: rec.owner });
    });
    // Also update widget fn references in State
    const pages = State.data.S?.pages || [];
    pages.forEach((p) => (p.nodes || []).forEach((n) => { if (n.fn === from) n.fn = to; }));
    State.commit();
    openFile(activePath);
    Utils.st(`Renamed "${from}" → "${to}" (${count} occurrences)`);
  };

  const openFile = (path, opts = {}) => {
    if (typeof VFS === 'undefined') return;
    const norm = VFS.normalize(path);
    const rec = VFS.get(norm);
    if (!rec) return;
    if (opts.split) {
      splitOpen = true;
      splitPath = norm;
      const host2 = Utils.$('#code-editor-host-2');
      if (host2) { host2.hidden = false; mountEditor(host2, norm, false); }
      return;
    }
    activePath = norm;
    if (!openTabs.includes(norm)) openTabs.push(norm);
    renderTabs();
    renderTree();
    mountEditor(Utils.$('#code-editor-host'), norm, true);
    renderOutline();
    updateBreadcrumbs(primaryView?.state);
    applyCMDiagnostics();
    if (opts.line) requestAnimationFrame(() => jumpToLine(opts.line, opts.col || 1));
  };

  const runSearch = (query) => {
    const host = Utils.$('#project-search-results');
    if (!host || typeof VFS === 'undefined') return;
    const q = String(query || '').trim().toLowerCase();
    if (!q) { host.innerHTML = ''; return; }
    const hits = [];
    VFS.list({ generated: true }).forEach((rec) => {
      const lines = String(rec.content || '').split('\n');
      lines.forEach((line, idx) => {
        if (line.toLowerCase().includes(q) && hits.length < 80) {
          hits.push({ path: rec.path, line: idx + 1, text: line.trim() });
        }
      });
    });
    host.innerHTML = hits.length
      ? hits.map((h) => `<button class="search-hit" data-hit-path="${esc(h.path)}" data-hit-line="${h.line}">
          <b>${esc(h.path)}:${h.line}</b>
          <small>${esc(h.text.slice(0, 72))}</small>
        </button>`).join('')
      : '<div class="hint" style="padding:8px">No matches</div>';
    host.querySelectorAll('[data-hit-path]').forEach((b) => {
      b.onclick = () => openFile(b.dataset.hitPath, { line: +b.dataset.hitLine });
    });
  };

  const quickOpen = () => {
    const dlg = Utils.$('#quick-open');
    const input = Utils.$('#quick-open-input');
    const results = Utils.$('#quick-open-results');
    if (!dlg || !input || !results || typeof VFS === 'undefined') return;
    const files = VFS.list({ generated: true });
    let selIdx = 0;
    let filtered = files;

    const close = () => { dlg.hidden = true; };

    const paint = () => {
      const q = input.value.trim().toLowerCase();
      filtered = files.filter((f) => !q || f.path.toLowerCase().includes(q));
      selIdx = Math.max(0, Math.min(filtered.length - 1, selIdx));
      results.innerHTML = filtered.slice(0, 20).map((f, i) => `
        <button class="palette-item${i === selIdx ? ' on' : ''}" data-qo-idx="${i}">
          <span>${esc(f.path)}</span>
          <span class="badge ${esc(f.owner)}" style="margin-left:auto">${esc(f.owner)}</span>
        </button>`).join('') || '<div class="hint" style="padding:10px">No matching files</div>';
      results.querySelectorAll('[data-qo-idx]').forEach((b) => {
        b.onclick = () => {
          const rec = filtered[+b.dataset.qoIdx];
          close();
          if (rec) {
            if (typeof Workspaces !== 'undefined' && Workspaces.current !== 'code') Workspaces.activate('code');
            openFile(rec.path);
          }
        };
      });
    };

    input.value = '';
    input.oninput = () => { selIdx = 0; paint(); };
    input.onkeydown = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); selIdx = Math.min(filtered.length - 1, selIdx + 1); paint(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); selIdx = Math.max(0, selIdx - 1); paint(); }
      else if (e.key === 'Enter' && filtered[selIdx]) {
        e.preventDefault();
        const rec = filtered[selIdx];
        close();
        if (typeof Workspaces !== 'undefined' && Workspaces.current !== 'code') Workspaces.activate('code');
        openFile(rec.path);
      }
    };
    dlg.onclick = (e) => { if (e.target === dlg) close(); };
    dlg.hidden = false;
    paint();
    requestAnimationFrame(() => input.focus());
  };

  const render = () => {
    if (typeof VFS !== 'undefined') VFS.syncFromState();
    renderTree();
    renderTabs();
    mountEditor(Utils.$('#code-editor-host'), activePath, true);
    if (splitOpen && splitPath) {
      const host2 = Utils.$('#code-editor-host-2');
      if (host2) { host2.hidden = false; mountEditor(host2, splitPath, false); }
    }
    renderOutline();
    runDiagnostics();
  };

  const init = () => {
    if (bound) return;
    bound = true;

    // The editor may be mounted while #editor is still hidden (persisted Code
    // workspace on startup); remeasure once the shell becomes visible.
    const remeasure = () => requestAnimationFrame(() => {
      try { primaryView && primaryView.requestMeasure(); } catch { /* ignore */ }
      try { secondaryView && secondaryView.requestMeasure(); } catch { /* ignore */ }
    });
    const editorShell = Utils.$('#editor');
    if (editorShell && typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => { if (!editorShell.hidden) remeasure(); })
        .observe(editorShell, { attributes: true, attributeFilter: ['hidden'] });
    }
    window.addEventListener('cyd:resize', remeasure);

    Utils.$('#file-new')?.addEventListener('click', () => {
      const name = prompt('New file name (e.g. helpers.py)', '');
      if (!name || typeof VFS === 'undefined') return;
      const res = VFS.create(name, `# ${name}\n`, 'user');
      if (!res.ok) { Utils.st(res.error); return; }
      openFile(res.path);
    });

    Utils.$('#file-folder')?.addEventListener('click', () => {
      const name = prompt('New file in folder (e.g. lib/sensors.py)', '');
      if (!name || typeof VFS === 'undefined') return;
      const res = VFS.create(name, `# ${name}\n`, 'user');
      if (!res.ok) { Utils.st(res.error); return; }
      openFile(res.path);
    });

    const impBtn = Utils.$('#file-import');
    const impIn = Utils.$('#file-import-input');
    if (impBtn && impIn) {
      impBtn.onclick = () => impIn.click();
      impIn.onchange = async () => {
        const files = [...(impIn.files || [])];
        impIn.value = '';
        for (const f of files) {
          const text = await f.text();
          VFS.write(f.name, text, { owner: 'user' });
        }
        render();
      };
    }

    Utils.$('#open-project-folder')?.addEventListener('click', () => typeof FS !== 'undefined' && FS.openFolder());
    Utils.$('#save-project-folder')?.addEventListener('click', () => typeof FS !== 'undefined' && FS.saveFolder());

    Utils.$('#code-split-editor')?.addEventListener('click', () => {
      splitOpen = !splitOpen;
      const host2 = Utils.$('#code-editor-host-2');
      if (!host2) return;
      host2.hidden = !splitOpen;
      if (splitOpen) {
        splitPath = splitPath || (activePath === 'app.py' ? 'main.py' : 'app.py');
        mountEditor(host2, splitPath, false);
      }
    });

    Utils.$('#quick-open-btn')?.addEventListener('click', quickOpen);
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        quickOpen();
      }
    });

    const searchIn = Utils.$('#project-search');
    if (searchIn) {
      searchIn.oninput = () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => runSearch(searchIn.value), 120);
      };
    }
  };

  return {
    init, render, openFile, showProblems, renderProblems,
    runDiagnostics, quickOpen, gotoDefinition, renameSymbol
  };
})();
