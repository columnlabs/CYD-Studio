/**
 * Board registry: single source of truth for all supported boards.
 * Hardware tab, top-bar chip, canvas size, code export, and wizard read from this.
 */
const BoardRegistry = (() => {
  const MADCTL = {
    portrait: 0x00, landscape: 0x60, portraitInverted: 0xC0, landscapeInverted: 0xA0,
    mirrorX: 0x40, mirrorY: 0x80, swapXY: 0x20,
  };

  const ORIENTATIONS = [
    { id: 'portrait', label: 'Portrait', madctl: 0x00 },
    { id: 'landscape', label: 'Landscape', madctl: 0x60 },
    { id: 'portrait-inverted', label: 'Portrait Inverted', madctl: 0xC0 },
    { id: 'landscape-inverted', label: 'Landscape Inverted', madctl: 0xA0 },
  ];

  const BOARDS = [
    {
      id: 'ESP32-2432S028R', name: 'CYD 2.8" (ESP32-2432S028R)', aliases: ['2432S028R', 'CYD', 'Cheap Yellow Display'],
      chip: 'ESP32', resolution: { w: 240, h: 320 }, defaultOrientation: 'landscape',
      display: { driver: 'ili9341', bus: 'SPI', pins: { mosi: 13, miso: 12, sck: 14, cs: 15, dc: 2, bl: 21 }, invert: false, colorOrder: 'RGB', rot: '0x60', rotations: [0x00, 0x80, 0x40, 0x20, 0x60, 0xA0, 0xC0, 0xE0] },
      touch: [{ type: 'resistive', controller: 'XPT2046', bus: 'SPI', pins: { cs: 33, irq: 36 } }],
      backlight: 21, status: 'supported', popularity: 1,
      source: 'witnessmenow/ESP32-Cheap-Yellow-Display, rzeldent/platformio-espressif32-sunton, RandomNerdTutorials CYD pinout',
    },
    {
      id: 'ESP32-2432S028R-2USB', name: 'CYD 2.8" Dual-USB (CYD2USB)', aliases: ['CYD2USB', '2432S028R dual USB'],
      chip: 'ESP32', resolution: { w: 240, h: 320 }, defaultOrientation: 'landscape',
      display: { driver: 'st7789', bus: 'SPI', pins: { mosi: 13, miso: 12, sck: 14, cs: 15, dc: 2, bl: 21 }, invert: true, colorOrder: 'RGB', rot: '0x60', rotations: [0x00, 0x80, 0x40, 0x20, 0x60, 0xA0, 0xC0, 0xE0] },
      touch: [{ type: 'resistive', controller: 'XPT2046', bus: 'SPI', pins: { cs: 33, irq: 36 } }],
      backlight: 21, status: 'supported', popularity: 2,
      source: 'witnessmenow/ESP32-Cheap-Yellow-Display, rzeldent/platformio-espressif32-sunton',
    },
    {
      id: 'JC2432W328', name: 'JC2432W328 (Guition) 2.8"', aliases: ['JC2432W328', 'Guition 2.8'],
      chip: 'ESP32', resolution: { w: 240, h: 320 }, defaultOrientation: 'landscape',
      display: { driver: 'st7789', bus: 'SPI', pins: { mosi: 13, miso: 12, sck: 14, cs: 15, dc: 2, bl: 21 }, invert: true, colorOrder: 'RGB', rot: '0x60', rotations: [0x00, 0x80, 0x40, 0x20, 0x60, 0xA0, 0xC0, 0xE0] },
      touch: [{ type: 'capacitive', controller: 'CST820', bus: 'I2C', pins: { sda: 33, scl: 32, irq: 21, rst: 18 } }, { type: 'resistive', controller: 'XPT2046', bus: 'SPI', pins: { cs: 33, irq: 36 } }, { type: 'none', controller: null, bus: null, pins: {} }],
      backlight: 21, status: 'supported', popularity: 3,
      source: 'Guition JC2432W328 datasheet, rzeldent/platformio-espressif32-sunton',
    },
    {
      id: 'ESP32-2432S024', name: 'CYD 2.4" (ESP32-2432S024)', aliases: ['2432S024'],
      chip: 'ESP32', resolution: { w: 240, h: 320 }, defaultOrientation: 'landscape',
      display: { driver: 'ili9341', bus: 'SPI', pins: { mosi: 13, miso: 12, sck: 14, cs: 15, dc: 2, bl: 21 }, invert: false, colorOrder: 'RGB', rot: '0x60', rotations: [0x00, 0x80, 0x40, 0x20, 0x60, 0xA0, 0xC0, 0xE0] },
      touch: [{ type: 'none', controller: null, bus: null, pins: {} }, { type: 'resistive', controller: 'XPT2046', bus: 'SPI', pins: { cs: 33, irq: 36 } }, { type: 'capacitive', controller: 'CST820', bus: 'I2C', pins: { sda: 33, scl: 32, irq: 21, rst: 18 } }],
      backlight: 21, status: 'experimental', popularity: 4,
      source: 'witnessmenow/ESP32-Cheap-Yellow-Display (some batches ST7789)',
    },
    {
      id: 'ESP32-2432S032', name: 'CYD 3.2" (ESP32-2432S032)', aliases: ['2432S032'],
      chip: 'ESP32', resolution: { w: 240, h: 320 }, defaultOrientation: 'landscape',
      display: { driver: 'st7789', bus: 'SPI', pins: { mosi: 13, miso: 12, sck: 14, cs: 15, dc: 2, bl: 27 }, invert: true, colorOrder: 'RGB', rot: '0x60', rotations: [0x00, 0x80, 0x40, 0x20, 0x60, 0xA0, 0xC0, 0xE0] },
      touch: [{ type: 'none', controller: null, bus: null, pins: {} }, { type: 'resistive', controller: 'XPT2046', bus: 'SPI', pins: { cs: 33, irq: 36 } }, { type: 'capacitive', controller: 'CST820', bus: 'I2C', pins: { sda: 33, scl: 32, irq: 21, rst: 18 } }],
      backlight: 27, status: 'supported', popularity: 5,
      source: 'witnessmenow/ESP32-Cheap-Yellow-Display',
    },
    {
      id: 'ESP32-3248S035', name: 'CYD 3.5" (ESP32-3248S035)', aliases: ['3248S035'],
      chip: 'ESP32', resolution: { w: 320, h: 480 }, defaultOrientation: 'landscape',
      display: { driver: 'st7796', bus: 'SPI', pins: { mosi: 13, miso: 12, sck: 14, cs: 15, dc: 2, bl: 27 }, invert: false, colorOrder: 'RGB', rot: '0x60', rotations: [0x00, 0x80, 0x40, 0x20, 0x60, 0xA0, 0xC0, 0xE0] },
      touch: [{ type: 'resistive', controller: 'XPT2046', bus: 'SPI', pins: { cs: 33, irq: 36 } }, { type: 'capacitive', controller: 'GT911', bus: 'I2C', pins: { sda: 33, scl: 32, irq: 36, rst: 25 } }],
      backlight: 27, status: 'supported', popularity: 6,
      source: 'witnessmenow/ESP32-Cheap-Yellow-Display, rzeldent/platformio-espressif32-sunton',
    },
    {
      id: 'JC3248W535', name: 'JC3248W535 (Guition) 3.5" S3', aliases: ['JC3248W535', 'Guition 3.5 S3'],
      chip: 'ESP32-S3', resolution: { w: 320, h: 480 }, defaultOrientation: 'landscape',
      display: { driver: 'axs15231b', bus: 'QSPI', pins: { cs: 45, sck: 47, d0: 21, d1: 48, d2: 40, d3: 39, bl: 1 }, invert: false, colorOrder: 'RGB', rot: '0x60', rotations: [0x00, 0x80, 0x40, 0x20, 0x60, 0xA0, 0xC0, 0xE0] },
      touch: [{ type: 'capacitive', controller: 'AXS15231B', bus: 'I2C', pins: { sda: 4, scl: 8, irq: 3 } }],
      backlight: 1, status: 'experimental', popularity: 7,
      source: 'Guition JC3248W535 datasheet (QSPI not supported by current LVGL runtime)',
    },
    {
      id: 'ESP32-8048S070', name: 'CYD 7" (ESP32-8048S070)', aliases: ['8048S070', 'ESP32-8048S070'],
      chip: 'ESP32-S3', resolution: { w: 800, h: 480 }, defaultOrientation: 'landscape',
      display: { driver: 'rgb_parallel', bus: 'Parallel RGB', pins: { bl: 2 }, invert: false, colorOrder: 'RGB', rot: '0x60', rotations: [0x00, 0x80, 0x40, 0x20, 0x60, 0xA0, 0xC0, 0xE0] },
      touch: [{ type: 'capacitive', controller: 'GT911', bus: 'I2C', pins: { sda: 19, scl: 20, irq: 38, rst: 39 } }],
      backlight: 2, status: 'experimental', popularity: 8,
      source: 'witnessmenow/ESP32-Cheap-Yellow-Display (v1.1 vs v1.3 init differs)',
    },
    {
      id: 'CUSTOM', name: 'Custom board', aliases: ['custom'],
      chip: 'ESP32', resolution: { w: 320, h: 240 }, defaultOrientation: 'landscape',
      display: { driver: 'ili9341', bus: 'SPI', pins: { mosi: 23, miso: 19, sck: 18, cs: 5, dc: 16, bl: 4 }, invert: false, colorOrder: 'RGB', rot: '0x60', rotations: [0x00, 0x80, 0x40, 0x20, 0x60, 0xA0, 0xC0, 0xE0] },
      touch: [{ type: 'none', controller: null, bus: null, pins: {} }],
      backlight: 4, status: 'supported', popularity: 99,
      source: 'User-defined',
    },
  ];

  const byId = (id) => BOARDS.find((b) => b.id === id);
  const search = (q) => {
    const ql = String(q || '').toLowerCase();
    return BOARDS.filter((b) => b.id.toLowerCase().includes(ql) || b.name.toLowerCase().includes(ql) || (b.aliases || []).some((a) => a.toLowerCase().includes(ql))).sort((a, b) => a.popularity - b.popularity);
  };
  const all = () => BOARDS.slice().sort((a, b) => a.popularity - b.popularity);
  const isExperimental = (board) => board.status === 'experimental';
  const madctlLabel = (hex) => {
    const map = { 0x00: 'Portrait', 0x80: 'Portrait Inverted', 0x40: 'Landscape Inverted', 0x20: 'Mirror X', 0x60: 'Landscape', 0xA0: 'Landscape Inverted', 0xC0: 'Portrait Inverted', 0xE0: 'All inverted' };
    return map[hex] || 'Custom (0x' + hex.toString(16).toUpperCase().padStart(2, '0') + ')';
  };

  return { BOARDS, ORIENTATIONS, MADCTL, byId, search, all, isExperimental, madctlLabel };
})();
if (typeof window !== 'undefined') window.BoardRegistry = BoardRegistry;