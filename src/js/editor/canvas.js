/** Live canvas rendering: node elements, selection handles, layers list. */
const Canvas = (() => {
  const LAYER_ICONS = { box: 'box', label: 'type', button: 'pointer', image: 'image' };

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
    } else {
      style.background = State.background(node);
      style.borderRadius = node.r + 'px';
      style.border = node.bw + 'px solid ' + node.bc;
      style.opacity = node.op / 100;
      if (node.sw) style.boxShadow =
        `${node.sx || 0}px ${node.sy}px ${node.sw}px ${node.ss || 0}px ${Utils.rgba(node.sc, node.so)}`;
      if (node.t === 'button') {
        style.color = node.tc;
        style.fontSize = Utils.fnt(node.fs) + 'px';
        element.classList.add('btn');
        element.textContent = node.text;
      }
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

  const render = () => {
    const S = State.data.S;
    const screen = Utils.$('#scr');
    const container = Utils.$('#cl');

    container.style.background = State.background(S.scr);
    if (S.scr.im && Images.loaded[S.scr.im]) {
      container.style.background =
        `url(${Images.loaded[S.scr.im].src}) ${S.scr.fit === 'stretch' ? '0 0/100% 100%' : 'center/cover'} no-repeat, ` +
        State.background(S.scr);
    }

    screen.style.transform = `scale(${State.data.zoom})`;
    screen.style.setProperty('--hz', 8 / State.data.zoom + 'px');
    screen.style.setProperty('--z', State.data.zoom);

    const holder = Utils.$('#holder');
    holder.style.width = 240 * State.data.zoom + 'px';
    holder.style.height = 320 * State.data.zoom + 'px';

    container.replaceChildren(...S.nodes.map(nodeElement));
    const selected = State.data.sel !== 'scr' && State.get(State.data.sel);
    Utils.$('#ov').replaceChildren(...(selected && !State.data.play ? [overlayElement(selected)] : []));

    const layers = Utils.$('#layers');
    layers.replaceChildren();
    [...S.nodes].reverse().concat('scr').forEach((entry) => {
      const id = entry === 'scr' ? 'scr' : entry.id;
      const button = document.createElement('button');
      button.className = 'ly' + (State.data.sel === id ? ' on' : '');
      const label = entry === 'scr' ? 'Screen' : entry.name + ' (' + entry.t + ')';
      button.append(
        Utils.icon(entry === 'scr' ? 'screen' : (LAYER_ICONS[entry.t] || 'box')),
        document.createTextNode(label)
      );
      button.title = label;
      button.onclick = () => State.select(id);
      layers.appendChild(button);
    });

    PythonCodegen.showGenerated();
    Screens.render();

    try { localStorage.setItem('cyd-studio', JSON.stringify(S)); } catch { /* quota */ }
  };

  return { render, nodeElement, overlayElement, elementOf };
})();
