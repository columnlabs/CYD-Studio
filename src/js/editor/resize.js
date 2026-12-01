/** Draggable splitters for sidebar, inspector, and code drawer. */
const Resize = (() => {
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

  const bind = (handle, opts) => {
    if (!handle) return;
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const editor = Utils.$('#editor');
      const startX = e.clientX;
      const startY = e.clientY;
      const startSidebar = parseInt(getComputedStyle(editor).getPropertyValue('--sidebar-w')) || 260;
      const startInspector = parseInt(getComputedStyle(editor).getPropertyValue('--inspector-w')) || 280;
      const dock = Utils.$('#output');
      const startDock = dock ? dock.getBoundingClientRect().height : 200;
      handle.classList.add('dragging');
      handle.setPointerCapture(e.pointerId);

      const onMove = (ev) => {
        if (opts.type === 'left') {
          const w = clamp(startSidebar + (ev.clientX - startX), 180, 420);
          editor.style.setProperty('--sidebar-w', w + 'px');
        } else if (opts.type === 'right') {
          const w = clamp(startInspector - (ev.clientX - startX), 220, 480);
          editor.style.setProperty('--inspector-w', w + 'px');
        } else if (opts.type === 'bottom') {
          if (dock && dock.classList.contains('collapsed')) dock.classList.remove('collapsed');
          const h = clamp(startDock - (ev.clientY - startY), 120, Math.floor(window.innerHeight * 0.6));
          editor.style.setProperty('--dock-h', h + 'px');
          if (typeof Serial !== 'undefined' && Serial.fit) Serial.fit();
        }
      };
      const onUp = () => {
        handle.classList.remove('dragging');
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('pointerup', onUp);
        handle.removeEventListener('pointercancel', onUp);
      };
      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('pointerup', onUp);
      handle.addEventListener('pointercancel', onUp);
    });
  };

  const init = () => {
    bind(Utils.$('#split-left'), { type: 'left' });
    bind(Utils.$('#split-right'), { type: 'right' });
    bind(Utils.$('#split-bottom'), { type: 'bottom' });
  };

  return { init };
})();
