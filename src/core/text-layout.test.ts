import { describe, expect, it } from 'vitest';
import { bubbleTextBox, fitBubbleToText, layoutBubbleText, requiredBubbleExtent, RUBY_SCALE, stripRubyNotation } from './text-layout';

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

  it('top-aligns vertical columns on one shared top edge', () => {
    const glyphs = layoutBubbleText({
      text: 'じゃあ、今年の合宿も頑張ろうね！', x: 0, y: 0, width: 140, height: 190, fontSize: 22, vertical: true,
    });
    const columns = new Map<number, number[]>();
    for (const glyph of glyphs) columns.set(glyph.x, [...(columns.get(glyph.x) ?? []), glyph.y]);
    expect(columns.size).toBeGreaterThan(1);
    // Every column starts at the same y; short columns end early.
    const tops = Array.from(columns.values()).map((ys) => Math.min(...ys));
    expect(new Set(tops).size).toBe(1);
    // Default column pitch is 1.25em.
    const xs = Array.from(columns.keys()).sort((a, b) => b - a);
    expect(xs[0] - xs[1]).toBeCloseTo(22 * 1.25, 5);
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

  it('sets the ellipsis vertically in vertical text, horizontally otherwise', () => {
    const vertical = layoutBubbleText({
      text: 'ねえ…もう一杯だけ……', x: 0, y: 0, width: 160, height: 300, fontSize: 20, vertical: true,
    });
    // … (U+2026) becomes ︙ (U+FE19) so the dots run down the column;
    // no horizontal ellipsis glyph remains in the vertical layout.
    expect(vertical.map((g) => g.text)).toContain('︙');
    expect(vertical.map((g) => g.text)).not.toContain('…');
    expect(vertical.filter((g) => g.text === '︙')).toHaveLength(3);

    const horizontal = layoutBubbleText({
      text: 'ねえ…もう一杯だけ……', x: 0, y: 0, width: 300, height: 100, fontSize: 20, vertical: false,
    });
    expect(horizontal.map((g) => g.text)).toContain('…');
    expect(horizontal.map((g) => g.text)).not.toContain('︙');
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
    expect(size.height).toBeGreaterThanOrEqual(lines.size * 28 * 1.25);
    expect(size.width * size.height).toBeGreaterThan(230 * 110 / 2);
  });

  it('fits vertical text with columns inside the width', () => {
    const text = '縦書きのセリフです。列の数に合わせて幅が決まります。';
    const size = fitBubbleToText({ text, fontSize: 28, vertical: true, currentWidth: 110, currentHeight: 230 });
    const glyphs = layoutBubbleText({ text, x: 12, y: 8, width: size.width - 24, height: size.height - 16, fontSize: 28, vertical: true });
    const columns = new Set(glyphs.map((glyph) => Math.round(glyph.x)));
    expect(size.width).toBeGreaterThanOrEqual(columns.size * 28 * 1.25);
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
    // Oval margin is 0.91 of the 0.68em base at the default 22px:
    // enough for the curve, not so much that the dialogue floats.
    expect(oval.x).toBeCloseTo(22 * 0.68 * 0.91, 5);
    expect(oval.y).toBeCloseTo(22 * 0.68 * 0.91, 5);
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

describe('ruby (furigana)', () => {
  it('sets ruby at half size to the right of vertical base text', () => {
    const glyphs = layoutBubbleText({
      text: '｜漢字《かんじ》だ', x: 0, y: 0, width: 200, height: 300,
      fontSize: 22, vertical: true,
    });
    const base = glyphs.filter((g) => !g.ruby);
    const ruby = glyphs.filter((g) => g.ruby);
    expect(base.map((g) => g.text).join('')).toBe('漢字だ');
    expect(ruby.map((g) => g.text).join('')).toBe('かんじ');
    expect(RUBY_SCALE).toBe(0.5);
    expect(ruby.every((g) => g.scale === RUBY_SCALE)).toBe(true);
    // Ruby column sits right of the base column (vertical reading),
    // clear of the parent glyph but still attached to it.
    expect(Math.min(...ruby.map((g) => g.x))).toBeGreaterThan(base[0].x + 22 * 0.7);
    expect(Math.min(...ruby.map((g) => g.x))).toBeLessThan(base[0].x + 22 * 0.85);
    // Half-size glyphs advance at about their own size, not the
    // parent's, so a long reading does not sprawl past its base.
    expect(ruby[2].y - ruby[1].y).toBeLessThanOrEqual(22 * 0.55);
  });

  it('keeps the ruby column pitch at a 1.5em floor, not spacing plus a half column', () => {
    const pitchOf = (lineSpacing?: number) => {
      const glyphs = layoutBubbleText({
        text: 'じゃあ、今年の｜合宿《がっしゅく》も頑張ろうね！', x: 0, y: 0, width: 220, height: 220,
        fontSize: 22, vertical: true, lineSpacing,
      }).filter((g) => !g.ruby);
      const xs = Array.from(new Set(glyphs.map((g) => g.x))).sort((a, b) => b - a);
      return xs[0] - xs[1];
    };
    // Default 1.25em spacing: ruby raises the pitch only to the floor.
    expect(pitchOf()).toBeCloseTo(22 * 1.5, 5);
    // A wider user spacing is respected as-is, with nothing added.
    expect(pitchOf(1.8)).toBeCloseTo(22 * 1.8, 5);
  });

  it('accepts an unmarked kanji run before 《》 and sets ruby above horizontal text', () => {
    const glyphs = layoutBubbleText({
      text: '漢字《かんじ》', x: 0, y: 0, width: 300, height: 120,
      fontSize: 22, vertical: false,
    });
    const base = glyphs.filter((g) => !g.ruby);
    const ruby = glyphs.filter((g) => g.ruby);
    expect(base.map((g) => g.text).join('')).toBe('漢字');
    expect(ruby.map((g) => g.text).join('')).toBe('かんじ');
    expect(Math.max(...ruby.map((g) => g.y))).toBeLessThan(base[0].y);
  });

  it('strips ruby notation for display outside the bubble', () => {
    expect(stripRubyNotation('じゃあ、今年の｜合宿《がっしゅく》も頑張ろうね')).toBe('じゃあ、今年の合宿も頑張ろうね');
    expect(stripRubyNotation('漢字《かんじ》だ')).toBe('漢字だ');
    expect(stripRubyNotation('ルビなし')).toBe('ルビなし');
  });

  it('keeps unclosed ruby notation as literal text', () => {
    const glyphs = layoutBubbleText({
      text: '漢字《かんじ', x: 0, y: 0, width: 300, height: 120,
      fontSize: 22, vertical: false,
    });
    expect(glyphs.some((g) => g.ruby)).toBe(false);
    expect(glyphs.map((g) => g.text).join('')).toContain('《');
  });

  it('does not count ruby glyphs as extra lines when fitting', () => {
    const plain = fitBubbleToText({
      text: '漢字だよ', fontSize: 22, vertical: true,
      currentWidth: 120, currentHeight: 240,
    });
    const withRuby = fitBubbleToText({
      text: '｜漢字《かんじ》だよ', fontSize: 22, vertical: true,
      currentWidth: 120, currentHeight: 240,
    });
    // Same column count; only the ruby side room widens the bubble.
    expect(withRuby.height).toBeLessThanOrEqual(plain.height + 30);
    expect(withRuby.width).toBeGreaterThanOrEqual(plain.width);
  });
});

describe('arc lettering', () => {
  it('arches horizontal text up in the middle and rotates glyphs', () => {
    const glyphs = layoutBubbleText({
      text: 'あいうえお', x: 0, y: 0, width: 300, height: 120,
      fontSize: 32, vertical: false, arc: 1,
    });
    const middle = glyphs[2];
    expect(middle.y).toBeLessThan(glyphs[0].y);
    expect(middle.y).toBeLessThan(glyphs[4].y);
    expect(glyphs[0].rotate).toBeLessThan(0);
    expect(glyphs[4].rotate).toBeGreaterThan(0);
  });

  it('bows vertical text sideways', () => {
    const glyphs = layoutBubbleText({
      text: 'あいうえお', x: 0, y: 0, width: 120, height: 300,
      fontSize: 32, vertical: true, arc: 1,
    });
    expect(glyphs[2].x).toBeGreaterThan(glyphs[0].x);
    expect(glyphs[2].x).toBeGreaterThan(glyphs[4].x);
  });

  it('leaves layout unchanged without arc', () => {
    const glyphs = layoutBubbleText({
      text: 'あい', x: 0, y: 0, width: 200, height: 100,
      fontSize: 22, vertical: false,
    });
    expect(glyphs.every((g) => g.rotate === undefined)).toBe(true);
  });
});

describe('diamond composition (Postext-style lettering)', () => {
  const columnLengths = (text: string, width: number, height: number, vertical: boolean) => {
    const glyphs = layoutBubbleText({ text, x: 0, y: 0, width, height, fontSize: 20, vertical, lineSpacing: 1.35 });
    const groups = new Map<number, number>();
    for (const glyph of glyphs) {
      const key = Math.round(vertical ? glyph.x : glyph.y);
      groups.set(key, (groups.get(key) ?? 0) + 1);
    }
    return [...groups.values()];
  };

  it('tapers vertical columns: middle longest, ends shorter, no stub', () => {
    // 28 characters at a capacity of about 11 per column: greedy would
    // give 11/11/5; the diamond gives roughly 8/11/8.
    const text = 'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふ';
    const lengths = columnLengths(text, 220, 275, true);
    expect(lengths.length).toBe(3);
    expect(lengths[1]).toBeGreaterThanOrEqual(lengths[0]);
    expect(lengths[1]).toBeGreaterThanOrEqual(lengths[2]);
    expect(lengths[2]).toBeGreaterThanOrEqual(6);
    expect(lengths.reduce((a, b) => a + b, 0)).toBe(Array.from(text).length);
  });

  it('balances two columns instead of filling the first', () => {
    const text = 'あいうえおかきくけこさしすせそたちつ';
    const lengths = columnLengths(text, 220, 275, true);
    expect(lengths.length).toBe(2);
    expect(Math.abs(lengths[0] - lengths[1])).toBeLessThanOrEqual(1);
  });

  it('tapers horizontal lines the same way', () => {
    const text = 'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふ';
    const lengths = columnLengths(text, 275, 220, false);
    expect(lengths.length).toBe(3);
    expect(lengths[1]).toBeGreaterThanOrEqual(lengths[0]);
    expect(lengths[2]).toBeGreaterThanOrEqual(6);
  });

  it('keeps kinsoku: no column starts with closing punctuation', () => {
    const text = 'これはテストです。少し長めのセリフを入れて、折り返しを見ます。';
    const glyphs = layoutBubbleText({ text, x: 0, y: 0, width: 220, height: 240, fontSize: 20, vertical: true });
    const columns = new Map<number, string[]>();
    for (const glyph of glyphs) {
      const key = Math.round(glyph.x);
      columns.set(key, [...(columns.get(key) ?? []), glyph.text]);
    }
    for (const column of columns.values()) {
      expect('、。！？'.includes(column[0])).toBe(false);
    }
    expect([...columns.values()].flat().join('')).toBe(text);
  });
});

describe('uniform text margin', () => {
  it('insets the text box by the same margin on every side', () => {
    const box = bubbleTextBox({ x: 0, y: 0, width: 250, height: 340, kind: 'oval', fontSize: 22 });
    expect(box.x).toBeCloseTo(box.y, 5);
    expect(250 - box.width).toBeCloseTo(340 - box.height, 5);
    expect(box.x).toBeCloseTo(22 * 0.68 * 0.91, 5);
  });

  it('fit size is the text block plus the uniform margin', () => {
    const text = 'じゃあ、今年の合宿も頑張ろうね！';
    const size = fitBubbleToText({ text, fontSize: 22, vertical: true, lineSpacing: 1.35, currentWidth: 156, currentHeight: 200, kind: 'oval' });
    const box = bubbleTextBox({ x: 0, y: 0, width: size.width, height: size.height, kind: 'oval', fontSize: 22 });
    const glyphs = layoutBubbleText({ text, ...box, fontSize: 22, vertical: true, lineSpacing: 1.35 });
    const xs = glyphs.map((g) => g.x);
    const ys = glyphs.map((g) => g.y);
    // Glyphs stay inside the bubble with margin on all sides.
    expect(Math.min(...xs)).toBeGreaterThan(11);
    expect(Math.max(...xs)).toBeLessThan(size.width - 11);
    expect(Math.min(...ys)).toBeGreaterThan(11);
    expect(Math.max(...ys)).toBeLessThan(size.height - 11);
  });
});

describe('phrase-boundary breaks', () => {
  const columnsOf = (text: string) => {
    const size = fitBubbleToText({ text, fontSize: 22, vertical: true, lineSpacing: 1.3, currentWidth: 136, currentHeight: 200, kind: 'oval' });
    const box = bubbleTextBox({ x: 0, y: 0, width: size.width, height: size.height, kind: 'oval', fontSize: 22 });
    const glyphs = layoutBubbleText({ text, ...box, fontSize: 22, vertical: true, lineSpacing: 1.3 });
    const columns = new Map<number, string[]>();
    for (const glyph of glyphs.filter((g) => !g.ruby)) {
      const key = Math.round(glyph.x);
      columns.set(key, [...(columns.get(key) ?? []), glyph.text]);
    }
    return [...columns.values()].map((column) => column.join(''));
  };

  it('does not split 今年 or a ruby base across columns', () => {
    const columns = columnsOf('じゃあ、今年の｜合宿《がっしゅく》も頑張ろうね！');
    expect(columns.join('')).toBe('じゃあ、今年の合宿も頑張ろうね！');
    expect(columns.some((column) => column.endsWith('今'))).toBe(false);
    expect(columns.some((column) => column.endsWith('合'))).toBe(false);
  });

  it('does not split まだ / 考えて in a narration line', () => {
    const columns = columnsOf('この時はまだ、帰り道のことなんて考えてなかった');
    expect(columns.some((column) => column.endsWith('ま'))).toBe(false);
    expect(columns.some((column) => column.endsWith('考'))).toBe(false);
  });
});
