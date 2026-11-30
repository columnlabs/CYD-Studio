/** Minimal STORE-only ZIP writer (no third-party libraries, no compression). */
const Zip = (() => {
  // CRC-32 lookup table.
  const table = (() => {
    const result = [];
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      result[n] = c >>> 0;
    }
    return result;
  })();

  const crc = (bytes) => {
    let c = -1;
    for (const byte of bytes) c = table[(c ^ byte) & 255] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  };

  /** Build a byte array from [value, byteCount] pairs. */
  const le = (...pairs) => {
    const out = [];
    for (let i = 0; i < pairs.length; i += 2) {
      let value = pairs[i];
      for (let k = 0; k < pairs[i + 1]; k++) {
        out.push(value & 255);
        value >>>= 8;
      }
    }
    return out;
  };

  const create = (entries) => {
    const encoder = new TextEncoder();
    const local = [];
    const central = [];
    let offset = 0;

    for (const [filename, contents] of entries) {
      const name = encoder.encode(filename);
      const data = typeof contents === 'string' ? encoder.encode(contents) : contents;
      const checksum = crc(data);
      const length = data.length;

      local.push(
        Uint8Array.from(le(0x04034b50, 4, 20, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0x21, 2, checksum, 4,
          length, 4, length, 4, name.length, 2, 0, 2)),
        name,
        data
      );
      central.push(
        Uint8Array.from(le(0x02014b50, 4, 20, 2, 20, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0x21, 2,
          checksum, 4, length, 4, length, 4, name.length, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 4, offset, 4)),
        name
      );
      offset += 30 + name.length + length;
    }

    const centralSize = central.reduce((total, part) => total + part.length, 0);
    return new Blob([
      ...local,
      ...central,
      Uint8Array.from(le(0x06054b50, 4, 0, 2, 0, 2, entries.length, 2, entries.length, 2,
        centralSize, 4, offset, 4, 0, 2))
    ]);
  };

  return { create };
})();
