import { describe, expect, it } from 'vitest';
import { layoutBubbleText } from './text-layout';

describe('Japanese bubble text layout', () => {
  it('wraps horizontal text into centered lines', () => {
    const glyphs = layoutBubbleText({
      text: 'これは漫画のセリフです。', x: 0, y: 0, width: 150, height: 100, fontSize: 20, vertical: false,
    });
    expect(glyphs.length).toBe(12);
    expect(new Set(glyphs.map((glyph) => glyph.y)).size).toBeGreaterThan(1);
  });

  it('lays out vertical text from right to left', () => {
    const glyphs = layoutBubbleText({
      text: '縦書きの文章です', x: 0, y: 0, width: 120, height: 150, fontSize: 20, vertical: true,
    });
    const columns = Array.from(new Set(glyphs.map((glyph) => glyph.x)));
    expect(columns.length).toBeGreaterThan(1);
    expect(columns[0]).toBeGreaterThan(columns[columns.length - 1]);
  });

  it('keeps closing punctuation off the start of a new line', () => {
    const glyphs = layoutBubbleText({
      text: 'あいうえお、かきくけこ', x: 0, y: 0, width: 70, height: 200, fontSize: 20, vertical: false,
    });
    const lines = new Map<number, string[]>();
    for (const glyph of glyphs) lines.set(glyph.y, [...(lines.get(glyph.y) ?? []), glyph.text]);
    expect(Array.from(lines.values()).some((line) => line[0] === '、')).toBe(false);
  });

  it('keeps opening brackets off the end of a line', () => {
    const glyphs = layoutBubbleText({
      text: 'あいうえ「おかきくけこ', x: 0, y: 0, width: 70, height: 200, fontSize: 20, vertical: false,
    });
    const lines = new Map<number, string[]>();
    for (const glyph of glyphs) lines.set(glyph.y, [...(lines.get(glyph.y) ?? []), glyph.text]);
    expect(Array.from(lines.values()).some((line) => line[line.length - 1] === '「')).toBe(false);
  });

  it('returns no glyphs for empty text', () => {
    expect(layoutBubbleText({
      text: '', x: 0, y: 0, width: 100, height: 100, fontSize: 20, vertical: false,
    })).toEqual([]);
  });
});
