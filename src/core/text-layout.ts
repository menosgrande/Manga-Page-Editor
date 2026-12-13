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
  // Widow control: a last line of a single character reads badly, so pull
  // one or two units down from the previous line when kinsoku allows.
  if (lines.length > 1 && lines[lines.length - 1].length === 1) {
    const previous = lines[lines.length - 2];
    const last = lines[lines.length - 1];
    for (const moveCount of [1, 2]) {
      if (previous.length <= moveCount + 1) continue;
      const moved = previous.slice(previous.length - moveCount);
      const remaining = previous.slice(0, previous.length - moveCount);
      if (NO_LINE_START.has(head(moved[0].text))) continue;
      if (NO_LINE_END.has(head(remaining[remaining.length - 1].text))) continue;
      lines[lines.length - 2] = remaining;
      lines[lines.length - 1] = [...moved, ...last];
      break;
    }
  }
  return lines;
}

export type BubbleTextBoxInput = { x: number; y: number; width: number; height: number; kind?: string; fill?: string; strokeWidth?: number };

/**
 * The rectangle text may occupy inside a bubble. Curved shapes narrow
 * toward the top and bottom, so their text box is inset more than a
 * rectangle's; without this, lines near the edges touch the outline.
 */
export function bubbleTextBox(bubble: BubbleTextBoxInput): { x: number; y: number; width: number; height: number } {
  const curved = bubble.kind === 'oval' || bubble.kind === 'cloud' || bubble.kind === 'shout';
  const rounded = bubble.kind === 'rounded' || bubble.kind === 'tag';
  // Frameless text (枠なし縦書き) has no outline to stay inside, so it
  // uses the full rectangle instead of the curved-shape insets. Only an
  // explicit strokeWidth of 0 is frameless: an unset width renders at
  // the default 3px outline, so a transparent fill alone still has a
  // frame the text must stay inside.
  const frameless = bubble.fill === 'none' && !(bubble.strokeWidth ?? 3);
  // Hexagon points at the sides, so text needs more side room than top/bottom.
  const padX = frameless ? 9 : bubble.kind === 'hex' ? bubble.width * 0.12 : curved ? bubble.width * 0.08 : rounded ? bubble.width * 0.045 : 9;
  const padY = frameless ? 8 : bubble.kind === 'hex' ? bubble.height * 0.07 : curved ? bubble.height * 0.09 : rounded ? bubble.height * 0.05 : 8;
  return {
    x: bubble.x + padX,
    y: bubble.y + padY,
    width: Math.max(20, bubble.width - padX * 2),
    height: Math.max(20, bubble.height - padY * 2),
  };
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
  align?: 'start' | 'center' | 'end';
}): TextGlyph[] {
  const fontSize = Math.max(8, Math.min(96, input.fontSize));
  const padding = Math.max(6, fontSize * 0.22);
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
      const align = input.align ?? 'center';
      const top = align === 'start' ? input.y + padding
        : align === 'end' ? input.y + input.height - padding - blockHeight
        : input.y + (input.height - blockHeight) / 2;
      const firstY = top + fontSize * 0.58;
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
    const align = input.align ?? 'center';
    let cursor = align === 'start' ? input.x + padding
      : align === 'end' ? input.x + input.width - padding - lineWidth
      : input.x + (input.width - lineWidth) / 2;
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

/**
 * Smallest bubble size that fits the text at the current font settings.
 * Searches widths (heights for vertical text) and keeps the candidate
 * with the smallest area, breaking ties toward the current size.
 */
/**
 * The bubble height (horizontal text) or width (vertical text) needed for
 * the text to fit at the bubble's current other dimension, with a small
 * breathing margin. Used for auto-growing bubbles while typing.
 */
export function requiredBubbleExtent(input: {
  text: string;
  fontSize: number;
  vertical: boolean;
  lineSpacing?: number;
  letterSpacing?: number;
  width: number;
  height: number;
  kind?: string;
  fill?: string;
  strokeWidth?: number;
}): number {
  const box = bubbleTextBox({ x: 0, y: 0, width: input.width, height: input.height, kind: input.kind, fill: input.fill, strokeWidth: input.strokeWidth });
  const glyphs = layoutBubbleText({
    text: input.text, ...box, fontSize: input.fontSize, vertical: input.vertical,
    lineSpacing: input.lineSpacing, letterSpacing: input.letterSpacing,
  });
  if (!glyphs.length) return input.vertical ? input.width : input.height;
  const lineHeight = input.fontSize * (input.lineSpacing ?? 1.4);
  if (!input.vertical) {
    const lines = new Set(glyphs.map((glyph) => Math.round(glyph.y))).size;
    const ratio = box.height / input.height;
    return Math.ceil(((lines * lineHeight) / ratio) * 1.02);
  }
  const columns = new Set(glyphs.map((glyph) => Math.round(glyph.x))).size;
  const ratio = box.width / input.width;
  return Math.ceil(((columns * lineHeight) / ratio) * 1.02);
}

export function fitBubbleToText(input: {
  text: string;
  fontSize: number;
  vertical: boolean;
  lineSpacing?: number;
  letterSpacing?: number;
  currentWidth: number;
  currentHeight: number;
  kind?: string;
  fill?: string;
  strokeWidth?: number;
}): { width: number; height: number } {
  const lineHeight = input.fontSize * (input.lineSpacing ?? 1.4);
  const countLines = (width: number, height: number): number => {
    const glyphs = layoutBubbleText({
      text: input.text, x: 0, y: 0, width, height,
      fontSize: input.fontSize, vertical: input.vertical,
      lineSpacing: input.lineSpacing, letterSpacing: input.letterSpacing,
    });
    if (!glyphs.length) return 1;
    const lines = new Set(glyphs.map((glyph) => Math.round(input.vertical ? glyph.x : glyph.y)));
    return lines.size;
  };
  // Area alone prefers a narrow tall stack for short large text; penalize
  // drifting far from the current bubble's aspect so a wide bubble stays
  // wide unless the text really needs the height.
  const currentAspect = input.currentWidth / Math.max(1, input.currentHeight);
  const scoreOf = (width: number, height: number): number => {
    const drift = Math.abs(Math.log((width / height) / currentAspect));
    return width * height * (1 + drift * 0.6) + Math.abs(width - input.currentWidth);
  };
  let best: { width: number; height: number; score: number } | null = null;
  if (!input.vertical) {
    for (let inner = 40; inner <= 620; inner += 10) {
      const lines = countLines(inner, 100000);
      const width = inner + 16;
      const height = Math.ceil(lines * lineHeight) + 10;
      const score = scoreOf(width, height);
      if (!best || score < best.score) best = { width, height, score };
    }
  } else {
    for (let inner = 40; inner <= 620; inner += 10) {
      const lines = countLines(100000, inner);
      const height = inner + 10;
      const width = Math.ceil(lines * lineHeight) + 16;
      const score = scoreOf(width, height);
      if (!best || score < best.score) best = { width, height, score };
    }
  }
  // Grow past the tight minimum so the text sits with breathing room,
  // and compensate for the shape insets the text box will apply.
  const probe = bubbleTextBox({ x: 0, y: 0, width: best!.width, height: best!.height, kind: input.kind, fill: input.fill, strokeWidth: input.strokeWidth });
  const insetX = best!.width - probe.width;
  const insetY = best!.height - probe.height;
  return {
    width: Math.max(44, Math.ceil((best!.width + insetX) * 1.04)),
    height: Math.max(34, Math.ceil((best!.height + insetY) * 1.04)),
  };
}
