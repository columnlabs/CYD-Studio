/** One-click skeuomorphic styling: gloss, bevel, inset, etched text and textures. */
const Skeuomorph = (() => {
  const before = (node, added) => {
    State.data.S.nodes.splice(State.data.S.nodes.indexOf(node), 0, added);
    return added;
  };

  const after = (node, added) => {
    State.data.S.nodes.splice(State.data.S.nodes.indexOf(node) + 1, 0, added);
    return added;
  };

  const finish = (node) => {
    State.select(node.id);
    State.commit();
  };

  const gloss = () => {
    const node = State.current();
    if (!node || node.t === 'label' || node.t === 'image') return;
    node.gl = node.gl > 0 ? 0 : 28;
    node.gp = node.gp || 50;
    Canvas.render();
    Inspector.render();
    State.commit();
  };

  const bevel = () => {
    const node = State.current();
    if (!node || node.t === 'label' || node.t === 'image') return;
    after(node, State.mk('box', node.x + Math.round(node.r / 2) + 1, node.y + 1, {
      w: Math.max(node.w - node.r - 2, 2), h: 1, r: 0, bg: '#ffffff', op: 45,
      ig: 1, name: node.name + '-hl'
    }));
    Object.assign(node, { sw: 1, sy: 1, sc: '#ffffff', so: 60 });
    finish(node);
  };

  const inset = () => {
    const node = State.current();
    if (!node || node.t === 'label' || node.t === 'image') return;
    Object.assign(node, {
      bg: '#9aa3ad', bg2: '#c4cbd3', grad: 1, dir: 'v', s1: 0, s2: 100,
      bw: 1, bc: '#6d757f', sw: 1, sy: 1, sc: '#ffffff', so: 70
    });
    finish(node);
  };

  const etchText = () => {
    const node = State.current();
    if (!node || node.t !== 'label') return;
    const value = parseInt(node.tc.slice(1), 16);
    const luminance = ((value >> 16) * 0.3 + ((value >> 8) & 255) * 0.6 + (value & 255) * 0.1);
    before(node, State.mk('label', node.x, node.y + 1, {
      w: node.w, h: node.h, text: node.text, fs: node.fs, ta: node.ta,
      tc: luminance < 128 ? '#ffffff' : '#000000',
      ig: 1, name: node.name + '-etch'
    }));
    finish(node);
  };

  /** Generate a small seamless-looking pattern as a data URL. */
  const texture = (kind, base, w, h) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const random = (amount) => Math.random() * amount;
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);

    if (kind === 'pinstripe') {
      ctx.fillStyle = 'rgba(0,0,0,.12)';
      for (let i = 0; i < w; i += 4) ctx.fillRect(i, 0, 2, h);
    } else if (kind === 'brushed') {
      for (let y = 0; y < h; y++) {
        ctx.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${random(0.07)})`;
        ctx.fillRect(0, y, w, 1);
      }
    } else {
      // linen (and its noise fallback)
      if (kind === 'linen') {
        for (let i = 0; i < w; i += 2) {
          ctx.fillStyle = `rgba(255,255,255,${random(0.1)})`;
          ctx.fillRect(i, 0, 1, h);
        }
        for (let y = 0; y < h; y += 2) {
          ctx.fillStyle = `rgba(0,0,0,${random(0.1)})`;
          ctx.fillRect(0, y, w, 1);
        }
      }
      const pixels = ctx.getImageData(0, 0, w, h);
      for (let i = 0; i < pixels.data.length; i += 4) {
        const value = (Math.random() - 0.5) * 14;
        pixels.data[i] += value;
        pixels.data[i + 1] += value;
        pixels.data[i + 2] += value;
      }
      ctx.putImageData(pixels, 0, 0);
    }
    return canvas.toDataURL('image/jpeg', 0.92);
  };

  const applyTexture = () => {
    const node = State.current();
    const screen = State.data.sel === 'scr';
    if (!screen && (!node || node.t === 'label')) return;

    const w = screen ? State.screenW() : node.w;
    const h = screen ? State.screenH() : node.h;
    const key = 'i' + Date.now();
    Images.store[key] = texture(Utils.$('#tx').value, Utils.$('#tb').value, w, h);
    Images.save();
    Images.load(key);

    if (screen) {
      State.data.S.scr.im = key;
      State.data.S.scr.fit = 'stretch';
    } else {
      after(node, State.mk('image', node.x, node.y, {
        w: node.w, h: node.h, im: key, fit: 'stretch', ig: 1, name: node.name + '-tex'
      }));
    }
    State.commit();
    Canvas.render();
    Inspector.render();
  };

  const init = () => {
    Utils.$('#gl').onclick = gloss;
    Utils.$('#bv').onclick = bevel;
    Utils.$('#ins').onclick = inset;
    Utils.$('#et').onclick = etchText;
    Utils.$('#ta').onclick = applyTexture;
    for (const [id, delta] of [['dpm', -1], ['dpp', 1]]) {
      Utils.$('#' + id).onclick = () => {
        const node = State.current();
        if (!node) return;
        node.dp = String(Math.max(0, Math.min(5, (+node.dp || 0) + delta)));
        State.applyDepth(node);
        Canvas.render();
        Inspector.render();
        State.commit();
      };
    }
  };

  return { init, texture };
})();
