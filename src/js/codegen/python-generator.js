/**
 * Generates the MicroPython project: one file per screen plus ui.py, fx.py,
 * media.py, app.py, main.py, lv_config.py and assets.py.
 */
const PythonCodegen = (() => {
  const { pid, hx, fnt, dk } = Utils;
  const J = JSON.stringify;

  /** Unique local variable name for an element (duplicate IDs get a suffix). */
  const variableFor = (node, index) =>
    'w_' + pid(node.name) +
    (State.data.S.nodes.some((other, i) => i < index && pid(other.name) === pid(node.name)) ? '_' + index : '');

  /** Append the wire(ids, H) function to an accumulating list of code lines. */
  const wireCode = (lines) => {
    const L = (line) => lines.push('    ' + line);
    lines.push('', 'def wire(ids, H=None):', '    # attach events, animations and handlers');

    State.data.S.nodes.forEach((node) => {
      const ref = `ids[${J(node.name)}]`;

      if (node.anim === 'shimmer' || node.anim === 'pulse') L(`idle(${ref})`);

      if (node.pd && (node.t === 'box' || node.t === 'button')) {
        const e = State.effects(node);
        L(`${ref}.set_style_bg_color(lv.color_hex(${hx(dk(e.bg, node.pd))}), lv.STATE.PRESSED)`);
        if (e.grad) {
          L(`${ref}.set_style_bg_grad_color(lv.color_hex(${hx(dk(e.bg2, node.pd))}), lv.STATE.PRESSED)`);
        }
      }

      if (node.act === 'slide-unlock') {
        const range = State.rangeFor(node);
        const hint = range.hint ? `ids[${J(range.hint.name)}]` : 'None';
        L(`unlock(${ref}, ${range.lo}, ${range.hi}, ${hint}, lambda: call(H, ${J(node.fn || 'unlock')}, ids))`);
      } else if (node.ev !== 'none' && node.act !== 'none') {
        const target = node.tgt && State.byName(node.tgt) ? `ids[${J(node.tgt)}]` : ref;
        const event = { click: 'CLICKED', press: 'PRESSED', release: 'RELEASED', 'value-changed': 'VALUE_CHANGED' }[node.ev];
        const action = node.act === 'goto'
          ? `ui.display(${J(node.tgt)}, ${J(node.tr || 'none')}, ${node.ms}, ${J(node.ease)})`
          : node.act === 'call'
            ? `call(H, ${J(node.fn || node.name)}, ids)`
            : `play(${J(node.act)}, ${target}, ${node.ms}, ${J(node.ease)})`;
        if (event !== 'VALUE_CHANGED') L(`${ref}.add_flag(lv.obj.FLAG.CLICKABLE)`);
        L(`${ref}.add_event_cb(lambda e: ${action}, lv.EVENT.${event}, None)`);
      }
    });

    L('pass');
  };

  /** Generate build(scr) for the current working screen. */
  const screenCode = () => {
    const lines = ['def build(scr):', '    ids = {}', '    keep = []'];
    const L = (line) => lines.push('    ' + line);

    const styleProperties = (name, node, screen) => {
      const e = Object.assign({}, node, State.effects(node));
      L(`${name}.set_style_bg_color(lv.color_hex(${hx(e.bg)}), 0)`);
      L(`${name}.set_style_bg_opa(255, 0)`);
      if (e.grad) {
        L(`${name}.set_style_bg_grad_color(lv.color_hex(${hx(e.bg2)}), 0)`);
        L(`${name}.set_style_bg_grad_dir(lv.GRAD_DIR.${e.dir === 'h' ? 'HOR' : 'VER'}, 0)`);
        L(`${name}.set_style_bg_main_stop(${Math.round((e.s1 ?? 0) * 2.55)}, 0)`);
        L(`${name}.set_style_bg_grad_stop(${Math.max(
          Math.round((e.s1 ?? 0) * 2.55) + 1,
          Math.round((e.s2 ?? 100) * 2.55)
        )}, 0)`);
      }
      if (screen) return; // screen objects do not carry radius/border/shadow styles

      L(`${name}.set_style_radius(${e.r}, 0)`);
      L(`${name}.set_style_border_width(${e.bw}, 0)`);
      if (e.bw) L(`${name}.set_style_border_color(lv.color_hex(${hx(e.bc)}), 0)`);
      if (e.op < 100) L(`${name}.set_style_opa(${Math.round(e.op * 2.55)}, 0)`);
      if (e.sw) {
        L(`${name}.set_style_shadow_color(lv.color_hex(${hx(e.sc)}), 0)`);
        L(`${name}.set_style_shadow_opa(${Math.round(e.so * 2.55)}, 0)`);
        L(`${name}.set_style_shadow_offset_y(${e.sy}, 0)`);
        L(`${name}.set_style_shadow_width(${e.sw}, 0)`);
        if (e.sx) L(`${name}.set_style_shadow_offset_x(${e.sx}, 0)`);
        if (e.ss) L(`${name}.set_style_shadow_spread(${e.ss}, 0)`);
      }
    };

    // Identical style property lists are deduplicated into shared lv.style_t objects.
    const styles = {};
    let styleCount = 0;
    const shared = (name, properties) => {
      const key = properties.join('|');
      if (!styles[key]) {
        const style = 's' + (++styleCount);
        styles[key] = style;
        L(`${style} = lv.style_t()`);
        L(`${style}.init()`);
        properties.forEach((property) => L(`${style}.set_${property}`));
        L(`keep.append(${style})`);
      }
      L(`${name}.add_style(${styles[key]}, 0)`);
    };

    const style = (name, node, screen) => {
      const from = lines.length;
      styleProperties(name, node, screen);
      shared(name, lines.splice(from).map((line) =>
        line.trim().replace(/^\w+\.set_style_(\w+)\((.*), 0\)$/, '$1($2)')
      ));
    };

    const text = (name, node, align) => {
      L(`${name}.set_text(${J(node.text)})`);
      shared(name, [
        `text_color(lv.color_hex(${hx(node.tc)}))`,
        `text_font(lv.font_montserrat_${fnt(node.fs)})`
      ].concat(align ? [`text_align(lv.TEXT_ALIGN.${align})`] : []));
    };

    const image = (name, w, h, x, y, asset, ds, radius, node) => {
      L('');
      L(`${name} = image(scr, ${J(asset.replace(/\W+/g, '_'))}, ${x}, ${y}, ${w}, ${h}, ${ds || 1}, keep)`);
      if (radius) L(`${name}.set_style_radius(${radius}, 0)`);
      if (node && node.sw) {
        shared(name, [
          `shadow_color(lv.color_hex(${hx(node.sc)}))`,
          `shadow_opa(${Math.round(node.so * 2.55)})`,
          `shadow_offset_x(${node.sx || 0})`,
          `shadow_offset_y(${node.sy})`,
          `shadow_width(${node.sw})`,
          `shadow_spread(${node.ss || 0})`
        ]);
      }
    };

    const S = State.data.S;
    const W = State.screenW(), H = State.screenH();
    style('scr', S.scr, true);
    if (S.scr.im) image('bg', W, H, 0, 0, State.data.PN + '_bg', S.scr.ds || 2);

    S.nodes.forEach((node, index) => {
      const name = variableFor(node, index);
      L('');
      L(`# ${node.name} (${node.t})`);

      if (node.t === 'image') {
        if (node.im) {
          image(name, node.w, node.h, node.x, node.y,
            State.data.PN + '_' + node.name, node.ds || 1, node.r, node);
        } else {
          L(`${name} = None`);
        }
      } else if (node.t === 'label') {
        if (node.tsx || node.tsy) {
          const shadow = name + '_shadow';
          L(`${shadow} = lv.label(scr)`);
          text(shadow, Object.assign({}, node, { tc: node.tsc }), node.ta.toUpperCase());
          L(`${shadow}.set_pos(${node.x + node.tsx}, ${node.y + node.tsy})`);
          L(`${shadow}.set_width(${node.w})`);
          if (node.tso < 100) L(`${shadow}.set_style_text_opa(${Math.round(node.tso * 2.55)}, 0)`);
          L(`ids[${J(node.name + '_shadow')}] = ${shadow}`);
        }
        L(`${name} = lv.label(scr)`);
        text(name, node, node.ta.toUpperCase());
        L(`${name}.set_pos(${node.x}, ${node.y})`);
        L(`${name}.set_width(${node.w})`);
      } else if (node.t === 'slider') {
        L(`${name} = lv.slider(scr)`);
        L(`${name}.set_pos(${node.x}, ${node.y})`);
        L(`${name}.set_size(${node.w}, ${node.h})`);
        L(`${name}.set_range(${node.min ?? 0}, ${node.max ?? 100})`);
        L(`${name}.set_value(${node.val ?? 0}, False)`);
        L(`${name}.set_style_bg_color(lv.color_hex(${hx(node.bg || '#d7dde6')}), lv.PART.MAIN)`);
        L(`${name}.set_style_bg_color(lv.color_hex(${hx(node.ic || '#2563eb')}), lv.PART.INDICATOR)`);
        L(`${name}.set_style_bg_color(lv.color_hex(${hx(node.kc || '#ffffff')}), lv.PART.KNOB)`);
        L(`${name}.set_style_radius(${node.r ?? 8}, lv.PART.MAIN)`);
        L(`${name}.set_style_radius(${node.r ?? 8}, lv.PART.INDICATOR)`);
        if (node.bw) {
          L(`${name}.set_style_border_width(${node.bw}, lv.PART.MAIN)`);
          L(`${name}.set_style_border_color(lv.color_hex(${hx(node.bc || '#000000')}), lv.PART.MAIN)`);
        }
        if ((node.op ?? 100) < 100) L(`${name}.set_style_opa(${Math.round((node.op ?? 100) * 2.55)}, 0)`);
      } else if (node.t === 'switch') {
        L(`${name} = lv.switch(scr)`);
        L(`${name}.set_pos(${node.x}, ${node.y})`);
        L(`${name}.set_size(${node.w}, ${node.h})`);
        if (node.chk) L(`${name}.add_state(lv.STATE.CHECKED)`);
        L(`${name}.set_style_bg_color(lv.color_hex(${hx(node.bg || '#c5cedb')}), lv.PART.MAIN)`);
        L(`${name}.set_style_bg_color(lv.color_hex(${hx(node.ic || '#2563eb')}), lv.PART.INDICATOR | lv.STATE.CHECKED)`);
        L(`${name}.set_style_bg_color(lv.color_hex(${hx(node.kc || '#ffffff')}), lv.PART.KNOB)`);
        if (node.bw) {
          L(`${name}.set_style_border_width(${node.bw}, lv.PART.MAIN)`);
          L(`${name}.set_style_border_color(lv.color_hex(${hx(node.bc || '#000000')}), lv.PART.MAIN)`);
        }
        if ((node.op ?? 100) < 100) L(`${name}.set_style_opa(${Math.round((node.op ?? 100) * 2.55)}, 0)`);
      } else if (node.t === 'checkbox') {
        L(`${name} = lv.checkbox(scr)`);
        L(`${name}.set_pos(${node.x}, ${node.y})`);
        L(`${name}.set_text(${J(node.text || 'Checkbox')})`);
        if (node.chk) L(`${name}.add_state(lv.STATE.CHECKED)`);
        L(`${name}.set_style_text_color(lv.color_hex(${hx(node.tc || '#18202b')}), 0)`);
        L(`${name}.set_style_text_font(lv.font_montserrat_${fnt(node.fs || 14)}, 0)`);
        L(`${name}.set_style_bg_color(lv.color_hex(${hx(node.ic || '#2563eb')}), lv.PART.INDICATOR | lv.STATE.CHECKED)`);
        L(`${name}.set_style_border_color(lv.color_hex(${hx(node.ic || '#2563eb')}), lv.PART.INDICATOR | lv.STATE.CHECKED)`);
        if ((node.op ?? 100) < 100) L(`${name}.set_style_opa(${Math.round((node.op ?? 100) * 2.55)}, 0)`);
      } else if (node.t === 'bar') {
        L(`${name} = lv.bar(scr)`);
        L(`${name}.set_pos(${node.x}, ${node.y})`);
        L(`${name}.set_size(${node.w}, ${node.h})`);
        L(`${name}.set_range(${node.min ?? 0}, ${node.max ?? 100})`);
        L(`${name}.set_value(${node.val ?? 0}, False)`);
        L(`${name}.set_style_bg_color(lv.color_hex(${hx(node.bg || '#d7dde6')}), lv.PART.MAIN)`);
        L(`${name}.set_style_bg_color(lv.color_hex(${hx(node.ic || '#2563eb')}), lv.PART.INDICATOR)`);
        L(`${name}.set_style_radius(${node.r ?? 8}, lv.PART.MAIN)`);
        L(`${name}.set_style_radius(${node.r ?? 8}, lv.PART.INDICATOR)`);
        if (node.bw) {
          L(`${name}.set_style_border_width(${node.bw}, lv.PART.MAIN)`);
          L(`${name}.set_style_border_color(lv.color_hex(${hx(node.bc || '#000000')}), lv.PART.MAIN)`);
        }
        if ((node.op ?? 100) < 100) L(`${name}.set_style_opa(${Math.round((node.op ?? 100) * 2.55)}, 0)`);
      } else if (node.t === 'arc') {
        L(`${name} = lv.arc(scr)`);
        L(`${name}.set_pos(${node.x}, ${node.y})`);
        L(`${name}.set_size(${node.w}, ${node.h})`);
        L(`${name}.set_range(${node.min ?? 0}, ${node.max ?? 100})`);
        L(`${name}.set_value(${node.val ?? 0})`);
        L(`${name}.set_bg_angles(0, ${node.aa ?? 270})`);
        L(`${name}.set_rotation(${node.rot ?? 135})`);
        L(`${name}.set_style_arc_color(lv.color_hex(${hx(node.bg || '#d7dde6')}), lv.PART.MAIN)`);
        L(`${name}.set_style_arc_color(lv.color_hex(${hx(node.ic || '#2563eb')}), lv.PART.INDICATOR)`);
        L(`${name}.set_style_bg_color(lv.color_hex(${hx(node.kc || '#ffffff')}), lv.PART.KNOB)`);
        if (node.bw) {
          L(`${name}.set_style_arc_width(${Math.max(2, node.bw * 2)}, lv.PART.MAIN)`);
          L(`${name}.set_style_arc_width(${Math.max(2, node.bw * 2)}, lv.PART.INDICATOR)`);
        }
        if ((node.op ?? 100) < 100) L(`${name}.set_style_opa(${Math.round((node.op ?? 100) * 2.55)}, 0)`);
      } else if (node.t === 'spinner') {
        L(`${name} = lv.spinner(scr)`);
        L(`${name}.set_pos(${node.x}, ${node.y})`);
        L(`${name}.set_size(${node.w}, ${node.h})`);
        L(`${name}.set_anim_params(${node.st ?? 1000}, ${node.aa ?? 90})`);
        L(`${name}.set_style_arc_color(lv.color_hex(${hx(node.bg || '#d7dde6')}), lv.PART.MAIN)`);
        L(`${name}.set_style_arc_color(lv.color_hex(${hx(node.ic || '#2563eb')}), lv.PART.INDICATOR)`);
        if ((node.op ?? 100) < 100) L(`${name}.set_style_opa(${Math.round((node.op ?? 100) * 2.55)}, 0)`);
      } else if (node.t === 'dropdown') {
        L(`${name} = lv.dropdown(scr)`);
        L(`${name}.set_pos(${node.x}, ${node.y})`);
        L(`${name}.set_size(${node.w}, ${node.h})`);
        L(`${name}.set_options(${J(String(node.opts || 'Option 1\\nOption 2').replace(/\\n/g, '\n'))})`);
        L(`${name}.set_style_bg_color(lv.color_hex(${hx(node.bg || '#1e293b')}), 0)`);
        L(`${name}.set_style_text_color(lv.color_hex(${hx(node.tc || '#ffffff')}), 0)`);
      } else if (node.t === 'roller') {
        L(`${name} = lv.roller(scr)`);
        L(`${name}.set_pos(${node.x}, ${node.y})`);
        L(`${name}.set_size(${node.w}, ${node.h})`);
        L(`${name}.set_options(${J(String(node.opts || 'Jan\\nFeb\\nMar').replace(/\\n/g, '\n'))}, lv.roller.MODE.NORMAL)`);
        L(`${name}.set_style_bg_color(lv.color_hex(${hx(node.bg || '#1e293b')}), lv.PART.MAIN)`);
        L(`${name}.set_style_bg_color(lv.color_hex(${hx(node.ic || '#2563eb')}), lv.PART.SELECTED)`);
        L(`${name}.set_style_text_color(lv.color_hex(${hx(node.tc || '#ffffff')}), 0)`);
      } else if (node.t === 'textarea') {
        L(`${name} = lv.textarea(scr)`);
        L(`${name}.set_pos(${node.x}, ${node.y})`);
        L(`${name}.set_size(${node.w}, ${node.h})`);
        L(`${name}.set_text(${J(node.text || '')})`);
        L(`${name}.set_style_bg_color(lv.color_hex(${hx(node.bg || '#0f172a')}), 0)`);
        L(`${name}.set_style_text_color(lv.color_hex(${hx(node.tc || '#e2e8f0')}), 0)`);
      } else if (node.t === 'chart') {
        L(`${name} = lv.chart(scr)`);
        L(`${name}.set_pos(${node.x}, ${node.y})`);
        L(`${name}.set_size(${node.w}, ${node.h})`);
        L(`${name}.set_type(lv.chart.TYPE.LINE)`);
        L(`${name}.set_style_bg_color(lv.color_hex(${hx(node.bg || '#0f172a')}), 0)`);
        L(`${name}_ser = ${name}.add_series(lv.color_hex(${hx(node.ic || '#38bdf8')}), lv.chart.AXIS.PRIMARY_Y)`);
        L(`${name}.set_next_value(${name}_ser, 30)`);
        L(`${name}.set_next_value(${name}_ser, 65)`);
        L(`${name}.set_next_value(${name}_ser, 45)`);
      } else if (node.t === 'line') {
        L(`${name} = lv.obj(scr)`);
        L(`${name}.set_pos(${node.x}, ${node.y})`);
        L(`${name}.set_size(${node.w}, ${node.h})`);
        L(`${name}.remove_flag(lv.obj.FLAG.SCROLLABLE)`);
        L(`${name}.set_style_bg_color(lv.color_hex(${hx(node.bg || '#38bdf8')}), 0)`);
        L(`${name}.set_style_bg_opa(255, 0)`);
        L(`${name}.set_style_border_width(0, 0)`);
      } else {
        L(`${name} = lv.obj(scr)`);
        L(`${name}.set_pos(${node.x}, ${node.y})`);
        L(`${name}.set_size(${node.w}, ${node.h})`);
        L(`${name}.remove_flag(lv.obj.FLAG.SCROLLABLE)`);
        L(`${name}.set_style_pad_all(0, 0)`);
        style(name, node);
        if (node.t === 'button') {
          L(`${name}t = lv.label(${name})`);
          text(name + 't', node);
          L(`${name}t.center()`);
        }
      }

      L(`ids[${J(node.name)}] = ${name}`);
      const exists = !(node.t === 'image' && !node.im);
      if (exists && node.hid) L(`${name}.add_flag(lv.obj.FLAG.HIDDEN)`);
      if (exists && node.ig) L(`${name}.remove_flag(lv.obj.FLAG.CLICKABLE)`);
      if (node.t === 'label' && (node.tsx || node.tsy)) {
        if (node.hid) L(`${name}_shadow.add_flag(lv.obj.FLAG.HIDDEN)`);
        if (node.ig) L(`${name}_shadow.remove_flag(lv.obj.FLAG.CLICKABLE)`);
      }
      if (node.anim) L(`# anim: ${node.anim} -> ${name}`);
    });

    lines.push('', '    ids["_keep"] = keep', '    return ids');
    wireCode(lines);
    return lines.join('\n');
  };

  /** Generate every Python file, with scr_<name>.py for each project screen. */
  const generateFiles = () => {
    State.flush();
    const S = State.data.S;
    const saved = [S.scr, S.nodes];
    const names = S.pages.map((page) => pid(page.name));
    const screens = {};

    S.pages.forEach((page, index) => {
      State.data.PN = names[index];
      S.scr = page.scr;
      S.nodes = page.nodes;
      screens['scr_' + State.data.PN + '.py'] = [
        `"""Screen: ${State.data.PN} - generated by CYD Studio. Edit app.py for logic; this file is regenerated on export."""`,
        'import lvgl as lv',
        'import ui',
        'from fx import play, idle, unlock, call',
        'from media import image',
        '', '',
        screenCode(),
        ''
      ].join('\n');
    });

    [S.scr, S.nodes] = saved;
    State.data.PN = pid(S.pages[S.cur].name);

    return {
      'ui.py': Templates.UI.replace('%NAMES%', J(names)).replace('%FIRST%', names[0]),
      'fx.py': Templates.FX,
      'media.py': Templates.MEDIA,
      'ib.py': Templates.IB,
      ...(typeof IBModel !== 'undefined' ? { 'ib_wire.py': IBModel.generateWire() } : {}),
      ...screens
    };
  };

  /** All deployable files, including image assets, user files, and board configuration. */
  const projectFiles = () => {
    State.flush();
    if (typeof AppCode !== 'undefined' && AppCode.saveCurrent) AppCode.saveCurrent();
    const allUser = (typeof AppCode !== 'undefined' && AppCode.allFiles) ? AppCode.allFiles() : {};
    const appPy = allUser['app.py'] ?? (Utils.$('#app') ? Utils.$('#app').value : '');
    const files = [
      ...Object.entries(generateFiles()),
      ['app.py', appPy],
      ['main.py', Templates.MAIN],
      ['lv_config.py', Board.generate()]
    ];
    // The lvgl_micropython firmware freezes ili9341 but not always st7789; ship the
    // matching display driver so `import st7789` in lv_config.py resolves on the board.
    const controller = typeof Board !== 'undefined' && Board.effectiveController
      ? Board.effectiveController()
      : 'ili9341';
    if (controller === 'st7789' && Templates.ST7789) {
      files.push(['st7789.py', Templates.ST7789]);
      // display.init(1) makes the frozen framework import _st7789_init_type1;
      // ship the init sequence under both names so init() and init(1) resolve.
      if (Templates.ST7789_INIT) {
        files.push(['_st7789_init_type1.py', Templates.ST7789_INIT]);
        files.push(['_st7789_init.py', Templates.ST7789_INIT]);
      }
    }
    // CST816D touch: firmware builds only freeze the touch drivers they were built with, so ship the driver.
    if (typeof Board !== 'undefined' && Board.needsCst816s && Board.needsCst816s() && Templates.CST816S) {
      files.push(['cst816s.py', Templates.CST816S]);
    }
    for (const [name, content] of Object.entries(allUser)) {
      if (name === 'app.py' || typeof content !== 'string') continue;
      if (!/^[A-Za-z0-9_./-]+\.py$/.test(name)) continue;
      if (files.some(([n]) => n === name)) continue;
      files.push([name, content]);
    }

    const assets = [];
    const W = State.screenW(), H = State.screenH();
    State.data.S.pages.forEach((page) => {
      const screen = pid(page.name);
      const add = (key, id, w, h, fit, ds) => {
        if (!id || !Images.loaded[id]) return;
        const data = Assets.encode(Images.loaded[id], Math.max(1, Math.floor(w / ds)),
          Math.max(1, Math.floor(h / ds)), fit);
        assets.push(`#${key}\n` + data.match(/.{1,4096}/g).map((chunk) => '#' + chunk).join('\n') + '\n#=');
      };
      add(screen + '_bg', page.scr.im, W, H, page.scr.fit, page.scr.ds || 2);
      page.nodes.forEach((node) => {
        if (node.t === 'image') {
          add(screen + '_' + pid(node.name), node.im, node.w, node.h, node.fit, node.ds || 1);
        }
      });
    });

    files.push(['assets.py',
      '# CYD Studio assets: not imported, ui.py reads this file in chunks\n' + assets.join('\n') + '\n']);
    return files;
  };

  const assetSource = () => projectFiles().find(([name]) => name === 'assets.py')[1];

  /** Refresh the legacy generated-code preview when that dock exists. */
  const showGenerated = () => {
    const select = Utils.$('#fsel');
    const code = Utils.$('#code');
    if (!select || !code) return;
    const generated = generateFiles();
    const names = Object.keys(generated);
    const previous = select.value;
    if (select.options.length !== names.length ||
        [...select.options].some((option, i) => option.value !== names[i])) {
      select.replaceChildren(...names.map((name) => new Option(name)));
    }
    select.value = names.includes(previous) ? previous : 'ui.py';
    code.textContent = generated[select.value];
  };

  const init = () => {
    const select = Utils.$('#fsel');
    if (select) select.onchange = showGenerated;
  };

  return {
    wireCode, screenCode, generateFiles, projectFiles, assetSource, showGenerated, init
  };
})();
