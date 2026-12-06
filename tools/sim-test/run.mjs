import { JSDOM, VirtualConsole } from 'jsdom';
import fs from 'node:fs';
import { SimBoard, SimPort } from './sim.mjs';
const html = fs.readFileSync(new URL('../../dist/CYD Studio.html', import.meta.url), 'utf8');
export async function boot(boardOpts) {
  const board = new SimBoard(boardOpts);
  const port = new SimPort(board);
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push('jsdomError: ' + (e.detail?.stack || e.message)));
  vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: vc,
    beforeParse(w) {
      w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
      w.ReadableStream = ReadableStream; w.WritableStream = WritableStream; w.TextDecoderStream = TextDecoderStream; w.TransformStream = TransformStream;
      w.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
      w.HTMLCanvasElement.prototype.getContext = () => null;
      w.requestAnimationFrame = (f) => setTimeout(() => f(Date.now()), 16);
      Object.defineProperty(w.navigator, 'serial', { value: { requestPort: async () => port, getPorts: async () => (port.granted ? [port] : []) }, configurable: true });
      const orig = port.open.bind(port); port.open = async () => { port.granted = true; return orig(); };
    }
  });
  await new Promise((r) => setTimeout(r, 400));
  return { dom, w: dom.window, board, port, errors };
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const btn = (w, label) => [...w.document.querySelectorAll('#modal-foot button')].find((b) => b.textContent.trim() === label);
export async function waitBtn(w, label, ms = 40000) {
  const t = Date.now();
  while (Date.now() - t < ms) { const b = btn(w, label); if (b) return b; await sleep(100); }
  throw new Error('Timed out waiting for button "' + label + '". Modal text: ' + w.document.querySelector('#modal-body')?.textContent.slice(0, 600));
}
export const modalText = (w) => w.document.querySelector('#modal-body')?.textContent || '';
