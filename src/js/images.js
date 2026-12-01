/** Image registry: browser-side data URLs, decoded Image objects and raw export. */
const Images = (() => {
  const store = {};   // id -> data URL, persisted in localStorage
  const loaded = {};  // id -> decoded HTMLImageElement

  const load = (key) => {
    if (!store[key]) return;
    const image = new Image();
    image.onload = () => { loaded[key] = image; Canvas.render(); };
    image.src = store[key];
  };

  const init = () => {
    try { Object.assign(store, JSON.parse(localStorage.getItem('cyd-img') || '{}')); } catch { /* ignore */ }
    Object.keys(store).forEach(load);
  };

  const save = () => {
    if (typeof Projects !== 'undefined' && Projects.currentId) { Projects.autosave(); return; }
    try { localStorage.setItem('cyd-img', JSON.stringify(store)); } catch { /* quota */ }
  };

  /** Import a file, downscale its longest edge to 480px and store it as JPEG. */
  const addFromFile = (file, node) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, 480 / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);

      const key = 'i' + Date.now();
      store[key] = canvas.toDataURL('image/jpeg', 0.9);
      node.im = key;
      load(key);
      save();
      State.commit();
    };
    image.src = url;
  };

  /** Export one image as raw RGB565 bytes (used by the host's download API). */
  const download565 = async (node, fullScreen) => {
    const w = fullScreen ? State.screenW() : node.w;
    const h = fullScreen ? State.screenH() : node.h;
    const image = loaded[node.im];
    if (!image) return Utils.flash('Add an image first');

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    if (node.fit === 'stretch') {
      ctx.drawImage(image, 0, 0, w, h);
    } else {
      const k = Math.max(w / image.width, h / image.height);
      const dw = image.width * k;
      const dh = image.height * k;
      ctx.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh);
    }

    const pixels = ctx.getImageData(0, 0, w, h).data;
    const bytes = new Uint8Array(w * h * 2);
    for (let i = 0, j = 0; i < pixels.length; i += 4, j += 2) {
      const v = ((pixels[i] & 248) << 8) | ((pixels[i + 1] & 252) << 3) | (pixels[i + 2] >> 3);
      bytes[j] = v & 255;
      bytes[j + 1] = v >> 8;
    }

    try {
      const module = await claude.use('downloads');
      if (!module) throw new Error('unavailable');
      await module.save({
        filename: Utils.pid(State.data.S.pages[State.data.S.cur].name) + '_' +
          (fullScreen ? 'bg' : node.name).replace(/\W+/g, '_') + '.txt',
        data: bytes
      });
    } catch {
      Utils.flash('Download unavailable');
    }
  };

  return { store, loaded, init, load, save, addFromFile, download565 };
})();
