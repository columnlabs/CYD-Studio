/**
 * Storyboard: every screen as a thumbnail on a pannable/zoomable canvas.
 * Screen-to-screen transitions are control-drag segues stored in the same
 * `S.connections.transitions` model the Interface Builder uses, so they are
 * compiled into `ib_wire.py` alongside element-level connections.
 */
const IBStoryboard = (() => {
  const LAYOUT_KEY = 'cyd-storyboard-layout';
  const CARD = 0.5;          // thumbnail scale (240x320 -> 120x160)
  const GAP_X = 60;
  const GAP_Y = 40;

  let zoom = 1;
  let pan = { x: 40, y: 40 };
  let layout = {};           // screen key -> { x, y }
  let selected = null;       // { kind: 'screen' | 'transition', id }
  let segue = null;          // { from, x, y } while control-dragging
  let panning = null;
  let bound = false;

  const pages = () => (State.data.S?.pages || []);
  const screenW = () => (State.data.S?.orient === 'portrait' ? 240 : 320);
  const screenH = () => (State.data.S?.orient === 'portrait' ? 320 : 240);
  const cardW = () => Math.round(screenW() * CARD);
  const cardH = () => Math.round(screenH() * CARD);
  const key = (page) => (typeof IBModel !== 'undefined' ? IBModel.pid(page.name || 'main') : String(page.name || 'main'));

  const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const loadLayout = () => {
    try { layout = JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}') || {}; } catch { layout = {}; }
  };
  const saveLayout = () => {
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)); } catch { /* storage disabled */ }
  };

  /** Grid positions for screens that have never been dragged. */
  const ensurePositions = () => {
    const cols = Math.max(1, Math.floor((canvasWidth() - GAP_X) / (cardW() + GAP_X)));
    pages().forEach((page, idx) => {
      const k = key(page);
      if (!layout[k]) {
        layout[k] = {
          x: GAP_X + (idx % cols) * (cardW() + GAP_X),
          y: GAP_Y + Math.floor(idx / cols) * (cardH() + GAP_Y + 56)
        };
      }
    });
  };

  const canvasWidth = () => Utils.$('#sb-canvas-wrap')?.clientWidth || 900;

  // ---------------------------------------------------------------- thumbnails

  const miniNode = (node) => {
    const el = document.createElement('div');
    el.className = 'sb-mini';
    Object.assign(el.style, {
      left: (node.x || 0) + 'px', top: (node.y || 0) + 'px',
      width: (node.w || 0) + 'px', height: (node.h || 0) + 'px',
      borderRadius: (node.r || 0) + 'px', opacity: String((node.op ?? 100) / 100)
    });

    if (node.t === 'label') {
      el.style.color = node.tc;
      el.style.fontSize = Utils.fnt(node.fs) + 'px';
      el.style.textAlign = node.ta || 'left';
      el.style.lineHeight = '1.2';
      el.textContent = node.text;
      el.classList.add('sb-mini-text');
    } else if (node.t === 'box' || node.t === 'button') {
      el.style.background = State.background(node);
      el.style.border = (node.bw || 0) + 'px solid ' + (node.bc || '#000');
      if (node.t === 'button') {
        el.style.color = node.tc;
        el.style.display = 'flex';
        el.style.alignItems = 'center';
        el.style.justifyContent = 'center';
        el.style.fontSize = Utils.fnt(node.fs) + 'px';
        el.textContent = node.text;
      }
    } else if (node.t === 'slider' || node.t === 'bar') {
      el.style.background = node.bg;
      el.style.borderRadius = (node.r ?? 8) + 'px';
      const pct = Math.max(0, Math.min(1, ((node.val ?? 0) - (node.min ?? 0)) / (((node.max ?? 100) - (node.min ?? 0)) || 1))) * 100;
      const fill = document.createElement('div');
      fill.style.cssText = `position:absolute;inset:0 auto 0 0;width:${pct}%;background:${node.ic};border-radius:inherit`;
      el.appendChild(fill);
    } else if (node.t === 'switch') {
      el.style.background = node.chk ? node.ic : node.bg;
      el.style.borderRadius = (node.h / 2) + 'px';
      const k = Math.max(6, node.h - 6);
      el.innerHTML = `<span style="position:absolute;top:3px;${node.chk ? 'right' : 'left'}:3px;width:${k}px;height:${k}px;border-radius:50%;background:${node.kc || '#fff'}"></span>`;
    } else if (node.t === 'checkbox') {
      el.style.color = node.tc;
      el.style.fontSize = Utils.fnt(node.fs) + 'px';
      el.innerHTML = `<span style="display:inline-block;width:10px;height:10px;margin-right:4px;vertical-align:-1px;border-radius:2px;border:1px solid ${node.ic};background:${node.chk ? node.ic : 'transparent'}"></span>${esc(node.text)}`;
    } else if (node.t === 'image' || node.t === 'chart' || node.t === 'textarea' || node.t === 'dropdown' || node.t === 'roller') {
      el.style.background = node.bg || '#1e293b';
      el.style.border = '1px solid ' + (node.bc || '#334155');
    } else if (node.t === 'arc' || node.t === 'spinner') {
      el.style.borderRadius = '50%';
      el.style.border = '6px solid ' + (node.ic || '#2563eb');
      el.style.borderTopColor = node.bg || '#d7dde6';
    }
    return el;
  };

  const thumbnail = (page) => {
    const el = document.createElement('div');
    el.className = 'sb-thumb';
    el.style.width = screenW() + 'px';
    el.style.height = screenH() + 'px';
    el.style.background = State.background(page.scr || State.data.S.scr || {});
    el.style.transform = `scale(${CARD})`;
    el.style.transformOrigin = 'top left';
    (page.nodes || []).forEach((node) => el.appendChild(miniNode(node)));
    return el;
  };

  // ---------------------------------------------------------------------- edges

  const transitionTargets = (page) => {
    const c = typeof IBModel !== 'undefined' ? IBModel.ensureStore() : { transitions: [] };
    const k = key(page);
    return c.transitions.filter((t) => IBModel.pid(t.fromScreen) === k);
  };

  const edgePath = (a, b) => {
    const x1 = a.x + cardW(), y1 = a.y + cardH() / 2;
    const x2 = b.x, y2 = b.y + cardH() / 2;
    const dx = Math.max(30, Math.abs(x2 - x1) / 2);
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  };

  const renderEdges = (svg, positions) => {
    svg.replaceChildren();
    const c = typeof IBModel !== 'undefined' ? IBModel.ensureStore() : { transitions: [] };
    const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    arrow.innerHTML = '<marker id="sb-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker>';
    svg.appendChild(arrow);

    c.transitions.forEach((t) => {
      const from = positions[IBModel.pid(t.fromScreen)];
      const to = positions[IBModel.pid(t.toScreen)];
      if (!from || !to) return;
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', edgePath(from, to));
      path.setAttribute('class', 'sb-edge' + (selected?.kind === 'transition' && selected.id === t.id ? ' on' : '') + (t.elementId ? ' linked' : ''));
      path.style.stroke = t.elementId ? '#2563eb' : '#f59e0b';
      path.setAttribute('marker-end', 'url(#sb-arrow)');
      path.dataset.id = t.id;
      path.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        select({ kind: 'transition', id: t.id });
      });
      svg.appendChild(path);
    });

    if (segue) {
      const from = positions[segue.from];
      if (from) {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', edgePath(from, { x: segue.x, y: segue.y }));
        path.setAttribute('class', 'sb-edge sb-edge-live');
        path.setAttribute('marker-end', 'url(#sb-arrow)');
        svg.appendChild(path);
      }
    }
  };

  // ------------------------------------------------------------------ inspector

  const renderInspector = () => {
    const host = Utils.$('#sb-inspector');
    if (!host) return;
    host.replaceChildren();
    const S = State.data.S;
    const c = typeof IBModel !== 'undefined' ? IBModel.ensureStore() : null;
    if (!S || !c) return;

    if (selected?.kind === 'transition') {
      const t = c.transitions.find((x) => x.id === selected.id);
      if (!t) { selected = null; return renderInspector(); }
      const wrap = document.createElement('div');
      wrap.className = 'sb-insp';
      wrap.innerHTML = `<div class="sb-insp-title">Transition</div>
        <div class="sb-insp-row"><span>From</span><b>${esc(t.fromScreen)}</b></div>
        <div class="sb-insp-row"><span>Trigger</span><b>${esc(t.elementId || 'screen (called from code)')}</b></div>`;

      const toRow = document.createElement('label');
      toRow.className = 'sb-insp-field';
      toRow.innerHTML = '<span>To</span>';
      const toSel = document.createElement('select');
      pages().forEach((p) => {
        const opt = document.createElement('option');
        opt.value = IBModel.pid(p.name);
        opt.textContent = p.name;
        opt.selected = opt.value === IBModel.pid(t.toScreen);
        toSel.appendChild(opt);
      });
      toSel.onchange = () => { t.toScreen = toSel.value; State.commit(); render(); };
      toRow.appendChild(toSel);

      const styleRow = document.createElement('label');
      styleRow.className = 'sb-insp-field';
      styleRow.innerHTML = '<span>Style</span>';
      const styleSel = document.createElement('select');
      ['slide_left', 'slide_right', 'slide_up', 'slide_down', 'fade', 'cover', 'none'].forEach((v) => {
        const opt = document.createElement('option');
        opt.value = v; opt.textContent = v; opt.selected = v === (t.style || 'slide_left');
        styleSel.appendChild(opt);
      });
      styleSel.onchange = () => { t.style = styleSel.value; State.commit(); };
      styleRow.appendChild(styleSel);

      const durRow = document.createElement('label');
      durRow.className = 'sb-insp-field';
      durRow.innerHTML = '<span>Duration</span>';
      const dur = document.createElement('input');
      dur.type = 'number'; dur.min = '0'; dur.step = '50'; dur.value = String(t.duration || 300);
      dur.onchange = () => { t.duration = Math.max(0, Number(dur.value) || 300); State.commit(); };
      durRow.appendChild(dur);

      const snippet = document.createElement('pre');
      snippet.className = 'sb-snippet';
      snippet.textContent = `ui.goto("${t.toScreen}", transition="${t.style || 'slide_left'}", ms=${Number(t.duration || 300)})`;

      const del = document.createElement('button');
      del.className = 'sb-insp-danger';
      del.textContent = 'Delete transition';
      del.onclick = () => {
        IBModel.removeConnection(t.id);
        selected = null;
        render();
      };

      wrap.append(toRow, styleRow, durRow, snippet, del);
      host.appendChild(wrap);
      return;
    }

    const page = pages().find((p) => key(p) === selected?.id) || pages()[selected?.index ?? 0];
    if (!page) {
      host.innerHTML = '<div class="hint" style="padding:10px">Add a screen to start a flow.</div>';
      return;
    }

    const k = key(page);
    const meta = IBModel.controllerMeta(k);
    const outlets = c.outlets.filter((o) => IBModel.pid(o.screen) === k).length;
    const actions = c.actions.filter((a) => IBModel.pid(a.screen) === k).length;
    const links = transitionTargets(page).length;

    const wrap = document.createElement('div');
    wrap.className = 'sb-insp';
    wrap.innerHTML = `<div class="sb-insp-title">${esc(page.name)}</div>
      <div class="sb-insp-row"><span>Controller</span><b>${esc(meta.className)}</b></div>
      <div class="sb-insp-row"><span>File</span><b>${esc(meta.file)}</b></div>
      <div class="sb-insp-row"><span>Outlets</span><b>${outlets}</b></div>
      <div class="sb-insp-row"><span>Actions</span><b>${actions}</b></div>
      <div class="sb-insp-row"><span>Segues</span><b>${links}</b></div>`;

    const openBtn = document.createElement('button');
    openBtn.className = 'sb-insp-primary';
    openBtn.textContent = 'Open in Design';
    openBtn.onclick = () => openInDesign(k);

    const ctlBtn = document.createElement('button');
    ctlBtn.className = 'sb-insp-ghost';
    ctlBtn.textContent = 'Edit controller';
    ctlBtn.onclick = () => {
      IBModel.ensureController(k);
      if (typeof Workspaces !== 'undefined') Workspaces.activate('code');
      if (typeof CodeWorkspace !== 'undefined') CodeWorkspace.openFile(meta.file);
    };

    wrap.append(openBtn, ctlBtn);
    if (page === pages()[0]) {
      const badge = document.createElement('div');
      badge.className = 'sb-insp-note';
      badge.textContent = 'Initial screen — this is what the device boots into.';
      wrap.appendChild(badge);
    }
    const hint = document.createElement('div');
    hint.className = 'sb-insp-note';
    hint.textContent = 'Control-drag from this screen to another to add a segue.';
    wrap.appendChild(hint);
    host.appendChild(wrap);
  };

  // ------------------------------------------------------------------ rendering

  const cardsHost = () => Utils.$('#sb-nodes');
  const edgeSvg = () => Utils.$('#sb-edges');

  const render = () => {
    const host = cardsHost();
    if (!host || !State.data.S) return;
    ensurePositions();
    const positions = {};
    host.replaceChildren();
    const c = typeof IBModel !== 'undefined' ? IBModel.ensureStore() : null;

    pages().forEach((page, idx) => {
      const k = key(page);
      const pos = layout[k];
      // Edge anchors point at the middle of the thumbnail, just below the header.
      positions[k] = { x: pos.x, y: pos.y + 14 };

      const card = document.createElement('article');
      card.className = 'sb-card' + (selected?.kind === 'screen' && selected.id === k ? ' on' : '');
      card.dataset.screen = k;
      card.style.left = pos.x + 'px';
      card.style.top = pos.y + 'px';

      const head = document.createElement('header');
      head.innerHTML = `<span>${esc(page.name)}</span>` + (idx === 0 ? '<em class="sb-initial">entry</em>' : '');

      const frame = document.createElement('div');
      frame.className = 'sb-frame';
      frame.style.width = cardW() + 'px';
      frame.style.height = cardH() + 'px';
      frame.appendChild(thumbnail(page));

      const foot = document.createElement('footer');
      const links = c ? c.transitions.filter((t) => IBModel.pid(t.fromScreen) === k).length : 0;
      foot.textContent = `${(page.nodes || []).length} widgets · ${links} segue${links === 1 ? '' : 's'}`;

      card.append(head, frame, foot);

      card.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        const viaControl = e.ctrlKey || e.metaKey;
        select({ kind: 'screen', id: k, index: idx });
        const startX = pos.x, startY = pos.y;
        let moved = false;

        if (viaControl) {
          segue = { from: k, x: (e.clientX - pan.x) / zoom, y: (e.clientY - pan.y) / zoom };
          card.classList.add('segue');
          const move = (ev) => {
            if (!segue) return;
            segue.x = (ev.clientX - pan.x) / zoom;
            segue.y = (ev.clientY - pan.y) / zoom;
            renderEdges(edgeSvg(), positions);
          };
          const up = (ev) => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            card.classList.remove('segue');
            const target = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.sb-card');
            const to = target?.dataset.screen;
            if (to && to !== k && typeof IBModel !== 'undefined') {
              IBModel.addTransition({ fromScreen: k, elementId: null, event: 'tap', toScreen: to, style: 'slide_left', duration: 300 });
              Utils.st('Segue added ' + k + ' → ' + to);
            }
            segue = null;
            render();
          };
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', up);
          return;
        }

        const move = (ev) => {
          const dx = (ev.clientX - e.clientX) / zoom;
          const dy = (ev.clientY - e.clientY) / zoom;
          if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
          layout[k] = { x: Math.max(0, startX + dx), y: Math.max(0, startY + dy) };
          card.style.left = layout[k].x + 'px';
          card.style.top = layout[k].y + 'px';
          positions[k] = { x: layout[k].x, y: layout[k].y + 14 };
          renderEdges(edgeSvg(), positions);
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          if (moved) saveLayout();
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      });

      card.addEventListener('dblclick', () => openInDesign(k));
      host.appendChild(card);
    });

    renderEdges(edgeSvg(), positions);
    renderInspector();
    Utils.$('#sb-empty').hidden = pages().length > 0;
  };

  const select = (value) => {
    selected = value;
    render();
  };

  const openInDesign = (screenKey) => {
    State.flush();
    const idx = pages().findIndex((p) => key(p) === screenKey);
    if (idx < 0) return;
    State.data.S.cur = idx;
    const page = State.data.S.pages[idx];
    State.data.S.scr = page.scr;
    State.data.S.nodes = page.nodes;
    State.data.sel = 'scr';
    if (typeof Screens !== 'undefined') Screens.goTo(idx, true);
    if (typeof Workspaces !== 'undefined') Workspaces.activate('design');
    if (typeof Canvas !== 'undefined') { Canvas.render(); Canvas.scheduleFit(); }
    if (typeof Inspector !== 'undefined') Inspector.render();
  };

  // ---------------------------------------------------------------------- shell

  const applyTransform = () => {
    const canvas = Utils.$('#sb-canvas');
    if (canvas) canvas.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;
  };

  const setZoom = (value) => {
    zoom = Math.max(0.3, Math.min(2, value));
    applyTransform();
    Utils.$('#sb-zoom-label') && (Utils.$('#sb-zoom-label').textContent = Math.round(zoom * 100) + '%');
  };

  const fit = () => {
    const wrap = Utils.$('#sb-canvas-wrap');
    if (!wrap) return;
    ensurePositions();
    const keys = pages().map(key);
    if (!keys.length) return;
    let maxX = 0, maxY = 0;
    keys.forEach((k) => {
      const p = layout[k];
      if (!p) return;
      maxX = Math.max(maxX, p.x + cardW());
      maxY = Math.max(maxY, p.y + cardH() + 56);
    });
    const sx = (wrap.clientWidth - 40) / Math.max(1, maxX);
    const sy = (wrap.clientHeight - 40) / Math.max(1, maxY);
    setZoom(Math.min(1, Math.max(0.3, Math.min(sx, sy))));
    pan = { x: 20, y: 20 };
    applyTransform();
  };

  const addScreen = () => {
    State.flush();
    const S = State.data.S;
    const name = 'screen' + (S.pages.length + 1);
    S.pages.push({ name, scr: JSON.parse(JSON.stringify(S.scr || {})), nodes: [] });
    if (typeof IBModel !== 'undefined') IBModel.ensureController(name);
    State.commit();
    Utils.st('Added screen ' + name);
    render();
  };

  const bindCanvas = () => {
    const wrap = Utils.$('#sb-canvas-wrap');
    if (!wrap) return;
    wrap.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.sb-card')) return;
      if (e.target.closest('.sb-edge')) return;
      panning = { x: e.clientX - pan.x, y: e.clientY - pan.y };
      wrap.classList.add('panning');
      const move = (ev) => {
        if (!panning) return;
        pan = { x: ev.clientX - panning.x, y: ev.clientY - panning.y };
        applyTransform();
      };
      const up = () => {
        panning = null;
        wrap.classList.remove('panning');
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
    wrap.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom(zoom + (e.deltaY < 0 ? 0.1 : -0.1));
    }, { passive: false });
  };

  const init = () => {
    if (bound) return;
    bound = true;
    loadLayout();
    Utils.$('#sb-add-screen') && (Utils.$('#sb-add-screen').onclick = addScreen);
    Utils.$('#sb-zoom-in') && (Utils.$('#sb-zoom-in').onclick = () => setZoom(zoom + 0.1));
    Utils.$('#sb-zoom-out') && (Utils.$('#sb-zoom-out').onclick = () => setZoom(zoom - 0.1));
    Utils.$('#sb-fit') && (Utils.$('#sb-fit').onclick = fit);
    bindCanvas();
    window.addEventListener('cyd:resize', () => render());
    window.addEventListener('cyd:workspace', (e) => {
      if (e.detail?.name === 'storyboard') { render(); requestAnimationFrame(fit); }
    });
    const split = Utils.$('#sb-split-inspector');
    if (split) {
      split.addEventListener('pointerdown', (e) => {
        const shell = split.closest('.sb-shell');
        const aside = shell?.querySelector('.sb-inspector-pane');
        if (!shell || !aside) return;
        e.preventDefault();
        const startX = e.clientX, startW = aside.getBoundingClientRect().width;
        const move = (ev) => {
          const next = Math.max(180, Math.min(460, startW - (ev.clientX - startX)));
          shell.style.setProperty('--sb-w', next + 'px');
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          window.dispatchEvent(new CustomEvent('cyd:resize', { detail: { source: 'storyboard' } }));
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      });
    }
    render();
  };

  return { init, render, openInDesign, fit, setZoom, addScreen };
})();
