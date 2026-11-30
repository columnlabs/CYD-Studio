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
for (const id of ['scr', 'cl', 'ov', 'insp', 'code', 'layers', 'pages', 'dp', 'output', 'play']) {
  if (!html.includes(`id="${id}"`)) problems.push(`missing element #${id}`);
}
if (!html.includes('data-panel-body=')) problems.push('missing activity-rail panels');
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
