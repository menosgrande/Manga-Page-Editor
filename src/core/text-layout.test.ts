import { describe, expect, it } from 'vitest';
import { bubbleTextBox, fitBubbleToText, layoutBubbleText, requiredBubbleExtent } from './text-layout';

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

describe('fitBubbleToText', () => {
  it('fits short text into a compact bubble', () => {
    const size = fitBubbleToText({ text: 'あ', fontSize: 28, vertical: false, currentWidth: 400, currentHeight: 300 });
    expect(size.width).toBeLessThan(200);
    expect(size.height).toBeLessThan(120);
  });

  it('grows for long text and keeps every line inside the height', () => {
    const text = 'これは長いセリフです。吹き出しの大きさを文字量に合わせて調整します。';
    const size = fitBubbleToText({ text, fontSize: 28, vertical: false, currentWidth: 230, currentHeight: 110 });
    const glyphs = layoutBubbleText({ text, x: 12, y: 8, width: size.width - 24, height: size.height - 16, fontSize: 28, vertical: false });
    const lines = new Set(glyphs.map((glyph) => Math.round(glyph.y)));
    expect(size.height).toBeGreaterThanOrEqual(lines.size * 28 * 1.4);
    expect(size.width * size.height).toBeGreaterThan(230 * 110 / 2);
  });

  it('fits vertical text with columns inside the width', () => {
    const text = '縦書きのセリフです。列の数に合わせて幅が決まります。';
    const size = fitBubbleToText({ text, fontSize: 28, vertical: true, currentWidth: 110, currentHeight: 230 });
    const glyphs = layoutBubbleText({ text, x: 12, y: 8, width: size.width - 24, height: size.height - 16, fontSize: 28, vertical: true });
    const columns = new Set(glyphs.map((glyph) => Math.round(glyph.x)));
    expect(size.width).toBeGreaterThanOrEqual(columns.size * 28 * 1.4);
  });
});

describe('fitBubbleToText aspect', () => {
  it('keeps short large text in a wide bubble instead of a tall stack', () => {
    const size = fitBubbleToText({ text: 'ドン！', fontSize: 60, vertical: false, currentWidth: 180, currentHeight: 60 });
    expect(size.width).toBeGreaterThan(size.height);
    expect(size.width).toBeGreaterThanOrEqual(180);
  });
});

describe('bubbleTextBox', () => {
  it('insets curved bubbles more than rectangles', () => {
    const oval = bubbleTextBox({ x: 0, y: 0, width: 250, height: 120, kind: 'oval' });
    const rect = bubbleTextBox({ x: 0, y: 0, width: 250, height: 120, kind: 'rect' });
    expect(oval.width).toBeLessThan(rect.width);
    expect(oval.height).toBeLessThan(rect.height);
    expect(oval.x).toBeGreaterThan(rect.x);
  });

  it('treats only strokeWidth 0 as frameless, not a transparent fill alone', () => {
    const base = { x: 0, y: 0, width: 250, height: 120, kind: 'oval', fill: 'none' };
    const frameless = bubbleTextBox({ ...base, strokeWidth: 0 });
    const transparentFramed = bubbleTextBox({ ...base });
    const framed = bubbleTextBox({ x: 0, y: 0, width: 250, height: 120, kind: 'oval' });
    expect(frameless.width).toBeGreaterThan(framed.width);
    expect(transparentFramed).toEqual(framed);
  });
});

describe('fitBubbleToText breathing room', () => {
  it('returns a size with slack beyond the tight minimum', () => {
    const size = fitBubbleToText({ text: 'これはテストのセリフです。少し長めに書いてあります。', fontSize: 28, vertical: false, currentWidth: 250, currentHeight: 120, kind: 'oval' });
    const box = bubbleTextBox({ x: 0, y: 0, width: size.width, height: size.height, kind: 'oval' });
    const glyphs = layoutBubbleText({ text: 'これはテストのセリフです。少し長めに書いてあります。', ...box, fontSize: 28, vertical: false, lineSpacing: 1.55 });
    expect(glyphs.length).toBeGreaterThan(0);
    const maxY = Math.max(...glyphs.map((glyph) => glyph.y));
    expect(maxY).toBeLessThan(box.y + box.height);
    expect(size.width).toBeGreaterThan(200);
  });
});

describe('requiredBubbleExtent', () => {
  it('computes a height at the current width that fits the text', () => {
    const text = 'これは少し長めのセリフです。文字と吹き出しの余白のバランスを見ています。さらに続きの文章も入れてみます';
    const needed = requiredBubbleExtent({ text, fontSize: 28, vertical: false, lineSpacing: 1.55, width: 250, height: 120, kind: 'oval' });
    expect(needed).toBeGreaterThan(120);
    expect(needed).toBeLessThan(620);
    const box = bubbleTextBox({ x: 0, y: 0, width: 250, height: needed, kind: 'oval' });
    const glyphs = layoutBubbleText({ text, ...box, fontSize: 28, vertical: false, lineSpacing: 1.55 });
    const maxY = Math.max(...glyphs.map((glyph) => glyph.y));
    const minY = Math.min(...glyphs.map((glyph) => glyph.y));
    expect(maxY - minY).toBeLessThan(box.height);
  });
});

describe('widow control', () => {
  it('does not leave a single character on the last line', () => {
    const text = 'これは少し長めのセリフです。文字と吹き出しの余白のバランスを見ています。さらに続きの文章も入れてみます。もっと長くして横に広がるか確かめます';
    const glyphs = layoutBubbleText({ text, x: 0, y: 0, width: 640, height: 400, fontSize: 28, vertical: false, lineSpacing: 1.55 });
    const lines = new Map<number, number>();
    for (const glyph of glyphs) {
      const key = Math.round(glyph.y);
      lines.set(key, (lines.get(key) ?? 0) + 1);
    }
    const counts = [...lines.values()];
    expect(counts.length).toBeGreaterThan(1);
    expect(counts[counts.length - 1]).toBeGreaterThan(1);
  });
});

describe('text alignment', () => {
  const box = { x: 0, y: 0, width: 200, height: 200, fontSize: 20 };
  it('aligns horizontal lines left / center / right', () => {
    const left = layoutBubbleText({ ...box, text: 'あい\nあいうえお', vertical: false, align: 'start' });
    const center = layoutBubbleText({ ...box, text: 'あい\nあいうえお', vertical: false });
    const right = layoutBubbleText({ ...box, text: 'あい\nあいうえお', vertical: false, align: 'end' });
    // Short first line: left edge fixed, center centered, right edge fixed.
    expect(left[0].x).toBeLessThan(center[0].x);
    expect(center[0].x).toBeLessThan(right[0].x);
    expect(left[0].x).toBeCloseTo(left[2].x, 0);
    expect(right[1].x).toBeCloseTo(right[6].x, 0);
  });
  it('aligns vertical columns top / center / bottom', () => {
    const top = layoutBubbleText({ ...box, text: 'あい\nあいうえお', vertical: true, align: 'start' });
    const center = layoutBubbleText({ ...box, text: 'あい\nあいうえお', vertical: true });
    const bottom = layoutBubbleText({ ...box, text: 'あい\nあいうえお', vertical: true, align: 'end' });
    expect(top[0].y).toBeLessThan(center[0].y);
    expect(center[0].y).toBeLessThan(bottom[0].y);
    expect(top[0].y).toBeCloseTo(top[2].y, 0);
  });
});
