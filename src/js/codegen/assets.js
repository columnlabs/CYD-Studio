/** Convert an image to the base64-encoded RGB565 payload stored in assets.py. */
const Assets = (() => {
  const encode = (image, w, h, fit) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);

    if (fit === 'stretch') {
      ctx.drawImage(image, 0, 0, w, h);
    } else {
      const scale = Math.max(w / image.width, h / image.height);
      const dw = image.width * scale;
      const dh = image.height * scale;
      ctx.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh);
    }

    const pixels = ctx.getImageData(0, 0, w, h).data;
    const bytes = new Uint8Array(w * h * 2);
    for (let i = 0, j = 0; i < pixels.length; i += 4, j += 2) {
      const value = ((pixels[i] & 248) << 8) | ((pixels[i + 1] & 252) << 3) | (pixels[i + 2] >> 3);
      bytes[j] = value & 255;
      bytes[j + 1] = value >> 8;
    }

    let base64 = '';
    for (let i = 0; i < bytes.length; i += 8192) {
      base64 += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    return btoa(base64);
  };

  return { encode };
})();
