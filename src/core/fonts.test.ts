import { describe, expect, it } from 'vitest';
import { ANTIQUE_FONT, FONT_OPTIONS, glyphFontFamily } from './fonts';

describe('glyphFontFamily', () => {
  it('mixes gothic kana with mincho kanji for the antique style', () => {
    expect(glyphFontFamily(ANTIQUE_FONT, 'あ')).toContain('Noto Sans JP');
    expect(glyphFontFamily(ANTIQUE_FONT, '漢')).toContain('Noto Serif JP');
    expect(glyphFontFamily(ANTIQUE_FONT, 'A')).toContain('Noto Sans JP');
  });

  it('resolves known fonts and falls back to gothic', () => {
    expect(glyphFontFamily('Yuji Syuku', 'あ')).toContain('Yuji Syuku');
    expect(glyphFontFamily(undefined, 'あ')).toContain('Noto Sans JP');
    expect(glyphFontFamily('unknown', 'あ')).toContain('Noto Sans JP');
  });

  it('offers a manga lineup in two groups', () => {
    expect(FONT_OPTIONS.length).toBeGreaterThanOrEqual(10);
    expect(FONT_OPTIONS.some((option) => option.group === 'セリフ用')).toBe(true);
    expect(FONT_OPTIONS.some((option) => option.group === '描き文字用')).toBe(true);
  });
});
