#!/usr/bin/env node
/**
 * Bundled fonts are stored in the repository as base64 text
 * (src/assets/*.woff2.b64) instead of binary WOFF2 files. This script
 * restores the .woff2 files next to them; it runs automatically before
 * `npm run dev`, `npm test`, and `npm run build` (see package.json),
 * and can be run by hand with `npm run fonts`.
 *
 * The restored .woff2 files are gitignored — never commit them, and
 * never edit a .b64 file by hand. To add or update a bundled font,
 * drop the new .woff2 into src/assets and run `npm run fonts:encode`
 * to regenerate its .b64, then commit the .b64 (and its license text).
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assetsDir = join(root, 'src', 'assets');
const encode = process.argv.includes('--encode');

/** Font files the @font-face rules in styles.css expect to exist. */
function referencedFonts() {
  const css = readFileSync(join(root, 'src', 'styles.css'), 'utf8');
  return [...css.matchAll(/url\(\s*['"]?\.\/assets\/([^'")]+)['"]?\s*\)/g)].map((m) => m[1]);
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
    writeFileSync(join(assetsDir, `${name}.b64`), wrapBase64(bytes.toString('base64')));
    console.log(`encoded ${name} -> ${name}.b64 (${bytes.length} bytes)`);
  }
} else {
  const missing = referencedFonts().filter((name) => !existsSync(join(assetsDir, `${name}.b64`)));
  if (missing.length > 0) {
    console.error(
      `restore-fonts: styles.css references fonts with no .b64 in src/assets: ${missing.join(', ')}`,
    );
    process.exit(1);
  }
  const encoded = readdirSync(assetsDir).filter((name) => name.endsWith('.woff2.b64'));
  if (encoded.length === 0) {
    console.error('restore-fonts: no .woff2.b64 files in src/assets');
    process.exit(1);
  }
  let restored = 0;
  for (const name of encoded) {
    const target = name.slice(0, -'.b64'.length);
    const bytes = Buffer.from(readFileSync(join(assetsDir, name), 'utf8').replace(/\s/g, ''), 'base64');
    if (bytes.length < 4 || bytes.toString('ascii', 0, 4) !== 'wOF2') {
      console.error(`restore-fonts: ${name} does not decode to a WOFF2 file`);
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
      ? `restore-fonts: restored ${restored} of ${encoded.length} bundled fonts from .b64`
      : `restore-fonts: ${encoded.length} bundled fonts already up to date`,
  );
}
