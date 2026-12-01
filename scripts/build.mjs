/**
 * Zero-dependency bundler: concatenates the sources listed in src/manifest.json
 * and inlines them into src/template.html, producing the single deployable file.
 */
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { watch } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = join(ROOT, 'src/template.html');
const MANIFEST = join(ROOT, 'src/manifest.json');
const OUTPUT = join(ROOT, 'dist/CYD Studio.html');

const banner = (kind, file) => `\n/* ===== ${kind}: ${file} ===== */\n`;

async function build() {
  const manifest = JSON.parse(await readFile(MANIFEST, 'utf8'));
  const sources = [...manifest.styles, ...manifest.scripts];

  for (const file of sources) await access(join(ROOT, file));

  const css = (
    await Promise.all(
      manifest.styles.map(async (file) =>
        banner('style', file) + (await readFile(join(ROOT, file), 'utf8')).trim()
      )
    )
  ).join('\n');

  const js = (
    await Promise.all(
      manifest.scripts.map(async (file) =>
        banner('module', file) + (await readFile(join(ROOT, file), 'utf8')).trim()
      )
    )
  ).join('\n');

  // Compile without executing: catches syntax errors before writing the artifact.
  new Function(js);

  const template = await readFile(TEMPLATE, 'utf8');
  if (!template.includes('<!-- INLINE_CSS -->') || !template.includes('<!-- INLINE_JS -->')) {
    throw new Error('Template is missing an inline marker');
  }

  // Use replacer functions: inline payloads are full of `$` sequences, which
  // String.replace would otherwise interpret as replacement patterns.
  const html = template
    .replace('<!-- INLINE_CSS -->', () => css)
    .replace('<!-- INLINE_JS -->', () => js);

  await mkdir(dirname(OUTPUT), { recursive: true });
  await writeFile(OUTPUT, html);
  console.log(`Built ${OUTPUT} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
}

if (process.argv.includes('--watch')) {
  await build();
  let timer;
  watch(join(ROOT, 'src'), { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => build().catch((error) => console.error(error)), 80);
  });
  console.log('Watching src/ for changes...');
} else {
  await build();
}
