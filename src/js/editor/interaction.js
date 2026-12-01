/** Pointer-based move/resize on the design canvas (and play-mode delegation). */
const Interaction = (() => {
  const snap = (value) => State.data.grid > 1
    ? Math.round(value / State.data.grid) * State.data.grid
    : Math.round(value);

  const updateCoords = (point) => {
    const text = point ? `(${Math.max(0, Math.round(point.x))}, ${Math.max(0, Math.round(point.y))})` : '(X, Y)';
    const c = Utils.$('#cursor-coords');
    const s = Utils.$('#status-coords');
    if (c) c.textContent = text;
    if (s) s.textContent = text;
  };

  const init = () => {
    const holder = Utils.$('#holder');

    holder.onpointerdown = (event) => {
      if (State.data.play) return Playback.pointerDown(event);

      const handle = event.target.dataset.h;
      const element = event.target.closest('.n');
      if (!element && !handle) {
        State.select('scr');
        return;
      }

      const node = State.get(handle ? State.data.sel : element.dataset.id);
      if (State.data.sel !== node.id) State.select(node.id);
      if (node.lock) return;

      State.data.drag = {
        mode: handle || 'move',
        point: Playback.pointToScreen(event),
        original: { x: node.x, y: node.y, w: node.w, h: node.h },
        node
      };
      holder.setPointerCapture(event.pointerId);
    };

    holder.onpointermove = (event) => {
      if (State.data.play) { updateCoords(Playback.pointToScreen(event)); return Playback.pointerMove(event); }
      const point = Playback.pointToScreen(event);
      updateCoords(point);
      const drag = State.data.drag;
      if (!drag) return;

      const dx = point.x - drag.point.x;
      const dy = point.y - drag.point.y;
      const { mode, original, node } = drag;

      if (mode === 'move') {
        node.x = snap(original.x + dx);
        node.y = snap(original.y + dy);
      } else {
        let { x, y, w, h } = original;
        if (mode.includes('e')) w = snap(original.w + dx);
        if (mode.includes('s')) h = snap(original.h + dy);
        if (mode.includes('w')) {
          x = snap(original.x + dx);
          w = original.x + original.w - x;
        }
        if (mode.includes('n')) {
          y = snap(original.y + dy);
          h = original.y + original.h - y;
        }
        if (w >= 4) { node.x = x; node.w = w; }
        if (h >= 4) { node.y = y; node.h = h; }
      }

      Canvas.render();
      Inspector.render();
    };

    holder.onpointerleave = () => updateCoords(null);

    const end = (event) => {
      if (State.data.play) return Playback.pointerUp(event);
      if (State.data.drag) {
        State.data.drag = null;
        State.commit();
      }
    };
    holder.onpointerup = end;
    holder.onpointercancel = end;
  };

  return { init };
})();
