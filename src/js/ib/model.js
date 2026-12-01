/**
 * Interface Builder connection data model, controller scaffolding (`ctl_<screen>.py`),
 * `ib_wire.py` codegen, AST-lite controller parser, and connection validator.
 */
const IBModel = (() => {
  const uid = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const pid = (s) => (typeof Utils !== 'undefined' && Utils.pid ? Utils.pid(s) : String(s || 'main').replace(/\W+/g, '_'));

  const toPascal = (s) => String(s || 'Main')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('') || 'Main';

  const defaultClassName = (screenName) => toPascal(screenName) + 'Controller';
  const controllerFile = (screenName) => `ctl_${pid(screenName)}.py`;

  const ensureStore = () => {
    const S = State.data.S;
    if (!S) return { controllers: {}, outlets: [], actions: [], transitions: [] };
    if (!S.connections || typeof S.connections !== 'object') {
      S.connections = { controllers: {}, outlets: [], actions: [], transitions: [] };
    }
    const c = S.connections;
    if (!c.controllers || typeof c.controllers !== 'object') c.controllers = {};
    if (!Array.isArray(c.outlets)) c.outlets = [];
    if (!Array.isArray(c.actions)) c.actions = [];
    if (!Array.isArray(c.transitions)) c.transitions = [];
    return c;
  };

  const controllerMeta = (screenName) => {
    const c = ensureStore();
    const key = pid(screenName);
    if (!c.controllers[key]) {
      c.controllers[key] = { file: controllerFile(key), className: defaultClassName(key) };
    }
    return c.controllers[key];
  };

  const scaffoldController = (screenName) => {
    const meta = controllerMeta(screenName);
    return `from ib import Controller, outlet, action, store, hw
import ui


class ${meta.className}(Controller):
    # Control-drag from UI elements onto this class to add outlets and actions.

    def on_load(self):
        pass
`;
  };

  /** Create ctl_<screen>.py once if it does not already exist; never overwrite user code. */
  const ensureController = (screenName) => {
    if (typeof VFS === 'undefined') return null;
    const meta = controllerMeta(screenName);
    const existing = VFS.get(meta.file);
    if (!existing) {
      VFS.write(meta.file, scaffoldController(screenName), { owner: 'user', commit: false });
      if (typeof AppCode !== 'undefined' && AppCode.loadApp) {
        const u = VFS.userMap();
        const app = u['app.py'] ?? AppCode.source();
        delete u['app.py'];
        AppCode.loadApp(app, u);
      }
    }
    return meta;
  };

  const ensureAllControllers = () => {
    const pages = State.data.S?.pages || [];
    pages.forEach((p) => ensureController(p.name || 'main'));
  };

  /** Parse outlets, @action methods, and class header from a controller file. */
  const parseController = (filePath) => {
    const text = typeof VFS !== 'undefined' ? VFS.read(filePath) : '';
    const lines = String(text || '').split('\n');
    let className = null;
    let classLine = 1;
    const outlets = [];
    const actions = [];
    let pendingAction = false;

    lines.forEach((line, idx) => {
      const ln = idx + 1;
      const cm = line.match(/^\s*class\s+([A-Za-z_]\w*)\s*(?:\([^)]*\))?\s*:/);
      if (cm && !className) {
        className = cm[1];
        classLine = ln;
        pendingAction = false;
        return;
      }
      const om = line.match(/^\s+([A-Za-z_]\w*)\s*=\s*outlet\s*\(/);
      if (om) {
        outlets.push({ name: om[1], line: ln });
        pendingAction = false;
        return;
      }
      if (/^\s+@action\b/.test(line)) {
        pendingAction = true;
        return;
      }
      const dm = line.match(/^\s+def\s+([A-Za-z_]\w*)\s*\(/);
      if (dm) {
        if (pendingAction) actions.push({ name: dm[1], line: ln });
        pendingAction = false;
        return;
      }
      if (line.trim() && !line.trim().startsWith('#')) pendingAction = false;
    });

    return { className, classLine, outlets, actions };
  };

  /** Insert an outlet() or @action stub into the controller at the requested line without reformatting. */
  const insertMember = (filePath, kind, name, opts = {}) => {
    if (typeof VFS === 'undefined') return { ok: false, error: 'VFS unavailable' };
    const text = VFS.read(filePath) || '';
    const lines = text.split('\n');
    const parsed = parseController(filePath);

    if (kind === 'outlet') {
      const typeComment = opts.type ? `  # ${opts.type}` : '';
      const snippet = `    ${name} = outlet()${typeComment}`;
      let at = parsed.classLine; // 1-based -> insert right after class line
      if (opts.line && opts.line > parsed.classLine && opts.line <= lines.length + 1) {
        at = opts.line - 1;
      } else if (parsed.outlets.length) {
        at = parsed.outlets[parsed.outlets.length - 1].line;
      }
      lines.splice(at, 0, snippet);
      VFS.write(filePath, lines.join('\n'), { owner: 'user' });
      return { ok: true, line: at + 1 };
    }

    // action
    const argStr = opts.args === 'event' ? 'self, sender, event' : 'self, sender=None';
    const block = [
      '    @action',
      `    def ${name}(${argStr}):`,
      '        pass'
    ];
    let at = lines.length;
    if (opts.line && opts.line > parsed.classLine && opts.line <= lines.length + 1) {
      at = opts.line - 1;
    }
    if (at > 0 && lines[at - 1].trim() !== '') block.unshift('');
    lines.splice(at, 0, ...block);
    VFS.write(filePath, lines.join('\n'), { owner: 'user' });
    return { ok: true, line: at + (block[0] === '' ? 2 : 1) };
  };

  const addOutlet = ({ screen, elementId, outletName, type }) => {
    const c = ensureStore();
    const sKey = pid(screen);
    const existing = c.outlets.find((o) => pid(o.screen) === sKey && o.outletName === outletName);
    if (existing) {
      existing.elementId = elementId;
      existing.type = type || existing.type;
    } else {
      c.outlets.push({ id: uid(), screen: sKey, elementId, outletName, type: type || 'obj' });
    }
    State.commit();
  };

  const addAction = ({ screen, elementId, event, methodName, args }) => {
    const c = ensureStore();
    const sKey = pid(screen);
    const existing = c.actions.find((a) => pid(a.screen) === sKey && a.elementId === elementId && a.event === event && a.methodName === methodName);
    if (!existing) {
      c.actions.push({ id: uid(), screen: sKey, elementId, event: event || 'tap', methodName, args: args || 'none' });
      State.commit();
    }
  };

  const addTransition = ({ fromScreen, elementId, event, toScreen, style, duration }) => {
    const c = ensureStore();
    const fromKey = pid(fromScreen);
    const toKey = pid(toScreen);
    const existing = c.transitions.find((t) => pid(t.fromScreen) === fromKey && t.elementId === elementId && t.event === (event || 'tap'));
    if (existing) {
      existing.toScreen = toKey;
      existing.style = style || 'slide_left';
      existing.duration = Number(duration || 300);
    } else {
      c.transitions.push({
        id: uid(),
        fromScreen: fromKey,
        elementId: elementId || null,
        event: event || 'tap',
        toScreen: toKey,
        style: style || 'slide_left',
        duration: Number(duration || 300)
      });
    }
    State.commit();
  };

  const removeConnection = (id) => {
    const c = ensureStore();
    c.outlets = c.outlets.filter((o) => o.id !== id);
    c.actions = c.actions.filter((a) => a.id !== id);
    c.transitions = c.transitions.filter((t) => t.id !== id);
    State.commit();
  };

  const eventsForWidget = (type) => {
    if (type === 'slider' || type === 'arc' || type === 'switch' || type === 'checkbox' || type === 'dropdown' || type === 'roller') {
      return ['value_changed', 'tap', 'press', 'release'];
    }
    if (type === 'textarea') return ['value_changed', 'tap', 'release'];
    return ['tap', 'press', 'release', 'long_press'];
  };

  const defaultEventForWidget = (type) => eventsForWidget(type)[0];

  const findNodeOnScreen = (screenKey, elementId) => {
    const pages = State.data.S?.pages || [];
    const page = pages.find((p) => pid(p.name) === pid(screenKey));
    if (!page) return null;
    return (page.nodes || []).find((n) => String(n.id) === String(elementId) || pid(n.name) === pid(elementId)) || null;
  };

  /** Validate all IB connections and return Problems entries. */
  const validate = () => {
    const c = ensureStore();
    const pages = State.data.S?.pages || [];
    const screenKeys = new Set(pages.map((p) => pid(p.name)));
    const problems = [];

    // 1. Outlets
    const seenOutlets = new Map();
    c.outlets.forEach((o) => {
      const sKey = pid(o.screen);
      const meta = controllerMeta(sKey);
      const parsed = parseController(meta.file);
      const node = findNodeOnScreen(sKey, o.elementId);
      const dupKey = `${sKey}:${o.outletName}`;
      if (seenOutlets.has(dupKey)) {
        problems.push({
          severity: 'error', kind: 'ib', file: meta.file, line: 1, connectionId: o.id,
          screen: sKey, elementId: o.elementId,
          message: `Duplicate outlet "${o.outletName}" on ${sKey}`
        });
      }
      seenOutlets.set(dupKey, true);

      if (!node) {
        problems.push({
          severity: 'warning', kind: 'broken', file: meta.file, line: 1, connectionId: o.id,
          screen: sKey, elementId: o.elementId,
          message: `Broken outlet "${o.outletName}": element no longer exists on "${sKey}"`
        });
      } else if (!parsed.outlets.some((x) => x.name === o.outletName)) {
        problems.push({
          severity: 'warning', kind: 'broken', file: meta.file, line: parsed.classLine, connectionId: o.id,
          screen: sKey, elementId: o.elementId,
          message: `Outlet "${o.outletName} = outlet()" is missing from ${meta.file}`
        });
      }
    });

    // 2. Actions
    c.actions.forEach((a) => {
      const sKey = pid(a.screen);
      const meta = controllerMeta(sKey);
      const parsed = parseController(meta.file);
      const node = findNodeOnScreen(sKey, a.elementId);
      if (!node) {
        problems.push({
          severity: 'warning', kind: 'broken', file: meta.file, line: 1, connectionId: a.id,
          screen: sKey, elementId: a.elementId,
          message: `Broken action "${a.methodName}": source element missing on "${sKey}"`
        });
      } else if (!parsed.actions.some((x) => x.name === a.methodName)) {
        problems.push({
          severity: 'warning', kind: 'broken', file: meta.file, line: parsed.classLine, connectionId: a.id,
          screen: sKey, elementId: a.elementId,
          message: `Action method "@action def ${a.methodName}" is missing from ${meta.file}`
        });
      }
    });

    // 3. Transitions
    c.transitions.forEach((t) => {
      const fromKey = pid(t.fromScreen);
      const toKey = pid(t.toScreen);
      const meta = controllerMeta(fromKey);
      if (!screenKeys.has(toKey)) {
        problems.push({
          severity: 'error', kind: 'broken', file: meta.file, line: 1, connectionId: t.id,
          screen: fromKey, elementId: t.elementId,
          message: `Transition from "${fromKey}" points to missing screen "${toKey}"`
        });
      }
      if (t.elementId && !findNodeOnScreen(fromKey, t.elementId)) {
        problems.push({
          severity: 'warning', kind: 'broken', file: meta.file, line: 1, connectionId: t.id,
          screen: fromKey, elementId: t.elementId,
          message: `Transition to "${toKey}" references missing element on "${fromKey}"`
        });
      }
    });

    return problems;
  };

  /** Generate Studio-owned `ib_wire.py` that binds outlets, actions, and transitions by name. */
  const generateWire = () => {
    const c = ensureStore();
    const pages = State.data.S?.pages || [];
    const lines = [
      '"""Generated by CYD Studio Interface Builder — do not hand-edit."""',
      'import sys',
      'import lvgl as lv',
      'import ib, ui',
      '',
      '_EV = {',
      '    "tap": lv.EVENT.CLICKED,',
      '    "press": lv.EVENT.PRESSED,',
      '    "release": lv.EVENT.RELEASED,',
      '    "long_press": lv.EVENT.LONG_PRESSED,',
      '    "value_changed": lv.EVENT.VALUE_CHANGED,',
      '}',
      '',
      'def _safe_call(fn, *args):',
      '    try:',
      '        fn(*args)',
      '    except Exception as e:',
      '        sys.print_exception(e)',
      '',
      'def bind(screen, ids, scr):'
    ];

    if (!pages.length) {
      lines.push('    return None');
      return lines.join('\n') + '\n';
    }

    // Screen-level segues (elementId is null) are not bound to a widget: they
    // are exposed as `segue(screen)` so hand-written controller code can follow
    // the flow drawn on the storyboard.
    const screenSegues = c.transitions.filter((t) => !t.elementId);
    if (screenSegues.length) {
      const at = lines.indexOf('def bind(screen, ids, scr):');
      const block = [
        '# Screen-level segues drawn on the storyboard: (from, to, style, ms)',
        '_SEGUES = (',
        ...screenSegues.map((t) => `    (${JSON.stringify(pid(t.fromScreen))}, ${JSON.stringify(pid(t.toScreen))}, ${JSON.stringify(t.style || 'slide_left')}, ${Number(t.duration || 300)}),`),
        ')',
        '',
        'def segue(screen, ctl=None):',
        '    """Follow the storyboard segue registered for the given screen."""',
        '    for _from, _to, _style, _ms in _SEGUES:',
        '        if _from != screen:',
        '            continue',
        '        if ctl is not None and hasattr(ctl, "will_transition"):',
        '            if ctl.will_transition(_to) is False:',
        '                continue',
        '        ui.goto(_to, transition=_style, ms=_ms)',
        '        return True',
        '    print("[IB] no segue from", screen)',
        '    return False',
        ''
      ];
      lines.splice(at, 0, ...block);
    }

    pages.forEach((page, idx) => {
      const sKey = pid(page.name || 'main');
      const meta = controllerMeta(sKey);
      const modName = meta.file.replace(/\.py$/, '');
      const branch = idx === 0 ? 'if' : 'elif';
      lines.push(`    ${branch} screen == ${JSON.stringify(sKey)}:`);
      lines.push(`        try:`);
      lines.push(`            import ${modName}`);
      lines.push(`            cls = getattr(${modName}, ${JSON.stringify(meta.className)}, None)`);
      lines.push(`            ctl = cls(ids, scr) if cls else None`);
      lines.push(`        except Exception as e:`);
      lines.push(`            sys.print_exception(e)`);
      lines.push(`            ctl = None`);

      // Bind outlets
      c.outlets.filter((o) => pid(o.screen) === sKey).forEach((o) => {
        const node = findNodeOnScreen(sKey, o.elementId);
        const elemName = node ? pid(node.name) : String(o.elementId);
        lines.push(`        if ctl is not None:`);
        lines.push(`            obj = ids.get(${JSON.stringify(elemName)})`);
        lines.push(`            if obj is not None:`);
        lines.push(`                setattr(ctl, ${JSON.stringify(o.outletName)}, ib.WidgetProxy(obj, ${JSON.stringify(node?.t || o.type || 'obj')}))`);
        lines.push(`            else:`);
        lines.push(`                print("[IB] Missing element", ${JSON.stringify(elemName)}, "for outlet", ${JSON.stringify(o.outletName)}, "on", ${JSON.stringify(sKey)})`);
      });

      // Bind actions
      c.actions.filter((a) => pid(a.screen) === sKey).forEach((a) => {
        const node = findNodeOnScreen(sKey, a.elementId);
        const elemName = node ? pid(node.name) : String(a.elementId);
        const ev = a.event || 'tap';
        lines.push(`        if ctl is not None:`);
        lines.push(`            obj = ids.get(${JSON.stringify(elemName)})`);
        lines.push(`            fn = getattr(ctl, ${JSON.stringify(a.methodName)}, None)`);
        lines.push(`            if obj is not None and fn is not None:`);
        lines.push(`                obj.add_flag(lv.obj.FLAG.CLICKABLE)`);
        if (a.args === 'event') {
          lines.push(`                obj.add_event_cb(lambda e, _f=fn, _o=obj: _safe_call(_f, ib.WidgetProxy(_o), e), _EV.get(${JSON.stringify(ev)}, lv.EVENT.CLICKED), None)`);
        } else {
          lines.push(`                obj.add_event_cb(lambda e, _f=fn, _o=obj: _safe_call(_f, ib.WidgetProxy(_o)), _EV.get(${JSON.stringify(ev)}, lv.EVENT.CLICKED), None)`);
        }
        lines.push(`            else:`);
        lines.push(`                print("[IB] Broken action", ${JSON.stringify(a.methodName)}, "for", ${JSON.stringify(elemName)}, "on", ${JSON.stringify(sKey)})`);
      });

      // Bind transitions
      c.transitions.filter((t) => pid(t.fromScreen) === sKey).forEach((t) => {
        const node = t.elementId ? findNodeOnScreen(sKey, t.elementId) : null;
        if (!node) return;
        const elemName = pid(node.name);
        const ev = t.event || 'tap';
        lines.push(`        obj = ids.get(${JSON.stringify(elemName)})`);
        lines.push(`        if obj is not None:`);
        lines.push(`            obj.add_flag(lv.obj.FLAG.CLICKABLE)`);
        lines.push(`            def _tr_${pid(t.id)}(e, _c=ctl):`);
        lines.push(`                if _c is not None and hasattr(_c, "will_transition"):`);
        lines.push(`                    if _c.will_transition(${JSON.stringify(t.toScreen)}) is False:`);
        lines.push(`                        return`);
        lines.push(`                ui.goto(${JSON.stringify(t.toScreen)}, transition=${JSON.stringify(t.style || 'slide_left')}, ms=${Number(t.duration || 300)})`);
        lines.push(`            obj.add_event_cb(_tr_${pid(t.id)}, _EV.get(${JSON.stringify(ev)}, lv.EVENT.CLICKED), None)`);
      });

      lines.push(`        return ctl`);
    });

    lines.push('    return None');
    return lines.join('\n') + '\n';
  };

  return {
    pid, ensureStore, controllerMeta, controllerFile, defaultClassName,
    ensureController, ensureAllControllers, parseController, insertMember,
    addOutlet, addAction, addTransition, removeConnection,
    eventsForWidget, defaultEventForWidget, findNodeOnScreen,
    validate, generateWire
  };
})();
