/** Play-mode preview: animations, event triggers and slide-to-unlock gesture. */
const Playback = (() => {
  const pointToScreen = (event) => {
    const rect = Utils.$('#scr').getBoundingClientRect();
    const scale = rect.width / (State.screenW() || 320);
    return { x: (event.clientX - rect.left) / scale, y: (event.clientY - rect.top) / scale };
  };

  /** Run a one-shot animation in the browser preview. */
  const effect = (action, node, element) => {
    if (!element) return;
    const options = {
      duration: node.ms || 300,
      fill: 'forwards',
      easing: {
        linear: 'linear', out: 'ease-out', in: 'ease-in', inout: 'ease-in-out',
        bounce: 'cubic-bezier(.34,1.56,.64,1)'
      }[node.ease] || 'ease-out'
    };
    const animate = (frames) => element.animate(frames, options);
    const shake = ['none', 'translateX(-6px)', 'translateX(6px)', 'translateX(-4px)',
      'translateX(4px)', 'none'].map((transform) => ({ transform }));

    if (action === 'fade-out') animate([{ opacity: 1 }, { opacity: 0 }]);
    else if (action === 'fade-in') animate([{ opacity: 0 }, { opacity: 1 }]);
    else if (action === 'bounce') animate([{ transform: 'translateY(-24px)' }, { transform: 'none' }]);
    else if (action === 'shake') element.animate(shake, { duration: options.duration });
    else if (action === 'pulse') {
      element.animate([{ opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }], { duration: options.duration });
    } else if (action === 'toggle') {
      element.style.visibility = element.style.visibility === 'hidden' ? 'visible' : 'hidden';
    } else if (action === 'call') Utils.st('handler: ' + (node.fn || node.name));
  };

  const trigger = (node, eventName) => {
    if (node.ev !== eventName || node.act === 'none' || node.act === 'slide-unlock') return;

    if (node.act === 'goto') {
      const index = State.data.S.pages.findIndex((page) => page.name === node.tgt);
      if (index >= 0 && index !== State.data.S.cur) {
        Screens.goTo(index);
        const playBtn = Utils.$('#play');
        if (playBtn) { playBtn.click(); playBtn.click(); }

        const offsets = {
          'slide-in-left': 'translateX(-100%)', 'slide-in-right': 'translateX(100%)',
          'slide-in-up': 'translateY(100%)', 'slide-in-down': 'translateY(-100%)',
          'cover-up': 'translateY(100%)', 'zoom-in': 'scale(.8)', 'zoom-out': 'scale(1.2)'
        };
        const offset = offsets[node.tr];
        const from = node.tr === 'fade' || node.tr === 'morph'
          ? { opacity: 0 }
          : offset ? { transform: offset, opacity: offset.startsWith('scale') ? 0 : 1 } : null;
        if (from) {
          Utils.$('#cl').animate([from, { transform: 'none', opacity: 1 }], {
            duration: node.ms || 300, easing: 'ease-out'
          });
        }
      }
      return;
    }

    const target = node.tgt && State.byName(node.tgt) ? State.byName(node.tgt) : node;
    effect(node.act, node, Canvas.elementOf(target));
  };

  const pointerDown = (event) => {
    const element = event.target.closest('.n');
    if (!element) return;
    const node = State.get(element.dataset.id);
    if (node.pd) element.style.filter = `brightness(${1 - node.pd / 100})`;
    State.data.pd = { node, element, point: pointToScreen(event), x0: node.x };
    Utils.$('#holder').setPointerCapture(event.pointerId);
    trigger(node, 'press');
  };

  const pointerMove = (event) => {
    const press = State.data.pd;
    if (!press) return;
    const { node, element } = press;
    const dx = pointToScreen(event).x - press.point.x;
    if (Math.abs(dx) > 3) press.moved = 1;

    if (node.act === 'slide-unlock') {
      const range = State.rangeFor(node);
      const x = Math.max(range.lo, Math.min(range.hi, press.x0 + dx));
      element.style.left = x + 'px';
      press.ux = x;
      const hint = Canvas.elementOf(range.hint);
      if (hint) hint.style.opacity = 1 - (x - range.lo) / (range.hi - range.lo || 1);
    }
  };

  const pointerUp = () => {
    const press = State.data.pd;
    if (!press) return;
    const { node, element } = press;
    element.style.filter = '';

    if (node.act === 'slide-unlock') {
      const range = State.rangeFor(node);
      const x = press.ux ?? node.x;
      const hint = Canvas.elementOf(range.hint);
      if (x >= range.lo + (range.hi - range.lo) * 0.85) {
        element.style.left = range.hi + 'px';
        Utils.st('handler: ' + (node.fn || 'unlock'));
        Utils.$('#cl').animate([{ filter: 'brightness(1.8)' }, { filter: 'none' }], 300);
      } else {
        element.style.transition = 'left .25s ease-out';
        element.style.left = range.lo + 'px';
        if (hint) hint.style.opacity = 1;
        setTimeout(() => { element.style.transition = ''; }, 260);
      }
    } else {
      trigger(node, 'release');
      if (!press.moved) trigger(node, 'click');
    }
    State.data.pd = null;
  };

  const setPlayButton = (playing) => {
    const button = Utils.$('#play');
    if (!button) return;
    const label = button.querySelector('span');
    if (label) label.textContent = playing ? 'Stop' : 'Preview Live';
    const use = button.querySelector('use');
    if (use) use.setAttribute('href', playing ? '#i-stop' : '#i-play');
    button.classList.toggle('running', playing);
    button.setAttribute('aria-label', playing ? 'Stop preview' : 'Preview Live');
  };

  const toggle = () => {
    State.data.play = !State.data.play;
    setPlayButton(State.data.play);
    State.data.pd = null;
    Canvas.render();
    if (State.data.play) {
      State.data.S.nodes
        .filter((node) => node.anim === 'shimmer' || node.anim === 'pulse')
        .forEach((node) => {
          const element = Canvas.elementOf(node);
          if (element) {
            element.animate([{ opacity: 1 }, { opacity: 0.4 }, { opacity: 1 }], {
              duration: 1600, iterations: Infinity
            });
          }
        });
    }
    Utils.st(State.data.play ? 'play mode' : '');
  };

  const init = () => {
    setPlayButton(State.data.play);
    const button = Utils.$('#play');
    if (button) button.onclick = toggle;
  };

  return { init, effect, trigger, toggle, pointerDown, pointerMove, pointerUp, pointToScreen };
})();
