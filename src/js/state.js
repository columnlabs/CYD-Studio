/**
 * Project data model: defaults, presets, persistence and undo history.
 * All mutable editor state lives in `State.data` so modules stay in sync.
 */
const State = (() => {
  const SCHEMA = 2;
  const data = {
    S: null,          // project model (schema v2)
    sel: 'scr',       // selected node id, or 'scr'
    hist: [],
    fut: [],
    zoom: 2,
    grid: 4,
    seq: 0,           // last assigned node id
    drag: null,
    play: false,
    showGrid: false,  // canvas-only pixel grid overlay
    pd: null,         // active press/drag during play mode
    PN: 'main',       // filename stem of the screen being generated
    fitMode: true,    // auto-fit artboard while the pane resizes
    clipboard: null,
    problems: []
  };

  /** Factory defaults for each element type. */
  const DEFAULTS = {
    box: { w: 80, h: 40, bg: '#ffffff', bg2: '#cccccc', grad: 0, dir: 'v', s1: 0, s2: 100,
      r: 6, bw: 0, bc: '#000000', op: 100, sw: 0, sy: 2, sc: '#000000', so: 50 },
    image: { w: 96, h: 96, im: '', fit: 'cover', q: 70, ds: 1, r: 0,
      sw: 0, sy: 2, sc: '#000000', so: 50 },
    label: { w: 100, h: 20, text: 'Label', tc: '#ffffff', fs: 16, ta: 'left',
      tsx: 0, tsy: 0, tsc: '#000000', tso: 60 },
    button: { w: 100, h: 36, bg: '#6e8fc4', bg2: '#2f5190', grad: 1, dir: 'v', s1: 0, s2: 100,
      r: 8, bw: 1, bc: '#1b2f57', op: 100, sw: 2, sy: 1, sc: '#ffffff', so: 40,
      text: 'Button', tc: '#ffffff', fs: 16 },
    slider: { w: 160, h: 16, min: 0, max: 100, val: 40,
      bg: '#d7dde6', ic: '#2563eb', kc: '#ffffff', r: 8, bw: 0, bc: '#000000', op: 100 },
    switch: { w: 56, h: 30, chk: 1,
      bg: '#c5cedb', ic: '#2563eb', kc: '#ffffff', bw: 0, bc: '#000000', op: 100 },
    checkbox: { w: 140, h: 24, text: 'Checkbox', chk: 0,
      tc: '#18202b', fs: 14, ic: '#2563eb', op: 100 },
    bar: { w: 160, h: 14, min: 0, max: 100, val: 60,
      bg: '#d7dde6', ic: '#2563eb', r: 7, bw: 0, bc: '#000000', op: 100 },
    arc: { w: 120, h: 120, min: 0, max: 100, val: 65, rot: 135, aa: 270,
      bg: '#d7dde6', ic: '#2563eb', kc: '#ffffff', bw: 0, bc: '#000000', op: 100 },
    spinner: { w: 64, h: 64, aa: 90, st: 1000,
      bg: '#d7dde6', ic: '#2563eb', op: 100 },
    dropdown: { w: 130, h: 32, opts: 'Option 1\nOption 2\nOption 3',
      bg: '#1e293b', tc: '#ffffff', fs: 14, r: 6, bw: 1, bc: '#475569', op: 100 },
    roller: { w: 110, h: 96, opts: 'Jan\nFeb\nMar\nApr\nMay',
      bg: '#1e293b', ic: '#2563eb', tc: '#ffffff', fs: 14, r: 6, bw: 1, bc: '#334155', op: 100 },
    textarea: { w: 160, h: 64, text: 'Enter text...',
      bg: '#0f172a', tc: '#e2e8f0', fs: 13, r: 6, bw: 1, bc: '#334155', op: 100 },
    chart: { w: 180, h: 100,
      bg: '#0f172a', ic: '#38bdf8', r: 6, bw: 1, bc: '#334155', op: 100 },
    line: { w: 140, h: 4, bg: '#38bdf8', op: 100 }
  };

  /** Inspector schema: [key, label, kind, element types]. */
  const FIELDS = [
    ['name', 'ID', 'text', 'box label button image slider switch checkbox bar arc spinner dropdown roller textarea chart line'],
    ['anim', 'Animation tag', 'text', 'box label button image slider switch checkbox bar arc spinner dropdown roller textarea chart line'],
    ['x', 'X', 'number', 'box label button image slider switch checkbox bar arc spinner dropdown roller textarea chart line'],
    ['y', 'Y', 'number', 'box label button image slider switch checkbox bar arc spinner dropdown roller textarea chart line'],
    ['w', 'Width', 'number', 'box label button image slider switch checkbox bar arc spinner dropdown roller textarea chart line'],
    ['h', 'Height', 'number', 'box label button image slider switch checkbox bar arc spinner dropdown roller textarea chart line'],
    ['lock', 'Lock position', 'check', 'box label button image slider switch checkbox bar arc spinner dropdown roller textarea chart line'],
    ['text', 'Text', 'text', 'label button checkbox textarea'],
    ['opts', 'Options (\\n)', 'text', 'dropdown roller'],
    ['tc', 'Text color', 'color', 'label button checkbox dropdown roller textarea'],
    ['fs', 'Font size', 'number', 'label button checkbox dropdown roller textarea'],
    ['ta', 'Text align', 'sel:left,center,right', 'label'],
    ['min', 'Min', 'number', 'slider bar arc'],
    ['max', 'Max', 'number', 'slider bar arc'],
    ['val', 'Value', 'number', 'slider bar arc'],
    ['chk', 'Checked', 'check', 'switch checkbox'],
    ['rot', 'Rotation °', 'number', 'arc'],
    ['aa', 'Arc angle ° / span', 'number', 'arc spinner'],
    ['st', 'Spin ms', 'number', 'spinner'],
    ['bg', 'Fill / track', 'color', 'box button scr slider switch bar arc spinner dropdown roller textarea chart line'],
    ['ic', 'Indicator color', 'color', 'slider switch checkbox bar arc spinner roller chart'],
    ['kc', 'Knob color', 'color', 'slider switch arc'],
    ['grad', 'Gradient', 'check', 'box button scr'],
    ['bg2', 'Fill 2', 'color', 'box button scr'],
    ['dir', 'Direction', 'sel:v,h', 'box button scr'],
    ['s1', 'Stop 1 %', 'number', 'box button scr'],
    ['s2', 'Stop 2 %', 'number', 'box button scr'],
    ['im', 'Image', 'file', 'image scr'],
    ['fit', 'Fit', 'sel:cover,stretch', 'image scr'],
    ['ds', 'Downscale (1-4)', 'number', 'image scr'],
    ['hid', 'Hidden', 'check', 'box label button image slider switch checkbox bar arc spinner'],
    ['ig', 'Ignore clicks', 'check', 'box label button image slider switch checkbox bar arc spinner'],
    ['ev', 'Event', 'sel:none,click,press,release,value-changed', 'box label button image slider switch checkbox bar arc spinner'],
    ['act', 'Action', 'sel:none,call,goto,bounce,shake,pulse,fade-in,fade-out,toggle,slide-unlock', 'box label button image slider switch checkbox bar arc spinner'],
    ['tgt', 'Target ID', 'text', 'box label button image slider switch checkbox bar arc spinner'],
    ['ms', 'Duration ms', 'number', 'box label button image slider switch checkbox bar arc spinner'],
    ['ease', 'Easing', 'sel:out,in,inout,linear,bounce', 'box label button image slider switch checkbox bar arc spinner'],
    ['fn', 'Handler name', 'text', 'box label button image slider switch checkbox bar arc spinner'],
    ['pd', 'Press darken %', 'number', 'box button'],
    ['tr', 'Transition', 'sel:none,slide-in-left,slide-in-right,slide-in-up,slide-in-down,cover-up,fade,zoom-in,zoom-out,morph', 'box label button image slider switch checkbox bar arc spinner'],
    ['gl', 'Gloss %', 'number', 'box button'],
    ['gp', 'Gloss split %', 'number', 'box button'],
    ['sx', 'Shadow X', 'number', 'box button'],
    ['ss', 'Shadow spread', 'number', 'box button'],
    ['dp', 'Depth (0-5)', 'sel:0,1,2,3,4,5', 'box button image label'],
    ['tsx', 'Text shadow X', 'number', 'label'],
    ['tsy', 'Text shadow Y', 'number', 'label'],
    ['tsc', 'Text shadow color', 'color', 'label'],
    ['tso', 'Text shadow %', 'number', 'label'],
    ['r', 'Radius', 'number', 'box button slider bar dropdown roller textarea chart'],
    ['bw', 'Border', 'number', 'box button slider switch bar arc spinner dropdown roller textarea chart'],
    ['bc', 'Border color', 'color', 'box button slider switch bar arc spinner dropdown roller textarea chart'],
    ['op', 'Opacity %', 'number', 'box button slider switch checkbox bar arc spinner dropdown roller textarea chart line'],
    ['sw', 'Shadow blur', 'number', 'box button'],
    ['sy', 'Shadow Y', 'number', 'box button'],
    ['sc', 'Shadow color', 'color', 'box button'],
    ['so', 'Shadow %', 'number', 'box button']
  ];

  /** Ready-made element groups shown in the "Presets" palette. */
  const PRESETS = {
    'Step button': () => [
      mk('button', 60, 150, { w: 120, h: 44, r: 10, bg: '#6f9be0', bg2: '#2a5bb5', s1: 50, s2: 50,
        name: 'step-btn', pd: 25, ev: 'click', act: 'bounce' })
    ],
    'Lock slider': () => [
      mk('box', 20, 250, { w: 200, h: 52, r: 10, bg: '#2c2c2c', bg2: '#0b0b0b', grad: 1,
        bw: 1, bc: '#000000', name: 'slider' }),
      mk('box', 24, 254, { w: 64, h: 42, r: 7, bg: '#f6f6f6', bg2: '#9b9b9b', grad: 1,
        name: 'unlock-knob', ev: 'press', act: 'slide-unlock', fn: 'unlock' }),
      mk('label', 104, 265, { w: 110, h: 20, text: 'slide to unlock', tc: '#b4b4b4',
        name: 'unlock-hint', anim: 'shimmer' })
    ],
    'Nav bar': () => [
      mk('box', 0, 20, { w: screenW(), h: 44, r: 0, bg: '#8fa5c9', bg2: '#4d6a9d', grad: 1,
        bw: 1, bc: '#2b4270', name: 'navbar' }),
      mk('label', 0, 32, { w: screenW(), h: 20, text: 'Title', ta: 'center', fs: 20, name: 'nav-title' })
    ],
    'Status bar': () => [
      mk('box', 0, 0, { w: screenW(), h: 20, r: 0, bg: '#2a2a2a', bg2: '#000000', grad: 1, name: 'statusbar' }),
      mk('label', 0, 4, { w: screenW(), h: 14, text: '9:41', ta: 'center', fs: 12, name: 'clock' })
    ],
    'Brightness': () => [
      mk('label', 20, 20, { w: 120, h: 20, text: 'Brightness', tc: '#ffffff', fs: 14, name: 'brightness-lbl' }),
      mk('slider', 20, 44, { w: 200, h: 16, min: 0, max: 100, val: 70, name: 'brightness', ev: 'value-changed', act: 'call', fn: 'on_brightness' })
    ],
    'Toggle row': () => [
      mk('label', 20, 20, { w: 130, h: 24, text: 'Wi-Fi', tc: '#ffffff', fs: 16, name: 'wifi-lbl' }),
      mk('switch', 164, 17, { w: 56, h: 30, chk: 1, name: 'wifi-sw', ev: 'value-changed', act: 'call', fn: 'on_wifi' })
    ],
    'Progress card': () => [
      mk('box', 20, 20, { w: 200, h: 72, r: 10, bg: '#ffffff', bg2: '#e8edf5', grad: 1, name: 'progress-card' }),
      mk('label', 32, 32, { w: 120, h: 18, text: 'Upload', tc: '#18202b', fs: 14, name: 'progress-lbl' }),
      mk('bar', 32, 56, { w: 176, h: 14, min: 0, max: 100, val: 60, name: 'progress-bar' })
    ],
    'Gauge': () => [
      mk('arc', 60, 20, { w: 120, h: 120, min: 0, max: 100, val: 68, rot: 135, aa: 270, name: 'gauge' }),
      mk('label', 60, 70, { w: 120, h: 24, text: '68%', ta: 'center', tc: '#ffffff', fs: 20, name: 'gauge-lbl' })
    ],
    'Settings list': () => [
      mk('checkbox', 20, 20, { w: 200, h: 24, text: 'Notifications', chk: 1, tc: '#ffffff', name: 'opt-notify', ev: 'value-changed', act: 'call', fn: 'on_notify' }),
      mk('checkbox', 20, 54, { w: 200, h: 24, text: 'Dark mode', chk: 0, tc: '#ffffff', name: 'opt-dark', ev: 'value-changed', act: 'call', fn: 'on_dark' }),
      mk('checkbox', 20, 88, { w: 200, h: 24, text: 'Auto-lock', chk: 1, tc: '#ffffff', name: 'opt-lock', ev: 'value-changed', act: 'call', fn: 'on_lock' })
    ]
  };

  // Depth presets: [shadow blur, shadow Y, shadow %] or
  // [text shadow X, text shadow Y, text shadow %].
  const DEPTH = [[0, 0, 0], [2, 1, 28], [4, 2, 30], [6, 3, 32], [8, 4, 34], [10, 6, 36]];
  const TEXT_DEPTH = [[0, 0, 0], [0, 1, 35], [0, 1, 55], [1, 2, 60], [1, 3, 65], [2, 4, 70]];

  const get = (id) => data.S.nodes.find((node) => node.id == id);
  const current = () => data.sel !== 'scr' && get(data.sel);
  const byName = (name) => data.S.nodes.find((node) => node.name === name);
  const screenW = () => (data.S && data.S.orient === 'portrait') ? 240 : 320;
  const screenH = () => (data.S && data.S.orient === 'portrait') ? 320 : 240;
  const isLandscape = () => !data.S || data.S.orient !== 'portrait';

  /** Create an element with a fresh id, defaults and any overrides. */
  const mk = (type, x, y, overrides = {}) => {
    const node = Object.assign({
      id: ++data.seq, t: type, x, y, anim: '', ev: 'none', act: 'none', tgt: '', ms: 300,
      ease: 'out', fn: '', pd: 0, gl: 0, gp: 50, tr: 'none', sx: 0, ss: 0, dp: '0',
      hid: 0, ig: 0
    }, DEFAULTS[type], overrides);
    node.name = node.name || type + node.id;
    return node;
  };

  /** Effective fill: a gloss override turns a flat fill into a vertical gradient. */
  const effects = (node) => node.gl > 0
    ? { grad: 1, dir: 'v', bg: Utils.mixc(node.bg, 255, node.gl),
        bg2: Utils.mixc(node.bg, 0, node.gl * 0.45), s1: node.gp || 50, s2: node.gp || 50 }
    : { grad: node.grad, dir: node.dir, bg: node.bg, bg2: node.bg2,
        s1: node.s1 ?? 0, s2: node.s2 ?? 100 };

  const background = (node) => {
    const e = effects(node);
    return e.grad
      ? `linear-gradient(${e.dir === 'h' ? 'to right' : 'to bottom'},${e.bg} ${e.s1}%,${e.bg2} ${e.s2}%)`
      : e.bg;
  };

  /** Horizontal travel available to a slide-to-unlock knob. */
  const rangeFor = (node) => {
    const track = data.S.nodes.find((n) =>
      n !== node && n.t === 'box' && n.x <= node.x && n.y <= node.y &&
      n.x + n.w >= node.x + node.w && n.y + n.h >= node.y + node.h
    );
    return {
      lo: node.x,
      hi: track ? track.x + track.w - node.w - (node.x - track.x) : screenW() - node.w - node.x,
      hint: data.S.nodes.find((n) => n.anim === 'shimmer')
    };
  };

  const applyDepth = (node) => {
    const level = +node.dp || 0;
    if (node.t === 'label') {
      [node.tsx, node.tsy, node.tso] = TEXT_DEPTH[level];
    } else {
      [node.sw, node.sy, node.so] = DEPTH[level];
      node.sx = 0;
      node.ss = 0;
    }
  };

  const createDefault = () => {
    data.seq = 0;
    const S = {
      orient: 'landscape',
      scr: { bg: '#111827', bg2: '#1f2937', grad: 1, dir: 'v', s1: 0, s2: 100 },
      nodes: [],
      pages: [],
      cur: 0
    };
    S.nodes.push(
      mk('box', 0, 0, { w: 320, h: 36, r: 0, bg: '#1f2937', bg2: '#111827', grad: 1, dir: 'v', bw: 0, name: 'header' }),
      mk('label', 12, 9, { w: 180, h: 20, text: 'ESP32 System Monitor', tc: '#f4f4f5', fs: 16, ta: 'left', name: 'title' }),
      mk('label', 248, 10, { w: 60, h: 16, text: 'Wi-Fi OK', tc: '#f59e0b', fs: 12, ta: 'right', name: 'wifi_status' }),
      mk('arc', 24, 64, { w: 112, h: 112, min: 0, max: 100, val: 42, rot: 135, aa: 270, bg: '#374151', ic: '#f59e0b', kc: '#f4f4f5', bw: 0, name: 'temp_gauge' }),
      mk('label', 24, 108, { w: 112, h: 24, text: '42°C', ta: 'center', tc: '#f4f4f5', fs: 20, name: 'temp_value' }),
      mk('label', 24, 182, { w: 112, h: 16, text: 'CPU Temperature', ta: 'center', tc: '#a1a1aa', fs: 12, name: 'temp_label' }),
      mk('label', 168, 78, { w: 120, h: 16, text: 'Display brightness', tc: '#a1a1aa', fs: 12, ta: 'left', name: 'brightness_label' }),
      mk('slider', 168, 102, { w: 128, h: 14, min: 0, max: 100, val: 70, bg: '#374151', ic: '#f59e0b', kc: '#f4f4f5', r: 7, name: 'brightness', ev: 'value-changed', act: 'call', fn: 'on_brightness' }),
      mk('label', 168, 126, { w: 128, h: 16, text: '70%', tc: '#f4f4f5', fs: 12, ta: 'right', name: 'brightness_value' })
    );
    S.pages = [{ name: 'main', scr: S.scr, nodes: S.nodes }];
    return S;
  };

  /** Fill in fields added by later versions of the app. */
  const defaultBoard = () => ({
    profile: 'ESP32-2432S028R', controller: 'ili9341', rot: '0x80', bgr: 1, swap: 1,
    touch: 'resistive', backlightPin: 21, calibration: false,
    width: 320, height: 240, peripherals: [], pins: {}
  });

  const defaultSettings = () => ({
    appName: 'CYD App', version: '1.0.0', timezone: 'UTC', boot: 'app', theme: 'dark',
    wifi: { ssid: '', password: '', includeInExport: false },
    autosave: true, formatOnSave: false, fontSize: 12.5
  });

  const defaultStyles = () => ({
    tokens: {
      background: '#111827', surface: '#1f2937', primary: '#f59e0b', text: '#f4f4f5',
      muted: '#a1a1aa', danger: '#ef4444', radius: 8, font: 'Montserrat', spacing: 8
    },
    styles: {}
  });



  /** Convert pre-v2 projects into the v2 shape without losing any data. */
  const migrate = () => {
    const S = data.S;
    if (!S || typeof S !== 'object') return;
    const from = Number(S.schema) || 1;

    // v1 -> v2: project model gains files, board config, style tokens.
    if (from < 2) {
      S.schema = 2;
      if (!S.name) S.name = 'Untitled project';
      if (!S.version) S.version = '1.0.0';
      if (!S.board || typeof S.board !== 'object') S.board = defaultBoard();
      if (!S.settings || typeof S.settings !== 'object') S.settings = defaultSettings();
      if (!S.styles || typeof S.styles !== 'object') S.styles = defaultStyles();

      if (!S.files || typeof S.files !== 'object') {
        S.files = {};
        const ufiles = (S.ufiles && typeof S.ufiles === 'object') ? S.ufiles : {};
        for (const [name, content] of Object.entries(ufiles)) {
          if (typeof content !== 'string') continue;
          S.files[name] = { owner: name === 'app.py' ? 'hybrid' : 'user', content, lang: 'python' };
        }
      }

    }
    S.schema = SCHEMA;
  };


  const normalize = () => {
    migrate();
    if (!data.S.orient) data.S.orient = 'portrait'; // preserve legacy 240x320 projects
    if (!data.S.ufiles || typeof data.S.ufiles !== 'object') data.S.ufiles = {};
    const defaults = {
      ev: 'none', act: 'none', tgt: '', ms: 300, ease: 'out', fn: '', pd: 0, gl: 0, gp: 50,
      tr: 'none', sx: 0, ss: 0, dp: '0', anim: '', s1: 0, s2: 100, hid: 0, ig: 0
    };
    const fix = (scr, nodes) => {
      scr.s1 ??= 0; scr.s2 ??= 100; scr.q ??= 60; scr.ds ??= 2;
      scr.dir ??= 'v'; scr.fit ??= 'cover';
      nodes.forEach((node) => {
        for (const key in defaults) node[key] ??= defaults[key];
        if (node.t === 'image') {
          node.q ??= 70; node.ds ??= 1; node.r ??= 0; node.fit ??= 'cover';
          node.sw ??= 0; node.sy ??= 2; node.sc ??= '#000000'; node.so ??= 50;
        }
        if (node.t === 'label') {
          node.tsx ??= 0; node.tsy ??= 0; node.tsc ??= '#000000'; node.tso ??= 60;
        }
        if (node.t === 'slider' || node.t === 'bar' || node.t === 'arc') {
          node.min ??= 0; node.max ??= 100; node.val ??= 50;
        }
        if (node.t === 'slider' || node.t === 'switch' || node.t === 'bar' || node.t === 'arc' || node.t === 'spinner') {
          node.bg ??= '#d7dde6'; node.op ??= 100;
        }
        if (node.t === 'slider' || node.t === 'switch' || node.t === 'checkbox' || node.t === 'bar' || node.t === 'arc' || node.t === 'spinner') {
          node.ic ??= '#2563eb';
        }
        if (node.t === 'slider' || node.t === 'switch' || node.t === 'arc') {
          node.kc ??= '#ffffff';
        }
        if (node.t === 'switch' || node.t === 'checkbox') {
          node.chk ??= 0;
        }
        if (node.t === 'arc') { node.rot ??= 135; node.aa ??= 270; }
        if (node.t === 'spinner') { node.aa ??= 90; node.st ??= 1000; }
        if (node.t === 'slider' || node.t === 'bar') { node.r ??= 8; }
        if (node.t === 'slider' || node.t === 'switch' || node.t === 'bar' || node.t === 'arc' || node.t === 'spinner') {
          node.bw ??= 0; node.bc ??= '#000000';
        }
        if (node.t === 'checkbox') {
          node.text ??= 'Checkbox'; node.tc ??= '#18202b'; node.fs ??= 14;
        }
      });
    };
    fix(data.S.scr, data.S.nodes);
    (data.S.pages || []).forEach((page) => {
      if (page.scr && page.nodes) fix(page.scr, page.nodes);
    });
  };

  const init = () => {
    // Projects module manages persistence; start with an in-memory default.
    data.S = createDefault();
    if (!data.S.pages) {
      data.S.pages = [{ name: 'home' }];
      data.S.cur = 0;
    }
    normalize();
    data.seq = Math.max(0, ...data.S.nodes.map((node) => node.id));
    data.hist = [JSON.stringify(data.S)];
    data.fut = [];
    if (typeof VFS !== 'undefined' && VFS.syncFromState) VFS.syncFromState();
  };

  const commit = () => {
    const json = JSON.stringify(data.S);
    if (json !== data.hist[data.hist.length - 1]) {
      data.hist.push(json);
      data.fut = [];
      if (data.hist.length > 100) data.hist.shift();
      if (typeof Toolbar !== 'undefined' && Toolbar.syncSelection) Toolbar.syncSelection();
      if (typeof Store !== 'undefined' && typeof Projects !== 'undefined' && Projects.currentId && Projects.captureProject) {
        Store.setDraft(Projects.currentId, Projects.captureProject());
      }
      // Views normally autosave from Canvas.render; this catches model edits
      // made by panels that only call commit().
      if (typeof Projects !== 'undefined' && Projects.scheduleAutosave) Projects.scheduleAutosave();
    }
  };

  const load = (json) => {
    data.S = JSON.parse(json);
    if (data.sel !== 'scr' && !get(data.sel)) data.sel = 'scr';
    if (typeof VFS !== 'undefined' && VFS.syncFromState) VFS.syncFromState();
    Canvas.render();
    Inspector.render();
  };

  const undo = () => {
    if (data.hist.length > 1) {
      data.fut.push(data.hist.pop());
      load(data.hist[data.hist.length - 1]);
    }
  };

  const redo = () => {
    if (data.fut.length) {
      const json = data.fut.pop();
      data.hist.push(json);
      load(json);
    }
  };

  const select = (id) => {
    data.sel = id;
    Canvas.render();
    Inspector.render();
  };

  const add = (node) => {
    data.S.nodes.push(node);
    select(node.id);
    commit();
  };

  const duplicate = () => {
    const node = data.sel !== 'scr' && get(data.sel);
    if (!node) return;
    add(Object.assign({}, node, { id: ++data.seq, name: node.name + '-copy', x: node.x + 8, y: node.y + 8 }));
  };

  const remove = () => {
    if (data.sel === 'scr') return;
    data.S.nodes = data.S.nodes.filter((node) => node.id != data.sel);
    data.sel = 'scr';
    Canvas.render();
    Inspector.render();
    commit();
  };

  const moveLayer = (direction) => {
    const from = data.S.nodes.findIndex((node) => node.id === data.sel);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= data.S.nodes.length) return;
    [data.S.nodes[from], data.S.nodes[to]] = [data.S.nodes[to], data.S.nodes[from]];
    Canvas.render();
    commit();
  };

  /** Align the selected element to the screen. */
  const align = (kind) => {
    const node = current();
    if (!node) return;
    const W = screenW(), H = screenH();

    if (kind === 'left') node.x = 0;
    else if (kind === 'hcenter') node.x = Math.round((W - node.w) / 2);
    else if (kind === 'right') node.x = W - node.w;
    else if (kind === 'top') node.y = 0;
    else if (kind === 'vcenter') node.y = Math.round((H - node.h) / 2);
    else if (kind === 'bottom') node.y = H - node.h;
    else if (kind === 'center') {
      node.x = Math.round((W - node.w) / 2);
      node.y = Math.round((H - node.h) / 2);
    } else return;

    node.x = Math.max(0, Math.min(W - Math.min(node.w, W), node.x));
    node.y = Math.max(0, Math.min(H - Math.min(node.h, H), node.y));
    Canvas.render();
    Inspector.render();
    commit();
  };

  const setOrientation = (orient) => {
    const next = orient === 'portrait' ? 'portrait' : 'landscape';
    if (data.S.orient === next) return;
    data.S.orient = next;
    Canvas.render();
    Inspector.render();
    commit();
  };

  const toggleOrientation = () => setOrientation(isLandscape() ? 'portrait' : 'landscape');

  /** Store the working screen back into the current page before switching pages. */
  const flush = () => {
    if (!data.S.pages) data.S.pages = [{ name: 'main', scr: data.S.scr, nodes: data.S.nodes }];
    if (data.S.cur == null || !data.S.pages[data.S.cur]) data.S.cur = 0;
    const page = data.S.pages[data.S.cur];
    page.scr = data.S.scr;
    page.nodes = data.S.nodes;
  };

  return {
    SCHEMA, data, DEFAULTS, FIELDS, PRESETS, DEPTH, TEXT_DEPTH,
    get, current, byName, mk, effects, background, rangeFor, applyDepth,
    screenW, screenH, isLandscape, setOrientation, toggleOrientation, createDefault, defaultBoard,
    init, normalize, migrate, commit, load, undo, redo, select, add, duplicate, remove, moveLayer, align, flush,

  };
})();
