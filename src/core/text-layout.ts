export type TextGlyph = {
  text: string;
  x: number;
  y: number;
  vertical: boolean;
};

const NO_LINE_START = new Set(Array.from('、。，．・：；？！ー〜…‥）］｝」』】〉》〕〙〗〟’”ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々'));
const NO_LINE_END = new Set(Array.from('（［｛「『【〈《〔〘〖〝‘'));

function graphemes(text: string): string[] {
  return Array.from(text);
}

function advanceFor(character: string, fontSize: number, vertical: boolean, letterSpacing = 0): number {
  if (vertical) return Math.max(1, fontSize * 1.15 + letterSpacing);
  let advance = fontSize;
  if (!vertical && character === ' ') advance = fontSize * 0.35;
  else if (!vertical && /^[\u0000-\u00ff]$/.test(character)) advance = fontSize * 0.62;
  else if (!vertical && '、。，．・：；？！'.includes(character)) advance = fontSize * 0.55;
  return Math.max(1, advance + letterSpacing);
}

function wrapText(text: string, maxExtent: number, fontSize: number, vertical: boolean, letterSpacing: number): string[][] {
  const lines: string[][] = [];
  let current: string[] = [];
  let extent = 0;
  const flush = () => {
    if (current.length) lines.push(current);
    current = [];
    extent = 0;
  };

  for (const character of graphemes(text)) {
    if (character === '\n') {
      flush();
      continue;
    }
    const advance = advanceFor(character, fontSize, vertical, letterSpacing);
    if (current.length && extent + advance > maxExtent) {
      if (NO_LINE_START.has(character)) {
        current.push(character);
        flush();
        continue;
      }
      if (NO_LINE_END.has(current[current.length - 1])) {
        const opening = current.pop()!;
        extent -= advanceFor(opening, fontSize, vertical, letterSpacing);
        flush();
        current.push(opening);
        extent += advanceFor(opening, fontSize, vertical, letterSpacing);
      } else {
        flush();
      }
    }
    current.push(character);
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
      return column.map((character, rowIndex) => ({
        text: character,
        x,
        y: firstY + rowIndex * rowSpacing,
        vertical: true,
      }));
    });
  }

  const lineHeight = fontSize * lineSpacing;
  const blockHeight = lines.length * lineHeight;
  const firstBaseline = input.y + (input.height - blockHeight) / 2 + fontSize * 0.95;
  return lines.flatMap((line, lineIndex) => {
    const widths = line.map((character) => advanceFor(character, fontSize, false, letterSpacing));
    const lineWidth = widths.reduce((sum, width) => sum + width, 0);
    let cursor = input.x + (input.width - lineWidth) / 2;
    return line.map((character, characterIndex) => {
      const width = widths[characterIndex];
      const glyph = {
        text: character,
        x: cursor + width / 2,
        y: firstBaseline + lineIndex * lineHeight,
        vertical: false,
      };
      cursor += width;
      return glyph;
    });
  });
}
