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

  it('changes line spacing and letter spacing predictably', () => {
    const base = layoutBubbleText({ text: 'あいうえおかきくけこ', x: 0, y: 0, width: 80, height: 200, fontSize: 20, vertical: false, lineSpacing: 1, letterSpacing: 0 });
    const spaced = layoutBubbleText({ text: 'あいうえおかきくけこ', x: 0, y: 0, width: 80, height: 200, fontSize: 20, vertical: false, lineSpacing: 1.8, letterSpacing: 2 });
    const baseRows = Array.from(new Set(base.map((glyph) => glyph.y))).sort((a, b) => a - b);
    const spacedRows = Array.from(new Set(spaced.map((glyph) => glyph.y))).sort((a, b) => a - b);
    expect(spacedRows[1] - spacedRows[0]).toBeGreaterThan(baseRows[1] - baseRows[0]);
    expect(spaced[0].x).not.toBe(base[0].x);
  });

  it('returns no glyphs for empty text', () => {
    expect(layoutBubbleText({
      text: '', x: 0, y: 0, width: 100, height: 100, fontSize: 20, vertical: false,
    })).toEqual([]);
  });
  it('keeps combining characters in one grapheme cluster', () => {
    const glyphs = layoutBubbleText({
      text: 'か\u3099く', x: 0, y: 0, width: 200, height: 100, fontSize: 20, vertical: false,
    });
    expect(glyphs.map((g) => g.text)).toEqual(['か\u3099', 'く']);
  });

  it('sets short half-width runs horizontally in vertical text (tate-chu-yoko)', () => {
    const glyphs = layoutBubbleText({
      text: '第12話', x: 0, y: 0, width: 100, height: 300, fontSize: 20, vertical: true,
    });
    expect(glyphs.map((g) => g.text)).toEqual(['第', '12', '話']);
    const tcy = glyphs[1];
    expect(tcy.vertical).toBe(false);
    expect(tcy.scale).toBeLessThan(1);
    expect(glyphs[0].vertical).toBe(true);
  });

  it('keeps longer half-width runs as individual vertical glyphs', () => {
    const glyphs = layoutBubbleText({
      text: 'ABC', x: 0, y: 0, width: 100, height: 300, fontSize: 20, vertical: true,
    });
    expect(glyphs.map((g) => g.text)).toEqual(['A', 'B', 'C']);
    expect(glyphs.every((g) => g.vertical)).toBe(true);
  });

});
