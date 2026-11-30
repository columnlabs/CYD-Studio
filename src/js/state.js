/**
 * Project data model: defaults, presets, persistence and undo history.
 * All mutable editor state lives in `State.data` so modules stay in sync.
 */
const State = (() => {
  const data = {
    S: null,          // { scr, nodes, pages, cur }
    sel: 'scr',       // selected node id, or 'scr'
    hist: [],
    fut: [],
    zoom: 2,
    grid: 4,
    seq: 0,           // last assigned node id
    drag: null,
    play: false,
    pd: null,         // active press/drag during play mode
    PN: 'main'        // filename stem of the screen being generated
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
      text: 'Button', tc: '#ffffff', fs: 16 }
  };

  /** Inspector schema: [key, label, kind, element types]. */
  const FIELDS = [
    ['name', 'ID', 'text', 'box label button'],
    ['anim', 'Animation tag', 'text', 'box label button'],
    ['x', 'X', 'number', 'box label button'],
    ['y', 'Y', 'number', 'box label button'],
    ['w', 'Width', 'number', 'box label button'],
    ['h', 'Height', 'number', 'box label button'],
    ['text', 'Text', 'text', 'label button'],
    ['tc', 'Text color', 'color', 'label button'],
    ['fs', 'Font size', 'number', 'label button'],
    ['ta', 'Text align', 'sel:left,center,right', 'label'],
    ['bg', 'Fill', 'color', 'box button scr'],
    ['grad', 'Gradient', 'check', 'box button scr'],
    ['bg2', 'Fill 2', 'color', 'box button scr'],
    ['dir', 'Direction', 'sel:v,h', 'box button scr'],
    ['s1', 'Stop 1 %', 'number', 'box button scr'],
    ['s2', 'Stop 2 %', 'number', 'box button scr'],
    ['im', 'Image', 'file', 'image scr'],
    ['fit', 'Fit', 'sel:cover,stretch', 'image scr'],
    ['ds', 'Downscale (1-4)', 'number', 'image scr'],
    ['ev', 'Event', 'sel:none,click,press,release', 'box label button image'],
    ['act', 'Action', 'sel:none,call,goto,bounce,shake,pulse,fade-in,fade-out,toggle,slide-unlock', 'box label button image'],
    ['tgt', 'Target ID', 'text', 'box label button image'],
    ['ms', 'Duration ms', 'number', 'box label button image'],
    ['ease', 'Easing', 'sel:out,in,inout,linear,bounce', 'box label button image'],
    ['fn', 'Handler name', 'text', 'box label button image'],
    ['pd', 'Press darken %', 'number', 'box button'],
    ['tr', 'Transition', 'sel:none,slide-in-left,slide-in-right,slide-in-up,slide-in-down,cover-up,fade,zoom-in,zoom-out,morph', 'box label button image'],
    ['gl', 'Gloss %', 'number', 'box button'],
    ['gp', 'Gloss split %', 'number', 'box button'],
    ['sx', 'Shadow X', 'number', 'box button'],
    ['ss', 'Shadow spread', 'number', 'box button'],
    ['dp', 'Depth (0-5)', 'sel:0,1,2,3,4,5', 'box button image label'],
    ['tsx', 'Text shadow X', 'number', 'label'],
    ['tsy', 'Text shadow Y', 'number', 'label'],
    ['tsc', 'Text shadow color', 'color', 'label'],
    ['tso', 'Text shadow %', 'number', 'label'],
    ['r', 'Radius', 'number', 'box button'],
    ['bw', 'Border', 'number', 'box button'],
    ['bc', 'Border color', 'color', 'box button'],
    ['op', 'Opacity %', 'number', 'box button'],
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
      mk('box', 0, 20, { w: 240, h: 44, r: 0, bg: '#8fa5c9', bg2: '#4d6a9d', grad: 1,
        bw: 1, bc: '#2b4270', name: 'navbar' }),
      mk('label', 0, 32, { w: 240, h: 20, text: 'Title', ta: 'center', fs: 20, name: 'nav-title' })
    ],
    'Status bar': () => [
      mk('box', 0, 0, { w: 240, h: 20, r: 0, bg: '#2a2a2a', bg2: '#000000', grad: 1, name: 'statusbar' }),
      mk('label', 0, 4, { w: 240, h: 14, text: '9:41', ta: 'center', fs: 12, name: 'clock' })
    ]
  };

  // Depth presets: [shadow blur, shadow Y, shadow %] or
  // [text shadow X, text shadow Y, text shadow %].
  const DEPTH = [[0, 0, 0], [2, 1, 28], [4, 2, 30], [6, 3, 32], [8, 4, 34], [10, 6, 36]];
  const TEXT_DEPTH = [[0, 0, 0], [0, 1, 35], [0, 1, 55], [1, 2, 60], [1, 3, 65], [2, 4, 70]];

  const get = (id) => data.S.nodes.find((node) => node.id == id);
  const current = () => data.sel !== 'scr' && get(data.sel);
  const byName = (name) => data.S.nodes.find((node) => node.name === name);

  /** Create an element with a fresh id, defaults and any overrides. */
  const mk = (type, x, y, overrides = {}) => {
    const node = Object.assign({
      id: ++data.seq, t: type, x, y, anim: '', ev: 'none', act: 'none', tgt: '', ms: 300,
      ease: 'out', fn: '', pd: 0, gl: 0, gp: 50, tr: 'none', sx: 0, ss: 0, dp: '0'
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
      hi: track ? track.x + track.w - node.w - (node.x - track.x) : 240 - node.w - node.x,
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
    const screen = { scr: { bg: '#3b5a85', bg2: '#14243d', grad: 1, dir: 'v' }, nodes: [] };
    screen.nodes.push(
      mk('label', 0, 60, { w: 240, h: 56, text: '9:41', ta: 'center', fs: 48, name: 'time' }),
      mk('label', 0, 122, { w: 240, h: 20, text: 'Friday, November 27', ta: 'center', fs: 14,
        tc: '#c9d6ea', name: 'date' }),
      ...PRESETS['Lock slider']()
    );
    return screen;
  };

  /** Fill in fields added by later versions of the app. */
  const normalize = () => {
    const defaults = {
      ev: 'none', act: 'none', tgt: '', ms: 300, ease: 'out', fn: '', pd: 0, gl: 0, gp: 50,
      tr: 'none', sx: 0, ss: 0, dp: '0', anim: '', s1: 0, s2: 100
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
      });
    };
    fix(data.S.scr, data.S.nodes);
    (data.S.pages || []).forEach((page) => {
      if (page.scr && page.nodes) fix(page.scr, page.nodes);
    });
  };

  const init = () => {
    try {
      const saved = localStorage.getItem('cyd-studio');
      data.S = saved ? JSON.parse(saved) : createDefault();
      if (saved) data.seq = Math.max(0, ...data.S.nodes.map((node) => node.id));
    } catch {
      data.S = createDefault();
    }
    if (!data.S.pages) {
      data.S.pages = [{ name: 'home' }];
      data.S.cur = 0;
    }
    normalize();
    data.hist = [JSON.stringify(data.S)];
  };

  const commit = () => {
    const json = JSON.stringify(data.S);
    if (json !== data.hist[data.hist.length - 1]) {
      data.hist.push(json);
      data.fut = [];
      if (data.hist.length > 100) data.hist.shift();
    }
  };

  const load = (json) => {
    data.S = JSON.parse(json);
    if (!data.S.pages) {
      data.S.pages = [{ name: 'home' }];
      data.S.cur = 0;
    }
    normalize();
    data.seq = Math.max(0, ...data.S.nodes.map((node) => node.id));
    if (data.sel !== 'scr' && !get(data.sel)) data.sel = 'scr';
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

  /** Store the working screen back into the current page before switching pages. */
  const flush = () => {
    const page = data.S.pages[data.S.cur];
    page.scr = data.S.scr;
    page.nodes = data.S.nodes;
  };

  return {
    data, DEFAULTS, FIELDS, PRESETS, DEPTH, TEXT_DEPTH,
    get, current, byName, mk, effects, background, rangeFor, applyDepth,
    init, normalize, commit, load, undo, redo, select, add, duplicate, remove, moveLayer, flush
  };
})();
