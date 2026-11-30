/** Property editor for the selected element (or the screen itself). */
const Inspector = (() => {
  const IMAGE_EXTRA = /^(name|anim|x|y|w|h|r|sw|sy|sx|ss|sc|so|dp)$/;

  const imagePreview = (node, container) => {
    if (!Images.store[node.im]) return;
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;align-items:center;margin-bottom:6px';

    const preview = new Image();
    preview.src = Images.store[node.im];
    preview.alt = 'Current image';
    preview.style.cssText = 'width:56px;height:56px;object-fit:cover;border:1px solid var(--line);border-radius:4px';

    const remove = document.createElement('button');
    remove.textContent = 'Remove image';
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

  const render = () => {
    const S = State.data.S;
    const node = State.data.sel === 'scr' ? S.scr : State.get(State.data.sel);
    const type = State.data.sel === 'scr' ? 'scr' : node.t;
    const container = Utils.$('#insp');
    container.replaceChildren();

    for (const [key, labelText, kind, types] of State.FIELDS) {
      if (!types.includes(type) && !(type === 'image' && IMAGE_EXTRA.test(key))) continue;

      if (kind === 'file') {
        fileField(node, type, container);
        continue;
      }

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

      label.append(labelText, input);
      container.appendChild(label);
    }
  };

  return { render };
})();
