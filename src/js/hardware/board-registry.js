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
      display: { driver: 'ili9341', bus: 'SPI', pins: { tft_mosi: 13, tft_miso: 12, tft_sck: 14, tft_cs: 15, tft_dc: 2, tft_bl: 21 }, invert: false, colorOrder: 'RGB', rot: '0x60', rotations: [0x00, 0x80, 0x40, 0x20, 0x60, 0xA0, 0xC0, 0xE0] },
      touch: [{ type: 'resistive', controller: 'XPT2046', bus: 'SPI', pins: { touch_cs: 33, touch_irq: 36 } }],
      backlight: 21, status: 'supported', popularity: 1,
      source: 'witnessmenow/ESP32-Cheap-Yellow-Display, rzeldent/platformio-espressif32-sunton, RandomNerdTutorials CYD pinout',
    },
    {
      id: 'ESP32-2432S028R-2USB', name: 'CYD 2.8" Dual-USB (CYD2USB)', aliases: ['CYD2USB', '2432S028R dual USB'],
      chip: 'ESP32', resolution: { w: 240, h: 320 }, defaultOrientation: 'landscape',
      display: { driver: 'st7789', bus: 'SPI', pins: { tft_mosi: 13, tft_miso: 12, tft_sck: 14, tft_cs: 15, tft_dc: 2, tft_bl: 21 }, invert: true, colorOrder: 'RGB', rot: '0x60', rotations: [0x00, 0x80, 0x40, 0x20, 0x60, 0xA0, 0xC0, 0xE0] },
      touch: [{ type: 'resistive', controller: 'XPT2046', bus: 'SPI', pins: { touch_cs: 33, touch_irq: 36 } }],
      backlight: 21, status: 'supported', popularity: 2,
      source: 'witnessmenow/ESP32-Cheap-Yellow-Display, rzeldent/platformio-espressif32-sunton',
    },
    {
      id: 'JC2432W328', name: 'JC2432W328 (Guition) 2.8"', aliases: ['JC2432W328', 'Guition 2.8'],
      chip: 'ESP32', resolution: { w: 240, h: 320 }, defaultOrientation: 'landscape',
      display: { driver: 'st7789', bus: 'SPI', pins: { tft_mosi: 13, tft_miso: 12, tft_sck: 14, tft_cs: 15, tft_dc: 2, tft_bl: 21 }, invert: true, colorOrder: 'RGB', rot: '0x60', rotations: [0x00, 0x80, 0x40, 0x20, 0x60, 0xA0, 0xC0, 0xE0] },
      touch: [
        { type: 'capacitive', controller: 'CST820', bus: 'I2C', pins: { touch_sda: 33, touch_scl: 32, touch_irq: 21, touch_rst: 18 } },
        { type: 'resistive', controller: 'XPT2046', bus: 'SPI', pins: { touch_cs: 33, touch_irq: 36 } },
        { type: 'none', controller: null, bus: null, pins: {} }
      ],
      backlight: 21, status: 'supported', popularity: 3,
      source: 'Guition JC2432W328 datasheet, rzeldent/platformio-espressif32-sunton',
    },
    {
      id: 'ESP32-2432S024', name: 'CYD 2.4" (ESP32-2432S024)', aliases: ['2432S024'],
      chip: 'ESP32', resolution: { w: 240, h: 320 }, defaultOrientation: 'landscape',
      display: { driver: 'ili9341', bus: 'SPI', pins: { tft_mosi: 13, tft_miso: 12, tft_sck: 14, tft_cs: 15, tft_dc: 2, tft_bl: 21 }, invert: false, colorOrder: 'RGB', rot: '0x60', rotations: [0x00, 0x80, 0x40, 0x20, 0x60, 0xA0, 0xC0, 0xE0] },
      touch: [
        { type: 'resistive', controller: 'XPT2046', bus: 'SPI', pins: { touch_cs: 33, touch_irq: 36 } },
        { type: 'none', controller: null, bus: null, pins: {} },
        { type: 'capacitive', controller: 'CST820', bus: 'I2C', pins: { touch_sda: 33, touch_scl: 32, touch_irq: 21, touch_rst: 18 } }
      ],
      backlight: 21, status: 'experimental', popularity: 4,
      source: 'witnessmenow/ESP32-Cheap-Yellow-Display (some batches ST7789)',
    },
    {
      id: 'ESP32-2432S032', name: 'CYD 3.2" (ESP32-2432S032)', aliases: ['2432S032'],
      chip: 'ESP32', resolution: { w: 240, h: 320 }, defaultOrientation: 'landscape',
      display: { driver: 'st7789', bus: 'SPI', pins: { tft_mosi: 13, tft_miso: 12, tft_sck: 14, tft_cs: 15, tft_dc: 2, tft_bl: 27 }, invert: true, colorOrder: 'RGB', rot: '0x60', rotations: [0x00, 0x80, 0x40, 0x20, 0x60, 0xA0, 0xC0, 0xE0] },
      touch: [
        { type: 'resistive', controller: 'XPT2046', bus: 'SPI', pins: { touch_cs: 33, touch_irq: 36 } },
        { type: 'none', controller: null, bus: null, pins: {} },
        { type: 'capacitive', controller: 'CST820', bus: 'I2C', pins: { touch_sda: 33, touch_scl: 32, touch_irq: 21, touch_rst: 18 } }
      ],
      backlight: 27, status: 'supported', popularity: 5,
      source: 'witnessmenow/ESP32-Cheap-Yellow-Display',
    },
    {
      id: 'ESP32-3248S035', name: 'CYD 3.5" (ESP32-3248S035)', aliases: ['3248S035'],
      chip: 'ESP32', resolution: { w: 320, h: 480 }, defaultOrientation: 'landscape',
      display: { driver: 'st7796', bus: 'SPI', pins: { tft_mosi: 13, tft_miso: 12, tft_sck: 14, tft_cs: 15, tft_dc: 2, tft_bl: 27 }, invert: false, colorOrder: 'RGB', rot: '0x60', rotations: [0x00, 0x80, 0x40, 0x20, 0x60, 0xA0, 0xC0, 0xE0] },
      touch: [
        { type: 'resistive', controller: 'XPT2046', bus: 'SPI', pins: { touch_cs: 33, touch_irq: 36 } },
        { type: 'capacitive', controller: 'GT911', bus: 'I2C', pins: { touch_sda: 33, touch_scl: 32, touch_irq: 36, touch_rst: 25 } }
      ],
      backlight: 27, status: 'supported', popularity: 6,
      source: 'witnessmenow/ESP32-Cheap-Yellow-Display, rzeldent/platformio-espressif32-sunton',
    },
    {
      id: 'NICEMCU-32S-DEV-2.8IPS', name: 'NiceMCU-32S-DEV 2.8\" IPS', aliases: ['NiceMCU', 'NiceMCU-32S-DEV_2.8IPS', 'NiceMCU 2.8 IPS'],
      chip: 'ESP32', resolution: { w: 240, h: 320 }, defaultOrientation: 'portrait',
      // GPIO12 is the data/command line here, so there is no MISO (-1). The panel and touch controller share one reset line (GPIO2).
      // The panel needs INVON, RGB order and RGB565 byte swap (the vendor firmware does the same); `defaults` applies these until the project is configured.
      display: { driver: 'st7789', bus: 'SPI', pins: { tft_mosi: 13, tft_miso: -1, tft_sck: 14, tft_cs: 15, tft_dc: 12, tft_bl: 25, tft_rst: 2 }, invert: true, colorOrder: 'RGB', rot: '0x00', rotations: [0x00, 0x80, 0x40, 0x20, 0x60, 0xA0, 0xC0, 0xE0], defaults: { bgr: 0, swap: 1, invert: 1 } },
      touch: [{ type: 'capacitive', controller: 'CST816D', bus: 'I2C', pins: { touch_sda: 33, touch_scl: 32, touch_irq: 36, touch_rst: 2 }, address: 0x15 }],
      backlight: 25, status: 'experimental', popularity: 7,
      source: 'NiceMCU-01/NiceMCU-32S-DEV_2.8IPS (include/nicemcu/board_config.h, src/nicemcu_display.cpp)',
    },
    {
      id: 'CUSTOM', name: 'Custom board', aliases: ['custom'],
      chip: 'ESP32', resolution: { w: 320, h: 240 }, defaultOrientation: 'landscape',
      display: { driver: 'ili9341', bus: 'SPI', pins: { tft_mosi: 23, tft_miso: 19, tft_sck: 18, tft_cs: 5, tft_dc: 16, tft_bl: 4 }, invert: false, colorOrder: 'RGB', rot: '0x60', rotations: [0x00, 0x80, 0x40, 0x20, 0x60, 0xA0, 0xC0, 0xE0] },
      touch: [{ type: 'none', controller: null, bus: null, pins: {} }],
      backlight: 4, status: 'supported', popularity: 99,
      source: 'User-defined',
    },
  ];

  const ALIASES = {
    'ESP32-2432S028': 'ESP32-2432S028R-2USB',
    'ESP32-2432S032C': 'ESP32-2432S032',
    'JC3248W535': 'CUSTOM',
    'ESP32-8048S070': 'CUSTOM'
  };

  const resolveId = (id) => {
    if (!id) return id;
    let resolved = id;
    while (ALIASES[resolved]) {
      resolved = ALIASES[resolved];
    }
    return resolved;
  };

  const byId = (id) => {
    const resolved = resolveId(id);
    return BOARDS.find((b) => b.id === resolved);
  };

  const search = (q) => {
    const ql = String(q || '').toLowerCase();
    return BOARDS.filter((b) => b.id.toLowerCase().includes(ql) || b.name.toLowerCase().includes(ql) || (b.aliases || []).some((a) => a.toLowerCase().includes(ql))).sort((a, b) => a.popularity - b.popularity);
  };

  const all = () => BOARDS.slice().sort((a, b) => a.popularity - b.popularity);

  const isExperimental = (board) => board.status === 'experimental';

  const madctlLabel = (hex) => {
    const h = Number(hex);
    if (h === 0x00) return 'Portrait';
    if (h === 0x60) return 'Landscape';
    if (h === 0xC0) return 'Portrait Rotated 180';
    if (h === 0xA0) return 'Landscape Rotated 180';
    if (h === 0x40 || h === 0x80 || h === 0x20) return 'Mirrored';
    return 'Custom (0x' + h.toString(16).toUpperCase().padStart(2, '0') + ')';
  };

  const studioPins = (board) => {
    const dp = board.display?.pins || {};
    const touch = board.touch || [];
    const resistive = touch.find(t => t.type === 'resistive') || {};
    const capacitive = touch.find(t => t.type === 'capacitive') || {};
    // A capacitive-only board has no SPI touch chip, so it must not claim the legacy touch_cs default (GPIO33 is its I2C SDA).
    const capOnly = !!capacitive.type && !resistive.type;
    return {
      tft_mosi: dp.tft_mosi ?? 13,
      tft_miso: dp.tft_miso ?? 12,
      tft_sck: dp.tft_sck ?? 14,
      tft_cs: dp.tft_cs ?? 15,
      tft_dc: dp.tft_dc ?? 2,
      tft_bl: dp.tft_bl ?? 21,
      ...(dp.tft_rst !== undefined ? { tft_rst: dp.tft_rst } : {}),
      touch_cs: capOnly ? null : (resistive.pins?.touch_cs ?? 33),
      touch_irq: resistive.pins?.touch_irq ?? capacitive.pins?.touch_irq ?? 36,
      touch_sda: capacitive.pins?.touch_sda ?? 33,
      touch_scl: capacitive.pins?.touch_scl ?? 32,
      rgb_r: 4, rgb_g: 16, rgb_b: 17, ldr: 34, speaker: 26, sd_cs: 5
    };
  };

  return { BOARDS, ORIENTATIONS, MADCTL, ALIASES, byId, search, all, isExperimental, madctlLabel, studioPins, resolveId };
})();
if (typeof window !== 'undefined') window.BoardRegistry = BoardRegistry;