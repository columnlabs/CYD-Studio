/**
 * Run / debug workspace: behavioral CYD simulator, virtual hardware,
 * GPIO scope, logic debugger & watch, device file manager, and performance.
 */
const Simulator = (() => {
  let running = false;
  let bound = false;
  let curScreenIdx = 0;
  let simNodes = [];
  let simScr = {};
  let vars = {};
  const trace = [];
  const gpios = { 4: 0, 16: 0, 17: 0, 22: 0, 27: 0 };
  const rgb = { r: 0, g: 180, b: 120 };
  let backlight = 100;
  let ldr = 512;
  const scopeSamples = [];

  const esc = (v) => Utils.esc(String(v ?? ''));

  const pushTrace = (msg, node = null) => {
    const t = new Date().toLocaleTimeString(undefined, { hour12: false });
    trace.unshift({ t, msg, nodeId: node?.id || null });
    if (trace.length > 60) trace.pop();
    renderTrace();
    renderWatch();
    // Logic workspace is removed in Step 7; there is no graph trace to follow.
  };

  const pushScope = (label, val) => {
    scopeSamples.push({ t: Date.now(), label, val: Number(val) ? 1 : 0 });
    if (scopeSamples.length > 48) scopeSamples.shift();
    renderScope();
  };

  const loadScreen = (idx) => {
    const S = State.data.S;
    if (!S) return;
    const pages = S.pages?.length ? S.pages : [{ name: 'main', scr: S.scr, nodes: S.nodes }];
    curScreenIdx = Math.max(0, Math.min(pages.length - 1, idx));
    const page = pages[curScreenIdx];
    simScr = JSON.parse(JSON.stringify(page.scr || S.scr || {}));
    simNodes = JSON.parse(JSON.stringify(page.nodes || S.nodes || []));
    renderScreen();
    if (running) fireEvent('load', page.name || 'main');
  };

  const env = () => ({
    vars,
    onTrace: (node, msg) => pushTrace(msg, node),
    gotoScreen: (name) => {
      const pages = State.data.S?.pages || [];
      const idx = pages.findIndex((p) => p.name === name);
      if (idx >= 0) {
        pushTrace(`goto screen "${name}"`);
        loadScreen(idx);
      }
    },
    setText: (widget, text) => {
      const n = simNodes.find((x) => x.name === widget);
      if (n) { n.text = text; renderScreen(); }
    },
    setValue: (widget, val) => {
      const n = simNodes.find((x) => x.name === widget);
      if (n) { n.val = val; renderScreen(); }
    },
    animate: (widget, fxName) => {
      const el = Utils.$(`#sim-screen [data-sim-name="${CSS.escape(widget)}"]`);
      if (el) {
        el.animate([
          { transform: 'scale(1)' },
          { transform: fxName === 'shake' ? 'translateX(6px)' : 'scale(1.08)' },
          { transform: 'scale(1)' }
        ], { duration: 240 });
      }
      pushTrace(`fx.${fxName}(${widget})`);
    },
    toggleHidden: (widget) => {
      const n = simNodes.find((x) => x.name === widget);
      if (n) { n.hid = n.hid ? 0 : 1; renderScreen(); }
    },
    setGpio: (pin, level) => {
      gpios[pin] = level ? 1 : 0;
      pushScope('GPIO' + pin, gpios[pin]);
      renderHardware();
      pushTrace(`GPIO ${pin} = ${gpios[pin]}`);
    },
    callFn: (fn) => pushTrace(`app.${fn}(ids) [simulated]`)
  });
  const fireEvent = (evName, widgetName) => {
    if (!running) return;
    // Interface Builder connections are simulated through the project model;
    // the legacy node/graph compiler is gone (Step 7).
    const c = State.data.S?.connections;
    if (c) {
      (c.transitions || []).forEach((t) => {
        const node = simNodes.find((x) => x.id === t.elementId || Utils.pid(x.name) === Utils.pid(t.elementId));
        if (!node || Utils.pid(node.name) !== Utils.pid(widgetName)) return;
        env().gotoScreen(t.toScreen);
        pushTrace(`[IB] segue ${t.fromScreen} → ${t.toScreen} (${t.style}, ${t.duration}ms)`);
      });
      (c.actions || []).forEach((a) => {
        const node = simNodes.find((x) => x.id === a.elementId || Utils.pid(x.name) === Utils.pid(a.elementId));
        if (!node || Utils.pid(node.name) !== Utils.pid(widgetName)) return;
        pushTrace(`[IB] ${a.event} → ${a.screen}.${a.methodName}() [simulated]`);
      });
    }
    const n = simNodes.find((x) => x.name === widgetName);
    if (n && n.act && n.act !== 'none') {
      if (n.act === 'goto' && n.tgt) env().gotoScreen(n.tgt);
      else if (n.act === 'toggle' && n.tgt) env().toggleHidden(n.tgt);
      else if (['bounce', 'shake', 'pulse', 'fade-in', 'fade-out'].includes(n.act)) env().animate(n.tgt || n.name, n.act);
      else if (n.act === 'call' && n.fn) env().callFn(n.fn);
    }
    renderWatch();
  };

  const renderScreen = () => {
    const host = Utils.$('#sim-screen');
    if (!host || !State.data.S) return;
    const W = State.screenW();
    const H = State.screenH();
    host.style.width = W + 'px';
    host.style.height = H + 'px';
    host.style.background = State.background(simScr);
    host.style.filter = `brightness(${Math.max(0.15, backlight / 100)})`;
    host.replaceChildren();

    simNodes.forEach((n) => {
      if (n.hid) return;
      const el = document.createElement('div');
      el.className = 'sim-widget';
      el.dataset.simName = n.name || '';
      el.style.cssText = `position:absolute;left:${n.x}px;top:${n.y}px;width:${n.w}px;height:${n.h}px;box-sizing:border-box;opacity:${(n.op ?? 100) / 100};cursor:pointer;user-select:none;`;

      if (n.t === 'box' || n.t === 'button') {
        el.style.background = State.background(n);
        el.style.borderRadius = (n.r || 0) + 'px';
        el.style.border = n.bw ? `${n.bw}px solid ${n.bc || '#000'}` : 'none';
        if (n.t === 'button') {
          el.style.display = 'flex';
          el.style.alignItems = 'center';
          el.style.justifyContent = 'center';
          el.style.color = n.tc || '#fff';
          el.style.fontSize = (n.fs || 14) + 'px';
          el.textContent = n.text || 'Button';
        }
      } else if (n.t === 'label') {
        el.style.color = n.tc || '#fff';
        el.style.fontSize = (n.fs || 14) + 'px';
        el.style.textAlign = n.ta || 'left';
        el.textContent = n.text || '';
      } else if (n.t === 'image') {
        const src = typeof Images !== 'undefined' && n.im ? Images.store[n.im] : '';
        if (src) {
          el.style.backgroundImage = `url(${src})`;
          el.style.backgroundSize = n.fit === 'stretch' ? '100% 100%' : 'cover';
          el.style.backgroundPosition = 'center';
        } else {
          el.style.border = '1px dashed rgba(255,255,255,0.3)';
        }
        el.style.borderRadius = (n.r || 0) + 'px';
      } else if (n.t === 'slider' || n.t === 'bar') {
        const min = n.min ?? 0, max = n.max ?? 100, val = n.val ?? 50;
        const pct = Math.max(0, Math.min(100, ((val - min) / Math.max(1, max - min)) * 100));
        el.style.background = n.bg || '#d7dde6';
        el.style.borderRadius = (n.r ?? 7) + 'px';
        const fill = document.createElement('div');
        fill.style.cssText = `height:100%;width:${pct}%;background:${n.ic || '#2563eb'};border-radius:inherit;`;
        el.appendChild(fill);
        if (n.t === 'slider') {
          el.onclick = (e) => {
            if (!running) return;
            const rect = el.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
            n.val = Math.round(min + ratio * (max - min));
            renderScreen();
            fireEvent('value-changed', n.name);
          };
        }
      } else if (n.t === 'switch' || n.t === 'checkbox') {
        const on = !!n.chk;
        el.style.display = 'flex';
        el.style.alignItems = 'center';
        el.style.gap = '6px';
        if (n.t === 'switch') {
          el.style.background = on ? (n.ic || '#2563eb') : (n.bg || '#c5cedb');
          el.style.borderRadius = '999px';
          el.style.padding = '3px';
          el.style.justifyContent = on ? 'flex-end' : 'flex-start';
          const knob = document.createElement('div');
          knob.style.cssText = `width:${Math.max(12, n.h - 6)}px;height:${Math.max(12, n.h - 6)}px;border-radius:50%;background:${n.kc || '#fff'};`;
          el.appendChild(knob);
        } else {
          el.style.color = n.tc || '#18202b';
          el.style.fontSize = (n.fs || 14) + 'px';
          el.textContent = (on ? '☑ ' : '☐ ') + (n.text || 'Checkbox');
        }
        el.onclick = () => {
          if (!running) return;
          n.chk = n.chk ? 0 : 1;
          renderScreen();
          fireEvent('value-changed', n.name);
        };
      } else if (n.t === 'arc' || n.t === 'spinner') {
        const min = n.min ?? 0, max = n.max ?? 100, val = n.val ?? 65;
        const pct = n.t === 'spinner' ? 25 : Math.max(0, Math.min(100, ((val - min) / Math.max(1, max - min)) * 100));
        el.style.borderRadius = '50%';
        el.style.background = `conic-gradient(${n.ic || '#2563eb'} ${pct * 3.6}deg, ${n.bg || '#d7dde6'} 0deg)`;
      }

      if (n.t !== 'slider' && n.t !== 'switch' && n.t !== 'checkbox') {
        el.onclick = () => {
          if (!running) return;
          pushTrace(`tap ${n.name || n.t}`);
          fireEvent('click', n.name);
        };
      }
      host.appendChild(el);
    });
  };

  const renderHardware = () => {
    const host = Utils.$('#virtual-hardware');
    if (!host) return;
    host.innerHTML = `
      <div class="hw-virtual-row"><span>RGB LED</span><span style="margin-left:auto;width:14px;height:14px;border-radius:50%;border:1px solid var(--line);background:rgb(${rgb.r},${rgb.g},${rgb.b})"></span></div>
      <label class="hw-virtual-row"><span>Backlight</span><input id="vh-bl" type="range" min="10" max="100" value="${backlight}"><output>${backlight}%</output></label>
      <label class="hw-virtual-row"><span>LDR</span><input id="vh-ldr" type="range" min="0" max="4095" value="${ldr}"><output>${ldr}</output></label>
      <label class="hw-virtual-row"><span>Wi-Fi</span><input id="vh-wifi" type="checkbox"${vars.wifi ? ' checked' : ''}><output>${vars.wifi ? 'ON' : 'OFF'}</output></label>
      <div class="row" style="flex-wrap:wrap;gap:4px">
        ${Object.keys(gpios).map((pin) => `
          <button class="${gpios[pin] ? 'pri' : ''}" data-gpio="${pin}" style="font-size:10.5px;min-height:24px">
            IO${pin}: ${gpios[pin] ? '1' : '0'}
          </button>`).join('')}
      </div>`;
    Utils.$('#vh-bl')?.addEventListener('input', (e) => {
      backlight = +e.target.value;
      renderScreen();
      const out = e.target.nextElementSibling;
      if (out) out.textContent = backlight + '%';
    });
    Utils.$('#vh-ldr')?.addEventListener('input', (e) => {
      ldr = +e.target.value;
      vars.ldr = ldr;
      const out = e.target.nextElementSibling;
      if (out) out.textContent = ldr;
      renderWatch();
    });
    Utils.$('#vh-wifi')?.addEventListener('change', (e) => {
      vars.wifi = e.target.checked;
      renderHardware();
      renderWatch();
    });
    host.querySelectorAll('[data-gpio]').forEach((b) => {
      b.onclick = () => {
        const pin = +b.dataset.gpio;
        gpios[pin] = gpios[pin] ? 0 : 1;
        pushScope('GPIO' + pin, gpios[pin]);
        renderHardware();
      };
    });
  };

  const renderScope = () => {
    const host = Utils.$('#sim-scope');
    if (!host) return;
    if (!scopeSamples.length) {
      host.innerHTML = '<div class="hint" style="padding:8px">Signal scope: toggle GPIO pins or trigger events to record waveforms.</div>';
      return;
    }
    const pts = scopeSamples.map((s, i) => `${i * 10},${s.val ? 10 : 38}`).join(' ');
    host.innerHTML = `
      <div class="hint" style="font-size:10px;margin-bottom:4px">GPIO / Event Scope (last ${scopeSamples.length} transitions)</div>
      <svg width="100%" height="48" viewBox="0 0 ${Math.max(120, scopeSamples.length * 10)} 48" preserveAspectRatio="none">
        <polyline fill="none" stroke="#38bdf8" stroke-width="2" points="${pts}"/>
      </svg>`;
  };

  const renderTrace = () => {
    const host = Utils.$('#debug-trace');
    if (!host) return;
    host.innerHTML = trace.length
      ? trace.map((item) => `<div class="trace-row hit"><time>${esc(item.t)}</time><span>${esc(item.msg)}</span></div>`).join('')
      : '<div class="hint" style="padding:6px">Press Run and interact with the simulated display.</div>';
  };

  const renderWatch = () => {
    const host = Utils.$('#debug-watch');
    if (!host) return;
    const entries = Object.entries(vars);
    host.innerHTML = entries.length
      ? entries.map(([k, v]) => `<div class="watch-item"><b>${esc(k)}</b> = ${esc(JSON.stringify(v))}</div>`).join('')
      : '<div class="hint" style="padding:6px">No active variables</div>';
  };

  const renderPerf = () => {
    const host = Utils.$('#perf-panel');
    if (!host || !State.data.S) return;
    const pages = State.data.S.pages || [];
    const widgets = pages.reduce((n, p) => n + (p.nodes?.length || 0), 0);
    const imgBytes = Object.values(typeof Images !== 'undefined' ? Images.store : {}).reduce((n, s) => n + Math.round(s.length * 0.75), 0);
    const estRamKb = Math.round(28 + widgets * 0.65 + imgBytes / 1024);
    host.innerHTML = `
      <div class="perf-grid">
        <div><span class="hint">Sim state</span><strong>${running ? 'Running' : 'Stopped'}</strong></div>
        <div><span class="hint">Est. RAM</span><strong>~${estRamKb} KB</strong></div>
        <div><span class="hint">Widgets</span><strong>${widgets}</strong></div>
        <div><span class="hint">Screen</span><strong>${esc(pages[curScreenIdx]?.name || 'main')}</strong></div>
      </div>`;
  };

  const refreshDeviceFiles = async () => {
    const host = Utils.$('#device-files');
    if (!host) return;
    if (typeof Serial === 'undefined' || !Serial.connected) {
      host.innerHTML = '<div class="hint" style="padding:6px">Connect via Web Serial in Console to inspect device files.</div>';
      return;
    }
    host.innerHTML = '<div class="hint" style="padding:6px">Reading device files…</div>';
    try {
      const files = await Serial.listDeviceFiles();
      host.innerHTML = files.length
        ? files.map(([name, size]) => `<div class="dev-file-row"><span>${esc(name)}</span><span class="hint">${size} B</span></div>`).join('')
        : '<div class="hint" style="padding:6px">No files reported.</div>';
    } catch (e) {
      host.innerHTML = `<div class="hint" style="padding:6px">${esc(e.message)}</div>`;
    }
  };

  const start = () => {
    running = true;
    vars = {};
    // Logic variables are no longer part of the model (Step 7). Simulator starts clear.
    loadScreen(State.data.S?.cur || 0);
    pushTrace('Simulator started');
    renderPerf();
  };

  const stop = () => {
    running = false;
    pushTrace('Simulator stopped');
    renderPerf();
  };

  const reset = () => {
    trace.length = 0;
    scopeSamples.length = 0;
    start();
  };

  const fitScreen = () => {
    const stage = Utils.$('#sim-stage');
    const device = Utils.$('#sim-device');
    if (!stage || !device) return;
    const W = State.screenW() + 36;
    const H = State.screenH() + 72;
    const availW = Math.max(120, stage.clientWidth - 24);
    const availH = Math.max(120, stage.clientHeight - 24);
    const scale = Math.max(0.4, Math.min(2, availW / W, availH / H));
    device.style.transform = `scale(${scale.toFixed(3)})`;
    device.style.transformOrigin = 'center center';
  };

  const render = () => {
    loadScreen(State.data.S?.cur || 0);
    renderHardware();
    renderScope();
    renderTrace();
    renderWatch();
    renderPerf();
    refreshDeviceFiles();
    requestAnimationFrame(fitScreen);
  };

  const init = () => {
    if (bound) return;
    bound = true;
    window.addEventListener('cyd:resize', () => {
      if (typeof Workspaces !== 'undefined' && Workspaces.current === 'run') fitScreen();
    });
    Utils.$('#sim-run')?.addEventListener('click', start);
    Utils.$('#sim-stop')?.addEventListener('click', stop);
    Utils.$('#sim-reset')?.addEventListener('click', reset);
    Utils.$('#debug-clear')?.addEventListener('click', () => { trace.length = 0; renderTrace(); });
    Utils.$('#debug-step')?.addEventListener('click', () => {
      if (!running) start();
      fireEvent('click', simNodes[0]?.name || '');
    });
    Utils.$('#device-refresh')?.addEventListener('click', refreshDeviceFiles);
    document.querySelectorAll('[data-sim-btn]').forEach((b) => {
      b.onclick = () => {
        const btn = b.dataset.simBtn;
        pushTrace(`Hardware ${btn.toUpperCase()} pressed`);
        if (btn === 'reset') reset();
      };
    });
  };

  return { init, render, start, stop, reset };
})();
