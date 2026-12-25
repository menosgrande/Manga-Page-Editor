import { describe, expect, it } from 'vitest';
import { assembleScriptPage, splitSpeaker } from './script-assembly';
import { normalizeProject } from './project';

const seq = () => { let n = 0; return () => `id-${++n}`; };
const img = { src: 'data:image/png;base64,AAAA', width: 800, height: 1200 };

describe('splitSpeaker', () => {
  it('names the speaker only when the name is a panel character', () => {
    expect(splitSpeaker('美咲：おはよう', ['美咲', '夫'])).toEqual({ speaker: '美咲', text: 'おはよう' });
    expect(splitSpeaker('注意：足元', ['美咲'])).toEqual({ speaker: null, text: '注意：足元' });
    expect(splitSpeaker('ただのセリフ', ['美咲'])).toEqual({ speaker: null, text: 'ただのセリフ' });
  });
});

describe('assembleScriptPage', () => {
  it('assembles panels, images and bubbles deterministically', () => {
    const script = { panels: [
      { scene: '台所', characters: ['美咲'], dialogue: '美咲：おはよう', image: img },
      { scene: '玄関', characters: ['美咲', '夫'], dialogue: ['夫：行ってくる', '美咲：気をつけてね'], image: img },
      { scene: '窓辺', characters: ['美咲'], dialogue: '美咲：……' },
      { scene: '夕方', characters: [], dialogue: '' },
    ] };
    const a = assembleScriptPage(script, { createId: seq() });
    const b = assembleScriptPage(script, { createId: seq() });
    expect(a).toEqual(b);
    expect(a.preset.id).toBe('preset-08');
    const page = a.project.pages[0];
    expect(page.panels).toHaveLength(4);
    expect(page.images).toHaveLength(2);
    expect(page.bubbles).toHaveLength(4);
    expect(a.neededImages).toBe(2);
    expect(a.warnings.filter((w) => w.code === 'missing_image')).toHaveLength(2);
    expect(page.bubbles.map((x) => x.speaker)).toEqual(['美咲', '夫', '美咲', '美咲']);
    // Round-trips through project normalization, speaker kept.
    const normalized = normalizeProject(a.project);
    expect(normalized.pages[0].bubbles[0].speaker).toBe('美咲');
  });

  it('points two-character tails in opposite directions', () => {
    const { project } = assembleScriptPage({ panels: [
      { characters: ['右の人', '左の人'], dialogue: ['右の人：やあ', '左の人：どうも'], image: img },
    ] }, { createId: seq() });
    const [right, left] = project.pages[0].bubbles;
    expect(right.speaker).toBe('右の人');
    expect(right.tailX).toBeGreaterThan(right.x + right.width / 2);
    expect(left.tailX).toBeLessThan(left.x + left.width / 2);
  });

  it('warns on slot shortage and drops the excess', () => {
    const panels = Array.from({ length: 5 }, (_, i) => ({ scene: `s${i}`, image: img }));
    const result = assembleScriptPage({ panels }, { template: 'preset-08', createId: seq() });
    expect(result.warnings.some((w) => w.code === 'slot_shortage')).toBe(true);
    expect(result.panels).toHaveLength(4);
  });

  it('warns on empty slots and unknown templates', () => {
    const result = assembleScriptPage(
      { panels: [{ dialogue: 'あ', image: img }] },
      { template: '存在しない', createId: seq() },
    );
    expect(result.warnings.some((w) => w.code === 'unknown_preset')).toBe(true);
    expect(result.preset.id).toBe('preset-01');
    const empty = assembleScriptPage(
      { panels: [{ dialogue: 'あ', image: img }] },
      { template: '2×2', createId: seq() },
    );
    expect(empty.warnings.some((w) => w.code === 'empty_slot')).toBe(true);
    expect(empty.neededImages).toBe(3);
  });

  it('warns on diagonal presets and long dialogue', () => {
    const result = assembleScriptPage({ panels: [
      { dialogue: 'あ'.repeat(50), image: img },
      { dialogue: 'い', image: img },
    ] }, { template: '斜め2分割（右上がり）', createId: seq() });
    expect(result.warnings.some((w) => w.code === 'reading_order')).toBe(true);
    expect(result.warnings.some((w) => w.code === 'dialogue_long')).toBe(true);
  });

  it('keeps colon sentences that are not speakers as dialogue', () => {
    const { project, panels } = assembleScriptPage({ panels: [
      { characters: ['美咲'], dialogue: '注意：足元に気をつけて', image: img },
    ] }, { createId: seq() });
    expect(project.pages[0].bubbles[0].text).toBe('注意：足元に気をつけて');
    expect(project.pages[0].bubbles[0].speaker).toBeUndefined();
    expect(panels[0].speakers).toEqual([null]);
  });
});

import { parseAssemblePageParams, parseExternalRequest } from './external-api';
describe('assemblePage external params', () => {
  it('parses method and params, rejects main slot', () => {
    const req = parseExternalRequest({ type: 'mpe:request', id: 1, method: 'assemblePage', params: {} });
    expect(req.kind).toBe('request');
    const parsed = parseAssemblePageParams({ script: { panels: [{ dialogue: 'あ' }] }, template: '2×2' });
    expect(parsed.slotId).toBe('external');
    expect(parsed.template).toBe('2×2');
    expect(() => parseAssemblePageParams({ script: { panels: [{}] }, slotId: 'main' })).toThrow();
    expect(() => parseAssemblePageParams({ script: { panels: [] } })).toThrow();
  });
});
