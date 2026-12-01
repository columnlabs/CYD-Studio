/** Header, palette, zoom, alignment and view controls. */
const Toolbar = (() => {
  const ZOOMS = [0.5, 1, 1.5, 2, 3];
  const PRESET_ICONS = {
    'Step button': 'pointer',
    'Lock slider': 'sliders',
    'Nav bar': 'layers',
    'Status bar': 'screen',
    'Brightness': 'sliders',
    'Toggle row': 'toggle',
    'Progress card': 'bar',
    'Gauge': 'arc',
    'Settings list': 'check-square'
  };

  const syncSelection = () => {
    const selected = !!State.current();
    ['dup', 'del', 'up', 'dn',
      'align-left', 'align-hcenter', 'align-right',
      'align-top', 'align-vcenter', 'align-bottom', 'align-center'
    ].forEach((id) => {
      const button = Utils.$('#' + id);
      if (button) button.disabled = !selected;
    });
    const undo = Utils.$('#undo');
    const redo = Utils.$('#redo');
    if (undo) undo.disabled = State.data.hist.length <= 1;
    if (redo) redo.disabled = !State.data.fut.length;
  };

  const syncZoomPresets = () => {
    document.querySelectorAll('.zoom-preset').forEach((btn) => {
      btn.classList.toggle('on', Math.abs(+btn.dataset.zoom - State.data.zoom) < 0.01);
    });
  };

  const stepZoom = (direction) => {
    const index = ZOOMS.reduce((best, zoom, i) =>
      Math.abs(zoom - State.data.zoom) < Math.abs(ZOOMS[best] - State.data.zoom) ? i : best, 0);
    const next = Math.max(0, Math.min(ZOOMS.length - 1, index + direction));
    Canvas.setZoom(ZOOMS[next]);
  };

  const toggleGrid = () => {
    State.data.showGrid = !State.data.showGrid;
    Canvas.render();
  };

  const init = () => {
    document.querySelectorAll('[data-add]').forEach((button) => {
      button.onclick = () => State.add(State.mk(button.dataset.add, 20, 20));
    });

    const pre = Utils.$('#pre');
    if (pre) {
      pre.replaceChildren();
      for (const [name, build] of Object.entries(State.PRESETS)) {
        const button = document.createElement('button');
        button.className = 'chip';
        button.append(Utils.icon(PRESET_ICONS[name] || 'box'), document.createTextNode(name));
        button.onclick = () => {
          const nodes = build();
          State.data.S.nodes.push(...nodes);
          State.select(nodes[0].id);
          State.commit();
        };
        pre.appendChild(button);
      }
    }

    Utils.$('#undo') && (Utils.$('#undo').onclick = State.undo);
    Utils.$('#redo') && (Utils.$('#redo').onclick = State.redo);
    Utils.$('#dup') && (Utils.$('#dup').onclick = State.duplicate);
    Utils.$('#del') && (Utils.$('#del').onclick = State.remove);
    Utils.$('#up') && (Utils.$('#up').onclick = () => State.moveLayer(1));
    Utils.$('#dn') && (Utils.$('#dn').onclick = () => State.moveLayer(-1));

    document.querySelectorAll('[data-align]').forEach((button) => {
      button.onclick = () => State.align(button.dataset.align);
    });

    Utils.$('#zoom-out') && (Utils.$('#zoom-out').onclick = () => stepZoom(-1));
    Utils.$('#zoom-in') && (Utils.$('#zoom-in').onclick = () => stepZoom(1));
    Utils.$('#zoom-fit') && (Utils.$('#zoom-fit').onclick = () => Canvas.fitZoom());
    Utils.$('#grid-toggle') && (Utils.$('#grid-toggle').onclick = toggleGrid);
    Utils.$('#grid') && (Utils.$('#grid').onchange = (event) => { State.data.grid = +event.target.value; Canvas.render(); });
    Utils.$('#zoom') && (Utils.$('#zoom').onchange = (event) => Canvas.setZoom(event.target.value));
    Utils.$('#layer-filter') && (Utils.$('#layer-filter').oninput = () => Canvas.render());

    document.querySelectorAll('.zoom-preset').forEach((btn) => {
      btn.onclick = () => Canvas.setZoom(+btn.dataset.zoom);
    });

    const orientBtn = Utils.$('#orient-toggle');
    if (orientBtn) orientBtn.onclick = () => {
      if (typeof State.toggleOrientation === 'function') State.toggleOrientation();
    };

    const drawerToggle = Utils.$('#drawer-toggle');
    if (drawerToggle) drawerToggle.onclick = () => {
      const dock = Utils.$('#output');
      if (dock) {
        dock.classList.toggle('collapsed');
        if (!dock.classList.contains('collapsed') && typeof Serial !== 'undefined' && Serial.fit) setTimeout(() => Serial.fit(), 50);
      }
    };

    const deployBoard = Utils.$('#deploy-board');
    if (deployBoard) deployBoard.onclick = () => {
      if (typeof Board !== 'undefined' && Board.deploy) Board.deploy();
      else if (typeof Serial !== 'undefined' && Serial.deploy) Serial.deploy();
      else Utils.st('Connect a board to deploy');
    };
    // Opened for REPL only: the bottom dock stays hidden until a board connects.
    const connectBtn = Utils.$('#connect-btn');
    if (connectBtn) connectBtn.onclick = () => {
      if (typeof Serial === 'undefined' || !Serial.connect) { Utils.st('Serial unavailable'); return; }
      connectBtn.disabled = true;
      Serial.connect()
        .then(() => { if (Serial.showConsole) Serial.showConsole(); Utils.st('Board connected'); })
        .catch((error) => Utils.st(error?.message || 'Connect failed'))
        .finally(() => { connectBtn.disabled = false; });
    };

    syncSelection();
    syncZoomPresets();
  };

  return { init, syncSelection, syncZoomPresets, stepZoom, toggleGrid };
})();
