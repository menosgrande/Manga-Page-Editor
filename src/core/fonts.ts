export type FontOption = {
  /** Value stored on the bubble. */
  value: string;
  label: string;
  /** CSS font-family used for rendering (per-glyph for the antique mix). */
  family: string;
  group: 'セリフ用' | '描き文字用';
};

export const ANTIQUE_FONT = 'antique';

export const FONT_OPTIONS: FontOption[] = [
  { value: ANTIQUE_FONT, label: 'アンチック（漫画セリフ）', family: "'Noto Sans JP'", group: 'セリフ用' },
  { value: 'Noto Sans JP', label: 'ゴシック', family: "'Noto Sans JP'", group: 'セリフ用' },
  { value: 'Noto Serif JP', label: '明朝', family: "'Noto Serif JP'", group: 'セリフ用' },
  { value: 'Shippori Mincho', label: 'しっぽり明朝', family: "'Shippori Mincho'", group: 'セリフ用' },
  { value: 'M PLUS Rounded 1c', label: '丸ゴシック', family: "'M PLUS Rounded 1c'", group: 'セリフ用' },
  { value: 'Kiwi Maru', label: 'キウイ丸', family: "'Kiwi Maru'", group: 'セリフ用' },
  { value: 'Yusei Magic', label: 'ゆうせいマジック（手書き）', family: "'Yusei Magic'", group: '描き文字用' },
  { value: 'Yuji Syuku', label: '佑字 肅（筆文字）', family: "'Yuji Syuku'", group: '描き文字用' },
  { value: 'Mochiy Pop One', label: 'モッチーポップ', family: "'Mochiy Pop One'", group: '描き文字用' },
  { value: 'Kaisei Decol', label: '解星デコル', family: "'Kaisei Decol'", group: '描き文字用' },
  { value: 'DotGothic16', label: 'ドットゴシック16', family: "'DotGothic16'", group: '描き文字用' },
];

export const FONT_VALUES = new Set(FONT_OPTIONS.map((option) => option.value));

function isKanji(text: string): boolean {
  const code = text.codePointAt(0) ?? 0;
  return (code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf) || (code >= 0xf900 && code <= 0xfaff);
}

/**
 * The antique style mixes gothic kana with mincho kanji, the standard
 * manga dialogue look. Glyphs are rendered one by one, so the mix is
 * applied per glyph.
 */
export function glyphFontFamily(fontFamily: string | undefined, glyphText: string): string {
  if (fontFamily === ANTIQUE_FONT) return isKanji(glyphText) ? "'Noto Serif JP'" : "'Noto Sans JP'";
  const option = FONT_OPTIONS.find((item) => item.value === fontFamily);
  return option?.family ?? "'Noto Sans JP'";
}
