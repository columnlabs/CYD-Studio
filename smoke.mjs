import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';

const html = readFileSync('dist/CYD Studio.html', 'utf8');
const { window, document } = parseHTML(html);

const errors = [];
const origError = console.error;
console.error = (...args) => { errors.push(args.map(String).join(' ')); origError(...args); };

const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k)
};

const raf = (cb) => setTimeout(() => cb(performance.now()), 0);

const listeners = {};
const winTarget = {
  addEventListener: (t, cb) => { (listeners[t] ||= []).push(cb); },
  removeEventListener: () => {},
  dispatchEvent: (e) => { (listeners[e.type] || []).forEach((cb) => cb(e)); return true; },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  requestAnimationFrame: raf,
  cancelAnimationFrame: clearTimeout,
  setTimeout, clearTimeout, setInterval, clearInterval,
  localStorage,
  location: { href: 'http://localhost/', protocol: 'http:' },
  innerWidth: 1440, innerHeight: 900,
  devicePixelRatio: 1,
  navigator: { userAgent: 'node', clipboard: { writeText: async () => {} }, serial: undefined },
  CustomEvent: window.CustomEvent,
  PointerEvent: window.PointerEvent || window.MouseEvent,
  getComputedStyle: () => ({ paddingLeft: '0px', paddingRight: '0px', paddingTop: '0px', paddingBottom: '0px', getPropertyValue: () => '' }),
  MutationObserver: window.MutationObserver,
  ResizeObserver: class { observe() {} disconnect() {} unobserve() {} },
  indexedDB: undefined,
  URL: window.URL,
  Blob: window.Blob,
  File: window.File,
  FileReader: window.FileReader,
  TextDecoder, TextEncoder, atob: (s) => Buffer.from(s, 'base64').toString('binary'),
  btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
  alert: () => {}, confirm: () => true, prompt: () => null,
  Option: window.Option,
  CSS: { escape: (s) => String(s).replace(/[^a-zA-Z0-9_-]/g, (c) => '\\' + c) },
  performance,
  console,
  document,
  HTMLElement: window.HTMLElement,
  SVGElement: window.SVGElement,
  Node: window.Node,
  Element: window.Element,
  Event: window.Event,
  KeyboardEvent: window.KeyboardEvent,
  getSelection: () => null
};
const win = Object.assign({}, winTarget, {
  document,
  Event: window.Event,
  MouseEvent: window.MouseEvent,
  CustomEvent: window.CustomEvent,
  Option: window.Option,
  HTMLElement: window.HTMLElement,
  HTMLSelectElement: window.HTMLSelectElement,
  SVGElement: window.SVGElement,
  Node: window.Node,
  Element: window.Element,
  URL: window.URL,
  Blob: window.Blob,
  File: window.File,
  FileReader: window.FileReader,
  MutationObserver: window.MutationObserver,
  CSS: winTarget.CSS
});
for (const [key, value] of Object.entries(winTarget)) {
  if (key === 'navigator' || key === 'document' || key === 'performance' || key === 'console') continue;
  try { globalThis[key] = value; } catch { /* read-only global */ }
}
try { Object.defineProperty(globalThis, 'navigator', { value: winTarget.navigator, configurable: true }); } catch { /* keep node navigator */ }
globalThis.window = win;
globalThis.self = win;
globalThis.document = document;
globalThis.CustomEvent = window.CustomEvent;
globalThis.Event = window.Event;
globalThis.HTMLElement = window.HTMLElement;
globalThis.HTMLSelectElement = window.HTMLSelectElement;
globalThis.CSS = winTarget.CSS;
globalThis.MutationObserver = window.MutationObserver;
globalThis.localStorage = localStorage;

if (window.HTMLSelectElement && !window.HTMLSelectElement.prototype.add) {
  window.HTMLSelectElement.prototype.add = function (opt) { this.appendChild(opt); };
}
if (window.HTMLElement) {
  window.HTMLElement.prototype.setPointerCapture = function () {};
  window.HTMLElement.prototype.releasePointerCapture = function () {};
  window.HTMLElement.prototype.hasPointerCapture = function () { return false; };
}

globalThis.Option = class Option {
  constructor(text, value, def, selected) {
    const opt = document.createElement('option');
    opt.textContent = text;
    opt.value = value;
    if (selected) opt.selected = true;
    return opt;
  }
};
win.Option = globalThis.Option;

const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
try {
  vm.runInThisContext(script, { filename: 'artifact.js' });
} catch (error) {
  errors.push('TOP: ' + error.stack);
}

const $ = (sel) => document.querySelector(sel);
const report = [];
const check = (label, ok) => report.push(`${ok ? 'ok  ' : 'FAIL'} ${label}`);

check('connect button present', !!$('#connect-btn'));
check('preview button gone', !$('#play'));
check('app.py top button gone', !$('#open-logic'));
check('output dock hidden', $('#output').hasAttribute('hidden'));
check('split-bottom hidden', $('#split-bottom').hasAttribute('hidden'));
check('home visible', !$('#home').hasAttribute('hidden') || $('#home').style.display !== 'none');

const run = (code) => vm.runInThisContext(code, { filename: 'harness.js' });

// Open a project so the design canvas has nodes.
try {
  run('Projects.createProject()');
} catch (error) {
  errors.push('createProject: ' + error.stack);
}
check('editor shown', !$('#editor').hasAttribute('hidden'));

try {
  run("State.add(State.mk('button', 10, 10)); State.commit(); Canvas.render();");
} catch (error) {
  errors.push('add node: ' + error.stack);
}

const nodeEl = document.querySelector('#cl .n');
check('canvas node rendered', !!nodeEl);

// Ctrl+drag should reveal and draw the rubber-band SVG line.
if (nodeEl) {
  const down = new window.Event('pointerdown', { bubbles: true, cancelable: true });
  Object.assign(down, { ctrlKey: true, button: 0, pointerId: 1, clientX: 60, clientY: 60, target: nodeEl });
  nodeEl.dispatchEvent(down);
  const svg = $('#ib-drag-svg');
  check('drag svg revealed', !!svg && !svg.hasAttribute('hidden'));
  check('drag svg has line', !!svg && svg.innerHTML.includes('<line'));
  const move = new window.Event('pointermove', { bubbles: true });
  Object.assign(move, { clientX: 160, clientY: 140 });
  (listeners.pointermove || []).forEach((cb) => cb(move));
  check('drag line follows pointer', !!svg && svg.innerHTML.includes('x2="160"'));
  const up = new window.Event('pointerup', { bubbles: true });
  Object.assign(up, { clientX: 160, clientY: 140 });
  (listeners.pointerup || []).forEach((cb) => cb(up));
  check('drag line hidden after drop', svg.hasAttribute('hidden'));
}

console.log(report.join('\n'));
console.log('errors:', errors.length ? '\n' + errors.join('\n') : 0);
process.exitCode = errors.length || report.some((r) => r.startsWith('FAIL')) ? 1 : 0;
if (process.argv.includes('--config')) {
  const text = vm.runInThisContext('Board.generate()');
  text.split('\n').forEach((l, i) => console.log(String(i + 1).padStart(3) + '| ' + l));
  process.exit(0);
}
