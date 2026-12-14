export type TextGlyph = {
  text: string;
  x: number;
  y: number;
  vertical: boolean;
  // Tate-chu-yoko cells render horizontally at a reduced size.
  scale?: number;
  /** Ruby (furigana) glyph: half size, beside/above its base character.
   * Excluded from line/column counting when fitting the bubble. */
  ruby?: boolean;
  /** Rotation in degrees for arc-shaped lettering (描き文字の弧状変形). */
  rotate?: number;
};

/**
 * Ruby size relative to its base character. A finished manga page
 * sets furigana at about half the parent size: large enough to read,
 * small enough that it stays annotation rather than a second line of
 * dialogue. The step and offset below are derived from that half
 * size, with only a hair of clearance from the base glyph.
 */
export const RUBY_SCALE = 0.62;
const RUBY_STEP = RUBY_SCALE * 1.08;
const RUBY_OFFSET = 0.5 + RUBY_SCALE / 2 + 0.18;
// Ruby needs enough room beside/above its base column, but it is a
// floor on the pitch rather than an extra half column added on top of
// the line spacing: at the 1.25em default the ruby pitch is 1.62em,
// not 1.75em, so a ruby column does not blow the whole block apart.
const RUBY_MIN_LINE_SPACING = 1.62;

/** Default line spacing (行間), as a multiple of the font size. A drawn
 * manga page sets vertical columns about one and a quarter em apart —
 * the gap between columns is roughly a quarter of a character — while
 * the glyphs stack almost touching down the column (see the 1.06em
 * row advance). Much tighter and the columns merge into a block; much
 * wider and the dialogue floats apart. */
export const DEFAULT_LINE_SPACING = 1.25;

function effectiveLineSpacing(lineSpacing: number, rubyPresent: boolean): number {
  return rubyPresent ? Math.max(lineSpacing, RUBY_MIN_LINE_SPACING) : lineSpacing;
}

const NO_LINE_START = new Set(Array.from('、。，．・：；？！ー〜…‥）］｝」』】〉》〕〙〗〟’”ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々'));
const NO_LINE_END = new Set(Array.from('（［｛「『【〈《〔〘〖〝‘'));

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl
  ? new Intl.Segmenter('ja', { granularity: 'grapheme' })
  : null;
const wordSegmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl
  ? new Intl.Segmenter('ja', { granularity: 'word' })
  : null;

function graphemes(text: string): string[] {
  if (segmenter) return [...segmenter.segment(text)].map((part) => part.segment);
  return Array.from(text);
}

// Kinsoku rules look at the first code point of a grapheme cluster.
function head(cluster: string): string {
  return Array.from(cluster)[0] ?? cluster;
}

type Unit = { text: string; tcy: boolean; ruby?: string };

// Ruby notation: ｜漢字《かんじ》 (Aozora style) or a kanji run directly
// followed by 《…》. The ruby string is split across the base characters
// so each base cell carries its share; layout then sets that share at
// half size beside (vertical) or above (horizontal) the base. Unclosed
// or empty 《》 stays literal text.
export function hasRuby(text: string): boolean {
  return /《[^《》\n]+》/.test(text);
}

/** The dialogue as read, with ruby notation removed (for layer names and
 * other places that show the text outside the bubble). */
export function stripRubyNotation(text: string): string {
  return text
    .replace(/｜([^《》\n]+)《[^《》\n]+》/g, '$1')
    .replace(/《[^《》\n]+》/g, '');
}

function rubyUnits(text: string): Unit[] {
  const clusters = graphemes(text);
  const result: Unit[] = [];
  let plain: string[] = [];
  const flushPlain = () => {
    for (const cluster of plain) result.push({ text: cluster, tcy: false });
    plain = [];
  };
  let i = 0;
  while (i < clusters.length) {
    if (clusters[i] === '｜' || clusters[i] === '|') {
      // Marked base: everything up to 《 is the base, if a ruby follows.
      const open = clusters.indexOf('《', i + 1);
      const close = open > i ? clusters.indexOf('》', open + 1) : -1;
      if (open > i + 1 && close > open + 1 && !clusters.slice(i + 1, close).includes('\n')) {
        flushPlain();
        const base = clusters.slice(i + 1, open);
        const ruby = clusters.slice(open + 1, close);
        base.forEach((cluster, index) => {
          const from = Math.floor((index * ruby.length) / base.length);
          const to = Math.floor(((index + 1) * ruby.length) / base.length);
          result.push({ text: cluster, tcy: false, ruby: ruby.slice(from, to).join('') });
        });
        i = close + 1;
        continue;
      }
      plain.push(clusters[i]);
      i++;
      continue;
    }
    if (clusters[i] === '《') {
      const close = clusters.indexOf('》', i + 1);
      // Unmarked base: the trailing kanji/katakana run of the plain buffer.
      let baseStart = plain.length;
      while (baseStart > 0 && /^[\u3400-\u9fff\uf900-\ufaff々ヶァ-ヶー]$/.test(plain[baseStart - 1])) baseStart--;
      if (close > i + 1 && baseStart < plain.length && !clusters.slice(i + 1, close).includes('\n')) {
        const base = plain.slice(baseStart);
        plain = plain.slice(0, baseStart);
        flushPlain();
        const ruby = clusters.slice(i + 1, close);
        base.forEach((cluster, index) => {
          const from = Math.floor((index * ruby.length) / base.length);
          const to = Math.floor(((index + 1) * ruby.length) / base.length);
          result.push({ text: cluster, tcy: false, ruby: ruby.slice(from, to).join('') });
        });
        i = close + 1;
        continue;
      }
      plain.push(clusters[i]);
      i++;
      continue;
    }
    plain.push(clusters[i]);
    i++;
  }
  flushPlain();
  return result;
}

// In vertical text, short runs of half-width alphanumerics (up to two
// characters) are set horizontally in one cell (tate-chu-yoko).
function units(text: string, vertical: boolean): Unit[] {
  const base = rubyUnits(text);
  if (!vertical) return base;
  const result: Unit[] = [];
  let index = 0;
  while (index < base.length) {
    const unit = base[index];
    if (!unit.ruby && /^[0-9A-Za-z]$/.test(unit.text)) {
      let end = index;
      while (end < base.length && !base[end].ruby && /^[0-9A-Za-z]$/.test(base[end].text)) end++;
      const run = base.slice(index, end);
      if (run.length <= 2) {
        result.push({ text: run.map((u) => u.text).join(''), tcy: true });
      } else {
        run.forEach((u) => result.push({ text: u.text, tcy: false }));
      }
      index = end;
    } else if (!unit.ruby && '…‥'.includes(unit.text)) {
      // An ellipsis run (……) is one beat of silence: never split it
      // across columns or leave half of it at a column head.
      let end = index;
      while (end < base.length && !base[end].ruby && '…‥'.includes(base[end].text)) end++;
      result.push({ text: base.slice(index, end).map((u) => u.text).join(''), tcy: false });
      index = end;
    } else {
      result.push(unit);
      index++;
    }
  }
  return result;
}

function advanceFor(unit: Unit, fontSize: number, vertical: boolean, letterSpacing = 0): number {
  if (vertical) return Math.max(1, fontSize * 1.06 * Math.max(1, Array.from(unit.text).length) * (unit.tcy ? 1 / Math.max(1, Array.from(unit.text).length) : 1) + letterSpacing);
  const character = head(unit.text);
  let advance = fontSize;
  if (character === ' ') advance = fontSize * 0.35;
  else if (/^[\u0000-\u00ff]$/.test(character)) advance = fontSize * 0.72;
  else if ('、。，．・：；？！'.includes(character)) advance = fontSize * 0.55;
  return Math.max(1, advance + letterSpacing);
}

// Diamond (lozenge) composition, after professional lettering practice
// (cf. Postext's comics lettering): lines/columns are rebalanced so the
// middle line is the longest and the ends taper, instead of greedy
// wrapping that fills the first column and leaves a stub at the end.
// The tapered block also keeps glyphs out of an oval bubble's corners.
function diamondWeights(count: number): number[] {
  if (count <= 1) return [1];
  const center = (count - 1) / 2;
  return Array.from({ length: count }, (_, i) => {
    const distance = Math.abs(i - center) / Math.max(1, center);
    return 1 - 0.22 * distance;
  });
}


// Break quality: a column should end at a phrase boundary, not inside
// a word (今年 / まだ / 考えて split across columns is what makes a page
// look pasted-on rather than lettered). Intl word segmentation gives
// candidate boundaries; character-class rules cover what it splits
// (kanji compounds, katakana runs) and reward ending on a particle.
function wordBoundaries(segment: Unit[]): Set<number> {
  const boundaries = new Set<number>();
  if (!wordSegmenter) return boundaries;
  const text = segment.map((unit) => unit.text).join('');
  const unitStarts: number[] = [];
  let offset = 0;
  for (const unit of segment) { unitStarts.push(offset); offset += unit.text.length; }
  const startToIndex = new Map(unitStarts.map((start, index) => [start, index]));
  for (const part of wordSegmenter.segment(text)) {
    const index = startToIndex.get(part.index);
    if (index !== undefined && index > 0) boundaries.add(index);
  }
  return boundaries;
}

const PARTICLE_END = new Set(Array.from('はがをにへとものでやかねよなさ'));
function breakQuality(segment: Unit[], index: number, boundaries: Set<number>, fontSize: number): number {
  if (index <= 0 || index >= segment.length) return 0;
  const before = head(segment[index - 1].text);
  const after = head(segment[index].text);
  let penalty = 0;
  if ('、。！？…‥・'.includes(before)) penalty -= fontSize * fontSize * 3;
  else if (PARTICLE_END.has(before)) penalty -= fontSize * fontSize * 2;
  const kanji = /[\u3400-\u9fff\uf900-\ufaff々]/;
  const katakana = /[ァ-ヶー]/;
  if (kanji.test(before) && kanji.test(after)) penalty += fontSize * fontSize * 7;
  else if (katakana.test(before) && katakana.test(after)) penalty += fontSize * fontSize * 5;
  else if (boundaries.size && !boundaries.has(index)) penalty += fontSize * fontSize * 6;
  if ('ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮー'.includes(after)) penalty += fontSize * fontSize * 6;
  // Ruby base runs stay together: never split between two ruby bases.
  if (segment[index - 1].ruby && segment[index].ruby) penalty += fontSize * fontSize * 4;
  return penalty;
}

function rebalanceDiamond(
  segment: Unit[],
  lineCount: number,
  maxExtent: number,
  fontSize: number,
  vertical: boolean,
  letterSpacing: number,
): Unit[][] | null {
  const count = segment.length;
  if (lineCount < 2 || count < lineCount * 2 || count > 200) return null;
  const advances = segment.map((unit) => advanceFor(unit, fontSize, vertical, letterSpacing));
  const prefix = [0];
  for (const advance of advances) prefix.push(prefix[prefix.length - 1] + advance);
  const total = prefix[count];
  // Target extent per line from the diamond weights, capped at the
  // capacity with the excess redistributed to the shorter lines.
  const weights = diamondWeights(lineCount);
  const targets = weights.map((w) => (total * w) / weights.reduce((a, b) => a + b, 0));
  for (let iter = 0; iter < lineCount; iter++) {
    let excess = 0;
    targets.forEach((target, i) => {
      if (target > maxExtent) { excess += target - maxExtent; targets[i] = maxExtent; }
    });
    if (excess <= 0) break;
    const room = targets.map((target) => Math.max(0, maxExtent - target));
    const roomTotal = room.reduce((a, b) => a + b, 0);
    if (roomTotal <= 0) break;
    targets.forEach((_, i) => { targets[i] += (excess * room[i]) / roomTotal; });
  }
  const boundaries = wordBoundaries(segment);
  const breakPenalty = (index: number): number => {
    // index = first unit of the next line.
    if (index <= 0 || index >= count) return 0;
    let penalty = breakQuality(segment, index, boundaries, fontSize);
    if (NO_LINE_START.has(head(segment[index].text))) penalty += 1e9;
    if (NO_LINE_END.has(head(segment[index - 1].text))) penalty += 1e9;
    return penalty;
  };
  // DP over (lines used, units consumed); cost is squared deviation
  // from the diamond targets plus kinsoku penalties.
  const INF = Number.POSITIVE_INFINITY;
  const dp: number[][] = Array.from({ length: lineCount + 1 }, () => new Array(count + 1).fill(INF));
  const from: number[][] = Array.from({ length: lineCount + 1 }, () => new Array(count + 1).fill(-1));
  dp[0][0] = 0;
  for (let line = 1; line <= lineCount; line++) {
    for (let end = line; end <= count - (lineCount - line); end++) {
      for (let start = end - 1; start >= line - 1; start--) {
        const extent = prefix[end] - prefix[start];
        if (extent > maxExtent + fontSize * 1.3) break;
        if (dp[line - 1][start] === INF) continue;
        // A line may exceed the capacity only by a kinsoku unit that
        // cannot start the next line (the greedy wrap allows the same).
        const over = extent - maxExtent;
        if (over > 0 && !(end < count && NO_LINE_START.has(head(segment[end].text)) && over <= fontSize * 1.3)) continue;
        let cost = dp[line - 1][start] + (extent - targets[line - 1]) ** 2 * 0.3 + breakPenalty(end);
        if (line === lineCount && end - start === 1) cost += fontSize * fontSize * 4;
        if (cost < dp[line][end]) { dp[line][end] = cost; from[line][end] = start; }
      }
    }
  }
  if (dp[lineCount][count] === INF || dp[lineCount][count] >= 1e8) return null;
  const lines: Unit[][] = [];
  let end = count;
  for (let line = lineCount; line >= 1; line--) {
    const start = from[line][end];
    if (start < 0) return null;
    lines.unshift(segment.slice(start, end));
    end = start;
  }
  return lines;
}

function wrapSegment(
  segment: Unit[],
  maxExtent: number,
  fontSize: number,
  vertical: boolean,
  letterSpacing: number,
): Unit[][] {
  const lines: Unit[][] = [];
  let current: Unit[] = [];
  let extent = 0;
  const flush = () => {
    if (current.length) lines.push(current);
    current = [];
    extent = 0;
  };
  for (const unit of segment) {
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
  // Rebalance into the diamond; the greedy result is the fallback when
  // no valid rebalancing exists.
  return rebalanceDiamond(segment, lines.length, maxExtent, fontSize, vertical, letterSpacing) ?? lines;
}

function wrapText(text: string, maxExtent: number, fontSize: number, vertical: boolean, letterSpacing: number): Unit[][] {
  const lines: Unit[][] = [];
  let segment: Unit[] = [];
  const flushSegment = () => {
    if (segment.length) lines.push(...wrapSegment(segment, maxExtent, fontSize, vertical, letterSpacing));
    segment = [];
  };
  for (const unit of units(text, vertical)) {
    if (unit.text === '\n') flushSegment();
    else segment.push(unit);
  }
  flushSegment();
  return lines;
}

export type BubbleTextBoxInput = { x: number; y: number; width: number; height: number; kind?: string; fill?: string; strokeWidth?: number; fontSize?: number };

/**
 * Inner margin between the text block and the bubble outline (Postext's
 * speech style uses 0.55em; the 0.68em base here keeps the text clear
 * of the line without letting it float): compose the text first, then
 * draw the outline around it. Shape adjustments are small multipliers.
 * An oval gets slightly less than the base: its curved sides already
 * leave empty corners, so the full margin plus the column pitch made
 * oval dialogue read wider and airier than the same text in a rect.
 */
export function bubbleTextMargin(input: { kind?: string; fill?: string; strokeWidth?: number; fontSize?: number }): { x: number; y: number } {
  const frameless = input.fill === 'none' && !(input.strokeWidth ?? 3);
  if (frameless) return { x: 9, y: 8 };
  const base = Math.max(14, Math.min(44, (input.fontSize ?? 22) * 0.95));
  if (input.kind === 'hex') return { x: base * 1.5, y: base * 0.9 };
  if (input.kind === 'shout') return { x: base * 1.15, y: base * 1.15 };
  if (input.kind === 'cloud') return { x: base * 0.9, y: base * 0.9 };
  if (input.kind === 'rect' || input.kind === 'rounded' || input.kind === 'tag') return { x: base * 0.85, y: base * 0.85 };
  if (input.kind === 'oval') return { x: base, y: base };
  return { x: base, y: base };
}

/**
 * The rectangle text may occupy inside a bubble: the bubble inset by
 * the uniform text margin. Frameless text (枠なし縦書き, explicit
 * strokeWidth 0 only) uses nearly the full rectangle; a transparent
 * fill alone still has a frame the text must stay inside.
 */
export function bubbleTextBox(bubble: BubbleTextBoxInput): { x: number; y: number; width: number; height: number } {
  const margin = bubbleTextMargin(bubble);
  return {
    x: bubble.x + margin.x,
    y: bubble.y + margin.y,
    width: Math.max(20, bubble.width - margin.x * 2),
    height: Math.max(20, bubble.height - margin.y * 2),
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
  /** Arc curvature for drawn lettering, -1..1. Positive arches the
   * middle of the text up (horizontal) or right (vertical). */
  arc?: number;
}): TextGlyph[] {
  const fontSize = Math.max(8, Math.min(96, input.fontSize));
  const padding = Math.max(6, fontSize * 0.22);
  const innerWidth = Math.max(fontSize, input.width - padding * 2);
  const innerHeight = Math.max(fontSize, input.height - padding * 2);
  const lineSpacing = Math.max(0.8, Math.min(2.4, input.lineSpacing ?? DEFAULT_LINE_SPACING));
  const letterSpacing = Math.max(-2, Math.min(12, input.letterSpacing ?? 0));
  const lines = wrapText(
    input.text,
    input.vertical ? innerHeight : innerWidth,
    fontSize,
    input.vertical,
    letterSpacing,
  );
  if (!lines.length) return [];

  const rubyPresent = hasRuby(input.text);
  if (input.vertical) {
    const rowSpacing = fontSize * 1.06 + letterSpacing;
    // Ruby sits to the right of its column; widen columns so it does
    // not collide with the neighbouring column.
    const columnSpacing = fontSize * effectiveLineSpacing(lineSpacing, rubyPresent);
    const blockWidth = lines.length * columnSpacing;
    const rightmostX = input.x + input.width / 2 + blockWidth / 2 - columnSpacing / 2;
    // Columns share one top edge (上揃え), the way a lettered page sets
    // them: the block is placed by its longest column and every column
    // starts on the same line, so short columns end early instead of
    // floating at their own vertical center.
    const maxBlockHeight = Math.max(...lines.map((column) => column.length)) * rowSpacing;
    const align = input.align ?? 'center';
    const top = align === 'start' ? input.y + padding
      : align === 'end' ? input.y + input.height - padding - maxBlockHeight
      : input.y + (input.height - maxBlockHeight) / 2;
    const glyphs = lines.flatMap((column, columnIndex) => {
      const firstY = top + fontSize * 0.58;
      const x = rightmostX - columnIndex * columnSpacing;
      return column.flatMap((unit, rowIndex) => {
        const glyph: TextGlyph = {
          text: unit.text,
          x,
          y: firstY + rowIndex * rowSpacing,
          vertical: !unit.tcy,
          ...(unit.tcy ? { scale: unit.text.length > 1 ? 0.8 : 0.95 } : {}),
        };
        if (!unit.ruby) return [glyph];
        const rubyChars = graphemes(unit.ruby);
        const rubyStep = Math.min(fontSize * RUBY_STEP, rowSpacing / Math.max(1, rubyChars.length));
        const rubyTop = glyph.y - ((rubyChars.length - 1) * rubyStep) / 2;
        return [
          glyph,
          ...rubyChars.map((char, rubyIndex) => ({
            text: char,
            x: x + fontSize * RUBY_OFFSET,
            y: rubyTop + rubyIndex * rubyStep,
            vertical: true,
            scale: RUBY_SCALE,
            ruby: true,
          })),
        ];
      });
    });
    return applyArc(glyphs, input, fontSize);
  }

  const lineHeight = fontSize * effectiveLineSpacing(lineSpacing, rubyPresent);
  const blockHeight = lines.length * lineHeight;
  const firstBaseline = input.y + (input.height - blockHeight) / 2 + fontSize * 0.95;
  const glyphs = lines.flatMap((line, lineIndex) => {
    const widths = line.map((unit) => advanceFor(unit, fontSize, false, letterSpacing));
    const lineWidth = widths.reduce((sum, width) => sum + width, 0);
    const align = input.align ?? 'center';
    let cursor = align === 'start' ? input.x + padding
      : align === 'end' ? input.x + input.width - padding - lineWidth
      : input.x + (input.width - lineWidth) / 2;
    return line.flatMap((unit, characterIndex) => {
      const width = widths[characterIndex];
      const glyph: TextGlyph = {
        text: unit.text,
        x: cursor + width / 2,
        y: firstBaseline + lineIndex * lineHeight,
        vertical: false,
      };
      cursor += width;
      if (!unit.ruby) return [glyph];
      const rubyChars = graphemes(unit.ruby);
      const rubyStep = Math.min(fontSize * RUBY_STEP, width / Math.max(1, rubyChars.length));
      const rubyLeft = glyph.x - ((rubyChars.length - 1) * rubyStep) / 2;
      return [
        glyph,
        ...rubyChars.map((char, rubyIndex) => ({
          text: char,
          x: rubyLeft + rubyIndex * rubyStep,
          y: glyph.y - fontSize * (RUBY_OFFSET + 0.04),
          vertical: false,
          scale: RUBY_SCALE,
          ruby: true,
        })),
      ];
    });
  });
  return applyArc(glyphs, input, fontSize);
}

// Bends laid-out glyphs along an arc and rotates each glyph to the
// tangent, the drawn-lettering curve (叫び声が弧を描く形). Horizontal
// text arches up/down across the width; vertical text bows sideways
// along the column. Ruby glyphs follow their base.
function applyArc(
  glyphs: TextGlyph[],
  input: { x: number; y: number; width: number; height: number; vertical: boolean; arc?: number },
  fontSize: number,
): TextGlyph[] {
  const arc = Math.max(-1, Math.min(1, input.arc ?? 0));
  if (!arc || !glyphs.length) return glyphs;
  if (!input.vertical) {
    const cx = input.x + input.width / 2;
    const half = Math.max(fontSize, input.width / 2);
    const lift = arc * Math.min(input.height, input.width) * 0.32;
    return glyphs.map((glyph) => {
      const t = Math.max(-1.2, Math.min(1.2, (glyph.x - cx) / half));
      const dy = -lift * Math.max(0, 1 - t * t);
      const slope = (2 * lift * t) / half;
      return { ...glyph, y: glyph.y + dy, rotate: (Math.atan(slope) * 180) / Math.PI };
    });
  }
  const cy = input.y + input.height / 2;
  const half = Math.max(fontSize, input.height / 2);
  const bow = arc * Math.min(input.height, input.width) * 0.32;
  return glyphs.map((glyph) => {
    const t = Math.max(-1.2, Math.min(1.2, (glyph.y - cy) / half));
    const dx = bow * Math.max(0, 1 - t * t);
    const slope = (-2 * bow * t) / half;
    return { ...glyph, x: glyph.x + dx, rotate: (Math.atan(slope) * 180) / Math.PI };
  });
}

/**
 * Smallest bubble size that fits the text at the current font settings.
 * Searches widths (heights for vertical text) and keeps the candidate
 * with the smallest area, breaking ties toward the current size.
 */
type FitInput = {
  text: string;
  fontSize: number;
  vertical: boolean;
  lineSpacing?: number;
  letterSpacing?: number;
  kind?: string;
  fill?: string;
  strokeWidth?: number;
};

// The composed text block at a given line capacity: line count, the
// longest line's extent, and the block's cross size. The bubble size is
// then the block plus the uniform margin on every side — text first,
// outline second.
function measureTextBlock(input: FitInput, capacity: number): { lines: number; maxLineExtent: number; maxLineUnits: number; minLineUnits: number; breakPenalty: number; blockWidth: number; blockHeight: number } {
  const fontSize = input.fontSize;
  const lineSpacing = Math.max(0.8, Math.min(2.4, input.lineSpacing ?? DEFAULT_LINE_SPACING));
  const letterSpacing = Math.max(-2, Math.min(12, input.letterSpacing ?? 0));
  const lines = wrapText(input.text, capacity, fontSize, input.vertical, letterSpacing);
  const rubyPresent = hasRuby(input.text);
  const flat = lines.flat();
  const boundaries = wordBoundaries(flat);
  let breakPenalty = 0;
  let consumed = 0;
  for (const line of lines.slice(0, -1)) {
    consumed += line.length;
    breakPenalty += breakQuality(flat, consumed, boundaries, fontSize);
  }
  let maxLineExtent = 0;
  let maxLineUnits = 0;
  let minLineUnits = Number.POSITIVE_INFINITY;
  for (const line of lines) {
    const extent = line.reduce((sum, unit) => sum + advanceFor(unit, fontSize, input.vertical, letterSpacing), 0);
    maxLineExtent = Math.max(maxLineExtent, extent);
    maxLineUnits = Math.max(maxLineUnits, line.length);
    minLineUnits = Math.min(minLineUnits, line.length);
  }
  if (input.vertical) {
    const columnSpacing = fontSize * effectiveLineSpacing(lineSpacing, rubyPresent);
    return { lines: lines.length, maxLineExtent, maxLineUnits, minLineUnits: Number.isFinite(minLineUnits) ? minLineUnits : 0, breakPenalty, blockWidth: lines.length * columnSpacing, blockHeight: maxLineExtent };
  }
  const lineHeight = fontSize * effectiveLineSpacing(lineSpacing, rubyPresent);
  return { lines: lines.length, maxLineExtent, maxLineUnits, minLineUnits: Number.isFinite(minLineUnits) ? minLineUnits : 0, breakPenalty, blockWidth: maxLineExtent, blockHeight: lines.length * lineHeight };
}

function bubbleSizeForBlock(input: FitInput, block: { blockWidth: number; blockHeight: number }): { width: number; height: number } {
  const margin = bubbleTextMargin(input);
  const layoutPad = Math.max(6, input.fontSize * 0.22) * 2;
  // Along the reading direction the layout keeps its own small padding
  // inside the text box; across it, the block is centered as-is. A
  // little extra across-room keeps edge glyphs (and ruby) off the line;
  // an oval needs less of it, since the pitch already leaves half a
  // column gap beyond the outer glyphs and the corners are empty.
  const extra = input.fontSize * (input.kind === 'oval' ? 0.12 : 0.3) + (hasRuby(input.text) ? input.fontSize * 0.35 : 0);
  if (input.vertical) {
    return {
      width: Math.ceil(block.blockWidth + margin.x * 2 + extra),
      height: Math.ceil(block.blockHeight + margin.y * 2 + layoutPad),
    };
  }
  return {
    width: Math.ceil(block.blockWidth + margin.x * 2 + layoutPad),
    height: Math.ceil(block.blockHeight + margin.y * 2 + extra),
  };
}

/**
 * The bubble height (horizontal text) or width (vertical text) needed
 * for the text to fit at the bubble's current other dimension. Used
 * for auto-growing bubbles while typing: the type size never shrinks
 * to fit; the bubble grows instead.
 */
export function requiredBubbleExtent(input: FitInput & { width: number; height: number }): number {
  const box = bubbleTextBox({ x: 0, y: 0, width: input.width, height: input.height, kind: input.kind, fill: input.fill, strokeWidth: input.strokeWidth, fontSize: input.fontSize });
  const layoutPad = Math.max(6, input.fontSize * 0.22) * 2;
  const capacity = Math.max(input.fontSize, (input.vertical ? box.height : box.width) - layoutPad);
  const block = measureTextBlock(input, capacity);
  if (!block.lines) return input.vertical ? input.width : input.height;
  const size = bubbleSizeForBlock(input, block);
  return input.vertical ? size.width : size.height;
}

/**
 * Smallest bubble size that fits the text at the current font settings,
 * composed as a diamond and outlined at a uniform margin. Searches line
 * capacities and keeps the candidate with the smallest area, breaking
 * ties toward the current size; very long columns (over nine characters
 * vertical) are penalized so the bubble widens instead.
 */
export function fitBubbleToText(input: FitInput & {
  currentWidth: number;
  currentHeight: number;
}): { width: number; height: number } {
  const currentAspect = input.currentWidth / Math.max(1, input.currentHeight);
  const scoreOf = (width: number, height: number, block: { lines: number; maxLineUnits: number; minLineUnits: number; breakPenalty: number }): number => {
    const drift = Math.abs(Math.log((width / height) / currentAspect));
    let score = width * height * (1 + drift * 0.85) + Math.abs(width - input.currentWidth);
    // Lettered dialogue columns run about 6–9 characters: longer
    // columns read as a wall of text and force awkward breaks, so the
    // bubble widens into another column instead. A one-character stub
    // column is likewise worth real area to avoid.
    const softCap = input.vertical ? 9 : 13;
    if (block.maxLineUnits > softCap) score *= 1 + (block.maxLineUnits - softCap) * 0.14;
    // A size that only fits by splitting a word (or a ruby base) is
    // not actually smaller in any sense that matters: charge the
    // break quality against the area so a slightly larger bubble with
    // phrase-boundary columns wins.
    score *= 1 + (Math.max(0, block.breakPenalty) / (input.fontSize * input.fontSize)) * 0.6;
    // Dialogue amount should read as two or three columns, not as a
    // wide block of five. Past four columns the bubble is usually
    // carrying two exchanges; prefer a taller composition here and
    // let the inspector propose splitting the dialogue itself.
    if (block.lines > 4) score *= 1 + (block.lines - 4) * 0.18;
    // A cloud thought bubble with three short columns sprawls wide
    // and eats panel area; prefer two taller columns.
    if (input.kind === 'cloud' && block.lines > 2) score *= 1 + (block.lines - 2) * 0.45;
    if (block.lines > 1 && block.minLineUnits <= 1) score *= 1.35;
    else if (block.lines > 2 && block.minLineUnits <= 2) score *= 1.12;
    // A drawn bubble is never a thin sausage: generated pages keep
    // vertical bubbles around width/height 0.5–0.75, and a cloud
    // (心の声) reads rounder still. Penalize extreme aspects so a
    // short line widens into a second column instead of stretching
    // one column down a narrow tube.
    const aspect = input.vertical ? width / height : height / width;
    const minAspect = input.kind === 'cloud' ? 0.62 : 0.5;
    if (aspect < minAspect) score *= 1 + (minAspect - aspect) * 9;
    // The opposite failure is a round egg: multi-column vertical
    // dialogue should stay taller than wide, as drawn bubbles do.
    if (input.vertical && block.lines >= 2 && aspect > 0.82) score *= 1 + (aspect - 0.82) * 4;
    return score;
  };
  let best: { width: number; height: number; score: number } | null = null;
  const step = Math.max(6, input.fontSize * 0.4);
  for (let capacity = input.fontSize * 1.6; capacity <= 640; capacity += step) {
    const block = measureTextBlock(input, capacity);
    if (!block.lines) continue;
    const size = bubbleSizeForBlock(input, block);
    const width = Math.max(44, size.width);
    const height = Math.max(34, size.height);
    const score = scoreOf(width, height, block);
    if (!best || score < best.score) best = { width, height, score };
    if (block.lines === 1 && capacity > block.maxLineExtent) break;
  }
  return { width: best!.width, height: best!.height };
}
