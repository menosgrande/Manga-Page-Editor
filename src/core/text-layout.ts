export type TextGlyph = {
  text: string;
  x: number;
  y: number;
  vertical: boolean;
  // Tate-chu-yoko cells render horizontally at a reduced size.
  scale?: number;
};

const NO_LINE_START = new Set(Array.from('、。，．・：；？！ー〜…‥）］｝」』】〉》〕〙〗〟’”ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々'));
const NO_LINE_END = new Set(Array.from('（［｛「『【〈《〔〘〖〝‘'));

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl
  ? new Intl.Segmenter('ja', { granularity: 'grapheme' })
  : null;

function graphemes(text: string): string[] {
  if (segmenter) return [...segmenter.segment(text)].map((part) => part.segment);
  return Array.from(text);
}

// Kinsoku rules look at the first code point of a grapheme cluster.
function head(cluster: string): string {
  return Array.from(cluster)[0] ?? cluster;
}

type Unit = { text: string; tcy: boolean };

// In vertical text, short runs of half-width alphanumerics (up to two
// characters) are set horizontally in one cell (tate-chu-yoko).
function units(text: string, vertical: boolean): Unit[] {
  const clusters = graphemes(text);
  if (!vertical) return clusters.map((cluster) => ({ text: cluster, tcy: false }));
  const result: Unit[] = [];
  let index = 0;
  while (index < clusters.length) {
    if (/^[0-9A-Za-z]$/.test(clusters[index])) {
      let end = index;
      while (end < clusters.length && /^[0-9A-Za-z]$/.test(clusters[end])) end++;
      const run = clusters.slice(index, end);
      if (run.length <= 2) {
        result.push({ text: run.join(''), tcy: true });
      } else {
        run.forEach((cluster) => result.push({ text: cluster, tcy: false }));
      }
      index = end;
    } else {
      result.push({ text: clusters[index], tcy: false });
      index++;
    }
  }
  return result;
}

function advanceFor(unit: Unit, fontSize: number, vertical: boolean, letterSpacing = 0): number {
  if (vertical) return Math.max(1, fontSize * 1.15 + letterSpacing);
  const character = head(unit.text);
  let advance = fontSize;
  if (character === ' ') advance = fontSize * 0.35;
  else if (/^[\u0000-\u00ff]$/.test(character)) advance = fontSize * 0.62;
  else if ('、。，．・：；？！'.includes(character)) advance = fontSize * 0.55;
  return Math.max(1, advance + letterSpacing);
}

function wrapText(text: string, maxExtent: number, fontSize: number, vertical: boolean, letterSpacing: number): Unit[][] {
  const lines: Unit[][] = [];
  let current: Unit[] = [];
  let extent = 0;
  const flush = () => {
    if (current.length) lines.push(current);
    current = [];
    extent = 0;
  };

  for (const unit of units(text, vertical)) {
    if (unit.text === '\n') {
      flush();
      continue;
    }
    const advance = advanceFor(unit, fontSize, vertical, letterSpacing);
    if (current.length && extent + advance > maxExtent) {
      if (NO_LINE_START.has(head(unit.text))) {
        current.push(unit);
        flush();
        continue;
      }
      if (NO_LINE_END.has(head(current[current.length - 1].text))) {
        const opening = current.pop()!;
        extent -= advanceFor(opening, fontSize, vertical, letterSpacing);
        flush();
        current.push(opening);
        extent += advanceFor(opening, fontSize, vertical, letterSpacing);
      } else {
        flush();
      }
    }
    current.push(unit);
    extent += advance;
  }
  flush();
  return lines;
}

export function layoutBubbleText(input: {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  vertical: boolean;
  lineSpacing?: number;
  letterSpacing?: number;
}): TextGlyph[] {
  const fontSize = Math.max(8, Math.min(96, input.fontSize));
  const padding = Math.max(8, fontSize * 0.35);
  const innerWidth = Math.max(fontSize, input.width - padding * 2);
  const innerHeight = Math.max(fontSize, input.height - padding * 2);
  const lineSpacing = Math.max(0.8, Math.min(2.4, input.lineSpacing ?? 1.4));
  const letterSpacing = Math.max(-2, Math.min(12, input.letterSpacing ?? 0));
  const lines = wrapText(
    input.text,
    input.vertical ? innerHeight : innerWidth,
    fontSize,
    input.vertical,
    letterSpacing,
  );
  if (!lines.length) return [];

  if (input.vertical) {
    const rowSpacing = fontSize * 1.15 + letterSpacing;
    const columnSpacing = fontSize * lineSpacing;
    const blockWidth = lines.length * columnSpacing;
    const rightmostX = input.x + input.width / 2 + blockWidth / 2 - columnSpacing / 2;
    return lines.flatMap((column, columnIndex) => {
      const blockHeight = column.length * rowSpacing;
      const firstY = input.y + (input.height - blockHeight) / 2 + fontSize * 0.58;
      const x = rightmostX - columnIndex * columnSpacing;
      return column.map((unit, rowIndex) => ({
        text: unit.text,
        x,
        y: firstY + rowIndex * rowSpacing,
        vertical: !unit.tcy,
        ...(unit.tcy ? { scale: unit.text.length > 1 ? 0.8 : 0.95 } : {}),
      }));
    });
  }

  const lineHeight = fontSize * lineSpacing;
  const blockHeight = lines.length * lineHeight;
  const firstBaseline = input.y + (input.height - blockHeight) / 2 + fontSize * 0.95;
  return lines.flatMap((line, lineIndex) => {
    const widths = line.map((unit) => advanceFor(unit, fontSize, false, letterSpacing));
    const lineWidth = widths.reduce((sum, width) => sum + width, 0);
    let cursor = input.x + (input.width - lineWidth) / 2;
    return line.map((unit, characterIndex) => {
      const width = widths[characterIndex];
      const glyph = {
        text: unit.text,
        x: cursor + width / 2,
        y: firstBaseline + lineIndex * lineHeight,
        vertical: false,
      };
      cursor += width;
      return glyph;
    });
  });
}
