/** Property editor for the selected element (or the screen itself). */
const Inspector = (() => {
  const IMAGE_EXTRA = /^(name|anim|x|y|w|h|r|sw|sy|sx|ss|sc|so|dp)$/;

  const GROUPS = [
    { title: 'Identity', icon: 'tag', keys: ['name', 'anim'] },
    { title: 'Position & size', icon: 'grid', keys: ['x', 'y', 'w', 'h'] },
    { title: 'Content', icon: 'type', keys: ['text', 'tc', 'fs', 'ta'] },
    { title: 'Fill & image', icon: 'image',
      keys: ['bg', 'grad', 'bg2', 'dir', 's1', 's2', 'im', 'fit', 'ds'] },
    { title: 'Interactions', icon: 'bolt',
      keys: ['ev', 'act', 'tgt', 'ms', 'ease', 'fn', 'pd', 'tr'] },
    { title: 'Appearance', icon: 'sparkle', open: false,
      keys: ['gl', 'gp', 'sx', 'ss', 'dp', 'tsx', 'tsy', 'tsc', 'tso', 'r', 'bw', 'bc', 'op', 'sw', 'sy', 'sc', 'so'] }
  ];

  const imagePreview = (node, container) => {
    if (!Images.store[node.im]) return;
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;align-items:center;margin-bottom:6px';

    const preview = new Image();
    preview.src = Images.store[node.im];
    preview.alt = 'Current image';
    preview.style.cssText = 'width:56px;height:56px;object-fit:cover;border:1px solid var(--line);border-radius:4px';

    const remove = document.createElement('button');
    remove.append(Utils.icon('trash'), document.createTextNode('Remove image'));
    remove.onclick = () => {
      node.im = '';
      Canvas.render();
      render();
      State.commit();
    };

    row.append(preview, remove);
    container.appendChild(row);
  };

  const fileField = (node, type, container) => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => {
      if (input.files[0]) Images.addFromFile(input.files[0], node);
    };

    const check = document.createElement('button');
    check.textContent = 'Check export size';
    check.onclick = () => {
      const screen = type === 'scr';
      const image = Images.loaded[node.im];
      if (!image) return Utils.st('Add an image first');
      const ds = node.ds || (screen ? 2 : 1);
      const base64 = Assets.encode(image,
        Math.max(1, Math.round((screen ? 240 : node.w) / ds)),
        Math.max(1, Math.round((screen ? 320 : node.h) / ds)),
        node.fit);
      Utils.st('assets.py cost: about ' + (base64.length / 1024).toFixed(1) + ' KB');
    };

    imagePreview(node, container);
    label.append(Images.store[node.im] ? 'Replace' : 'Image', input);
    container.append(label, check);
  };

  const fieldElement = (node, key, labelText, kind) => {
    const label = document.createElement('label');
    const input = document.createElement(kind[0] === 's' ? 'select' : 'input');
    if (kind[0] === 's') {
      kind.slice(4).split(',').forEach((option) => input.add(new Option(option)));
    } else {
      input.type = kind === 'check' ? 'checkbox'
        : kind === 'color' ? 'color'
        : kind === 'number' ? 'number' : 'text';
    }

    if (kind === 'check') input.checked = !!node[key];
    else input.value = node[key] ?? (kind === 'number' ? 0 : '');

    input.oninput = () => {
      node[key] = kind === 'check' ? +input.checked
        : kind === 'number' ? (+input.value || 0)
        : input.value;
      if (key === 'dp') {
        State.applyDepth(node);
        render();
      }
      Canvas.render();
    };
    input.onchange = () => State.commit();

    const caption = document.createElement('span');
    caption.textContent = labelText;
    label.append(caption, input);
    return label;
  };

  const render = () => {
    const S = State.data.S;
    if (State.data.sel !== 'scr' && !State.get(State.data.sel)) State.data.sel = 'scr';
    const screen = State.data.sel === 'scr';
    const node = screen ? S.scr : State.get(State.data.sel);
    const type = screen ? 'scr' : node.t;

    const container = Utils.$('#insp');
    container.replaceChildren();
    Utils.$('#sel-name').textContent = screen ? 'Screen' : node.name;

    const byKey = new Map(State.FIELDS.map((field) => [field[0], field]));
    const applies = (key, types) =>
      types.includes(type) || (type === 'image' && IMAGE_EXTRA.test(key));
    const used = new Set();

    const addGroup = (title, icon, keys, open) => {
      const fields = keys.map((key) => byKey.get(key))
        .filter((field) => field && !used.has(field[0]) && applies(field[0], field[3]));
      if (!fields.length) return;

      const details = document.createElement('details');
      details.className = 'insp-group';
      details.open = open !== false;

      const summary = document.createElement('summary');
      summary.append(Utils.icon(icon), document.createTextNode(title));

      const body = document.createElement('div');
      body.className = 'group-body';

      fields.forEach(([key, labelText, kind]) => {
        used.add(key);
        if (kind === 'file') fileField(node, type, body);
        else body.appendChild(fieldElement(node, key, labelText, kind));
      });

      details.append(summary, body);
      container.appendChild(details);
    };

    GROUPS.forEach((group) => addGroup(group.title, group.icon, group.keys, group.open));

    const remaining = State.FIELDS.filter((field) => !used.has(field[0]) && applies(field[0], field[3]));
    if (remaining.length) {
      addGroup('More', 'sliders', remaining.map((field) => field[0]), false);
    }
  };

  return { render };
})();
