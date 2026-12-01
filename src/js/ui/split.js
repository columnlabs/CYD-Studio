/**
 * Reusable split-pane manager.
 *
 * Every divider is described declaratively, supports pointer capture, rAF
 * batching, keyboard resizing (arrows / Home / End), double-click collapse and
 * persisted sizes. ResizeObserver notifications are broadcast as `cyd:resize`
 * so views can reflow instead of holding stale measurements.
 */
const Split = (() => {
  const KEY = 'cyd-layout-v2';
  const MIN = {
    sidebar: 190, inspector: 230, dock: 120, tree: 160, outline: 170, logic: 220
  };
  const MAX = {
    sidebar: 460, inspector: 520, dock: () => Math.floor(window.innerHeight * 0.7),
    tree: 420, outline: 420, logic: 520
  };

  const sizes = {
    sidebar: 260, inspector: 300, dock: 220, tree: 250, outline: 260, logic: 260
  };
  const collapsed = { sidebar: false, inspector: false, dock: false, tree: false, outline: false, logic: false };
  const memory = {};
  const handles = [];
  let frame = 0;
  let dirty = false;

  const clamp = (value, min, max) =>
    Math.max(min, Math.min(typeof max === 'function' ? max() : max, value));

  const load = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
      Object.keys(sizes).forEach((key) => {
        if (Number.isFinite(saved.sizes?.[key])) sizes[key] = saved.sizes[key];
        if (saved.collapsed && key in saved.collapsed) collapsed[key] = !!saved.collapsed[key];
      });
    } catch { /* storage disabled */ }
  };

  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify({ sizes, collapsed })); } catch { /* quota */ }
  };

  const apply = () => {
    dirty = false;
    const root = document.documentElement;
    root.style.setProperty('--sidebar-w', (collapsed.sidebar ? 0 : sizes.sidebar) + 'px');
    root.style.setProperty('--inspector-w', (collapsed.inspector ? 0 : sizes.inspector) + 'px');
    root.style.setProperty('--dock-h', (collapsed.dock ? 0 : sizes.dock) + 'px');
    root.style.setProperty('--tree-w', (collapsed.tree ? 0 : sizes.tree) + 'px');
    root.style.setProperty('--outline-w', (collapsed.outline ? 0 : sizes.outline) + 'px');
    root.style.setProperty('--logic-w', (collapsed.logic ? 0 : sizes.logic) + 'px');
    const editor = document.getElementById('editor');
    if (editor) {
      for (const key of Object.keys(collapsed)) {
        editor.classList.toggle('collapsed-' + key, !!collapsed[key]);
      }
    }
    window.dispatchEvent(new CustomEvent('cyd:resize', { detail: { sizes, collapsed } }));
  };

  const schedule = () => {
    if (dirty) return;
    dirty = true;
    frame = requestAnimationFrame(apply);
  };

  const set = (key, value, persist = true) => {
    sizes[key] = clamp(value, MIN[key], MAX[key]);
    if (value > MIN[key]) collapsed[key] = false;
    if (persist) save();
    schedule();
  };

  /** Toggle a pane between collapsed and its remembered size. */
  const toggleCollapse = (key) => {
    if (!collapsed[key]) {
      memory[key] = sizes[key];
      collapsed[key] = true;
    } else {
      collapsed[key] = false;
      sizes[key] = memory[key] || sizes[key];
    }
    save();
    schedule();
  };

  const bind = (handle, options) => {
    if (!handle || handle.dataset.splitBound) return;
    handle.dataset.splitBound = '1';
    handles.push({ handle, options });
    handle.tabIndex = 0;
    handle.setAttribute('aria-valuemin', String(MIN[options.key] || 0));
    handle.setAttribute('aria-valuemax', String(typeof MAX[options.key] === 'function'
      ? MAX[options.key]() : MAX[options.key]));

    let drag = null;

    const onMove = (event) => {
      if (!drag) return;
      const delta = options.axis === 'x'
        ? event.clientX - drag.start
        : event.clientY - drag.start;
      const next = drag.value + delta * (options.invert ? -1 : 1);
      set(options.key, next, false);
      drag.moved = true;
    };

    const onUp = (event) => {
      if (!drag) return;
      try { handle.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
      handle.classList.remove('dragging');
      document.body.classList.remove('resizing-x', 'resizing-y');
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      if (drag.moved) save();
      if (drag.collapsedSibling) drag.collapsedSibling(false);
      drag = null;
    };

    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      drag = {
        start: options.axis === 'x' ? event.clientX : event.clientY,
        value: collapsed[options.key] ? MIN[options.key] : sizes[options.key],
        moved: false
      };
      // Dragging a collapsed pane should open it again.
      if (collapsed[options.key]) {
        collapsed[options.key] = false;
        drag.collapsedSibling = () => {};
      }
      handle.classList.add('dragging');
      document.body.classList.add(options.axis === 'x' ? 'resizing-x' : 'resizing-y');
      handle.setPointerCapture(event.pointerId);
      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('pointerup', onUp);
      handle.addEventListener('pointercancel', onUp);
    });

    handle.addEventListener('dblclick', () => {
      if (options.collapsible === false) return;
      toggleCollapse(options.key);
    });

    handle.addEventListener('keydown', (event) => {
      const step = event.shiftKey ? 48 : 12;
      const open = collapsed[options.key] ? 0 : sizes[options.key];
      let next = null;
      if (options.axis === 'x' && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        next = open + (event.key === 'ArrowRight' ? step : -step) * (options.invert ? -1 : 1);
      } else if (options.axis === 'y' && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        next = open + (event.key === 'ArrowDown' ? step : -step) * (options.invert ? -1 : 1);
      } else if (event.key === 'Home') {
        next = MIN[options.key];
      } else if (event.key === 'End') {
        next = typeof MAX[options.key] === 'function' ? MAX[options.key]() : MAX[options.key];
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        toggleCollapse(options.key);
        return;
      }
      if (next == null) return;
      event.preventDefault();
      set(options.key, next);
    });

    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', options.axis === 'x' ? 'vertical' : 'horizontal');
    handle.setAttribute('aria-label', options.label || 'Resize pane');
    handle.title = 'Drag to resize · double-click to collapse · arrow keys to adjust';
  };

  /** Mark an element for ResizeObserver-driven re-layout. */
  const observe = (element, name) => {
    if (!element || !window.ResizeObserver) return;
    const observer = new ResizeObserver(() => {
      window.dispatchEvent(new CustomEvent('cyd:resize', {
        detail: { source: name, width: element.clientWidth, height: element.clientHeight }
      }));
    });
    observer.observe(element);
  };

  const reset = () => {
    Object.assign(sizes, { sidebar: 260, inspector: 300, dock: 220, tree: 250, outline: 260, logic: 260 });
    Object.keys(collapsed).forEach((key) => { collapsed[key] = false; });
    save();
    schedule();
    Utils.st('Layout reset');
  };

  const init = () => {
    load();
    bind(Utils.$('#split-left'), { key: 'sidebar', axis: 'x', label: 'Resize sidebar' });
    bind(Utils.$('#split-right'), { key: 'inspector', axis: 'x', invert: true, label: 'Resize inspector' });
    bind(Utils.$('#split-bottom'), { key: 'dock', axis: 'y', invert: true, label: 'Resize output dock' });
    bind(Utils.$('#code-split-tree'), { key: 'tree', axis: 'x', label: 'Resize file tree' });
    bind(Utils.$('#code-split-outline'), { key: 'outline', axis: 'x', invert: true, label: 'Resize outline' });
    bind(Utils.$('#logic-split-inspector'), { key: 'logic', axis: 'x', invert: true, label: 'Resize logic inspector' });

    observe(Utils.$('#wrap'), 'canvas');
    observe(Utils.$('.sidebar'), 'sidebar');
    observe(Utils.$('.inspector'), 'inspector');
    observe(Utils.$('#output'), 'dock');
    observe(Utils.$('#code-editor-host'), 'code-editor');

    window.addEventListener('resize', () => schedule());
    apply();
  };

  return {
    init, set, toggleCollapse, reset, observe, apply,
    get sizes() { return { ...sizes }; },
    get collapsed() { return { ...collapsed }; }
  };
})();
