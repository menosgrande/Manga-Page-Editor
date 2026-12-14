import { faceRiskZone, type PanelBounds } from './bubble-layout';
import { stripRubyNotation } from './text-layout';
import type { Bubble } from './types';

// Dialogue-amount layout rules.
//
// The useful lesson from a finished generated page is not the exact
// bubble outline; it is the allocation underneath it. Short lines get
// compact bubbles and leave most of the panel to the art. Longer
// exchanges earn a larger share of the page. When the words would make
// a bubble cover the face area, the answer is to widen the panel or
// split the dialogue, not to shrink the type or squeeze the margin.
//
// These helpers only measure and propose. They never move panels by
// themselves: the editor surfaces the numbers and lets the creator
// decide where the boundary goes.

export const DIALOGUE_PLACEHOLDER = '文字を入力';

export type DialogueLoadLevel = 'quiet' | 'standard' | 'dense' | 'overloaded';

export interface PanelDialogueLoad {
  panelId: string;
  characters: number;
  bubbleCount: number;
  longestBubbleCharacters: number;
  bubbleArea: number;
  panelArea: number;
  /** Bubble bounding-box area as a share of the panel, 0..1+. */
  occupancy: number;
  /** Share of the panel's upper-middle face-risk zone covered by bubbles. */
  faceZoneCoverage: number;
  level: DialogueLoadLevel;
  advice: string;
}

export interface PanelAllocationSuggestion extends PanelDialogueLoad {
  currentShare: number;
  suggestedShare: number;
  /** Suggested minus current share, in page-share points (0.05 = 5pt). */
  delta: number;
  action: 'expand' | 'shrink' | 'keep';
  weight: number;
}

export interface BubbleDialogueAdvice {
  characters: number;
  /** Estimated columns (vertical) or rows (horizontal) at the default rhythm. */
  estimatedLines: number;
  occupancy: number | null;
  faceZoneCoverage: number | null;
  level: DialogueLoadLevel;
  advice: string;
}

function overlapArea(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): number {
  const width = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const height = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return width * height;
}

/** Visible dialogue characters: ruby readings and whitespace do not count. */
export function dialogueCharacterCount(text: string): number {
  if (text.trim() === DIALOGUE_PLACEHOLDER) return 0;
  return Array.from(stripRubyNotation(text).replace(/[\s　]/g, '')).length;
}

function isFrameless(bubble: Bubble): boolean {
  return bubble.fill === 'none' && !(bubble.strokeWidth ?? 3);
}

/**
 * Bubbles that participate in dialogue allocation. A large horizontal
 * frameless text is treated as a title/display line and left out; the
 * title treatment is deliberately separate from dialogue allocation.
 */
export function isDialogueBubble(bubble: Bubble): boolean {
  if (bubble.hidden) return false;
  if (isFrameless(bubble) && !bubble.vertical && bubble.fontSize >= 34) return false;
  return true;
}

function levelFor(characters: number, longest: number, occupancy: number): DialogueLoadLevel {
  if (occupancy > 0.42 || characters > 64 || longest > 44) return 'overloaded';
  if (occupancy > 0.32 || characters > 40 || longest > 32) return 'dense';
  if (occupancy > 0.18 || characters > 14 || longest > 18) return 'standard';
  return 'quiet';
}

const LOAD_ADVICE: Record<DialogueLoadLevel, string> = {
  quiet: '余白が残る量です。絵を見せるコマとして、小さめの配分でも成立します。',
  standard: 'セリフと絵の余白が釣り合う量です。角の余白へ寄せれば顔まわりを残せます。',
  dense: '吹き出しが絵を圧迫しやすい量です。コマを広げるか、セリフを分ける候補です。',
  overloaded: '1コマには多い量です。コマを広げるか、吹き出し／コマを分ける方が顔まわりを残せます。',
};

export function panelDialogueLoad(
  panelId: string,
  bounds: PanelBounds,
  bubbles: Bubble[],
  panelArea = bounds.width * bounds.height,
): PanelDialogueLoad {
  const dialogue = bubbles.filter((bubble) => bubble.panelId === panelId && isDialogueBubble(bubble));
  const counts = dialogue.map((bubble) => dialogueCharacterCount(bubble.text));
  const characters = counts.reduce((sum, count) => sum + count, 0);
  const longestBubbleCharacters = counts.length ? Math.max(...counts) : 0;
  const bubbleArea = dialogue.reduce((sum, bubble) => sum + bubble.width * bubble.height, 0);
  const safePanelArea = Math.max(1, panelArea);
  const occupancy = bubbleArea / safePanelArea;
  const zone = faceRiskZone(bounds);
  const faceZoneCoverage = dialogue.reduce((sum, bubble) => sum + overlapArea(bubble, zone), 0)
    / Math.max(1, zone.width * zone.height);
  const level = levelFor(characters, longestBubbleCharacters, occupancy);
  return {
    panelId,
    characters,
    bubbleCount: dialogue.length,
    longestBubbleCharacters,
    bubbleArea,
    panelArea: safePanelArea,
    occupancy,
    faceZoneCoverage,
    level,
    advice: LOAD_ADVICE[level],
  };
}

function allocationWeight(load: PanelDialogueLoad): number {
  // A quiet panel still needs enough room for the picture, so the base
  // weight never falls to zero. Dialogue then earns area gradually:
  // roughly one standard exchange moves a panel from "small" to
  // "normal", and only a genuinely dense panel reaches the cap.
  const dialogue = Math.min(1.2, load.characters / 42);
  const exchanges = Math.min(0.24, Math.max(0, load.bubbleCount - 1) * 0.12);
  const pressure = Math.min(0.35, Math.max(0, load.occupancy - 0.28) * 0.9);
  return 0.82 + dialogue + exchanges + pressure;
}

function boundedShares(weights: number[]): number[] {
  const count = weights.length;
  if (!count) return [];
  if (count === 1) return [1];
  // Keep the emphasis readable rather than theatrical: no panel is
  // proposed below 70% or above 145% of an equal share. This mirrors
  // the softened 58:42-style ratios used by the panel presets.
  const minShare = 0.7 / count;
  const maxShare = 1.45 / count;
  const shares = new Array<number>(count).fill(0);
  const fixed = new Array<boolean>(count).fill(false);
  let remaining = 1;

  for (let pass = 0; pass < count; pass += 1) {
    const open = weights.map((_, index) => index).filter((index) => !fixed[index]);
    if (!open.length) break;
    const totalWeight = open.reduce((sum, index) => sum + weights[index], 0) || open.length;
    const proposedShares = new Map(open.map((index) => [
      index,
      remaining * (weights[index] / totalWeight),
    ]));
    let clamped = false;
    for (const index of open) {
      const proposed = proposedShares.get(index)!;
      if (proposed < minShare) {
        shares[index] = minShare;
        fixed[index] = true;
        remaining -= minShare;
        clamped = true;
      } else if (proposed > maxShare) {
        shares[index] = maxShare;
        fixed[index] = true;
        remaining -= maxShare;
        clamped = true;
      }
    }
    if (!clamped) {
      for (const index of open) shares[index] = remaining * (weights[index] / totalWeight);
      break;
    }
  }

  const total = shares.reduce((sum, share) => sum + share, 0) || 1;
  return shares.map((share) => share / total);
}

/**
 * Page-share proposal for every panel, based on dialogue amount rather
 * than the panels' current sizes. Callers should omit a title band:
 * its height is a title decision, not part of dialogue allocation.
 */
export function suggestPanelAllocations(
  panels: { panelId: string; bounds: PanelBounds; area?: number }[],
  bubbles: Bubble[],
): PanelAllocationSuggestion[] {
  const loads = panels.map((panel) => panelDialogueLoad(panel.panelId, panel.bounds, bubbles, panel.area));
  const weights = loads.map(allocationWeight);
  const suggested = boundedShares(weights);
  const totalArea = loads.reduce((sum, load) => sum + load.panelArea, 0) || 1;
  return loads.map((load, index) => {
    const currentShare = load.panelArea / totalArea;
    const suggestedShare = suggested[index] ?? currentShare;
    const delta = suggestedShare - currentShare;
    const threshold = load.level === 'overloaded' || load.level === 'dense' ? 0.018 : 0.035;
    return {
      ...load,
      currentShare,
      suggestedShare,
      delta,
      action: delta > threshold ? 'expand' : delta < -threshold ? 'shrink' : 'keep',
      weight: weights[index],
    };
  });
}

/**
 * Per-bubble reading of the same rule, for the bubble inspector: how
 * much dialogue this is, how much of its panel it takes, and whether
 * splitting beats enlarging.
 */
export function bubbleDialogueAdvice(bubble: Bubble, bounds?: PanelBounds | null): BubbleDialogueAdvice {
  const characters = dialogueCharacterCount(bubble.text);
  const estimatedLines = characters === 0
    ? 0
    : Math.max(1, Math.ceil(characters / (bubble.vertical ? 8 : 12)));
  const occupancy = bounds
    ? (bubble.width * bubble.height) / Math.max(1, bounds.width * bounds.height)
    : null;
  const zone = bounds ? faceRiskZone(bounds) : null;
  const faceZoneCoverage = zone
    ? overlapArea(bubble, zone) / Math.max(1, zone.width * zone.height)
    : null;
  const level = levelFor(characters, characters, occupancy ?? 0);
  let advice: string;
  if (characters === 0) {
    advice = 'セリフを入れると、文字量に合わせて吹き出しが育ちます。';
  } else if (characters > 36 || estimatedLines > 4) {
    advice = '1つの吹き出しには長いセリフです。文の切れ目で2つに分けるか、コマを広げる候補です。';
  } else if ((occupancy ?? 0) > 0.34) {
    advice = 'このコマに対して吹き出しが大きめです。文字を縮めるより、コマ配分を広げる方が絵を残せます。';
  } else if ((faceZoneCoverage ?? 0) > 0.38) {
    advice = '顔まわりにかかりやすい位置です。枠辺の余白へ寄せると絵が残ります。';
  } else if (characters <= 18) {
    advice = '短いセリフです。小さめの吹き出しで、絵の余白を残せます。';
  } else {
    advice = '標準的なセリフ量です。2〜3列で、輪郭までの余白を残す大きさが目安です。';
  }
  return { characters, estimatedLines, occupancy, faceZoneCoverage, level, advice };
}
