// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ANTIQUE_FONT, FONT_GENRES, FONT_OPTIONS, fontFaceCssForSvg, glyphFontFamily } from './fonts';

describe('glyphFontFamily', () => {
  it('renders the antique default in bundled 源暎アンチック for every glyph', () => {
    expect(glyphFontFamily(ANTIQUE_FONT, 'あ')).toContain('GenEi Antique v6');
    expect(glyphFontFamily(ANTIQUE_FONT, '漢')).toContain('GenEi Antique v6');
    expect(glyphFontFamily(ANTIQUE_FONT, 'A')).toContain('GenEi Antique v6');
  });

  it('resolves known fonts and falls back to 源暎アンチック', () => {
    expect(glyphFontFamily('Yuji Syuku', 'あ')).toContain('Yuji Syuku');
    expect(glyphFontFamily('Noto Sans JP', 'あ')).toContain('Noto Sans JP');
    expect(glyphFontFamily('GenJyuu Gothic', 'あ')).toContain('GenJyuu Gothic');
    expect(glyphFontFamily('LightNovelPOP', 'あ')).toContain('LightNovelPOP');
    expect(glyphFontFamily('GenEi M Gothic v2', 'あ')).toContain('GenEi M Gothic v2');
    expect(glyphFontFamily('GenEi LateGo v2', 'あ')).toContain('GenEi LateGo v2');
    expect(glyphFontFamily('F910-Shin-comic-tai', 'あ')).toContain('F910-Shin-comic-tai');
    expect(glyphFontFamily('BIZen Antique', 'あ')).toContain('BIZen Antique');
    expect(glyphFontFamily('Tetsubin Gothic', 'あ')).toContain('Tetsubin Gothic');
    expect(glyphFontFamily(undefined, 'あ')).toContain('GenEi Antique v6');
    expect(glyphFontFamily('unknown', 'あ')).toContain('GenEi Antique v6');
  });

  it('offers 源暎アンチック first in a manga lineup browsed by genre', () => {
    expect(FONT_OPTIONS[0].value).toBe(ANTIQUE_FONT);
    expect(FONT_OPTIONS[0].label).toBe('源暎アンチック');
    expect(FONT_OPTIONS.length).toBe(31);
    // Every genre in the picker has at least one face, and every face
    // belongs to a listed genre.
    for (const { genre } of FONT_GENRES) {
      expect(FONT_OPTIONS.some((option) => option.genre === genre)).toBe(true);
    }
    for (const option of FONT_OPTIONS) {
      expect(FONT_GENRES.some(({ genre }) => genre === option.genre)).toBe(true);
    }
  });

  it('includes the proven manga faces in each genre', () => {
    const labels = (genre: string) =>
      FONT_OPTIONS.filter((option) => option.genre === genre).map((option) => option.label);
    expect(labels('アンチック')).toEqual(
      expect.arrayContaining(['源暎アンチック', '新コミック体', 'びぜんアンチック', 'しっぽりアンチック', 'しっぽりアンチックB1', 'Zenアンチック']),
    );
    expect(labels('ゴシック')).toEqual(expect.arrayContaining(['源暎エムゴ', 'ゴシック']));
    expect(labels('丸ゴシック')).toEqual(expect.arrayContaining(['源柔ゴシック', '丸ゴシック', 'キウイ丸']));
    expect(labels('明朝')).toEqual(expect.arrayContaining(['源暎こぶり明朝', '明朝', 'しっぽり明朝', 'Zenオールド明朝']));
    expect(labels('タイポス風')).toEqual(['源暎ラテゴ', '源暎ラテミン']);
    expect(labels('ポップ')).toEqual(
      expect.arrayContaining(['ラノベPOP', '源暎ぽっぷる', 'モッチーポップ', 'ハチマルポップ', 'レゲエOne', 'ロックンロールOne']),
    );
    expect(labels('極太')).toEqual(expect.arrayContaining(['鉄瓶ゴシック', '源暎きわみゴ', 'デラゴシック']));
    expect(labels('筆文字')).toEqual(expect.arrayContaining(['佑字 肅（筆文字）', '佑字 朴（筆文字・太）']));
    expect(labels('手書き・その他')).toEqual(expect.arrayContaining(['ゆうせいマジック（手書き）', 'ドットゴシック16']));
  });

  it('keeps stored values and css families unique', () => {
    expect(new Set(FONT_OPTIONS.map((option) => option.value)).size).toBe(FONT_OPTIONS.length);
    expect(new Set(FONT_OPTIONS.map((option) => option.cssFamily)).size).toBe(FONT_OPTIONS.length);
    for (const option of FONT_OPTIONS) {
      expect(option.family).toContain(option.cssFamily);
    }
  });
});

describe('fontFaceCssForSvg', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.head.innerHTML = '';
  });

  function svgWithText(family: string, weight: number, text: string): SVGSVGElement {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const node = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    node.setAttribute('font-family', family);
    node.setAttribute('font-weight', String(weight));
    node.textContent = text;
    svg.appendChild(node);
    return svg;
  }

  it('embeds a Google face subset to the glyphs on the page', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.startsWith('https://fonts.googleapis.com/')) {
        expect(url).toContain('family=Shippori+Antique');
        expect(decodeURIComponent(url)).toContain('text=あ漢');
        return {
          ok: true,
          text: async () =>
            "@font-face{font-family:'Shippori Antique';font-weight:400;src:url(https://fonts.gstatic.com/l/font?kit=x) format('woff2')}",
        };
      }
      return { ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
    });
    vi.stubGlobal('fetch', fetchMock);

    const css = await fontFaceCssForSvg(svgWithText("'Shippori Antique',sans-serif", 500, 'あ漢あ'));
    expect(css).toContain("font-family:'Shippori Antique'");
    expect(css).toContain('data:font/woff2;base64,AQID');
    expect(css).not.toContain('fonts.gstatic.com');
    expect(css).toContain('font-synthesis:weight');
  });

  it('requests the matched weight for bold Google text', async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        if (url.startsWith('https://fonts.googleapis.com/')) {
          return { ok: true, text: async () => '@font-face{font-family:\'Zen Old Mincho\';src:url(https://fonts.gstatic.com/x)}' };
        }
        return { ok: true, arrayBuffer: async () => new Uint8Array([9]).buffer };
      }),
    );

    await fontFaceCssForSvg(svgWithText("'Zen Old Mincho',serif", 700, '夜'));
    expect(urls[0]).toContain('family=Zen+Old+Mincho:wght@700');
  });

  it('embeds a bundled face from its @font-face rule', async () => {
    const style = document.createElement('style');
    style.textContent =
      "@font-face{font-family:'GenJyuu Gothic';src:url('/assets/GenJyuuGothic-Medium.woff2') format('woff2');font-weight:400}";
    document.head.appendChild(style);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        expect(url).toContain('GenJyuuGothic-Medium.woff2');
        return { ok: true, arrayBuffer: async () => new Uint8Array([4, 5]).buffer };
      }),
    );

    const css = await fontFaceCssForSvg(svgWithText("'GenJyuu Gothic','源柔ゴシック',sans-serif", 500, '行くぞ'));
    expect(css).toContain("@font-face{font-family:'GenJyuu Gothic'");
    expect(css).toContain('data:font/woff2;base64,BAU=');
  });

  it('skips a face that fails to embed instead of failing the export', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 503, text: async () => '', arrayBuffer: async () => new ArrayBuffer(0) })),
    );
    const failed: string[][] = [];
    const css = await fontFaceCssForSvg(svgWithText("'Reggae One',sans-serif", 500, 'ギャー'), (labels) =>
      failed.push(labels),
    );
    expect(css).toBe('text{font-synthesis:weight}');
    expect(failed).toEqual([['レゲエOne']]);
  });
});
