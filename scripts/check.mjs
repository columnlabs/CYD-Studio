/** Sanity checks for the generated single-file artifact. */
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = await readFile(join(ROOT, 'dist/CYD Studio.html'), 'utf8');
const problems = [];

if (html.includes('<!-- INLINE_CSS -->') || html.includes('<!-- INLINE_JS -->')) {
  problems.push('unresolved inline marker');
}
if (!html.startsWith('<!DOCTYPE html>')) problems.push('missing document type');
for (const id of [
  'home', 'home-new', 'home-projects', 'home-import-input', 'editor', 'home-btn',
  'scr', 'cl', 'ov', 'insp', 'code', 'layers', 'pages', 'expcyd-top', 'output',
  'cmd', 'command-palette', 'palette-input', 'context-menu', 'layer-filter',
  'grid-toggle', 'zoom-fit', 'save-state', 'orient-toggle', 'drawer-toggle', 'connect-btn',
  'expcyd', 'impcyd', 'cydin', 'deploy-board', 'project-title', 'cursor-coords',
  't8', 'problems', 'code-editor-host', 'file-tree', 'sim-screen',
  'sb-canvas', 'sb-nodes', 'sb-edges', 'sb-inspector',
  'ib-run-btn', 'ib-run-status', 'ib-run-traces',
  'board-list', 'asset-list', 'snapshot-list', 'project-settings',
  'template-gallery', 'quick-open', 'modal-root'
]) {
  if (!html.includes(`id="${id}"`)) problems.push(`missing element #${id}`);
}
if (!html.includes('data-ws="storyboard"')) problems.push('missing storyboard workspace');
if (!html.includes('data-panel-body=')) problems.push('missing sidebar panels');
if (html.includes('Guide.init')) problems.push('stale guide bootstrap');

const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
if (!script) problems.push('missing inlined script');
else new Function(script); // syntax only

if (!html.includes('<style>')) problems.push('missing inlined stylesheet');

if (problems.length) {
  console.error('FAILED:', problems.join('; '));
  process.exitCode = 1;
} else {
  console.log('Artifact checks passed.');
}
