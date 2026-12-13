export type FontGenre =
  | 'アンチック'
  | 'ゴシック'
  | '丸ゴシック'
  | '明朝'
  | 'タイポス風'
  | 'ポップ'
  | '極太'
  | '筆文字'
  | '手書き・その他';

/** Genre order and the manga job each genre is browsed for. */
export const FONT_GENRES: { genre: FontGenre; note: string }[] = [
  { genre: 'アンチック', note: 'セリフの定番' },
  { genre: 'ゴシック', note: 'ナレーション・強調' },
  { genre: '丸ゴシック', note: 'やわらかい声' },
  { genre: '明朝', note: '地の文・モノローグ' },
  { genre: 'タイポス風', note: '放送・機械の声' },
  { genre: 'ポップ', note: '元気・かわいい声' },
  { genre: '極太', note: '叫び・効果音' },
  { genre: '筆文字', note: '和風・迫力' },
  { genre: '手書き・その他', note: 'メモ・ドット' },
];

export type FontOption = {
  /** Value stored on the bubble. */
  value: string;
  label: string;
  /** CSS font-family stack used for rendering. */
  family: string;
  /** Letterform genre the picker browses by. */
  genre: FontGenre;
  /** Primary family name, as it appears first in rendered SVG text. */
  cssFamily: string;
  /**
   * Where the face comes from. Bundled faces ship in src/assets (see the
   * @font-face rules in styles.css and the license texts beside them);
   * Google faces load through the @import in styles.css and list the
   * weights that import requests.
   */
  source: { kind: 'bundled' } | { kind: 'google'; weights: number[] };
};

/**
 * The default dialogue font: 源暎アンチック v6 (GenEi Antique), bundled
 * under the SIL Open Font License 1.1 — see
 * src/assets/GenEiAntique-OFLicense.txt. The stored value stays 'antique'
 * so projects saved before the font was bundled pick it up as-is.
 *
 * Lineup policy: only faces with a track record in actual manga
 * lettering, browsed by letterform genre （アンチック／ゴシック／丸ゴシック／
 * 明朝／タイポス風／ポップ／極太／筆文字／手書き・その他）. The bundled set
 * covers the proven free manga faces that are not on Google Fonts:
 * 源暎シリーズ （アンチック／エムゴ／ラテゴ／ラテミン／こぶり明朝／
 * ぽっぷる／きわみゴ）, びぜんアンチック, 源柔ゴシック, F910新コミック体,
 * ラノベPOP, 鉄瓶ゴシック.
 *
 * Bundled files are WOFF2 conversions of the distributed TTF/OTF/TTC
 * (glyphs and names unchanged; TTCs reduced to their non-proportional
 * face) so the editor does not download 8–11 MB per face; licenses sit
 * next to them in src/assets: 源暎シリーズ／びぜんアンチック／源柔ゴシック
 * = SIL OFL 1.1, F910新コミック体／鉄瓶ゴシック = Apache License 2.0,
 * ラノベPOP = M+ FONTS LICENSE.
 *
 * In the repository the faces are stored as base64 text
 * (src/assets/*.woff2.b64, split into .b64.001/.002 parts when large);
 * scripts/restore-fonts.mjs restores the
 * .woff2 files before dev/test/build, and the restored binaries are
 * gitignored. Update a face with `npm run fonts:encode`, never by
 * editing a .b64 by hand.
 */
export const ANTIQUE_FONT = 'antique';
export const ANTIQUE_FONT_FAMILY = "'GenEi Antique v6','源暎アンチック v6','Noto Sans JP',sans-serif";

const bundled = { kind: 'bundled' } as const;
const google = (...weights: number[]) => ({ kind: 'google', weights }) as const;

export const FONT_OPTIONS: FontOption[] = [
  // アンチック — セリフの定番
  { value: ANTIQUE_FONT, label: '源暎アンチック', family: ANTIQUE_FONT_FAMILY, genre: 'アンチック', cssFamily: 'GenEi Antique v6', source: bundled },
  { value: 'F910-Shin-comic-tai', label: '新コミック体', family: "'F910-Shin-comic-tai','F910新コミック体',sans-serif", genre: 'アンチック', cssFamily: 'F910-Shin-comic-tai', source: bundled },
  { value: 'BIZen Antique', label: 'びぜんアンチック', family: "'BIZen Antique','びぜんアンチック',sans-serif", genre: 'アンチック', cssFamily: 'BIZen Antique', source: bundled },
  { value: 'Shippori Antique', label: 'しっぽりアンチック', family: "'Shippori Antique',sans-serif", genre: 'アンチック', cssFamily: 'Shippori Antique', source: google(400) },
  { value: 'Shippori Antique B1', label: 'しっぽりアンチックB1', family: "'Shippori Antique B1',sans-serif", genre: 'アンチック', cssFamily: 'Shippori Antique B1', source: google(400) },
  { value: 'Zen Antique', label: 'Zenアンチック', family: "'Zen Antique',sans-serif", genre: 'アンチック', cssFamily: 'Zen Antique', source: google(400) },
  // ゴシック — ナレーション・強調
  { value: 'GenEi M Gothic v2', label: '源暎エムゴ', family: "'GenEi M Gothic v2','源暎エムゴv2',sans-serif", genre: 'ゴシック', cssFamily: 'GenEi M Gothic v2', source: bundled },
  { value: 'Noto Sans JP', label: 'ゴシック', family: "'Noto Sans JP',sans-serif", genre: 'ゴシック', cssFamily: 'Noto Sans JP', source: google(400, 500, 700) },
  // 丸ゴシック — やわらかい声
  { value: 'GenJyuu Gothic', label: '源柔ゴシック', family: "'GenJyuu Gothic','源柔ゴシック',sans-serif", genre: '丸ゴシック', cssFamily: 'GenJyuu Gothic', source: bundled },
  { value: 'M PLUS Rounded 1c', label: '丸ゴシック', family: "'M PLUS Rounded 1c',sans-serif", genre: '丸ゴシック', cssFamily: 'M PLUS Rounded 1c', source: google(400, 500, 700, 800) },
  { value: 'Kiwi Maru', label: 'キウイ丸', family: "'Kiwi Maru',sans-serif", genre: '丸ゴシック', cssFamily: 'Kiwi Maru', source: google(400, 500) },
  // 明朝 — 地の文・モノローグ
  { value: 'GenEi Koburi Mincho', label: '源暎こぶり明朝', family: "'GenEi Koburi Mincho','源暎こぶり明朝',serif", genre: '明朝', cssFamily: 'GenEi Koburi Mincho', source: bundled },
  { value: 'Noto Serif JP', label: '明朝', family: "'Noto Serif JP',serif", genre: '明朝', cssFamily: 'Noto Serif JP', source: google(400, 500, 700) },
  { value: 'Shippori Mincho', label: 'しっぽり明朝', family: "'Shippori Mincho',serif", genre: '明朝', cssFamily: 'Shippori Mincho', source: google(400, 700) },
  { value: 'Zen Old Mincho', label: 'Zenオールド明朝', family: "'Zen Old Mincho',serif", genre: '明朝', cssFamily: 'Zen Old Mincho', source: google(400, 700, 900) },
  { value: 'Kaisei Decol', label: '解星デコル', family: "'Kaisei Decol',serif", genre: '明朝', cssFamily: 'Kaisei Decol', source: google(400, 700) },
  // タイポス風 — 放送・機械の声
  { value: 'GenEi LateGo v2', label: '源暎ラテゴ', family: "'GenEi LateGo v2','源暎ラテゴ v2',sans-serif", genre: 'タイポス風', cssFamily: 'GenEi LateGo v2', source: bundled },
  { value: 'GenEi LateMin v2', label: '源暎ラテミン', family: "'GenEi LateMin v2','源暎ラテミン v2',serif", genre: 'タイポス風', cssFamily: 'GenEi LateMin v2', source: bundled },
  // ポップ — 元気・かわいい声
  { value: 'LightNovelPOP', label: 'ラノベPOP', family: "'LightNovelPOP','ラノベPOP',sans-serif", genre: 'ポップ', cssFamily: 'LightNovelPOP', source: bundled },
  { value: 'GenEi POPle', label: '源暎ぽっぷる', family: "'GenEi POPle','源暎ぽっぷる',sans-serif", genre: 'ポップ', cssFamily: 'GenEi POPle', source: bundled },
  { value: 'Mochiy Pop One', label: 'モッチーポップ', family: "'Mochiy Pop One',sans-serif", genre: 'ポップ', cssFamily: 'Mochiy Pop One', source: google(400) },
  { value: 'Hachi Maru Pop', label: 'ハチマルポップ', family: "'Hachi Maru Pop',sans-serif", genre: 'ポップ', cssFamily: 'Hachi Maru Pop', source: google(400) },
  { value: 'Reggae One', label: 'レゲエOne', family: "'Reggae One',sans-serif", genre: 'ポップ', cssFamily: 'Reggae One', source: google(400) },
  { value: 'RocknRoll One', label: 'ロックンロールOne', family: "'RocknRoll One',sans-serif", genre: 'ポップ', cssFamily: 'RocknRoll One', source: google(400) },
  // 極太 — 叫び・効果音
  { value: 'Tetsubin Gothic', label: '鉄瓶ゴシック', family: "'Tetsubin Gothic','07鉄瓶ゴシック',sans-serif", genre: '極太', cssFamily: 'Tetsubin Gothic', source: bundled },
  { value: 'GenEi Kiwami Gothic', label: '源暎きわみゴ', family: "'GenEi Kiwami Gothic','源暎きわみゴ',sans-serif", genre: '極太', cssFamily: 'GenEi Kiwami Gothic', source: bundled },
  { value: 'Dela Gothic One', label: 'デラゴシック', family: "'Dela Gothic One',sans-serif", genre: '極太', cssFamily: 'Dela Gothic One', source: google(400) },
  // 筆文字 — 和風・迫力
  { value: 'Yuji Syuku', label: '佑字 肅（筆文字）', family: "'Yuji Syuku',serif", genre: '筆文字', cssFamily: 'Yuji Syuku', source: google(400) },
  { value: 'Yuji Boku', label: '佑字 朴（筆文字・太）', family: "'Yuji Boku',serif", genre: '筆文字', cssFamily: 'Yuji Boku', source: google(400) },
  // 手書き・その他 — メモ・ドット
  { value: 'Yusei Magic', label: 'ゆうせいマジック（手書き）', family: "'Yusei Magic',sans-serif", genre: '手書き・その他', cssFamily: 'Yusei Magic', source: google(400) },
  { value: 'DotGothic16', label: 'ドットゴシック16', family: "'DotGothic16',sans-serif", genre: '手書き・その他', cssFamily: 'DotGothic16', source: google(400) },
];

export const FONT_VALUES = new Set(FONT_OPTIONS.map((option) => option.value));

/**
 * Resolve the CSS font-family for one glyph. 源暎アンチック is already an
 * antique-gothic mix (antique kana, gothic kanji) in a single face, so
 * every glyph uses it directly. Bubbles without a stored font — and
 * unknown values from older projects — fall back to it as the default.
 */
export function glyphFontFamily(fontFamily: string | undefined, _glyphText: string): string {
  if (!fontFamily || fontFamily === ANTIQUE_FONT) return ANTIQUE_FONT_FAMILY;
  const option = FONT_OPTIONS.find((item) => item.value === fontFamily);
  return option?.family ?? ANTIQUE_FONT_FAMILY;
}

/* ------------------------------------------------------------------ */
/* Export embedding                                                    */
/*                                                                     */
/* An SVG loaded as an <img> cannot fetch external resources, so the   */
/* exported PNG/ORA would fall back to device fonts unless every face */
/* used on the page is embedded as a data URI. Bundled faces are read */
/* back from their @font-face rules in styles.css (importing the font */
/* files from JS would make Vite emit `new URL(..., import.meta.url)`,*/
/* which breaks when the built bundle is loaded as a classic script). */
/* Google faces are fetched through the css2 `text=` subset API, so   */
/* only the glyphs actually on the page are embedded.                 */
/* ------------------------------------------------------------------ */

type FontUse = {
  option: FontOption;
  chars: Set<string>;
  weights: Set<number>;
};

/** Collect the fonts a rendered SVG actually uses, from its <text>. */
function collectFontUses(root: ParentNode): FontUse[] {
  const byFamily = new Map(FONT_OPTIONS.map((option) => [option.cssFamily, option]));
  const uses = new Map<string, FontUse>();
  root.querySelectorAll('text').forEach((node) => {
    const stack = node.getAttribute('font-family') ?? '';
    const primary = stack.split(',')[0]?.trim().replace(/^['"]|['"]$/g, '');
    const option = primary ? byFamily.get(primary) : undefined;
    if (!option) return;
    let use = uses.get(option.value);
    if (!use) {
      use = { option, chars: new Set(), weights: new Set() };
      uses.set(option.value, use);
    }
    for (const char of node.textContent ?? '') use.chars.add(char);
    const weight = Number(node.getAttribute('font-weight'));
    use.weights.add(Number.isFinite(weight) && weight > 0 ? weight : 500);
  });
  return [...uses.values()].filter((use) => use.chars.size > 0);
}

const dataUriCache = new Map<string, Promise<string>>();

function fetchAsDataUri(url: string): Promise<string> {
  let cached = dataUriCache.get(url);
  if (!cached) {
    cached = (async () => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`font fetch failed: ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      let binary = '';
      const chunkSize = 0x8000;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
      }
      const mime = /\.woff2(?:[?#]|$)/.test(url)
        ? 'font/woff2'
        : /\.otf(?:[?#]|$)/.test(url)
          ? 'font/otf'
          : url.includes('fonts.gstatic.com')
            ? 'font/woff2'
            : 'font/ttf';
      return `data:${mime};base64,${btoa(binary)}`;
    })().catch((error) => {
      dataUriCache.delete(url);
      throw error;
    });
    dataUriCache.set(url, cached);
  }
  return cached;
}

/** @font-face rules for one bundled family, with the file inlined. */
async function bundledFontFaceCss(cssFamily: string): Promise<string> {
  const rules: string[] = [];
  for (const sheet of document.styleSheets) {
    let cssRules: CSSRuleList;
    try {
      cssRules = sheet.cssRules;
    } catch {
      continue; // cross-origin sheet (Google Fonts); not ours
    }
    for (const rule of cssRules) {
      // type 5 is FONT_FACE_RULE; avoid instanceof CSSFontFaceRule, which
      // some DOM implementations do not expose as a global.
      if (rule.type !== 5) continue;
      const declaration = (rule as CSSFontFaceRule).style;
      const family = declaration.getPropertyValue('font-family').replace(/^['"]|['"]$/g, '');
      if (family !== cssFamily) continue;
      const match = /url\((?:"([^"]+)"|'([^']+)'|([^)]+))\)/.exec(declaration.getPropertyValue('src'));
      const url = match?.[1] ?? match?.[2] ?? match?.[3];
      if (!url) continue;
      const absolute = new URL(url, sheet.href ?? document.baseURI).href;
      const dataUri = await fetchAsDataUri(absolute);
      const weight = declaration.getPropertyValue('font-weight') || '400';
      const style = declaration.getPropertyValue('font-style') || 'normal';
      rules.push(
        `@font-face{font-family:'${cssFamily}';src:url(${dataUri}) format('woff2');font-weight:${weight};font-style:${style}}`,
      );
    }
  }
  if (rules.length === 0) throw new Error(`bundled @font-face rule not found: ${cssFamily}`);
  return rules.join('');
}

/**
 * The weight the browser's font matching would pick from the available
 * weights for a requested weight (500 falls back to 400 before going
 * up; 700 takes the heaviest available at or below it, then faux-bold
 * synthesis covers the rest).
 */
function matchedWeight(available: number[], requested: number): number {
  if (available.includes(requested)) return requested;
  const sorted = [...available].sort((a, b) => a - b);
  if (requested <= 500) {
    const below = sorted.filter((weight) => weight < requested);
    return below.length > 0 ? below[below.length - 1] : sorted[0];
  }
  const below = sorted.filter((weight) => weight < requested);
  return below.length > 0 ? below[below.length - 1] : sorted[0];
}

const googleCssCache = new Map<string, Promise<string>>();

/** @font-face rules for one Google family, subset to the used glyphs. */
function googleFontFaceCss(use: FontUse): Promise<string> {
  const source = use.option.source;
  if (source.kind !== 'google') return Promise.resolve('');
  const weights = [...new Set([...use.weights].map((weight) => matchedWeight(source.weights, weight)))].sort(
    (a, b) => a - b,
  );
  const chars = [...use.chars].sort();
  const cacheKey = `${use.option.cssFamily}|${weights.join(',')}|${chars.join('')}`;
  let cached = googleCssCache.get(cacheKey);
  if (!cached) {
    cached = (async () => {
      const family = use.option.cssFamily.replace(/ /g, '+');
      const weightSpec = weights.length === 1 && weights[0] === 400 ? '' : `:wght@${weights.join(';')}`;
      // Chunk the glyph set so the request URL stays well within limits
      // even for dialogue-heavy pages; unicode-range keeps chunks apart.
      const chunks: string[] = [];
      for (let i = 0; i < chars.length; i += 160) chunks.push(chars.slice(i, i + 160).join(''));
      const cssParts = await Promise.all(
        chunks.map(async (chunk) => {
          const url = `https://fonts.googleapis.com/css2?family=${family}${weightSpec}&text=${encodeURIComponent(chunk)}&display=swap`;
          const response = await fetch(url);
          if (!response.ok) throw new Error(`Google Fonts css fetch failed: ${response.status}`);
          return response.text();
        }),
      );
      let css = cssParts.join('\n');
      const urls = [...new Set([...css.matchAll(/url\((https:[^)]+)\)/g)].map((match) => match[1]))];
      const dataUris = new Map(await Promise.all(urls.map(async (url) => [url, await fetchAsDataUri(url)] as const)));
      css = css.replace(/url\((https:[^)]+)\)/g, (_whole, url: string) => `url(${dataUris.get(url)})`);
      return css;
    })().catch((error) => {
      googleCssCache.delete(cacheKey);
      throw error;
    });
    googleCssCache.set(cacheKey, cached);
  }
  return cached;
}

/**
 * An @font-face stylesheet embedding every font the given SVG uses, for
 * PNG/ORA export. A face that fails to embed is skipped (its text falls
 * back to a device font) rather than failing the whole export, and its
 * label is reported through `onEmbedFailure` so the caller can warn the
 * user instead of silently exporting in a substitute face.
 * `font-synthesis:weight` keeps the 太字 toggle readable on the many
 * single-weight manga faces.
 */
export async function fontFaceCssForSvg(
  root: ParentNode,
  onEmbedFailure?: (failedLabels: string[]) => void,
): Promise<string> {
  const uses = collectFontUses(root);
  const failedLabels: string[] = [];
  const parts = await Promise.all(
    uses.map(async (use) => {
      try {
        return use.option.source.kind === 'bundled'
          ? await bundledFontFaceCss(use.option.cssFamily)
          : await googleFontFaceCss(use);
      } catch (error) {
        console.warn(`font embed failed for ${use.option.label}`, error);
        failedLabels.push(use.option.label);
        return '';
      }
    }),
  );
  if (failedLabels.length > 0) onEmbedFailure?.(failedLabels);
  return `${parts.filter(Boolean).join('\n')}text{font-synthesis:weight}`;
}
