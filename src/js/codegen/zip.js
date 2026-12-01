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
        Uint8Array.from(le(0x04034b50, 4, 20, 2, 0, 2, 0, 2, 0, 2, 0, 2, checksum, 4,
          length, 4, length, 4, name.length, 2, 0, 2)),
        name,
        data
      );
      central.push(
        Uint8Array.from(le(0x02014b50, 4, 20, 2, 20, 2, 0, 2, 0, 2, 0, 2, 0, 2,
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

  /** Read a STORE-only ZIP into [[name, Uint8Array], ...]. */
  const read = async (blob) => {
    const buffer = blob instanceof ArrayBuffer ? blob : await blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const view = new DataView(buffer);
    const u16 = (o) => view.getUint16(o, true);
    const u32 = (o) => view.getUint32(o, true);

    // Find end-of-central-directory record (scan backwards; comment is rare).
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (u32(i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Invalid ZIP');

    const count = u16(eocd + 10);
    let offset = u32(eocd + 16);
    const decoder = new TextDecoder();
    const entries = [];

    for (let i = 0; i < count; i++) {
      if (u32(offset) !== 0x02014b50) throw new Error('Invalid ZIP entry');
      const method = u16(offset + 10);
      const size = u32(offset + 20);
      const nameLen = u16(offset + 28);
      const extraLen = u16(offset + 30);
      const commentLen = u16(offset + 32);
      const localOffset = u32(offset + 42);
      const name = decoder.decode(bytes.slice(offset + 46, offset + 46 + nameLen));
      offset += 46 + nameLen + extraLen + commentLen;
      if (method !== 0) throw new Error('Unsupported ZIP compression: ' + name);

      if (u32(localOffset) !== 0x04034b50) throw new Error('Invalid local header: ' + name);
      const localNameLen = u16(localOffset + 26);
      const localExtraLen = u16(localOffset + 28);
      const dataStart = localOffset + 30 + localNameLen + localExtraLen;
      entries.push([name, bytes.slice(dataStart, dataStart + size)]);
    }
    return entries;
  };

  return { create, read };
})();
