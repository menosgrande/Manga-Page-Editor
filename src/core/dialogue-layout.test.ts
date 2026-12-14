import { describe, expect, it } from 'vitest';
import {
  bubbleDialogueAdvice,
  dialogueCharacterCount,
  panelDialogueLoad,
  suggestPanelAllocations,
} from './dialogue-layout';
import type { PanelBounds } from './bubble-layout';
import type { Bubble } from './types';

const bounds = (left: number, top: number, width = 400, height = 300): PanelBounds => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
  width,
  height,
});

function bubble(partial: Partial<Bubble> = {}): Bubble {
  return {
    id: 'b1',
    x: 292,
    y: 8,
    width: 100,
    height: 140,
    tailX: 300,
    tailY: 190,
    text: '今日はいい天気だね',
    fontSize: 22,
    vertical: true,
    kind: 'oval',
    panelId: 'panel-1',
    ...partial,
  };
}

describe('dialogueCharacterCount', () => {
  it('counts the spoken text, not ruby readings or whitespace', () => {
    expect(dialogueCharacterCount('じゃあ、今年の｜合宿《がっしゅく》も 頑張ろうね！')).toBe(16);
    expect(dialogueCharacterCount('文字を入力')).toBe(0);
  });
});

describe('panelDialogueLoad', () => {
  it('reads a compact corner bubble as standard, not dense', () => {
    const load = panelDialogueLoad('panel-1', bounds(0, 0), [bubble()]);
    expect(load.characters).toBe(9);
    expect(load.occupancy).toBeCloseTo((100 * 140) / (400 * 300), 5);
    expect(load.level).toBe('quiet');
    expect(load.faceZoneCoverage).toBe(0);
  });

  it('flags a panel whose dialogue would cover the art', () => {
    const load = panelDialogueLoad('panel-1', bounds(0, 0), [
      bubble({
        x: 60,
        y: 30,
        width: 280,
        height: 240,
        text: 'これはとても長いセリフで、説明も気持ちも全部ここに入れてしまっている状態です。',
      }),
    ]);
    expect(load.level).toBe('overloaded');
    expect(load.faceZoneCoverage).toBeGreaterThan(0.5);
    expect(load.advice).toContain('分ける');
  });

  it('leaves a large horizontal frameless title out of dialogue load', () => {
    const load = panelDialogueLoad('panel-1', bounds(0, 0), [
      bubble({ text: 'タイトル', vertical: false, fontSize: 50, fill: 'none', strokeWidth: 0 }),
    ]);
    expect(load.characters).toBe(0);
    expect(load.bubbleCount).toBe(0);
  });
});

describe('suggestPanelAllocations', () => {
  it('gives the dialogue-heavy panel more page share and quiet panels less', () => {
    const panels = [
      { panelId: 'panel-1', bounds: bounds(400, 0) },
      { panelId: 'panel-2', bounds: bounds(0, 0) },
      { panelId: 'panel-3', bounds: bounds(400, 300) },
      { panelId: 'panel-4', bounds: bounds(0, 300) },
    ];
    const suggestions = suggestPanelAllocations(panels, [
      bubble({
        panelId: 'panel-1',
        width: 170,
        height: 220,
        text: 'ねえ、今日の帰りに少しだけ寄っていかない？話したいことがあるんだ。',
      }),
      bubble({ id: 'b2', panelId: 'panel-2', text: 'うん' }),
    ]);
    const heavy = suggestions[0];
    const quiet = suggestions[3];
    expect(heavy.suggestedShare).toBeGreaterThan(heavy.currentShare);
    expect(heavy.action).toBe('expand');
    expect(quiet.suggestedShare).toBeLessThan(quiet.currentShare);
    expect(suggestions.reduce((sum, item) => sum + item.suggestedShare, 0)).toBeCloseTo(1, 5);
    // Emphasis stays in the softened preset range, never theatrical.
    expect(Math.max(...suggestions.map((item) => item.suggestedShare))).toBeLessThanOrEqual(1.45 / 4 + 0.001);
    expect(Math.min(...suggestions.map((item) => item.suggestedShare))).toBeGreaterThanOrEqual(0.7 / 4 - 0.001);
  });

  it('keeps equal panels equal when dialogue is evenly spread', () => {
    const panels = [
      { panelId: 'panel-1', bounds: bounds(400, 0) },
      { panelId: 'panel-2', bounds: bounds(0, 0) },
    ];
    const suggestions = suggestPanelAllocations(panels, [
      bubble({ panelId: 'panel-1' }),
      bubble({ id: 'b2', panelId: 'panel-2' }),
    ]);
    expect(suggestions[0].suggestedShare).toBeCloseTo(0.5, 5);
    expect(suggestions[0].action).toBe('keep');
  });
});

describe('bubbleDialogueAdvice', () => {
  it('proposes splitting a long line instead of shrinking the type', () => {
    const advice = bubbleDialogueAdvice(
      bubble({ text: 'あのね、昨日からずっと考えていたんだけど、やっぱり今日伝えようと思ってここまで来たんだ。' }),
      bounds(0, 0),
    );
    expect(advice.characters).toBeGreaterThan(36);
    expect(advice.advice).toContain('2つに分ける');
  });

  it('keeps a short line compact', () => {
    const advice = bubbleDialogueAdvice(bubble({ text: 'もう一杯だけ' }), bounds(0, 0));
    expect(advice.level).toBe('quiet');
    expect(advice.advice).toContain('小さめ');
  });
});
