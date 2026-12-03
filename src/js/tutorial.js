/**
 * Guided, interactive, optional tutorial for first-time users.
 *
 * Runs on the user's newly created first project (which acts as the sandbox).
 * Progress is persisted to localStorage so a reload resumes at the current step.
 *
 * Step engine: steps are declarative data. A step either has a single
 * `container`/`focus`/`instruction` (one phase) or a `phases` array
 * (multi-phase, e.g. "open the Assistant" then "drag the outlet").
 * Each phase declares its own containers (regions to light up), focuses
 * (specific items to pulse inside them), instruction text, prepare action,
 * and completion predicate. A phaseIndex tracks which phase is active;
 * the progress indicator always shows "Step N of 9" regardless of phase.
 *
 * The spotlight uses one rounded-rectangle cutout per container, plus a
 * pulsing focus ring per focus item. The dimmed overlay never blocks
 * clicks inside lit areas. A docked callout card holds instruction and
 * controls, anchored bottom-right (or bottom-left if it would overlap).
 */
const Tutorial = (() => {
  const KEY = 'cyd-tutorial-progress';
  const TOTAL = 9;
  const TARGET_TIMEOUT = 3000; // ms to wait for a target to mount before falling back

  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---------- state ---------- */

  const loadState = () => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw);
    } catch { /* ignore */ }
    return { phase: 'not-started', step: 1, startedAt: null, completedAt: null };
  };

  const saveState = (patch) => {
    state = { ...state, ...patch };
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ }
  };

  let state = loadState();
  let active = false;
  let stepIndex = 0;
  let phaseIndex = 0;          // current phase within the active step
  let lastRenderedStep = -1;   // track step changes to reset phaseIndex only on new step
  let pollTimer = null;
  let initialSnapshot = null;
  let updateFrame = 0;          // pending requestAnimationFrame for a coalesced update
  let lastLayoutKey = '';       // last measured layout signature
  let lastContainerKey = '';    // last mask-hole geometry signature
  const warnedTargets = new Set();

  const SVG_NS = 'http://www.w3.org/2000/svg';

  /* ---------- DOM refs ---------- */

  let gateEl = null;
  let dimLayer = null;     // single full-screen dim with SVG mask cutting out all regions
  let maskEl = null;       // SVG <mask> element
  let maskRect = null;     // white full-screen rect inside the mask
  let borderEls = [];      // accent border per region (no dim shadow)
  let focusRings = [];     // one div per focus item
  let card = null;
  let arrowEl = null;
  let bodyEl = null;
  let progressEl = null;
  let stepNumEl = null;
  let stepTotalEl = null;
  let closeBtn = null;

  const $$ = (s) => document.querySelector(s);

  /* ---------- helpers ---------- */

  const assistantPaneOpen = () => {
    const pane = $$('#ib-assistant-pane');
    return pane && !pane.hidden;
  };

  const currentNodes = () => {
    const S = State.data.S;
    if (!S) return [];
    const cur = S.cur ?? 0;
    return (S.pages?.[cur]?.nodes || []);
  };

  const nodeByType = (type) => currentNodes().find((n) => n.t === type);

  const hasOutletFor = (elementId) => {
    const c = State.data.S?.connections;
    if (!c || !Array.isArray(c.outlets)) return false;
    return c.outlets.some((o) => o.elementId === elementId);
  };

  const hasActionFor = (elementId) => {
    const c = State.data.S?.connections;
    if (!c || !Array.isArray(c.actions)) return false;
    return c.actions.some((a) => a.elementId === elementId);
  };

  /* ---------- step definitions ---------- */

  const STEPS = [
    {
      id: 'pick-board',
      title: 'Pick your board',
      instruction: 'Open the Hardware tab and choose the board/display driver that matches your CYD board. This is the same setting shown in the board chip in the top bar.',
      prepare: () => Workspaces.activate('hardware'),
      containers: [() => $$('#board-list')],
      focuses: [() => $$('#board-list [data-board-id]')],
      fallbackTarget: () => $$('[data-workspace="hardware"]'),
      fallbackMessage: 'Click the Hardware tab in the left rail to pick your board.',
      predicate: () => !!state._boardPicked,
      alreadyDone: () => false,
      onEnter: () => {
        const attach = () => {
          const host = $$('#board-list');
          if (host && !host._tutBound) {
            host._tutBound = true;
            host.addEventListener('click', (e) => {
              const btn = e.target.closest('[data-board-id]');
              if (btn) saveState({ _boardPicked: true });
            });
          }
        };
        attach();
        if (!$$('#board-list')) setTimeout(attach, 150);
      },
    },
    {
      id: 'add-button',
      title: 'Add a button',
      instruction: 'Add a Button from the Widgets panel onto the canvas. Click the widget card to place it.',
      prepare: () => {
        Workspaces.activate('design');
        Navigation.activate('widgets');
      },
      containers: [() => $$('.widget-grid')],
      focuses: [() => $$('[data-add="button"]')],
      fallbackTarget: () => $$('[data-panel="widgets"]'),
      fallbackMessage: 'Open the Widgets sub-tab in the left sidebar.',
      predicate: () => currentNodes().filter((n) => n.t === 'button').length > initialSnapshot.buttons,
      alreadyDone: () => false,
      cardAnchor: () => {
        const btn = $$('[data-add="button"]');
        if (!btn) return null;
        const r = btn.getBoundingClientRect();
        return { type: 'right-of-target', target: r };
      },
      showMe: () => {
        const btn = $$('[data-add="button"]');
        if (btn) btn.click();
      },
    },
    {
      id: 'add-label',
      title: 'Add a label',
      instruction: 'Add a Label from the Widgets panel onto the canvas. You will wire it to the button in the next steps.',
      prepare: () => {
        Workspaces.activate('design');
        Navigation.activate('widgets');
      },
      containers: [() => $$('.widget-grid')],
      focuses: [() => $$('[data-add="label"]')],
      fallbackTarget: () => $$('[data-panel="widgets"]'),
      fallbackMessage: 'Open the Widgets sub-tab in the left sidebar.',
      predicate: () => currentNodes().filter((n) => n.t === 'label').length > initialSnapshot.labels,
      alreadyDone: () => false,
      cardAnchor: () => {
        const btn = $$('[data-add="label"]');
        if (!btn) return null;
        const r = btn.getBoundingClientRect();
        return { type: 'right-of-target', target: r };
      },
      showMe: () => {
        const btn = $$('[data-add="label"]');
        if (btn) btn.click();
      },
    },
    {
      id: 'open-assistant',
      title: 'Open the Assistant',
      instruction: 'Open the Assistant panel from the top bar. This is where the controller file (ctl_<screen>.py) lives.',
      prepare: () => {
        const btn = $$('#assistant-toggle');
        if (btn) btn.click();
      },
      containers: [() => $$('#assistant-toggle')],
      focuses: [() => $$('#assistant-toggle')],
      fallbackTarget: () => $$('.topbar'),
      fallbackMessage: 'The Assistant toggle is in the top bar, next to Connect and Run.',
      predicate: assistantPaneOpen,
      alreadyDone: assistantPaneOpen,
      showMe: () => {
        const btn = $$('#assistant-toggle');
        if (btn) btn.click();
      },
    },
    {
      id: 'add-outlet',
      title: 'Add an outlet',
      // Phase A: open the Assistant. Phase B: drag from label into Assistant.
      phases: [
        {
          id: 'open-assistant',
          instruction: 'Open the Assistant. This is where your code lives next to your design.',
          prepare: null, // don't auto-open; the user clicks it
          containers: [() => $$('#holder'), () => $$('#assistant-toggle')],
          focuses: [() => $$('#assistant-toggle')],
          predicate: assistantPaneOpen,
          alreadyDone: assistantPaneOpen,
          cardAnchor: () => {
            const btn = $$('#assistant-toggle');
            if (!btn) return null;
            const r = btn.getBoundingClientRect();
            return { type: 'below-target', target: r };
          }
        },
        {
          id: 'drag-outlet',
          instruction: 'Control-drag from the label on the canvas into the Assistant Editor. An outlet is a code reference to a UI element.',
          hint: 'In the New Connection popover, select OUTLET \u2014 not Action \u2014 then click Connect.',
          prepare: () => Workspaces.activate('design'),
          containers: [() => $$('#ib-assistant-pane'), () => $$('#holder')],
          focuses: [
            () => $$('#ib-assistant-editor'),
            () => nodeByType('label') ? $$(`[data-id="${nodeByType('label').id}"]`) : null,
          ],
          predicate: () => {
            const label = nodeByType('label');
            if (!label) return false;
            return hasOutletFor(label.id);
          },
          alreadyDone: () => {
            const c = State.data.S?.connections;
            return c && Array.isArray(c.outlets) && c.outlets.length > initialSnapshot.outlets;
          },
          // If the Assistant is closed during Phase B, drop back to Phase A.
          dropBackWhen: () => !assistantPaneOpen(),
          dropBackTo: 0,
          // If the label was deleted, step back to "Add a label".
          dropBackStep: () => {
            const label = nodeByType('label');
            if (!label) return 2; // step index of "Add a label" (0-indexed)
            return undefined;
          },
          cardAnchor: { type: 'free-spot' },
          fallbackTarget: () => $$('.topbar'),
          fallbackMessage: 'The Assistant panel and canvas are in the Design workspace.',
        },
      ],
      // Step-level alreadyDone: auto-complete if outlet already exists.
      alreadyDone: () => {
        const c = State.data.S?.connections;
        return c && Array.isArray(c.outlets) && c.outlets.length > initialSnapshot.outlets;
      },
      showMe: () => {
        // No automated show-me for control-drag; user must perform it.
      },
    },
    {
      id: 'make-action',
      title: 'Make the button change the label',
      spotlight: false,
      // Phase A: open the Assistant if closed. Phase B: drag action + set_text in controller.
      phases: [
        {
          id: 'open-assistant',
          instruction: 'Open the Assistant. This is where your code lives next to your design.',
          prepare: null,
          containers: [() => $$('#assistant-toggle')],
          focuses: [() => $$('#assistant-toggle')],
          predicate: assistantPaneOpen,
          alreadyDone: assistantPaneOpen,
        },
        {
          id: 'make-action',
          instruction: 'Control-drag from the button into the Assistant and choose tap/press to create an action. Inside it, type this line to change the label: label_name.set_text("Hello!"). Replace label_name with the outlet name you created for the label in the last step.',
          prepare: () => Workspaces.activate('design'),
          containers: [() => $$('#holder')],
          focuses: [() => nodeByType('button') ? $$(`[data-id="${nodeByType('button').id}"]`) : null],
          predicate: () => {
            const button = nodeByType('button');
            if (!button) return false;
            if (!hasActionFor(button.id)) return false;
            const S = State.data.S;
            if (!S || !S.pages?.[S.cur]) return false;
            const pid = (s) => String(s ?? 'main').replace(/\W+/g, '_');
            const file = `ctl_${pid(S.pages[S.cur].name)}.py`;
            const text = typeof VFS !== 'undefined' ? VFS.read(file) : '';
            return /self\.\w+\.set_text\s*\(/.test(text || '');
          },
          alreadyDone: () => {
            const c = State.data.S?.connections;
            return c && Array.isArray(c.actions) && c.actions.length > initialSnapshot.actions;
          },
          // If the Assistant is closed during Phase B, drop back to Phase A.
          dropBackWhen: () => !assistantPaneOpen(),
          dropBackTo: 0,
          fallbackTarget: () => $$('.topbar'),
          fallbackMessage: 'The button and canvas are in the Design workspace.',
        },
      ],
      alreadyDone: () => {
        const c = State.data.S?.connections;
        return c && Array.isArray(c.actions) && c.actions.length > initialSnapshot.actions;
      },
      showMe: () => {
        const S = State.data.S;
        if (!S || !S.pages?.[S.cur]) return;
        const pid = (s) => String(s ?? 'main').replace(/\W+/g, '_');
        const file = `ctl_${pid(S.pages[S.cur].name)}.py`;
        const label = nodeByType('label');
        const outletName = label ? 'self.label' : 'self.label';
        const snippet = `
@action
def on_button_press(self, sender=None):
    ${outletName}.set_text("Pressed!")
`;
        if (typeof VFS !== 'undefined') {
          const cur = VFS.read(file) || '';
          VFS.write(file, cur.trimEnd() + snippet, { owner: 'user' });
          if (typeof AppCode !== 'undefined' && AppCode.loadApp) {
            const u = VFS.userMap();
            const app = u['app.py'] ?? AppCode.source();
            delete u['app.py'];
            AppCode.loadApp(app, u);
          }
        }
      },
    },
    {
      id: 'sync-code',
      title: 'Sync your code',
      spotlight: false,
      instruction: 'Run the project: click Run to connect, sync files, hard-reset the board, and stream boot output. This opens a REPL to the Micropython shell on your board, like any other Micropython IDE has. If you don\u2019t have a board, click "No board? Skip" below \u2014 the step is still marked understood.',
      prepare: null,
      containers: [() => $$('.topbar')],
      focuses: [() => $$('#ib-run-btn')],
      predicate: () => !!state._runUnderstood,
      alreadyDone: () => false,
      showMe: null,
      onEnter: () => {
        const btn = $$('#ib-run-btn');
        if (btn && !btn._tutRunBound) {
          btn._tutRunBound = true;
          btn.addEventListener('click', () => saveState({ _runUnderstood: true }));
        }
      },
    },
    {
      id: 'add-screen',
      title: 'Add a new screen',
      spotlight: false,
      instruction: 'Click "+ Screen" in the screen tabs bar to add a second screen, then give it a name.',
      prepare: () => Workspaces.activate('design'),
      containers: [() => $$('#pages')],
      focuses: [() => $$('#pages button:last-child')],
      predicate: () => {
        const S = State.data.S;
        return S && S.pages && S.pages.length > initialSnapshot.pages;
      },
      alreadyDone: () => {
        const S = State.data.S;
        return S && S.pages && S.pages.length > initialSnapshot.pages;
      },
      showMe: () => {
        const btn = $$('#pages button:last-child');
        if (btn) btn.click();
      },
    },
    {
      id: 'navigate-code',
      title: 'Navigate from code',
      spotlight: false,
      // Phase A: open the Assistant if closed. Phase B: add ui.goto action + run.
      phases: [
        {
          id: 'open-assistant',
          instruction: 'Open the Assistant. This is where your code lives next to your design.',
          prepare: null,
          containers: [() => $$('#assistant-toggle')],
          focuses: [() => $$('#assistant-toggle')],
          predicate: assistantPaneOpen,
          alreadyDone: assistantPaneOpen,
        },
        {
          id: 'navigate-code',
          instruction: 'Add an action on a button that switches to the new screen programmatically: ui.goto("screen2") (use the real screen name). Then run it or skip if no board. Tutorial complete!',
          prepare: () => Workspaces.activate('design'),
          containers: [() => $$('#holder')],
          focuses: [() => nodeByType('button') ? $$(`[data-id="${nodeByType('button').id}"]`) : null],
          predicate: () => {
            const S = State.data.S;
            if (!S || !S.pages?.[S.cur]) return false;
            const pid = (s) => String(s ?? 'main').replace(/\W+/g, '_');
            const file = `ctl_${pid(S.pages[S.cur].name)}.py`;
            const text = typeof VFS !== 'undefined' ? VFS.read(file) : '';
            return /ui\.goto\s*\(/.test(text || '');
          },
          alreadyDone: () => false,
          // If the Assistant is closed during Phase B, drop back to Phase A.
          dropBackWhen: () => !assistantPaneOpen(),
          dropBackTo: 0,
          fallbackTarget: () => $$('.topbar'),
          fallbackMessage: 'The button and canvas are in the Design workspace.',
        },
      ],
      alreadyDone: () => false,
      showMe: () => {
        const S = State.data.S;
        if (!S || !S.pages?.[S.cur]) return;
        const pid = (s) => String(s ?? 'main').replace(/\W+/g, '_');
        const file = `ctl_${pid(S.pages[S.cur].name)}.py`;
        const screenName = S.pages[S.pages.length - 1]?.name || 'screen2';
        const snippet = `
@action
def on_goto_press(self, sender=None):
    ui.goto("${screenName}")
`;
        if (typeof VFS !== 'undefined') {
          const cur = VFS.read(file) || '';
          VFS.write(file, cur.trimEnd() + snippet, { owner: 'user' });
          if (typeof AppCode !== 'undefined' && AppCode.loadApp) {
            const u = VFS.userMap();
            const app = u['app.py'] ?? AppCode.source();
            delete u['app.py'];
            AppCode.loadApp(app, u);
          }
        }
      },
    },
  ];

  /* ---------- snapshot ---------- */

  const takeSnapshot = () => {
    const S = State.data.S;
    const pages = S?.pages || [];
    const cur = S?.cur ?? 0;
    const nodes = pages[cur]?.nodes || [];
    const c = S?.connections;
    initialSnapshot = {
      nodes: nodes.length,
      buttons: nodes.filter((n) => n.t === 'button').length,
      labels: nodes.filter((n) => n.t === 'label').length,
      outlets: c && Array.isArray(c.outlets) ? c.outlets.length : 0,
      actions: c && Array.isArray(c.actions) ? c.actions.length : 0,
      pages: pages.length,
    };
  };

  /* ---------- phase accessors ---------- */

  const stepPhases = (step) => step.phases || [step];

  const currentPhase = () => {
    const step = STEPS[stepIndex];
    if (!step) return null;
    const phases = stepPhases(step);
    return phases[Math.max(0, Math.min(phaseIndex, phases.length - 1))];
  };

  const allPhasesDone = (step) => {
    const phases = stepPhases(step);
    return phases.every((p) => {
      try { return !!p.predicate(); } catch { return false; }
    });
  };

  /* ---------- element resolution ---------- */

  /** Wait for ALL resolver elements to be mounted, visible, and nonzero. */
  const waitForTargets = (resolvers, timeoutMs) => {
    return new Promise((resolve) => {
      const start = Date.now();
      const attempt = () => {
        const els = resolvers.map((r) => (typeof r === 'function' ? r() : $$(r)));
        const allReady = els.every((el) => {
          if (!el || !document.body.contains(el)) return false;
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        });
        if (allReady) {
          resolve(els);
          return;
        }
        if (Date.now() - start < timeoutMs) {
          requestAnimationFrame(attempt);
        } else {
          resolve(els.filter((e) => e));
        }
      };
      attempt();
    });
  };

  /* ---------- spotlight / callout ---------- */

  const ensureBorderCount = (n) => {
    while (borderEls.length < n) {
      const el = document.createElement('div');
      el.className = 'tutorial-border';
      el.setAttribute('aria-hidden', 'true');
      document.body.appendChild(el);
      borderEls.push(el);
    }
    while (borderEls.length > n) {
      const el = borderEls.pop();
      el.remove();
    }
  };

  const ensureFocusRingCount = (n) => {
    while (focusRings.length < n) {
      const el = document.createElement('div');
      el.className = 'tutorial-focus-ring';
      document.body.appendChild(el);
      focusRings.push(el);
    }
    while (focusRings.length > n) {
      const el = focusRings.pop();
      el.remove();
    }
  };

  const createOverlay = () => {
    if (card) return;
    lastLayoutKey = '';
    lastContainerKey = '';
    warnedTargets.clear();

    // Single dim layer with SVG mask cutting out all highlighted regions together.
    dimLayer = document.createElement('div');
    dimLayer.className = 'tutorial-dim-layer';
    document.body.appendChild(dimLayer);

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('id', 'tutorial-mask-svg');
    svg.setAttribute('style', 'position:fixed; inset:0; width:100vw; height:100vh; pointer-events:none; z-index:9999; display:block;');
    maskEl = document.createElementNS(SVG_NS, 'mask');
    maskEl.setAttribute('id', 'tutorial-dim-mask');
    maskRect = document.createElementNS(SVG_NS, 'rect');
    maskRect.setAttribute('width', '100%');
    maskRect.setAttribute('height', '100%');
    maskRect.setAttribute('fill', 'white');
    maskEl.appendChild(maskRect);
    svg.appendChild(maskEl);
    document.body.appendChild(svg);

    card = document.createElement('div');
    card.className = 'tutorial-card';
    card.setAttribute('role', 'region');
    card.setAttribute('aria-label', 'Tutorial step');
    document.body.appendChild(card);

    const controls = document.createElement('div');
    controls.className = 'tutorial-controls';

    const backBtn = document.createElement('button');
    backBtn.className = 'tutorial-btn tutorial-btn-secondary';
    backBtn.textContent = 'Back';
    backBtn.onclick = () => prevStep();

    const nextBtn = document.createElement('button');
    nextBtn.className = 'tutorial-btn tutorial-btn-primary';
    nextBtn.textContent = 'Next';
    nextBtn.onclick = () => nextStep();

    controls.appendChild(backBtn);
    controls.appendChild(nextBtn);

    const showMeBtn = document.createElement('button');
    showMeBtn.className = 'tutorial-btn tutorial-btn-quiet';
    showMeBtn.textContent = 'Show me';
    showMeBtn.style.display = 'none';
    showMeBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const step = STEPS[stepIndex];
      if (step && step.showMe) step.showMe();
    };
    controls.appendChild(showMeBtn);

    card.appendChild(controls);

    closeBtn = document.createElement('button');
    closeBtn.className = 'tutorial-close';
    closeBtn.setAttribute('aria-label', 'Exit tutorial');
    closeBtn.title = 'Exit tutorial';
    closeBtn.innerHTML = '<svg class="ico"><use href="#i-close"/></svg>';
    closeBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      confirmExit();
    };
    card.appendChild(closeBtn);

    arrowEl = document.createElement('div');
    arrowEl.className = 'tutorial-card-arrow';
    card.appendChild(arrowEl);

    progressEl = document.createElement('div');
    progressEl.className = 'tutorial-progress';
    card.insertBefore(progressEl, controls);

    stepNumEl = document.createElement('span');
    stepNumEl.className = 'tutorial-step-num';
    progressEl.appendChild(stepNumEl);

    const sep = document.createTextNode(' of ');
    progressEl.appendChild(sep);

    stepTotalEl = document.createElement('span');
    stepTotalEl.className = 'tutorial-step-total';
    progressEl.appendChild(stepTotalEl);

    bodyEl = document.createElement('div');
    bodyEl.className = 'tutorial-step-body-wrapper';
    card.insertBefore(bodyEl, progressEl);

    card._showMeBtn = showMeBtn;
  };

  const removeOverlay = () => {
    if (updateFrame) { cancelAnimationFrame(updateFrame); updateFrame = 0; }
    lastLayoutKey = '';
    lastContainerKey = '';
    warnedTargets.clear();
    borderEls.forEach((el) => el.remove());
    borderEls = [];
    focusRings.forEach((el) => el.remove());
    focusRings = [];
    if (dimLayer) { dimLayer.remove(); dimLayer = null; }
    if (maskEl) { maskEl.remove(); maskEl = null; }
    if (maskRect) { maskRect = null; }
    const svg = document.getElementById('tutorial-mask-svg');
    if (svg) svg.remove();
    if (card) { card.remove(); card = null; }
    arrowEl = null;
  };

  const positionCard = (containerRects, focusRects, anchorConfig) => {
    if (!card || !arrowEl) return;
    const cardRect = card.getBoundingClientRect();
    const cardW = cardRect.width || 340;
    const cardH = cardRect.height || 140;
    const gap = 12;
    const arrowSize = 8;

    // Default: docked bottom-right
    let left = window.innerWidth - cardW - 20;
    let top = window.innerHeight - cardH - 20;
    let arrowLeft = '50%';
    let arrowTop = '50%';
    let arrowStyle = 'border-width: 8px 8px 0 8px; border-top-color: var(--tut-line); top: 100%; left: 50%; transform: translateX(-50%);';
    let cardStyle = '';

    if (anchorConfig && anchorConfig.type === 'above-target') {
      // Card directly above the target, arrow pointing down at it
      const t = anchorConfig.target;
      left = t.left + (t.width - cardW) / 2;
      top = t.top - cardH - gap;
      arrowStyle = 'border-width: 0 8px 8px 8px; border-bottom-color: var(--tut-line); bottom: 100%; left: 50%; transform: translateX(-50%);';
    } else if (anchorConfig && anchorConfig.type === 'below-target') {
      // Card directly below the target, arrow pointing up at it
      const t = anchorConfig.target;
      left = t.left + (t.width - cardW) / 2;
      top = t.bottom + gap;
      arrowStyle = 'border-width: 8px 8px 0 8px; border-top-color: var(--tut-line); top: 100%; left: 50%; transform: translateX(-50%);';
    } else if (anchorConfig && anchorConfig.type === 'right-of-target') {
      // Card to the right of the target, arrow pointing left at it
      const t = anchorConfig.target;
      left = t.right + gap;
      top = t.top + (t.height - cardH) / 2;
      arrowStyle = 'border-width: 8px 0 8px 8px; border-left-color: var(--tut-line); top: 50%; left: 100%; transform: translateY(-50%);';
    } else if (anchorConfig && anchorConfig.type === 'free-spot') {
      // Pick a free spot that doesn't cover highlighted areas
      const spot = findFreeSpot(containerRects, cardW, cardH, gap);
      left = spot.left;
      top = spot.top;
      arrowStyle = 'border-width: 8px 8px 0 8px; border-top-color: var(--tut-line); top: 100%; left: 50%; transform: translateX(-50%);';
    }

    // Clamp into viewport, never cause overflow
    if (left < 10) left = 10;
    if (top < 10) top = 10;
    if (left + cardW > window.innerWidth - 10) left = window.innerWidth - cardW - 10;
    if (top + cardH > window.innerHeight - 10) top = window.innerHeight - cardH - 10;

    card.style.left = left + 'px';
    card.style.top = top + 'px';

    // Apply arrow styling: shape, position, and border color.
    const parts = arrowStyle.split(';').filter(Boolean);
    arrowEl.style.borderWidth = '';
    arrowEl.style.borderColor = '';
    arrowEl.style.borderTopColor = '';
    arrowEl.style.borderBottomColor = '';
    arrowEl.style.borderLeftColor = '';
    arrowEl.style.borderRightColor = '';
    arrowEl.style.borderStyle = 'solid';
    arrowEl.style.left = '';
    arrowEl.style.top = '';
    arrowEl.style.transform = '';
    for (const part of parts) {
      const [key, ...valParts] = part.split(':');
      const val = valParts.join(':').trim();
      const k = key.trim();
      if (k === 'border-width') arrowEl.style.borderWidth = val;
      else if (k === 'border-color') arrowEl.style.borderColor = val;
      else if (k === 'border-top-color') arrowEl.style.borderTopColor = val;
      else if (k === 'border-bottom-color') arrowEl.style.borderBottomColor = val;
      else if (k === 'border-left-color') arrowEl.style.borderLeftColor = val;
      else if (k === 'border-right-color') arrowEl.style.borderRightColor = val;
      else if (k === 'top') arrowEl.style.top = val;
      else if (k === 'left') arrowEl.style.left = val;
      else if (k === 'transform') arrowEl.style.transform = val;
    }
  };

  const findFreeSpot = (containerRects, cardW, cardH, gap) => {
    const vpW = window.innerWidth;
    const vpH = window.innerHeight;
    const margin = 10;

    // Candidate positions: corners and edges
    const candidates = [
      { left: margin, top: margin },                                    // top-left
      { left: vpW - cardW - margin, top: margin },                      // top-right
      { left: margin, top: vpH - cardH - margin },                      // bottom-left
      { left: vpW - cardW - margin, top: vpH - cardH - margin },        // bottom-right
      { left: margin, top: vpH / 2 - cardH / 2 },                       // left-middle
      { left: vpW - cardW - margin, top: vpH / 2 - cardH / 2 },         // right-middle
    ];

    // Score each candidate by distance from highlighted rects
    let best = candidates[0];
    let bestScore = -1;
    for (const c of candidates) {
      // Clamp candidate into viewport
      let cl = Math.max(margin, Math.min(c.left, vpW - cardW - margin));
      let ct = Math.max(margin, Math.min(c.top, vpH - cardH - margin));
      const cardRect = { left: cl, top: ct, right: cl + cardW, bottom: ct + cardH };

      // Check overlap with any container
      let overlaps = false;
      let minDist = Infinity;
      for (const r of (containerRects || [])) {
        if (cardRect.right > r.left && cardRect.left < r.right &&
            cardRect.bottom > r.top && cardRect.top < r.bottom) {
          overlaps = true;
          break;
        }
        const dx = Math.max(0, Math.max(r.left - cardRect.right, cardRect.left - r.right));
        const dy = Math.max(0, Math.max(r.top - cardRect.bottom, cardRect.top - r.bottom));
        minDist = Math.min(minDist, Math.sqrt(dx * dx + dy * dy));
      }
      if (overlaps) continue;

      const score = minDist;
      if (score > bestScore) {
        bestScore = score;
        best = { left: cl, top: ct };
      }
    }

    // Fallback: bottom-right corner even if overlapping
    if (bestScore < 0) {
      best = { left: vpW - cardW - margin, top: vpH - cardH - margin };
    }
    return best;
  };

  const rectOf = (el) => {
    if (!el || !document.body.contains(el)) return null;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? rect : null;
  };

  const rectKey = (rect) => rect
    ? [rect.left, rect.top, rect.width, rect.height].map((n) => Math.round(n * 10) / 10).join(',')
    : '';

  const warnMissingTarget = (step, phase, kind, index) => {
    const key = `${step.id}:${phase?.id || 'step'}:${kind}:${index}`;
    if (warnedTargets.has(key)) return;
    warnedTargets.add(key);
    console.warn(`[tutorial] step "${step.id}" phase "${phase?.id || 'step'}": ${kind} ${index} selector resolved to null`);
  };

  /** Resolve each target once and measure it once. */
  const resolvePhaseTargets = (phase, step) => {
    const containers = [];
    const focuses = [];
    const collect = (resolvers, out, kind) => {
      (resolvers || []).forEach((resolver, index) => {
        const el = typeof resolver === 'function' ? resolver() : $$(resolver);
        const rect = rectOf(el);
        if (rect) out.push({ el, rect });
        else if (!el) warnMissingTarget(step, phase, kind, index);
      });
    };
    collect(phase.containers, containers, 'container');
    collect(phase.focuses, focuses, 'focus');

    if (!containers.length) {
      const fallback = phase.fallbackTarget ? phase.fallbackTarget() : null;
      let rect = rectOf(fallback);
      if (rect) {
        containers.push({ el: fallback, rect });
      } else if (step.fallbackTarget) {
        const fallback2 = step.fallbackTarget();
        rect = rectOf(fallback2);
        if (rect) containers.push({ el: fallback2, rect });
      }
    }

    let anchorConfig = phase.cardAnchor || step.cardAnchor || null;
    if (typeof anchorConfig === 'function') anchorConfig = anchorConfig();
    return { containers, focuses, anchorConfig };
  };

  /** Reuse mask holes instead of recreating the SVG subtree on every update. */
  const syncMaskHoles = (rects) => {
    if (!maskEl) return;
    while (maskEl.children.length - 1 < rects.length) {
      const hole = document.createElementNS(SVG_NS, 'rect');
      hole.setAttribute('rx', '8');
      hole.setAttribute('ry', '8');
      hole.setAttribute('fill', 'black');
      maskEl.appendChild(hole);
    }
    while (maskEl.children.length - 1 > rects.length) maskEl.removeChild(maskEl.lastChild);
    rects.forEach((rect, i) => {
      const hole = maskEl.children[i + 1];
      if (!hole) return;
      const values = {
        x: String(rect.left), y: String(rect.top),
        width: String(rect.width), height: String(rect.height)
      };
      for (const [name, value] of Object.entries(values)) {
        if (hole.getAttribute(name) !== value) hole.setAttribute(name, value);
      }
    });
  };

  const updatePosition = (force = false) => {
    if (!active || !card) return;
    const step = STEPS[stepIndex];
    if (!step) return;
    const phase = currentPhase();
    if (!phase) return;

    // Late tutorial steps keep the page fully normal: no dimming, cutouts, or rings.
    // Only the floating tutorial card remains, docked in the corner.
    if (step.spotlight === false) {
      const offKey = `spotlight:off|${window.innerWidth}x${window.innerHeight}|${step.id}|${phase.id || ''}`;
      if (!force && offKey === lastLayoutKey) return;
      lastLayoutKey = offKey;
      lastContainerKey = '';
      if (dimLayer) dimLayer.style.display = 'none';
      borderEls.forEach((el) => { el.hidden = true; });
      focusRings.forEach((el) => { el.hidden = true; });
      if (maskRect && maskRect.getAttribute('width') !== '0') maskRect.setAttribute('width', '0');
      if (arrowEl) arrowEl.hidden = true;
      positionCard([], [], null);
      return;
    }
    if (arrowEl) arrowEl.hidden = false;

    const { containers, focuses, anchorConfig } = resolvePhaseTargets(phase, step);
    const containerRects = containers.map((entry) => entry.rect);
    const focusRects = focuses.map((entry) => entry.rect);
    const viewport = window.innerWidth + 'x' + window.innerHeight;
    const containerKey = viewport + '|' + containerRects.map(rectKey).join(';');
    const anchorRect = anchorConfig && anchorConfig.target ? rectKey(anchorConfig.target) : '';
    const layoutKey = [
      viewport,
      containerRects.map(rectKey).join(';'),
      focusRects.map(rectKey).join(';'),
      anchorConfig?.type || '',
      anchorRect
    ].join('|');

    // Nothing moved since the last frame: skip all DOM writes.
    if (!force && layoutKey === lastLayoutKey) return;
    lastLayoutKey = layoutKey;

    if (!containerRects.length && !focusRects.length) {
      if (dimLayer) dimLayer.style.display = 'none';
      borderEls.forEach((el) => { el.hidden = true; });
      focusRings.forEach((el) => { el.hidden = true; });
      if (maskRect && maskRect.getAttribute('width') !== '0') maskRect.setAttribute('width', '0');
      lastContainerKey = '';
      positionCard([], [], anchorConfig);
      return;
    }

    if (maskRect) {
      if (maskRect.getAttribute('width') !== '100%') maskRect.setAttribute('width', '100%');
      if (maskRect.getAttribute('height') !== '100%') maskRect.setAttribute('height', '100%');
    }
    if (containerKey !== lastContainerKey) {
      syncMaskHoles(containerRects);
      lastContainerKey = containerKey;
    }
    if (dimLayer) dimLayer.style.display = 'block';

    ensureBorderCount(containers.length);
    containers.forEach((entry, i) => {
      const border = borderEls[i];
      border.hidden = false;
      border.style.left = entry.rect.left + 'px';
      border.style.top = entry.rect.top + 'px';
      border.style.width = entry.rect.width + 'px';
      border.style.height = entry.rect.height + 'px';
    });

    ensureFocusRingCount(focuses.length);
    focuses.forEach((entry, i) => {
      const ring = focusRings[i];
      ring.hidden = false;
      ring.style.left = entry.rect.left + 'px';
      ring.style.top = entry.rect.top + 'px';
      ring.style.width = entry.rect.width + 'px';
      ring.style.height = entry.rect.height + 'px';
    });

    positionCard(containerRects, focusRects, anchorConfig);
  };

  /** Coalesce resize/scroll/DOM bursts into at most one update per frame. */
  const scheduleUpdate = () => {
    if (!active || updateFrame) return;
    updateFrame = requestAnimationFrame(() => {
      updateFrame = 0;
      if (active) updatePosition();
    });
  };

  /* ---------- step rendering ---------- */

  const advancePhase = () => {
    const step = STEPS[stepIndex];
    if (!step) return;
    const phases = stepPhases(step);
    if (phaseIndex < phases.length - 1) {
      phaseIndex++;
      renderStep();
    } else {
      completeStep();
    }
  };

  const renderStep = async () => {
    if (!active) return;
    const step = STEPS[stepIndex];
    if (!step) return finish();

    // Reset phase index only when entering a new step (not when advancing phases).
    if (stepIndex !== lastRenderedStep) {
      phaseIndex = 0;
      lastRenderedStep = stepIndex;
    }

    // Auto-complete steps already done before the tutorial started.
    if (step.alreadyDone && step.alreadyDone()) {
      completeStep();
      return;
    }

    // Skip phases whose completion predicate is already met (e.g. Assistant already open).
    const phase = currentPhase();
    if (phase && phase.predicate && phase.predicate()) {
      advancePhase();
      return;
    }

    stepNumEl.textContent = String(stepIndex + 1);
    stepTotalEl.textContent = String(TOTAL);

    const hint = (phase && phase.hint) || step.hint;
    const bodyHtml = `
      <div class="tutorial-step-title">${esc(step.title)}</div>
      <div class="tutorial-step-body">${esc(phase ? phase.instruction : step.instruction)}</div>
      ${hint ? `<div class="tutorial-hint" role="note">${esc(hint)}</div>` : ''}
    `;
    bodyEl.innerHTML = bodyHtml;

    const backBtn = card.querySelector('.tutorial-btn-secondary');
    const nextBtn = card.querySelector('.tutorial-btn-primary');
    backBtn.disabled = stepIndex === 0 && phaseIndex === 0;
    nextBtn.textContent = 'Next';

    const showMeBtn = card._showMeBtn;
    if (showMeBtn) {
      if (phase && phase.showMe) {
        showMeBtn.style.display = '';
      } else if (step.showMe) {
        showMeBtn.style.display = '';
        showMeBtn.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          step.showMe();
        };
      } else {
        showMeBtn.style.display = 'none';
      }
    }

    // Run prepare action to put the UI in the right state.
    if (phase && phase.prepare) {
      try { phase.prepare(); } catch { /* prepare may fail if app not ready */ }
    } else if (step.prepare) {
      try { step.prepare(); } catch { /* prepare may fail if app not ready */ }
    }

    // Wait for the container(s) to be mounted, visible, and nonzero before drawing.
    // Resolve targets only after they're ready; never draw cutouts for zero-size elements.
    const resolvers = (phase && phase.containers) || step.containers || [];
    if (resolvers.length) {
      await waitForTargets(resolvers, TARGET_TIMEOUT);
    }
    updatePosition(true);

    // Re-check context: if user switched workspace away from a phase that needs it,
    // re-run prepare so the target can mount.
    const stepNeedsWs = step.contextWorkspace;
    if (stepNeedsWs && Workspaces.current !== stepNeedsWs) {
      if (step.prepare) step.prepare();
      updatePosition(true);
    }

    // Run onEnter side effects after the UI is in the right state.
    if (step.onEnter) step.onEnter();
  };

  const completeStep = () => {
    if (!active) return;
    const step = STEPS[stepIndex];
    saveState({
      phase: 'in-progress',
      step: stepIndex + 2,
    });
    phaseIndex = 0;
    lastRenderedStep = stepIndex;
    stepIndex++;
    renderStep();
  };

  const prevStep = () => {
    if (!active) return;
    if (phaseIndex > 0) {
      phaseIndex--;
      renderStep();
      return;
    }
    if (stepIndex === 0) return;
    stepIndex--;
    phaseIndex = 0;
    lastRenderedStep = stepIndex;
    saveState({ step: stepIndex + 1 });
    renderStep();
  };

  const nextStep = () => {
    if (!active) return;
    const step = STEPS[stepIndex];
    if (!step) return;
    const phases = stepPhases(step);
    if (phaseIndex < phases.length - 1) {
      phaseIndex++;
      renderStep();
    } else if (stepIndex < STEPS.length - 1) {
      stepIndex++;
      phaseIndex = 0;
      lastRenderedStep = stepIndex;
      saveState({ step: stepIndex + 1 });
      renderStep();
    } else {
      finish();
    }
  };

  const checkCompletion = () => {
    if (!active) return;
    const step = STEPS[stepIndex];
    if (!step) return;
    const phase = currentPhase();
    try {
      // Drop back to an earlier phase if the exit condition is met (e.g. Assistant closed).
      if (phase && phase.dropBackWhen && phase.dropBackWhen()) {
        phaseIndex = phase.dropBackTo ?? 0;
        renderStep();
        return;
      }
      // Drop back to an earlier step if a regression condition is met (e.g. label deleted).
      if (phase && phase.dropBackStep) {
        const dropBack = phase.dropBackStep();
        if (dropBack !== undefined) {
          stepIndex = dropBack;
          phaseIndex = 0;
          lastRenderedStep = -1;
          saveState({ step: stepIndex + 1 });
          renderStep();
          return;
        }
      }
      if (phase && phase.predicate && phase.predicate()) {
        advancePhase();
      } else if (!phase && step.predicate && step.predicate()) {
        completeStep();
      }
    } catch { /* predicate may throw if app not ready */ }
  };

  const startPolling = () => {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (!active || document.hidden) return;
      checkCompletion();
      // Re-position only if the target actually moved; signature caching makes this cheap.
      scheduleUpdate();
    }, 300);
  };

  const stopPolling = () => {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  };

  /* ---------- tutorial flow ---------- */

  const startTutorial = () => {
    if (active) return;
    active = true;
    stepIndex = Math.max(0, state.step - 1);
    phaseIndex = 0;
    lastRenderedStep = stepIndex;
    if (stepIndex === 0) takeSnapshot();
    saveState({ phase: 'in-progress', step: stepIndex + 1, startedAt: state.startedAt || Date.now() });
    createOverlay();
    startPolling();
    renderStep();
    Utils.st('Tutorial started — Step ' + (stepIndex + 1) + ' of ' + TOTAL);
  };

  const skipTutorial = () => {
    if (!active) return;
    stopPolling();
    removeOverlay();
    active = false;
    saveState({ phase: 'skipped', step: stepIndex + 1 });
    Utils.st('Tutorial skipped.');
  };

  const confirmExit = () => {
    if (!active) return;
    const wrap = document.createElement('div');
    wrap.className = 'tutorial-exit-confirm';
    wrap.innerHTML = `
      <p style="margin:0 0 14px">Exit tutorial? You can restart it any time from Help or the command palette.</p>
      <div style="display:flex;gap:8px;justify-content:flex-end">
        <button id="tut-exit-keep" class="tutorial-btn tutorial-btn-quiet">Keep going</button>
        <button id="tut-exit-exit" class="tutorial-btn tutorial-btn-primary">Exit</button>
      </div>
    `;
    Modal.open({ title: 'Exit tutorial?', body: wrap, foot: '' });
    const keepBtn = $$('#tut-exit-keep');
    const exitBtn = $$('#tut-exit-exit');
    if (keepBtn) keepBtn.focus();
    keepBtn?.addEventListener('click', () => { Modal.close(); }, { once: true });
    exitBtn?.addEventListener('click', () => {
      Modal.close();
      stopPolling();
      removeOverlay();
      active = false;
      saveState({ phase: 'skipped', step: stepIndex + 1 });
      Utils.st('Tutorial exited. Restart it from Help > Restart tutorial.');
    }, { once: true });
  };

  const finish = () => {
    stopPolling();
    removeOverlay();
    active = false;
    saveState({ phase: 'completed', step: TOTAL, completedAt: Date.now() });
    Utils.st('Tutorial complete! Try templates, assets, or the Hardware tab.');
    showCompletionCard();
  };

  const showCompletionCard = () => {
    const wrap = document.createElement('div');
    wrap.className = 'tutorial-complete';
    wrap.innerHTML = `
      <h3>Tutorial complete</h3>
      <p>You\u2019ve built a button that changes a label\u2019s text, synced to a board, and added navigation between screens.</p>
      <div style="display:flex;gap:8px;margin-top:12px">
        <button id="tut-open-templates" class="tutorial-btn tutorial-btn-primary">Open Templates</button>
        <button id="tut-open-hardware" class="tutorial-btn tutorial-btn-secondary">Hardware Tab</button>
        <button id="tut-dismiss" class="tutorial-btn tutorial-btn-quiet">Done</button>
      </div>
    `;
    Modal.open({ title: 'Tutorial Complete', body: wrap, foot: '' });
    $$('#tut-dismiss')?.addEventListener('click', Modal.close);
    $$('#tut-open-templates')?.addEventListener('click', () => {
      Modal.close();
      Workspaces.activate('design');
    });
    $$('#tut-open-hardware')?.addEventListener('click', () => {
      Modal.close();
      Workspaces.activate('hardware');
    });
  };

  /* ---------- first-project gate ---------- */

  let gateCooldown = 0;

  const createGate = () => {
    if (gateEl) return;
    gateEl = document.createElement('div');
    gateEl.className = 'tutorial-gate';
    gateEl.setAttribute('role', 'dialog');
    gateEl.setAttribute('aria-modal', 'true');
    gateEl.setAttribute('aria-label', 'First project tutorial');
    gateEl.innerHTML = `
      <div class="tutorial-gate-backdrop"></div>
      <div class="tutorial-gate-card">
        <header class="tutorial-gate-head"><h2>Welcome to CYD Studio</h2></header>
        <div class="tutorial-gate-body">
          <p>${esc('CYD Studio follows an unfamiliar layout. Try the 2-minute tutorial first. You won\u2019t regret it, trust me.')}</p>
          <div class="tutorial-gate-cooldown" id="tut-gate-cooldown" style="margin:12px 0;color:var(--tut-mute);font-size:12px">Continue in <span id="tut-gate-count">5</span>…</div>
        </div>
        <footer class="tutorial-gate-foot">
          <button id="tut-gate-skip" class="tutorial-gate-btn tutorial-gate-btn-quiet" disabled>Skip, I know what I\u2019m doing</button>
          <button id="tut-gate-start" class="tutorial-gate-btn tutorial-gate-btn-primary">Start tutorial</button>
        </footer>
      </div>
    `;
    document.body.appendChild(gateEl);

    const startBtn = $$('#tut-gate-start');
    const skipBtn = $$('#tut-gate-skip');
    const countEl = $$('#tut-gate-count');
    const cooldownEl = $$('#tut-gate-cooldown');

    startBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      saveState({ phase: 'in-progress', step: 1, startedAt: Date.now() });
      gateEl.remove();
      gateEl = null;
      startTutorial();
    };

    skipBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      saveState({ phase: 'skipped', step: TOTAL });
      gateEl.remove();
      gateEl = null;
      Utils.st('Tutorial skipped. You can restart it from the Command palette (Help > Restart tutorial).');
    };

    // Cooldown: skip disabled for 5 seconds, no Escape/backdrop dismiss.
    let remaining = 5;
    const tick = () => {
      remaining--;
      if (countEl) countEl.textContent = String(remaining);
      if (remaining <= 0) {
        cooldownEl.hidden = true;
        skipBtn.disabled = false;
        gateCooldown = 0;
        return;
      }
      gateCooldown = setTimeout(tick, 1000);
    };
    gateCooldown = setTimeout(tick, 1000);

    // During cooldown: block Escape and backdrop click.
    const blockKeys = (e) => {
      if (e.key === 'Escape') e.stopImmediatePropagation();
    };
    const blockBackdrop = (e) => {
      if (e.target === gateEl.querySelector('.tutorial-gate-backdrop')) e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', blockKeys, true);
    gateEl.querySelector('.tutorial-gate-backdrop').addEventListener('click', blockBackdrop, true);

    // After cooldown, allow normal dismissal.
    const release = () => {
      window.removeEventListener('keydown', blockKeys, true);
      gateEl.querySelector('.tutorial-gate-backdrop').removeEventListener('click', blockBackdrop, true);
      gateEl.querySelector('.tutorial-gate-backdrop').onclick = () => {
        saveState({ phase: 'skipped', step: TOTAL });
        gateEl.remove();
        gateEl = null;
        Utils.st('Tutorial skipped.');
      };
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !gateEl.hidden) {
          saveState({ phase: 'skipped', step: TOTAL });
          gateEl.remove();
          gateEl = null;
          Utils.st('Tutorial skipped.');
        }
      }, true);
    };
    setTimeout(release, 5000);

    startBtn.focus();
  };

  /* ---------- public API ---------- */

  const init = () => {
    // Ensure CSS is injected once.
    if (!$$('#tutorial-styles')) {
      const style = document.createElement('style');
      style.id = 'tutorial-styles';
      style.textContent = `
        #tutorial-styles { }
        /* Tutorial popovers are deliberately the only light surface in the app. */
        .tutorial-card, .tutorial-gate-card {
          --tut-bg: #f4f5f7;
          --tut-bg-2: #e8eaee;
          --tut-ink: #181a20;
          --tut-mute: #5b6070;
          --tut-line: #cfd2da;
          --tut-accent: #a45308;
          color-scheme: light;
        }
        .tutorial-dim-layer {
          position: fixed;
          inset: 0;
          background: rgba(15, 20, 25, 0.72);
          pointer-events: none;
          z-index: 10000;
          display: none;
          -webkit-mask: url(#tutorial-dim-mask);
          mask: url(#tutorial-dim-mask);
        }
        .tutorial-border {
          position: fixed;
          background: transparent;
          border: 2px solid var(--acc);
          border-radius: 8px;
          pointer-events: none;
          z-index: 10001;
          box-sizing: border-box;
          transition: left 0.35s cubic-bezier(0.4, 0, 0.2, 1), top 0.35s cubic-bezier(0.4, 0, 0.2, 1), width 0.35s cubic-bezier(0.4, 0, 0.2, 1), height 0.35s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.2s ease;
        }
        .tutorial-border[hidden] { opacity: 0; visibility: hidden; }
        .tutorial-focus-ring {
          position: fixed;
          border: 2px solid var(--acc);
          border-radius: 4px;
          box-shadow: 0 0 0 0 var(--acc);
          pointer-events: none;
          z-index: 10001;
          animation: tutorial-pulse 2s ease-in-out infinite;
          transition: left 0.35s cubic-bezier(0.4, 0, 0.2, 1), top 0.35s cubic-bezier(0.4, 0, 0.2, 1), width 0.35s cubic-bezier(0.4, 0, 0.2, 1), height 0.35s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.2s ease;
        }
        .tutorial-focus-ring[hidden] { opacity: 0; visibility: hidden; }
        @keyframes tutorial-pulse {
          0% { box-shadow: 0 0 0 0 var(--acc); }
          50% { box-shadow: 0 0 0 10px var(--acc); }
          100% { box-shadow: 0 0 0 0 var(--acc); }
        }
        .tutorial-card {
          position: fixed;
          z-index: 10002;
          background: var(--tut-bg);
          border: 1px solid var(--tut-line);
          border-radius: 8px;
          padding: 12px 16px;
          max-width: 340px;
          box-shadow: 0 8px 28px rgba(8, 10, 14, 0.32);
          pointer-events: auto;
          font-size: 13px;
          line-height: 1.5;
          color: var(--tut-ink);
          transition: left 0.35s cubic-bezier(0.4, 0, 0.2, 1), top 0.35s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.25s ease, transform 0.25s cubic-bezier(0.4, 0, 0.2, 1);
        }
        .tutorial-card[hidden] { display: none !important; }
        .tutorial-card-arrow {
          position: absolute;
          width: 0; height: 0;
          border-style: solid;
          border-color: transparent;
          pointer-events: none;
          z-index: 10002;
          transition: left 0.35s cubic-bezier(0.4, 0, 0.2, 1), top 0.35s cubic-bezier(0.4, 0, 0.2, 1);
        }
        .tutorial-card-arrow[hidden] { display: none !important; }
        .tutorial-step-title { font-weight: 600; margin: 0 0 6px; font-size: 14px; }
        .tutorial-step-body { margin: 0 0 10px; }
        .tutorial-hint {
          margin: 0 0 10px;
          padding: 7px 9px;
          background: var(--acc-soft);
          border-left: 3px solid var(--acc);
          border-radius: 3px;
          color: var(--tut-accent);
          font-size: 12px;
          font-weight: 600;
        }
        .tutorial-progress {
          font-size: 11px; color: var(--tut-mute); margin: 0 0 8px; text-transform: uppercase; letter-spacing: 0.06em;
          display: flex; align-items: center; gap: 4px;
        }
        .tutorial-step-num, .tutorial-step-total { font-weight: 600; color: var(--tut-accent); }
        .tutorial-controls { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
        .tutorial-btn {
          border: 1px solid transparent; border-radius: 6px; padding: 6px 12px;
          font-size: 12px; cursor: pointer; pointer-events: auto;
        }
        .tutorial-btn-primary { background: var(--acc); color: var(--acc-ink); }
        .tutorial-btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }
        .tutorial-btn-secondary { background: var(--panel-2); color: var(--ink); border-color: var(--line); }
        .tutorial-btn-quiet { background: transparent; color: var(--mute); }
        /* Only the light tutorial popover switches the secondary buttons to its palette. */
        .tutorial-card .tutorial-btn-secondary { background: var(--tut-bg-2); color: var(--tut-ink); border-color: var(--tut-line); }
        .tutorial-card .tutorial-btn-quiet { color: var(--tut-mute); }
        .tutorial-close {
          position: absolute;
          top: 8px;
          right: 8px;
          z-index: 10003;
          width: 26px;
          height: 26px;
          border: 1px solid var(--tut-line);
          border-radius: 6px;
          background: var(--tut-bg-2);
          color: var(--tut-mute);
          cursor: pointer;
          pointer-events: auto;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 0;
        }
        .tutorial-close svg { width: 14px; height: 14px; stroke: currentColor; fill: none; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
        .tutorial-close:hover { color: var(--tut-ink); border-color: var(--tut-accent); }

        .tutorial-gate {
          position: fixed; inset: 0; z-index: 10100;
          display: flex; align-items: center; justify-content: center;
        }
        .tutorial-gate-backdrop {
          position: absolute; inset: 0; background: rgba(15, 20, 25, 0.55);
          backdrop-filter: blur(4px);
        }
        .tutorial-gate-card {
          position: relative; z-index: 1;
          background: var(--tut-bg); border: 1px solid var(--tut-line);
          border-radius: 12px; padding: 28px 32px;
          max-width: 460px; width: 88vw; box-shadow: 0 12px 40px rgba(8, 10, 14, 0.22);
          color: var(--tut-ink);
        }
        .tutorial-gate-head h2 { margin: 0 0 12px; font-size: 18px; }
        .tutorial-gate-body p { margin: 0 0 10px; line-height: 1.6; font-size: 14px; }
        .tutorial-gate-foot { display: flex; gap: 10px; justify-content: flex-end; margin-top: 16px; }
        .tutorial-gate-btn { border: 1px solid transparent; border-radius: 8px; padding: 8px 16px; font-size: 13px; cursor: pointer; }
        .tutorial-gate-btn-primary { background: var(--acc); color: var(--acc-ink); }
        .tutorial-gate-btn-quiet { background: var(--tut-bg-2); color: var(--tut-mute); border-color: var(--tut-line); }
        .tutorial-gate-btn-quiet:disabled { opacity: 0.45; cursor: not-allowed; }

        .tutorial-complete { max-width: 420px; }
        .tutorial-complete h3 { margin: 0 0 8px; font-size: 16px; }
        .tutorial-complete p { margin: 0 0 12px; font-size: 13px; line-height: 1.5; }

        @media (prefers-reduced-motion: reduce) {
          .tutorial-border { transition: none; }
          .tutorial-card { transition: none; }
          .tutorial-focus-ring { animation: none; }
        }
      `;
      document.head.appendChild(style);
    }

    // Re-anchor on resize, scroll, and layout shifts. All bursts are coalesced into
    // at most one measurement/write per animation frame.
    window.addEventListener('resize', scheduleUpdate);
    window.addEventListener('scroll', scheduleUpdate, true);
    window.addEventListener('cyd:resize', scheduleUpdate);
    window.addEventListener('cyd:workspace', scheduleUpdate);

    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(scheduleUpdate).observe(document.body);
    }

    // Ignore mutations made by the tutorial itself (mask holes, borders, card text);
    // observing those caused an endless update loop.
    const ownsNode = (node) => {
      const el = node && (node.nodeType === 1 ? node : node.parentElement);
      if (!el) return false;
      if (el === dimLayer || el === card || el === maskEl || el === maskRect) return true;
      if (el.closest && el.closest('#tutorial-mask-svg, .tutorial-dim-layer, .tutorial-card, .tutorial-border, .tutorial-focus-ring')) return true;
      return false;
    };
    new MutationObserver((records) => {
      if (!active) return;
      const external = records.some((record) => {
        if (!ownsNode(record.target)) return true;
        return Array.from(record.addedNodes).some((node) => !ownsNode(node))
          || Array.from(record.removedNodes).some((node) => !ownsNode(node));
      });
      if (external) scheduleUpdate();
    }).observe(document.body, { childList: true, subtree: true });
  };

  const isComplete = () => state.phase === 'completed';
  const isSkipped = () => state.phase === 'skipped';
  const shouldShowGate = () => state.phase === 'not-started';
  const shouldAutoStart = () => state.phase === 'in-progress';

  const restart = () => {
    saveState({ phase: 'not-started', step: 1, startedAt: null, completedAt: null });
    state = loadState();
    if (Projects.currentId) createGate();
  };

  return {
    init,
    isComplete,
    isSkipped,
    shouldShowGate,
    shouldAutoStart,
    startTutorial,
    skipTutorial,
    restart,
    showGate: createGate,
  };
})();
