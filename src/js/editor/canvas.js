/** Live canvas rendering: node elements, selection handles, layers list. */
const Canvas = (() => {
  const LAYER_ICONS = {
    box: 'box', label: 'type', button: 'pointer', image: 'image',
    slider: 'sliders', switch: 'toggle', checkbox: 'check-square',
    bar: 'bar', arc: 'arc', spinner: 'spinner'
  };
  const ZOOMS = [0.5, 1, 1.5, 2, 3];

  const elementOf = (node) => node && Utils.$(`#cl [data-id="${node.id}"]`);

  const nodeElement = (node) => {
    const element = document.createElement('div');
    element.className = 'n' + (State.data.sel === node.id ? ' sel' : '');
    element.dataset.id = node.id;
    const style = element.style;
    if (node.ig) style.pointerEvents = 'none';

    style.left = node.x + 'px';
    style.top = node.y + 'px';
    style.width = node.w + 'px';
    style.height = node.h + 'px';

    const clamp01 = (v, min, max) => {
      const span = (max - min) || 1;
      return Math.max(0, Math.min(1, (v - min) / span));
    };

    if (node.t === 'image') {
      style.borderRadius = (node.r || 0) + 'px';
      if (node.sw) style.boxShadow =
        `${node.sx || 0}px ${node.sy}px ${node.sw}px ${node.ss || 0}px ${Utils.rgba(node.sc, node.so)}`;
      style.background = Images.loaded[node.im]
        ? `url(${Images.loaded[node.im].src}) ${node.fit === 'stretch' ? '0 0/100% 100%' : 'center/cover'} no-repeat`
        : 'repeating-linear-gradient(45deg,#8886,#8886 6px,#0000 6px,#0000 12px)';
    } else if (node.t === 'label') {
      style.color = node.tc;
      style.fontSize = Utils.fnt(node.fs) + 'px';
      if (node.tsx || node.tsy) style.textShadow =
        `${node.tsx}px ${node.tsy}px 0 ${Utils.rgba(node.tsc, node.tso)}`;
      style.textAlign = node.ta;
      element.textContent = node.text;
    } else if (node.t === 'slider' || node.t === 'bar') {
      style.borderRadius = (node.r ?? 8) + 'px';
      style.background = node.bg;
      style.border = (node.bw || 0) + 'px solid ' + (node.bc || '#000');
      style.opacity = node.hid && !State.data.play ? '0.45' : (node.op ?? 100) / 100;
      style.overflow = 'visible';
      const pct = clamp01(node.val ?? 0, node.min ?? 0, node.max ?? 100) * 100;
      const ind = document.createElement('div');
      ind.style.cssText = `position:absolute;left:0;top:0;bottom:0;width:${pct}%;background:${node.ic};border-radius:inherit;pointer-events:none`;
      element.appendChild(ind);
      if (node.t === 'slider') {
        const knobSize = Math.max(14, node.h + 6);
        const knob = document.createElement('div');
        knob.style.cssText = `position:absolute;top:50%;left:${pct}%;width:${knobSize}px;height:${knobSize}px;margin:-${knobSize / 2}px 0 0 -${knobSize / 2}px;border-radius:50%;background:${node.kc || '#fff'};border:1px solid rgba(0,0,0,.18);box-shadow:0 1px 3px rgba(0,0,0,.25);pointer-events:none`;
        element.appendChild(knob);
      }
    } else if (node.t === 'switch') {
      style.borderRadius = (node.h / 2) + 'px';
      style.background = node.chk ? node.ic : node.bg;
      style.border = (node.bw || 0) + 'px solid ' + (node.bc || '#000');
      style.opacity = node.hid && !State.data.play ? '0.45' : (node.op ?? 100) / 100;
      const pad = 3;
      const k = Math.max(10, node.h - pad * 2);
      const knob = document.createElement('div');
      const left = node.chk ? node.w - k - pad : pad;
      knob.style.cssText = `position:absolute;top:${pad}px;left:${left}px;width:${k}px;height:${k}px;border-radius:50%;background:${node.kc || '#fff'};box-shadow:0 1px 3px rgba(0,0,0,.25);pointer-events:none`;
      element.appendChild(knob);
    } else if (node.t === 'checkbox') {
      style.display = 'flex';
      style.alignItems = 'center';
      style.gap = '8px';
      style.opacity = node.hid && !State.data.play ? '0.45' : (node.op ?? 100) / 100;
      style.color = node.tc;
      style.fontSize = Utils.fnt(node.fs) + 'px';
      const box = document.createElement('span');
      box.style.cssText = `flex:0 0 18px;width:18px;height:18px;border-radius:4px;border:2px solid ${node.chk ? node.ic : '#8893a3'};background:${node.chk ? node.ic : 'transparent'};display:inline-flex;align-items:center;justify-content:center;color:#fff;font-size:12px;line-height:1`;
      box.textContent = node.chk ? '✓' : '';
      const text = document.createElement('span');
      text.textContent = node.text || '';
      text.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
      element.append(box, text);
    } else if (node.t === 'arc' || node.t === 'spinner') {
      style.opacity = node.hid && !State.data.play ? '0.45' : (node.op ?? 100) / 100;
      const size = Math.min(node.w, node.h);
      const cx = node.w / 2, cy = node.h / 2, r = Math.max(8, size / 2 - 8);
      const bgAng = node.t === 'arc' ? (node.aa ?? 270) : 360;
      const rot = node.t === 'arc' ? (node.rot ?? 135) : -90;
      const pct = node.t === 'arc' ? clamp01(node.val ?? 0, node.min ?? 0, node.max ?? 100) : ((node.aa ?? 90) / 360);
      const toXY = (deg) => {
        const a = (deg - 90) * Math.PI / 180;
        return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
      };
      const arcPath = (start, sweep) => {
        if (sweep <= 0) return '';
        const s = Math.min(sweep, 359.999);
        const [x1, y1] = toXY(start);
        const [x2, y2] = toXY(start + s);
        return `M ${x1} ${y1} A ${r} ${r} 0 ${s > 180 ? 1 : 0} 1 ${x2} ${y2}`;
      };
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('width', node.w);
      svg.setAttribute('height', node.h);
      svg.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:visible';
      const bg = document.createElementNS(ns, 'path');
      bg.setAttribute('d', arcPath(rot, bgAng));
      bg.setAttribute('fill', 'none');
      bg.setAttribute('stroke', node.bg || '#d7dde6');
      bg.setAttribute('stroke-width', '10');
      bg.setAttribute('stroke-linecap', 'round');
      svg.appendChild(bg);
      const indSweep = node.t === 'arc' ? bgAng * pct : 360 * pct;
      const ind = document.createElementNS(ns, 'path');
      ind.setAttribute('d', arcPath(rot, indSweep));
      ind.setAttribute('fill', 'none');
      ind.setAttribute('stroke', node.ic || '#2563eb');
      ind.setAttribute('stroke-width', '10');
      ind.setAttribute('stroke-linecap', 'round');
      svg.appendChild(ind);
      if (node.t === 'arc') {
        const [kx, ky] = toXY(rot + bgAng * pct);
        const knob = document.createElementNS(ns, 'circle');
        knob.setAttribute('cx', kx); knob.setAttribute('cy', ky); knob.setAttribute('r', '7');
        knob.setAttribute('fill', node.kc || '#fff');
        knob.setAttribute('stroke', 'rgba(0,0,0,.18)');
        svg.appendChild(knob);
      }
      element.appendChild(svg);
    } else if (node.t === 'dropdown') {
      style.background = node.bg || '#1e293b';
      style.borderRadius = (node.r ?? 6) + 'px';
      style.border = (node.bw ?? 1) + 'px solid ' + (node.bc || '#475569');
      style.color = node.tc || '#fff';
      style.fontSize = Utils.fnt(node.fs || 14) + 'px';
      style.display = 'flex';
      style.alignItems = 'center';
      style.justifyContent = 'space-between';
      style.padding = '0 8px';
      style.opacity = (node.op ?? 100) / 100;
      const first = String(node.opts || 'Option 1').split(/\\n|\n/)[0] || 'Option 1';
      element.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${Utils.esc(first)}</span><span style="opacity:.7">▾</span>`;
    } else if (node.t === 'roller') {
      style.background = node.bg || '#1e293b';
      style.borderRadius = (node.r ?? 6) + 'px';
      style.border = (node.bw ?? 1) + 'px solid ' + (node.bc || '#334155');
      style.color = node.tc || '#fff';
      style.fontSize = Utils.fnt(node.fs || 14) + 'px';
      style.display = 'flex';
      style.flexDirection = 'column';
      style.justifyContent = 'center';
      style.alignItems = 'center';
      style.opacity = (node.op ?? 100) / 100;
      const items = String(node.opts || 'Jan\nFeb\nMar').split(/\\n|\n/).slice(0, 3);
      element.innerHTML = items.map((it, idx) => `<div style="width:100%;text-align:center;padding:3px 0;${idx === 1 ? 'background:' + (node.ic || '#2563eb') + ';font-weight:600' : 'opacity:.5'}">${Utils.esc(it)}</div>`).join('');
    } else if (node.t === 'textarea') {
      style.background = node.bg || '#0f172a';
      style.borderRadius = (node.r ?? 6) + 'px';
      style.border = (node.bw ?? 1) + 'px solid ' + (node.bc || '#334155');
      style.color = node.tc || '#e2e8f0';
      style.fontSize = Utils.fnt(node.fs || 13) + 'px';
      style.padding = '6px 8px';
      style.opacity = (node.op ?? 100) / 100;
      element.textContent = node.text || '';
    } else if (node.t === 'chart') {
      style.background = node.bg || '#0f172a';
      style.borderRadius = (node.r ?? 6) + 'px';
      style.border = (node.bw ?? 1) + 'px solid ' + (node.bc || '#334155');
      style.opacity = (node.op ?? 100) / 100;
      const pts = [30, 55, 40, 75, 60, 88, 70].map((v, i) => `${Math.round((i / 6) * node.w)},${Math.round(node.h - (v / 100) * (node.h - 12) - 6)}`).join(' ');
      element.innerHTML = `<svg width="${node.w}" height="${node.h}" style="display:block;pointer-events:none"><polyline fill="none" stroke="${node.ic || '#38bdf8'}" stroke-width="2" points="${pts}"/></svg>`;
    } else if (node.t === 'line') {
      style.background = node.bg || '#38bdf8';
      style.borderRadius = '2px';
      style.opacity = (node.op ?? 100) / 100;
    } else {
      style.background = State.background(node);
      style.borderRadius = node.r + 'px';
      style.border = node.bw + 'px solid ' + node.bc;
      style.opacity = node.hid && !State.data.play ? '0.45' : node.op / 100;
      if (node.sw) style.boxShadow =
        `${node.sx || 0}px ${node.sy}px ${node.sw}px ${node.ss || 0}px ${Utils.rgba(node.sc, node.so)}`;
      if (node.t === 'button') {
        style.color = node.tc;
        style.fontSize = Utils.fnt(node.fs) + 'px';
        element.classList.add('btn');
        element.textContent = node.text;
      }
    }
    if (node.hid) {
      if (State.data.play) { style.visibility = 'hidden'; style.pointerEvents = 'none'; }
      else { style.opacity = '0.45'; style.outline = '1px dashed var(--mute)'; style.outlineOffset = '-1px'; }
    }
    return element;
  };

  /** Eight resize handles around the selected node. */
  const overlayElement = (node) => {
    const element = document.createElement('div');
    element.className = 'sb';
    element.style.left = node.x + 'px';
    element.style.top = node.y + 'px';
    element.style.width = node.w + 'px';
    element.style.height = node.h + 'px';

    const handles = {
      nw: [0, 0], n: [50, 0], ne: [100, 0], e: [100, 50],
      se: [100, 100], s: [50, 100], sw: [0, 100], w: [0, 50]
    };
    for (const [name, position] of Object.entries(handles)) {
      const handle = document.createElement('i');
      handle.dataset.h = name;
      handle.style.left = position[0] + '%';
      handle.style.top = position[1] + '%';
      handle.style.cursor = name + '-resize';
      element.appendChild(handle);
    }
    return element;
  };

  const setZoom = (value, keepFit = false) => {
    let zoom = +value;
    if (!Number.isFinite(zoom)) zoom = 1;
    zoom = Math.max(0.2, Math.min(3, zoom));
    State.data.zoom = zoom;
    State.data.fitMode = !!keepFit;

    const select = Utils.$('#zoom');
    if (select) {
      const option = [...select.options].find((entry) => Math.abs(+entry.value - zoom) < 0.01);
      if (option) select.value = option.value;
    }
    if (typeof Toolbar !== 'undefined' && Toolbar.syncZoomPresets) Toolbar.syncZoomPresets();
    render();
  };

  const fitZoom = () => {
    const wrap = Utils.$('#wrap');
    if (!wrap) return;
    const W = State.screenW(), H = State.screenH();
    const style = getComputedStyle(wrap);
    const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    const padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0) + 20;
    const availableW = Math.max(80, wrap.clientWidth - padX);
    const availableH = Math.max(80, wrap.clientHeight - padY);
    const target = Math.min(availableW / W, availableH / H, 3);
    // Continuous fit keeps the full artboard visible at any pane size.
    setZoom(Math.max(0.2, Math.floor(target * 100) / 100), true);
  };

  let fitFrame = 0;
  const scheduleFit = () => {
    if (!State.data.fitMode) return;
    cancelAnimationFrame(fitFrame);
    fitFrame = requestAnimationFrame(() => {
      if (State.data.fitMode) fitZoom();
    });
  };

  const init = () => {
    window.addEventListener('cyd:resize', (event) => {
      if (typeof Workspaces !== 'undefined' && Workspaces.current !== 'design') return;
      const source = event.detail && event.detail.source;
      if (!source || source === 'canvas' || source === 'sidebar' || source === 'inspector' ||
          source === 'dock' || source === 'workspace' || source === 'focus') {
        scheduleFit();
      }
    });
    // Ctrl/cmd + wheel zooms around the artboard instead of scrolling the page.
    Utils.$('#wrap')?.addEventListener('wheel', (event) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      const next = State.data.zoom * (event.deltaY < 0 ? 1.1 : 0.9);
      setZoom(Math.round(next * 100) / 100);
    }, { passive: false });
  };

  const render = () => {
    const S = State.data.S;
    const screen = Utils.$('#scr');
    const container = Utils.$('#cl');
    const W = State.screenW(), H = State.screenH();
    const bezel = 14;

    container.style.background = State.background(S.scr);
    if (S.scr.im && Images.loaded[S.scr.im]) {
      container.style.background =
        `url(${Images.loaded[S.scr.im].src}) ${S.scr.fit === 'stretch' ? '0 0/100% 100%' : 'center/cover'} no-repeat, ` +
        State.background(S.scr);
    }

    screen.style.width = W + 'px';
    screen.style.height = H + 'px';
    screen.style.transform = `scale(${State.data.zoom})`;
    screen.style.setProperty('--hz', 8 / State.data.zoom + 'px');
    screen.style.setProperty('--z', State.data.zoom);

    const zoomLabel = Utils.$('#zoom-label');
    if (zoomLabel) zoomLabel.textContent = Math.round(State.data.zoom * 100) + '%';

    const grid = Utils.$('#grid-overlay');
    if (grid) {
      grid.hidden = !State.data.showGrid;
      grid.style.backgroundSize = `${State.data.grid}px ${State.data.grid}px`;
    }
    Utils.$('#grid-toggle')?.classList.toggle('on', State.data.showGrid);

    const holder = Utils.$('#holder');
    holder.style.width = (W * State.data.zoom + bezel * 2) + 'px';
    holder.style.height = (H * State.data.zoom + bezel * 2) + 'px';

    const sizeText = W + ' × ' + H;
    const canvasSize = Utils.$('#canvas-size');
    if (canvasSize) canvasSize.textContent = sizeText;
    const statusSize = Utils.$('#status-size');
    if (statusSize) statusSize.textContent = sizeText;
    const targetLabel = Utils.$('#target-label');
    if (targetLabel) targetLabel.textContent = 'ESP32-2432S028R • ' + W + '×' + H + ' ILI9341';

    container.replaceChildren(...S.nodes.map(nodeElement));
    const selected = State.data.sel !== 'scr' && State.get(State.data.sel);
    Utils.$('#ov').replaceChildren(...(selected && !State.data.play ? [overlayElement(selected)] : []));

    const layers = Utils.$('#layers');
    const filter = (Utils.$('#layer-filter')?.value || '').trim().toLowerCase();
    const allEntries = [...S.nodes].reverse().concat('scr');
    const entries = allEntries.filter((entry) => {
      if (!filter) return true;
      const text = entry === 'scr' ? 'screen' : entry.name + ' ' + entry.t;
      return text.toLowerCase().includes(filter);
    });
    layers.replaceChildren();
    entries.forEach((entry) => {
      const id = entry === 'scr' ? 'scr' : entry.id;
      const button = document.createElement('button');
      button.className = 'ly' + (State.data.sel === id ? ' on' : '');
      button.dataset.id = id;
      const label = entry === 'scr' ? 'Screen' : entry.name + ' (' + entry.t + ')';
      button.append(
        Utils.icon(entry === 'scr' ? 'screen' : (LAYER_ICONS[entry.t] || 'box')),
        document.createTextNode(label)
      );
      button.title = label;
      button.onclick = () => State.select(id);
      layers.appendChild(button);
    });

    const count = Utils.$('#layer-count');
    if (count) count.textContent = filter ? `${entries.length}/${allEntries.length}` : String(allEntries.length);
    const empty = Utils.$('#layer-empty');
    if (empty) empty.hidden = entries.length > 0;

    PythonCodegen.showGenerated();
    Screens.render();
    Toolbar.syncSelection();

    if (typeof Projects !== 'undefined' && Projects.autosave) Projects.autosave();
    else { try { localStorage.setItem('cyd-studio', JSON.stringify(S)); } catch { /* quota */ } Utils.markSaved(); }
  };

  return { init, render, nodeElement, overlayElement, elementOf, setZoom, fitZoom, scheduleFit };
})();
