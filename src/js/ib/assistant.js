/**
 * Interface Builder Assistant Editor:
 * Design | Code split that opens `ctl_<screen>.py` beside the canvas,
 * renders connected/unconnected gutter circles, supports reverse-drag from
 * hollow circles onto elements, and provides `self.<outlet>` + IB API autocomplete.
 */
const IBAssistant = (() => {
  let isOpen = false;
  let view = null;
  let activeFile = 'ctl_main.py';
  let activeScreen = 'main';
  let syncing = false;
  let bound = false;
  let assistantWidth = 360;

  const esc = (v) => Utils.esc(String(v ?? ''));

  const currentScreenName = () => {
    const S = State.data.S;
    if (!S || !S.pages || !S.pages.length) return 'main';
    return S.pages[S.cur || 0]?.name || 'main';
  };

  /** Determine if a line in activeFile has an outlet or @action, and whether it is connected. */
  const memberAtLine = (lineNum, doc) => {
    const text = doc.line(lineNum).text;
    const om = text.match(/^\s+([A-Za-z_]\w*)\s*=\s*outlet\s*\(/);
    if (om) {
      const c = IBModel.ensureStore();
      const sKey = IBModel.pid(activeScreen);
      const conn = c.outlets.find((o) => IBModel.pid(o.screen) === sKey && o.outletName === om[1]);
      const node = conn ? IBModel.findNodeOnScreen(sKey, conn.elementId) : null;
      return { kind: 'outlet', name: om[1], line: lineNum, connected: !!node, conn, node };
    }
    const am = text.match(/^\s+@action\b/);
    if (am && lineNum < doc.lines) {
      const nextText = doc.line(lineNum + 1).text;
      const dm = nextText.match(/^\s+def\s+([A-Za-z_]\w*)\s*\(/);
      if (dm) {
        const c = IBModel.ensureStore();
        const sKey = IBModel.pid(activeScreen);
        const conn = c.actions.find((a) => IBModel.pid(a.screen) === sKey && a.methodName === dm[1]);
        const node = conn ? IBModel.findNodeOnScreen(sKey, conn.elementId) : null;
        return { kind: 'action', name: dm[1], line: lineNum, connected: !!node, conn, node };
      }
    }
    return null;
  };

  /** CodeMirror gutter marker for IB outlet/action circles. */
  const makeGutter = () => {
    if (typeof CM === 'undefined' || !CM.gutter || !CM.GutterMarker) return [];
    class IBDotMarker extends CM.GutterMarker {
      constructor(info) {
        super();
        this.info = info;
      }
      toDOM() {
        const el = document.createElement('span');
        el.className = 'ib-gutter-dot ' + (this.info.connected ? 'filled' : 'hollow');
        el.textContent = this.info.connected ? '●' : '○';
        el.title = this.info.connected
          ? `Connected to ${this.info.node?.name || this.info.conn?.elementId} (click to select)`
          : `Unconnected ${this.info.kind} "${this.info.name}" — drag onto a canvas element to connect`;
        el.onmousedown = (e) => {
          e.stopPropagation();
          if (this.info.connected && this.info.node) {
            State.select(this.info.node.id);
            Utils.st(`Connected to ${this.info.node.name || this.info.node.t}`);
          } else if (!this.info.connected && typeof IBConnections !== 'undefined') {
            IBConnections.startReverseDrag(e, this.info, activeScreen);
          }
        };
        return el;
      }
    }
    return CM.gutter({
      class: 'cm-ib-gutter',
      lineMarker(v, line) {
        const lineNo = v.state.doc.lineAt(line.from).number;
        const info = memberAtLine(lineNo, v.state.doc);
        return info ? new IBDotMarker(info) : null;
      }
    });
  };

  /** Project-aware autocomplete for controller files (`self.` outlets + Step 1 IB API). */
  const controllerCompletion = (context) => {
    const before = context.matchBefore(/[\w.]*/);
    if (!before || (before.from === before.to && !context.explicit)) return null;
    const text = before.text;
    const options = [];
    const c = IBModel.ensureStore();
    const sKey = IBModel.pid(activeScreen);

    if (text.startsWith('self.')) {
      const parts = text.split('.');
      if (parts.length === 2) {
        c.outlets.filter((o) => IBModel.pid(o.screen) === sKey).forEach((o) => {
          options.push({ label: o.outletName, type: 'property', detail: `outlet (${o.type || 'obj'})` });
        });
        options.push(
          { label: 'every', type: 'method', detail: 'every(ms, fn) — repeating timer' },
          { label: 'after', type: 'method', detail: 'after(ms, fn) — one-shot timer' },
          { label: 'on_load', type: 'method', detail: 'screen lifecycle hook' },
          { label: 'on_unload', type: 'method', detail: 'screen unload hook' },
          { label: 'will_transition', type: 'method', detail: 'will_transition(dest) -> bool' }
        );
        return { from: before.from + 5, options, validFor: /^\w*$/ };
      }
      if (parts.length === 3) {
        [
          { label: 'text', type: 'property', detail: 'str — label/button text' },
          { label: 'value', type: 'property', detail: 'int/bool — slider/bar/arc/switch value' },
          { label: 'hidden', type: 'property', detail: 'bool — show/hide widget' },
          { label: 'enabled', type: 'property', detail: 'bool — enable/disable interaction' },
          { label: 'checked', type: 'property', detail: 'bool — switch/checkbox state' },
          { label: 'color', type: 'property', detail: 'hex/int — widget color' },
          { label: 'x', type: 'property', detail: 'int — X position' },
          { label: 'y', type: 'property', detail: 'int — Y position' },
          { label: 'w', type: 'property', detail: 'int — width' },
          { label: 'h', type: 'property', detail: 'int — height' },
          { label: 'opacity', type: 'property', detail: '0..255 — opacity' },
          { label: 'options', type: 'property', detail: 'list/str — dropdown/roller options' },
          { label: 'selected', type: 'property', detail: 'int — selected index' },
          { label: 'animate', type: 'method', detail: 'animate(x, y, w, h, opacity, ms, easing)' }
        ].forEach((p) => options.push(p));
        return { from: before.from + parts[0].length + parts[1].length + 2, options, validFor: /^\w*$/ };
      }
    }

    [
      { label: 'ui.goto', type: 'function', detail: 'ui.goto(screen, transition="slide_left")' },
      { label: 'ui.back', type: 'function', detail: 'ui.back(transition="slide_right")' },
      { label: 'store.get', type: 'function', detail: 'store.get(key, default=None)' },
      { label: 'store.set', type: 'function', detail: 'store.set(key, value)' },
      { label: 'hw.rgb', type: 'function', detail: 'hw.rgb(r, g, b)' },
      { label: 'hw.backlight', type: 'function', detail: 'hw.backlight(pct)' },
      { label: 'hw.gpio', type: 'function', detail: 'hw.gpio(pin, val=None)' },
      { label: 'hw.ldr', type: 'function', detail: 'hw.ldr() -> 0..4095' },
      { label: 'hw.buzzer', type: 'function', detail: 'hw.buzzer(freq, ms)' },
      { label: 'hw.wifi', type: 'function', detail: 'hw.wifi(ssid, password)' },
      { label: 'hw.ntp', type: 'function', detail: 'hw.ntp()' },
      { label: 'hw.http_get', type: 'function', detail: 'hw.http_get(url) -> str' }
    ].forEach((api) => options.push(api));

    return { from: before.from, options, validFor: /^[\w.]*$/ };
  };

  const mount = () => {
    const host = Utils.$('#ib-assistant-editor');
    if (!host || typeof CM === 'undefined' || typeof VFS === 'undefined') return;
    const screen = currentScreenName();
    activeScreen = screen;
    const meta = IBModel.ensureController(screen);
    if (!meta) return;
    activeFile = meta.file;
    const label = Utils.$('#ib-assistant-file');
    if (label) label.textContent = activeFile;

    const content = VFS.read(activeFile) || '';
    const isDark = document.documentElement.dataset.theme !== 'light';
    const extensions = [
      makeGutter(),
      CM.lineNumbers(),
      CM.highlightActiveLineGutter(),
      CM.history(),
      CM.drawSelection(),
      CM.indentOnInput(),
      CM.syntaxHighlighting(CM.defaultHighlightStyle, { fallback: true }),
      CM.bracketMatching(),
      CM.closeBrackets(),
      CM.highlightActiveLine(),
      CM.python(),
      CM.autocompletion({ override: [controllerCompletion] }),
      CM.keymap.of([
        ...CM.closeBracketsKeymap,
        ...CM.defaultKeymap,
        ...CM.historyKeymap,
        CM.indentWithTab
      ]),
      CM.EditorView.updateListener.of((update) => {
        if (update.docChanged && !syncing) {
          VFS.write(activeFile, update.state.doc.toString(), { owner: 'user', commit: false });
          if (typeof AppCode !== 'undefined' && AppCode.loadApp) {
            const u = VFS.userMap();
            const app = u['app.py'] ?? AppCode.source();
            delete u['app.py'];
            AppCode.loadApp(app, u);
          }
          if (typeof Projects !== 'undefined' && Projects.autosave) Projects.autosave();
          if (typeof CodeWorkspace !== 'undefined' && CodeWorkspace.runDiagnostics) CodeWorkspace.runDiagnostics();
        }
      })
    ];
    if (isDark && CM.oneDark) extensions.push(CM.oneDark);

    const state = CM.EditorState.create({ doc: content, extensions });
    if (view) {
      syncing = true;
      view.setState(state);
      syncing = false;
    } else {
      view = new CM.EditorView({ state, parent: host });
    }
  };

  const open = () => {
    isOpen = true;
    Utils.$('#editor')?.classList.add('assistant-open');
    Utils.$('#ib-assistant-pane') && (Utils.$('#ib-assistant-pane').hidden = false);
    Utils.$('#ib-assistant-split') && (Utils.$('#ib-assistant-split').hidden = false);
    Utils.$('#assistant-toggle')?.classList.add('on');
    document.documentElement.style.setProperty('--assistant-w', assistantWidth + 'px');
    mount();
    requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('cyd:resize', { detail: { source: 'assistant' } })));
  };

  const close = () => {
    isOpen = false;
    Utils.$('#editor')?.classList.remove('assistant-open');
    Utils.$('#ib-assistant-pane') && (Utils.$('#ib-assistant-pane').hidden = true);
    Utils.$('#ib-assistant-split') && (Utils.$('#ib-assistant-split').hidden = true);
    Utils.$('#assistant-toggle')?.classList.remove('on');
    requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('cyd:resize', { detail: { source: 'assistant' } })));
  };

  const toggle = () => (isOpen ? close() : open());

  const syncScreen = () => {
    if (isOpen) mount();
  };

  const jumpToLine = (lineNum) => {
    if (!isOpen) open();
    if (!view) return;
    const doc = view.state.doc;
    const ln = Math.max(1, Math.min(doc.lines, lineNum || 1));
    const line = doc.line(ln);
    view.dispatch({ selection: { anchor: line.from }, scrollIntoView: true });
    view.focus();
  };

  const lineAtCoords = (clientX, clientY) => {
    if (!view) return null;
    const pos = view.posAtCoords({ x: clientX, y: clientY });
    if (pos == null) return view.state.doc.lines + 1;
    return view.state.doc.lineAt(pos).number;
  };

  const init = () => {
    if (bound) return;
    bound = true;

    Utils.$('#assistant-toggle')?.addEventListener('click', toggle);
    Utils.$('#ib-assistant-close')?.addEventListener('click', close);

    // Resizable split handle for Assistant pane
    const split = Utils.$('#ib-assistant-split');
    if (split) {
      split.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const startX = e.clientX;
        const startW = assistantWidth;
        split.classList.add('dragging');
        split.setPointerCapture(e.pointerId);
        const onMove = (ev) => {
          assistantWidth = Math.max(220, Math.min(640, startW - (ev.clientX - startX)));
          document.documentElement.style.setProperty('--assistant-w', assistantWidth + 'px');
          window.dispatchEvent(new CustomEvent('cyd:resize', { detail: { source: 'assistant' } }));
        };
        const onUp = () => {
          split.classList.remove('dragging');
          split.removeEventListener('pointermove', onMove);
          split.removeEventListener('pointerup', onUp);
          split.removeEventListener('pointercancel', onUp);
        };
        split.addEventListener('pointermove', onMove);
        split.addEventListener('pointerup', onUp);
        split.addEventListener('pointercancel', onUp);
      });
    }

    // Auto-sync controller when switching screens in #pages
    const pages = Utils.$('#pages');
    if (pages) {
      pages.addEventListener('click', () => setTimeout(syncScreen, 20));
    }
  };

  return {
    init, open, close, toggle, syncScreen, mount, jumpToLine, lineAtCoords,
    get isOpen() { return isOpen; },
    get activeFile() { return activeFile; },
    get activeScreen() { return activeScreen; },
    get view() { return view; }
  };
})();
