/**
 * Interface Builder Connections:
 * Control-drag / right-drag rubber-band wiring, Xcode-style Connection Popover,
 * Connections Inspector section, Screen Identity controller picker,
 * right-click Connections popup, double-click jump, and reverse-drag from gutter.
 */
const IBConnections = (() => {
  let drag = null; // { mode: 'forward'|'reverse', node, screen, event, memberInfo, sx, sy, moved }
  let bound = false;

  const esc = (v) => Utils.esc(String(v ?? ''));
  const currentScreen = () => {
    const S = State.data.S;
    return S?.pages?.[S.cur || 0]?.name || 'main';
  };

  const drawLine = (x1, y1, x2, y2) => {
    const svg = Utils.$('#ib-drag-svg');
    if (!svg) return;
    // `hidden` is an HTMLElement property; on an <svg> it must be removed as an attribute.
    svg.removeAttribute('hidden');
    svg.innerHTML = `
      <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#38bdf8" stroke-width="2" stroke-dasharray="4 3"/>
      <circle cx="${x1}" cy="${y1}" r="4" fill="#38bdf8"/>
      <circle cx="${x2}" cy="${y2}" r="5" fill="#38bdf8" stroke="#0f172a" stroke-width="1.5"/>`;
  };

  const hideLine = () => {
    const svg = Utils.$('#ib-drag-svg');
    if (svg) { svg.setAttribute('hidden', ''); svg.innerHTML = ''; }
    Utils.$('#ib-assistant-editor')?.classList.remove('ib-drop-highlight');
  };

  const closePopover = () => {
    const pop = Utils.$('#ib-conn-popover');
    if (pop) pop.hidden = true;
  };

  const closeCtxPopup = () => {
    const pop = Utils.$('#ib-ctx-popup');
    if (pop) pop.hidden = true;
  };

  /** Show Xcode-style Connection Popover at (x, y). */
  const openPopover = ({ x, y, node, screen, defaultKind = 'action', defaultEvent, insertLine }) => {
    const pop = Utils.$('#ib-conn-popover');
    if (!pop || !node) return;
    const sKey = IBModel.pid(screen);
    const meta = IBModel.ensureController(sKey);
    const elemName = IBModel.pid(node.name || node.t);
    const events = IBModel.eventsForWidget(node.t);
    const evDefault = defaultEvent || IBModel.defaultEventForWidget(node.t);

    const left = Math.max(12, Math.min(window.innerWidth - 310, x));
    const top = Math.max(12, Math.min(window.innerHeight - 280, y));
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';

    const renderBody = (kind) => {
      const defName = kind === 'outlet' ? elemName : `on_${elemName}_${evDefault}`;
      pop.innerHTML = `
        <div class="ib-popover-title">New Connection</div>
        <div class="ib-pop-row">
          <label>Connection</label>
          <div class="ib-radio-group" role="radiogroup" aria-label="Connection type">
            <label class="ib-radio"><input type="radio" name="ibp-kind" value="outlet"${kind === 'outlet' ? ' checked' : ''}><span>Outlet</span></label>
            <label class="ib-radio"><input type="radio" name="ibp-kind" value="action"${kind === 'action' ? ' checked' : ''}><span>Action</span></label>
          </div>
        </div>
        <div class="ib-pop-row">
          <label>Object</label>
          <input type="text" value="${esc(meta.className)}" readonly>
        </div>
        <div class="ib-pop-row">
          <label>Name</label>
          <input id="ibp-name" type="text" value="${esc(defName)}">
        </div>
        <div class="ib-pop-row">
          <label>Type</label>
          <input id="ibp-type" type="text" value="lv.${esc(node.t)}">
        </div>
        ${kind === 'action' ? `
        <div class="ib-pop-row">
          <label>Event</label>
          <select id="ibp-event">
            ${events.map((ev) => `<option value="${esc(ev)}"${ev === evDefault ? ' selected' : ''}>${esc(ev)}</option>`).join('')}
          </select>
        </div>
        <div class="ib-pop-row">
          <label>Arguments</label>
          <select id="ibp-args">
            <option value="none">None</option>
            <option value="event">Event</option>
          </select>
        </div>` : ''}
        <div class="ib-pop-actions">
          <button id="ibp-cancel">Cancel</button>
          <button id="ibp-connect" class="pri">Connect</button>
        </div>`;

      pop.querySelectorAll('input[name="ibp-kind"]').forEach((radio) => {
        radio.addEventListener('change', (e) => {
          if (e.target.checked) renderBody(e.target.value);
        });
      });
      Utils.$('#ibp-cancel')?.addEventListener('click', closePopover);
      Utils.$('#ibp-connect')?.addEventListener('click', () => {
        const k = pop.querySelector('input[name="ibp-kind"]:checked')?.value || 'action';
        const name = (Utils.$('#ibp-name').value || '').trim().replace(/\W+/g, '_');
        if (!name || !/^[A-Za-z_]\w*$/.test(name)) {
          Utils.st('Enter a valid Python identifier');
          return;
        }
        const typeVal = Utils.$('#ibp-type').value || node.t;
        const res = IBModel.insertMember(meta.file, k, name, {
          type: typeVal,
          line: insertLine,
          args: Utils.$('#ibp-args')?.value || 'none'
        });
        if (!res.ok) { Utils.st(res.error || 'Insert failed'); return; }

        if (k === 'outlet') {
          IBModel.addOutlet({ screen: sKey, elementId: node.id, outletName: name, type: node.t });
        } else {
          const ev = Utils.$('#ibp-event')?.value || evDefault;
          const args = Utils.$('#ibp-args')?.value || 'none';
          IBModel.addAction({ screen: sKey, elementId: node.id, event: ev, methodName: name, args });
        }
        closePopover();
        IBAssistant.mount();
        IBAssistant.jumpToLine(res.line);
        renderInspectorSection();
        if (typeof CodeWorkspace !== 'undefined' && CodeWorkspace.runDiagnostics) CodeWorkspace.runDiagnostics();
        Utils.st(`Connected ${k}: ${name}`);
      });
    };

    pop.hidden = false;
    renderBody(defaultKind);
    setTimeout(() => Utils.$('#ibp-name')?.focus(), 20);
  };

  const startForwardDrag = (e, node, presetEvent = null) => {
    if (!node) return;
    drag = {
      mode: 'forward',
      node,
      screen: currentScreen(),
      event: presetEvent,
      sx: e.clientX,
      sy: e.clientY,
      moved: false
    };
    // Draw first: the rubber-band is the feedback that the drag started, so a
    // failure opening the Assistant Editor must not swallow it.
    drawLine(e.clientX, e.clientY, e.clientX, e.clientY);
    try { if (!IBAssistant.isOpen) IBAssistant.open(); } catch (error) { console.error('IBAssistant.open', error); }
  };

  const startReverseDrag = (e, memberInfo, screenName) => {
    drag = {
      mode: 'reverse',
      memberInfo,
      screen: screenName,
      sx: e.clientX,
      sy: e.clientY,
      moved: false
    };
    drawLine(e.clientX, e.clientY, e.clientX, e.clientY);
  };

  const onMove = (e) => {
    if (!drag) return;
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) drag.moved = true;
    drawLine(drag.sx, drag.sy, e.clientX, e.clientY);
    if (drag.mode === 'forward') {
      const ed = Utils.$('#ib-assistant-editor');
      if (ed) {
        const r = ed.getBoundingClientRect();
        const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        ed.classList.toggle('ib-drop-highlight', inside);
      }
    }
  };

  const onUp = (e) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    hideLine();

    if (d.mode === 'forward') {
      const ed = Utils.$('#ib-assistant-editor');
      if (!ed) return;
      const r = ed.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (inside) {
        const line = IBAssistant.lineAtCoords(e.clientX, e.clientY);
        openPopover({
          x: e.clientX - 120,
          y: e.clientY - 20,
          node: d.node,
          screen: d.screen,
          defaultKind: d.event ? 'action' : 'action',
          defaultEvent: d.event,
          insertLine: line
        });
      }
    } else if (d.mode === 'reverse') {
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.n');
      if (target) {
        const node = State.get(target.dataset.id);
        if (node) {
          if (d.memberInfo.kind === 'outlet') {
            IBModel.addOutlet({ screen: d.screen, elementId: node.id, outletName: d.memberInfo.name, type: node.t });
          } else {
            IBModel.addAction({
              screen: d.screen,
              elementId: node.id,
              event: IBModel.defaultEventForWidget(node.t),
              methodName: d.memberInfo.name,
              args: 'none'
            });
          }
          IBAssistant.mount();
          renderInspectorSection();
          if (typeof CodeWorkspace !== 'undefined' && CodeWorkspace.runDiagnostics) CodeWorkspace.runDiagnostics();
          Utils.st(`Connected ${d.memberInfo.name} → ${node.name || node.t}`);
        }
      }
    }
  };

  /** Render Connections (for a widget) or Identity (for the screen) inside #insp. */
  const renderInspectorSection = () => {
    const insp = Utils.$('#insp');
    if (!insp || !State.data.S) return;
    insp.querySelectorAll('.ib-conn-section').forEach((el) => el.remove());

    const sName = currentScreen();
    const sKey = IBModel.pid(sName);
    const meta = IBModel.controllerMeta(sKey);
    const c = IBModel.ensureStore();
    const parsed = IBModel.parseController(meta.file);

    const sec = document.createElement('div');
    sec.className = 'ib-conn-section';

    if (State.data.sel === 'scr') {
      sec.innerHTML = `
        <div class="ib-conn-sub">Identity (Controller)</div>
        <div class="ib-pop-row" style="margin-bottom:6px">
          <label>Class</label>
          <input id="ib-ctl-class" type="text" value="${esc(meta.className)}">
        </div>
        <div class="ib-pop-row" style="margin-bottom:6px">
          <label>File</label>
          <input type="text" value="${esc(meta.file)}" readonly>
        </div>
        <button id="ib-open-ctl" style="width:100%;font-size:11px;min-height:26px">Open in Assistant Editor</button>`;
      insp.appendChild(sec);
      Utils.$('#ib-ctl-class')?.addEventListener('change', (e) => {
        const next = e.target.value.trim().replace(/\W+/g, '');
        if (next) {
          meta.className = next;
          State.commit();
        }
      });
      Utils.$('#ib-open-ctl')?.addEventListener('click', () => IBAssistant.open());
      return;
    }

    const node = State.current();
    if (!node) return;
    const events = IBModel.eventsForWidget(node.t);
    const outlets = c.outlets.filter((o) => IBModel.pid(o.screen) === sKey && o.elementId === node.id);
    const actions = c.actions.filter((a) => IBModel.pid(a.screen) === sKey && a.elementId === node.id);

    const outletRows = outlets.map((o) => {
      const broken = !parsed.outlets.some((x) => x.name === o.outletName);
      return `<div class="ib-conn-row">
        <span class="ib-port-circle ${broken ? 'broken' : 'filled'}"></span>
        <span>self.${esc(o.outletName)}</span>
        ${broken ? '<span class="ib-warn-tri" title="Missing outlet() in controller">⚠</span>' : ''}
        <span class="ib-conn-target" data-jump-outlet="${esc(o.outletName)}">${esc(meta.className)}</span>
        <button class="ib-conn-del" data-del-conn="${esc(o.id)}" title="Disconnect">×</button>
      </div>`;
    }).join('') || '<div class="hint" style="font-size:10.5px;padding:2px 4px">None</div>';

    const eventRows = events.map((ev) => {
      const act = actions.find((a) => a.event === ev);
      const broken = act && !parsed.actions.some((x) => x.name === act.methodName);
      return `<div class="ib-conn-row">
        <span class="ib-port-circle ${act ? (broken ? 'broken' : 'filled') : ''}" data-drag-ev="${esc(ev)}" title="Drag to Assistant Editor"></span>
        <span>${esc(ev)}</span>
        ${broken ? '<span class="ib-warn-tri" title="Missing @action method in controller">⚠</span>' : ''}
        ${act ? `<span class="ib-conn-target" data-jump-act="${esc(act.methodName)}">${esc(act.methodName)}</span>
          <button class="ib-conn-del" data-del-conn="${esc(act.id)}" title="Disconnect">×</button>` : ''}
      </div>`;
    }).join('');

    sec.innerHTML = `
      <div class="ib-conn-sub">Connections (${esc(meta.className)})</div>
      <p class="ib-conn-hint">Control-drag from an element or circle onto the Assistant Editor to wire outlets and actions.</p>
      <div class="ib-conn-sub">Referencing Outlets</div>
      ${outletRows}
      <div class="ib-conn-sub">Sent Events</div>
      ${eventRows}`;

    insp.appendChild(sec);

    sec.querySelectorAll('[data-drag-ev]').forEach((dot) => {
      dot.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        startForwardDrag(e, node, dot.dataset.dragEv);
      });
    });
    sec.querySelectorAll('[data-del-conn]').forEach((btn) => {
      btn.onclick = () => {
        IBModel.removeConnection(btn.dataset.delConn);
        IBAssistant.mount();
        renderInspectorSection();
      };
    });
    sec.querySelectorAll('[data-jump-act]').forEach((el) => {
      el.onclick = () => {
        const hit = parsed.actions.find((a) => a.name === el.dataset.jumpAct);
        IBAssistant.open();
        if (hit) IBAssistant.jumpToLine(hit.line);
      };
    });
    sec.querySelectorAll('[data-jump-outlet]').forEach((el) => {
      el.onclick = () => {
        const hit = parsed.outlets.find((o) => o.name === el.dataset.jumpOutlet);
        IBAssistant.open();
        if (hit) IBAssistant.jumpToLine(hit.line);
      };
    });
  };

  const openCtxPopup = (e, node) => {
    const pop = Utils.$('#ib-ctx-popup');
    if (!pop || !node) return;
    const sKey = IBModel.pid(currentScreen());
    const meta = IBModel.controllerMeta(sKey);
    const c = IBModel.ensureStore();
    const events = IBModel.eventsForWidget(node.t);
    const actions = c.actions.filter((a) => IBModel.pid(a.screen) === sKey && a.elementId === node.id);

    pop.style.left = Math.max(12, Math.min(window.innerWidth - 300, e.clientX)) + 'px';
    pop.style.top = Math.max(12, Math.min(window.innerHeight - 260, e.clientY)) + 'px';
    pop.innerHTML = `
      <div class="ib-popover-title">${esc(node.name || node.t)} — Connections</div>
      ${events.map((ev) => {
        const act = actions.find((a) => a.event === ev);
        return `<div class="ib-conn-row">
          <span class="ib-port-circle ${act ? 'filled' : ''}" data-ctx-ev="${esc(ev)}" title="Drag to Assistant Editor"></span>
          <span>${esc(ev)}</span>
          ${act ? `<span class="ib-conn-target">${esc(act.methodName)}</span>` : ''}
        </div>`;
      }).join('')}
      <div class="ib-pop-actions"><button id="ib-ctx-close">Close</button></div>`;
    pop.hidden = false;

    pop.querySelectorAll('[data-ctx-ev]').forEach((dot) => {
      dot.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        closeCtxPopup();
        startForwardDrag(ev, node, dot.dataset.ctxEv);
      });
    });
    Utils.$('#ib-ctx-close')?.addEventListener('click', closeCtxPopup);
  };

  const init = () => {
    if (bound) return;
    bound = true;

    const holder = Utils.$('#holder');
    if (holder) {
      // Intercept Ctrl+drag (or right-mouse drag) on canvas elements in capture phase
      holder.addEventListener('pointerdown', (e) => {
        if (State.data.play) return;
        if (!(e.ctrlKey || e.button === 2)) return;
        const el = e.target.closest('.n');
        if (!el) return;
        const node = State.get(el.dataset.id);
        if (!node) return;
        e.preventDefault();
        e.stopPropagation();
        if (State.data.sel !== node.id) State.select(node.id);
        startForwardDrag(e, node, null);
      }, true);

      holder.addEventListener('contextmenu', (e) => {
        const el = e.target.closest('.n');
        if (!el) return;
        e.preventDefault();
        e.stopPropagation();
        if (!drag?.moved) {
          const node = State.get(el.dataset.id);
          if (node) openCtxPopup(e, node);
        }
      }, true);

      holder.addEventListener('dblclick', (e) => {
        if (State.data.play) return;
        const el = e.target.closest('.n');
        if (!el) return;
        const node = State.get(el.dataset.id);
        if (!node) return;
        const sKey = IBModel.pid(currentScreen());
        const meta = IBModel.ensureController(sKey);
        const c = IBModel.ensureStore();
        const act = c.actions.find((a) => IBModel.pid(a.screen) === sKey && a.elementId === node.id);
        IBAssistant.open();
        if (act) {
          const parsed = IBModel.parseController(meta.file);
          const hit = parsed.actions.find((a) => a.name === act.methodName);
          if (hit) IBAssistant.jumpToLine(hit.line);
        } else {
          const r = el.getBoundingClientRect();
          openPopover({ x: r.right + 12, y: r.top, node, screen: sKey, defaultKind: 'action' });
        }
      });
    }

    // Also allow Ctrl+drag from #layers items
    const layers = Utils.$('#layers');
    if (layers) {
      layers.addEventListener('pointerdown', (e) => {
        if (!e.ctrlKey) return;
        const row = e.target.closest('[data-id]');
        if (!row) return;
        const node = State.get(row.dataset.id);
        if (!node) return;
        e.preventDefault();
        e.stopPropagation();
        startForwardDrag(e, node, null);
      }, true);
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('mousedown', (e) => {
      if (!e.target.closest('#ib-ctx-popup')) closeCtxPopup();
    });

    // Observe #insp so Connections / Identity section is always appended after Inspector.render()
    const insp = Utils.$('#insp');
    if (insp) {
      let rendering = false;
      new MutationObserver(() => {
        if (rendering) return;
        if (!insp.querySelector('.ib-conn-section')) {
          rendering = true;
          renderInspectorSection();
          rendering = false;
        }
      }).observe(insp, { childList: true });
      renderInspectorSection();
    }
  };

  return { init, renderInspectorSection, startForwardDrag, startReverseDrag, openPopover };
})();
