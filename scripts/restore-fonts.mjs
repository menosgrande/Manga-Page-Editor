#!/usr/bin/env node
/**
 * Bundled fonts are stored in the repository as base64 text
 * (src/assets/*.woff2.b64) instead of binary WOFF2 files. A face whose
 * base64 text would exceed MAX_SINGLE_BYTES is split into numbered
 * parts (src/assets/*.woff2.b64.001, .002, ...) so every committed
 * file stays small enough for size-limited file tooling; restore
 * concatenates the parts in order. This script restores the .woff2
 * files next to them; it runs automatically before `npm run dev`,
 * `npm test`, and `npm run build` (see package.json), and can be run
 * by hand with `npm run fonts`.
 *
 * The restored .woff2 files are gitignored — never commit them, and
 * never edit a .b64 file by hand. To add or update a bundled font,
 * drop the new .woff2 into src/assets and run `npm run fonts:encode`
 * to regenerate its .b64 (or parts), then commit that and its license
 * text.
 */
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assetsDir = join(root, 'src', 'assets');
const encode = process.argv.includes('--encode');

/** Largest base64 text kept as a single .b64 file. */
const MAX_SINGLE_BYTES = 4_800_000;
/** Largest numbered part when a face is split. */
const MAX_PART_BYTES = 2_700_000;

/** Font files the @font-face rules in styles.css expect to exist. */
function referencedFonts() {
  const css = readFileSync(join(root, 'src', 'styles.css'), 'utf8');
  return [...css.matchAll(/url\(\s*['"]?\.\/assets\/([^'")]+)['"]?\s*\)/g)].map((m) => m[1]);
}

/**
 * Map of font file name -> ordered base64 source files in src/assets.
 * A face is either one `<font>.b64` or `<font>.b64.001`, `.002`, ...
 */
function encodedFonts() {
  const byFont = new Map();
  for (const name of readdirSync(assetsDir)) {
    const part = /^(.+\.woff2)\.b64\.(\d{3})$/.exec(name);
    const single = /^(.+\.woff2)\.b64$/.exec(name);
    if (part) {
      const list = byFont.get(part[1]) ?? [];
      list.push({ index: Number(part[2]), name });
      byFont.set(part[1], list);
    } else if (single) {
      const list = byFont.get(single[1]) ?? [];
      list.push({ index: 0, name });
      byFont.set(single[1], list);
    }
  }
  for (const [font, list] of byFont) {
    list.sort((a, b) => a.index - b.index);
    const indices = list.map((entry) => entry.index);
    const whole = indices.length === 1 && indices[0] === 0;
    const parts = indices.every((index, i) => index === i + 1);
    if (!whole && !parts) {
      console.error(`restore-fonts: ${font} has incomplete or mixed .b64 parts: ${list.map((e) => e.name).join(', ')}`);
      process.exit(1);
    }
    byFont.set(font, list.map((entry) => entry.name));
  }
  return byFont;
}

function wrapBase64(text) {
  return `${text.replace(/(.{76})/g, '$1\n').replace(/\n$/, '')}\n`;
}

if (encode) {
  const fonts = readdirSync(assetsDir).filter((name) => name.endsWith('.woff2'));
  if (fonts.length === 0) {
    console.error('fonts:encode: no .woff2 files in src/assets to encode');
    process.exit(1);
  }
  for (const name of fonts) {
    const bytes = readFileSync(join(assetsDir, name));
    const text = wrapBase64(bytes.toString('base64'));
    // Drop any stale single file or parts before writing the new form.
    for (const stale of readdirSync(assetsDir)) {
      if (stale === `${name}.b64` || new RegExp(`^${name.replace(/[.*+?^${'{}'}()|[\]\\]/g, '\\$&')}\\.b64\\.\\d{3}$`).test(stale)) {
        rmSync(join(assetsDir, stale));
      }
    }
    if (text.length <= MAX_SINGLE_BYTES) {
      writeFileSync(join(assetsDir, `${name}.b64`), text);
      console.log(`encoded ${name} -> ${name}.b64 (${bytes.length} bytes)`);
    } else {
      const lines = text.split('\n').filter(Boolean);
      const partCount = Math.ceil(text.length / MAX_PART_BYTES);
      const linesPerPart = Math.ceil(lines.length / partCount);
      for (let i = 0; i < partCount; i += 1) {
        const partName = `${name}.b64.${String(i + 1).padStart(3, '0')}`;
        writeFileSync(join(assetsDir, partName), `${lines.slice(i * linesPerPart, (i + 1) * linesPerPart).join('\n')}\n`);
      }
      console.log(`encoded ${name} -> ${name}.b64.001..${String(partCount).padStart(3, '0')} (${bytes.length} bytes)`);
    }
  }
} else {
  const encoded = encodedFonts();
  const missing = referencedFonts().filter((name) => !encoded.has(name));
  if (missing.length > 0) {
    console.error(
      `restore-fonts: styles.css references fonts with no .b64 in src/assets: ${missing.join(', ')}`,
    );
    process.exit(1);
  }
  if (encoded.size === 0) {
    console.error('restore-fonts: no .woff2.b64 files in src/assets');
    process.exit(1);
  }
  let restored = 0;
  for (const [target, sources] of encoded) {
    const text = sources.map((name) => readFileSync(join(assetsDir, name), 'utf8')).join('');
    const bytes = Buffer.from(text.replace(/\s/g, ''), 'base64');
    if (bytes.length < 4 || bytes.toString('ascii', 0, 4) !== 'wOF2') {
      console.error(`restore-fonts: ${sources.join(' + ')} does not decode to a WOFF2 file`);
      process.exit(1);
    }
    const targetPath = join(assetsDir, target);
    if (!existsSync(targetPath) || !readFileSync(targetPath).equals(bytes)) {
      writeFileSync(targetPath, bytes);
      restored += 1;
    }
  }
  console.log(
    restored > 0
      ? `restore-fonts: restored ${restored} of ${encoded.size} bundled fonts from .b64`
      : `restore-fonts: ${encoded.size} bundled fonts already up to date`,
  );
}
