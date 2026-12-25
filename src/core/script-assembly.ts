import { placeBubbleInPanel } from './bubble-layout';
import { ANTIQUE_FONT } from './fonts';
import { coverFit, panelBounds } from './image-placement';
import { DEFAULT_PANEL_BORDER } from './project';
import { PANEL_PRESETS, presetPanels, readingOrderPanels, type PanelPreset } from './presets';
import { fitBubbleToText } from './text-layout';
import { buildPanelTopology, validatePanelTopology } from './topology';
import { PAGE_H, PAGE_W, uid, type Bubble, type ImageAsset, type ImageItem, type PageData, type Project } from './types';

// Script assembly: a storyboard (per-panel scene / characters / dialogue /
// shot) plus a layout preset becomes a finished page deterministically —
// images cover-placed, dialogue in ordinary oval bubbles at reading-order
// corners. The data model and the "return warnings with the page" shape
// are adapted from TT_AutoManga (MIT License, Copyright (c) 2026
// TTDiang2); the placement itself uses MPE's own fit/corner logic.

export type ScriptImage = {
  src: string;
  name?: string;
  width: number;
  height: number;
  focalX?: number;
  focalY?: number;
};

export type ScriptPanel = {
  scene?: string;
  characters?: string[];
  /** One line per bubble; "名前：台詞" names the speaker when 名前 is in characters. */
  dialogue?: string | string[];
  shot?: string;
  image?: ScriptImage;
};

export type ScriptPage = {
  title?: string;
  panels: ScriptPanel[];
};

export type AssemblyWarning = {
  code: 'slot_shortage' | 'empty_slot' | 'missing_image' | 'reading_order' | 'dialogue_long' | 'unknown_preset';
  message: string;
  panelIndex?: number;
};

export type AssembledPanelSummary = {
  index: number;
  panelId: string;
  scene?: string;
  characters: string[];
  shot?: string;
  speakers: (string | null)[];
  hasImage: boolean;
};

export type AssemblyResult = {
  project: Project;
  preset: { id: string; name: string };
  warnings: AssemblyWarning[];
  panels: AssembledPanelSummary[];
  /** Panels still needing art (no image supplied). */
  neededImages: number;
};

const DEFAULT_PRESET_BY_COUNT: Record<number, string> = {
  1: 'preset-01', 2: 'preset-02', 3: 'preset-03', 4: 'preset-08',
  5: 'preset-23', 6: 'preset-09', 7: 'preset-26', 8: 'preset-27', 9: 'preset-11',
};

export function findPreset(template: string | undefined, panelCount: number): { preset: PanelPreset; warning?: AssemblyWarning } {
  if (template) {
    const found = PANEL_PRESETS.find((p) => p.id === template || p.name === template);
    if (found) return { preset: found };
    const fallback = PANEL_PRESETS.find((p) => p.id === DEFAULT_PRESET_BY_COUNT[Math.min(9, Math.max(1, panelCount))])!;
    return {
      preset: fallback,
      warning: { code: 'unknown_preset', message: `テンプレート「${template}」が見つからないため「${fallback.name}」で組みました` },
    };
  }
  const id = DEFAULT_PRESET_BY_COUNT[Math.min(9, Math.max(1, panelCount))];
  return { preset: PANEL_PRESETS.find((p) => p.id === id)! };
}

/**
 * "名前：台詞" is a speaker line only when 名前 matches one of the
 * panel's characters; an ordinary colon sentence stays dialogue as-is.
 */
export function splitSpeaker(line: string, characters: readonly string[]): { speaker: string | null; text: string } {
  const match = /^([^：:\n]{1,20})[：:]\s*(.+)$/s.exec(line.trim());
  if (match && characters.includes(match[1].trim())) {
    return { speaker: match[1].trim(), text: match[2].trim() };
  }
  return { speaker: null, text: line.trim() };
}

function dialogueLines(dialogue: ScriptPanel['dialogue']): string[] {
  if (!dialogue) return [];
  const lines = Array.isArray(dialogue) ? dialogue : dialogue.split('\n');
  return lines.map((l) => l.trim()).filter(Boolean);
}

const FONT_SIZE = 22;

export function assembleScriptPage(
  script: ScriptPage,
  options: {
    template?: string;
    pageSize?: { width: number; height: number };
    createId?: () => string;
  } = {},
): AssemblyResult {
  if (!script || !Array.isArray(script.panels) || script.panels.length === 0) {
    throw new Error('script.panels（コマの配列）が必要です');
  }
  const createId = options.createId ?? uid;
  const size = options.pageSize ?? { width: PAGE_W, height: PAGE_H };
  const warnings: AssemblyWarning[] = [];
  const { preset, warning: presetWarning } = findPreset(options.template, script.panels.length);
  if (presetWarning) warnings.push(presetWarning);

  const panels = presetPanels(preset, size, createId);
  const topology = buildPanelTopology(panels, size).topology;
  if (validatePanelTopology(topology, { requireFullPageCoverage: true }).length) {
    throw new Error(`プリセット「${preset.name}」を適用できませんでした`);
  }
  const ordered = readingOrderPanels(panels);
  if (preset.category === '斜め' || ordered.some((p, i) => p.id !== panels[i]?.id && preset.category === '斜め')) {
    warnings.push({ code: 'reading_order', message: `斜め割り「${preset.name}」は読み順が曖昧になりやすいため、検品の読み順番号で確認してください` });
  }
  if (script.panels.length > ordered.length) {
    warnings.push({
      code: 'slot_shortage',
      message: `台本${script.panels.length}コマに対して「${preset.name}」は${ordered.length}コマです。超過${script.panels.length - ordered.length}コマは配置されません`,
    });
  }
  if (script.panels.length < ordered.length) {
    warnings.push({
      code: 'empty_slot',
      message: `「${preset.name}」の${ordered.length}コマに対して台本は${script.panels.length}コマです。残り${ordered.length - script.panels.length}コマは空です`,
    });
  }

  const assets: ImageAsset[] = [];
  const images: ImageItem[] = [];
  const bubbles: Bubble[] = [];
  const summaries: AssembledPanelSummary[] = [];
  let neededImages = 0;

  ordered.forEach((panel, index) => {
    const spec = script.panels[index];
    const bounds = panelBounds(panel.points);
    const panelBoundsArg = { left: bounds.left, top: bounds.top, right: bounds.right, bottom: bounds.bottom, width: bounds.width, height: bounds.height };
    if (!spec) {
      summaries.push({ index, panelId: panel.id, characters: [], speakers: [], hasImage: false });
      neededImages += 1;
      return;
    }
    const characters = (spec.characters ?? []).filter((c) => typeof c === 'string' && c.trim());
    let hasImage = false;
    if (spec.image && typeof spec.image.src === 'string' && spec.image.width > 0 && spec.image.height > 0) {
      const asset: ImageAsset = {
        id: createId(), src: spec.image.src,
        name: spec.image.name ?? `panel-${index + 1}`,
        width: spec.image.width, height: spec.image.height,
      };
      assets.push(asset);
      const placement = coverFit(spec.image.width / spec.image.height, bounds, spec.image.focalY ?? 0.22);
      images.push({
        id: createId(), assetId: asset.id, name: asset.name,
        ...placement, rotation: 0, panelId: panel.id, opacity: 1,
        coverMode: true, backgroundFixed: true,
        ...(spec.image.focalX !== undefined ? { focalX: spec.image.focalX } : {}),
        ...(spec.image.focalY !== undefined ? { focalY: spec.image.focalY } : {}),
      });
      hasImage = true;
    } else {
      neededImages += 1;
      warnings.push({ code: 'missing_image', panelIndex: index, message: `${index + 1}コマ目に画像がありません（ネーム状態で配置しました）` });
    }

    const speakers: (string | null)[] = [];
    const placed: Bubble[] = [];
    for (const line of dialogueLines(spec.dialogue)) {
      const { speaker, text } = splitSpeaker(line, characters);
      speakers.push(speaker);
      if (!text) continue;
      if (Array.from(text).length > 44) {
        warnings.push({ code: 'dialogue_long', panelIndex: index, message: `${index + 1}コマ目のセリフが${Array.from(text).length}字あります。吹き出しがコマを圧迫しやすい長さです` });
      }
      const closeUp = /close|寄り|アップ/i.test(spec.shot ?? '');
      const fitted = fitBubbleToText({
        text, fontSize: FONT_SIZE, vertical: true, lineSpacing: 1.25,
        currentWidth: 136, currentHeight: 200, kind: 'oval',
      });
      const maxWidth = Math.max(60, bounds.width * (closeUp ? 0.45 : 0.72));
      const maxHeight = Math.max(60, bounds.height - 16);
      const width = Math.min(fitted.width, maxWidth);
      const height = Math.min(fitted.height, maxHeight);
      // Two-character panel: characters[0] stands right, characters[1]
      // left (reading order), so their tails point opposite ways.
      const speakerIndex = speaker ? characters.indexOf(speaker) : -1;
      const tailDir: [number, number] = characters.length >= 2 && speakerIndex === 1
        ? [-0.62, 0.78]
        : characters.length >= 2 && speakerIndex === 0
          ? [0.62, 0.78]
          : [-0.55, 0.84];
      const cx = bounds.left + bounds.width / 2;
      const cy = bounds.top + bounds.height / 2;
      const dist = Math.hypot(tailDir[0], tailDir[1]);
      const rx = width / 2; const ry = height / 2;
      const ux = tailDir[0] / dist; const uy = tailDir[1] / dist;
      const radius = 1 / Math.sqrt((ux * ux) / (rx * rx) + (uy * uy) / (ry * ry));
      const bubble: Bubble = {
        id: createId(),
        x: cx - width / 2, y: cy - height / 2, width, height,
        tailX: cx + ux * (radius + 13), tailY: cy + uy * (radius + 13),
        text, fontSize: FONT_SIZE, vertical: true, kind: 'oval',
        panelId: panel.id, clipToPanel: true,
        fill: '#ffffff', fillOpacity: 0.9, strokeColor: '#17191d', strokeWidth: 2,
        textColor: '#111111', fontFamily: ANTIQUE_FONT, lineSpacing: 1.25,
        wobble: 0.9, wobbleSeed: 1.2 + placed.length * 1.7, tailWidth: 12, tailLength: 13,
        tailCurve: tailDir[0] >= 0 ? -0.3 : 0.3,
        ...(speaker ? { speaker } : {}),
      };
      const seated = placeBubbleInPanel(bubble, panelBoundsArg, placed);
      // Corner seating re-aims the tail inward; restore the speaker-side
      // direction for two-character panels so tails stay opposite.
      const finalBubble = characters.length >= 2 && speakerIndex >= 0
        ? (() => {
            const bcx = seated.x + seated.width / 2;
            const bcy = seated.y + seated.height / 2;
            return { ...seated, tailX: bcx + ux * (radius + 13), tailY: bcy + uy * (radius + 13) };
          })()
        : seated;
      placed.push(finalBubble);
      bubbles.push(finalBubble);
    }
    summaries.push({
      index, panelId: panel.id,
      ...(spec.scene ? { scene: spec.scene } : {}),
      characters,
      ...(spec.shot ? { shot: spec.shot } : {}),
      speakers, hasImage,
    });
  });

  const page: PageData = {
    id: createId(),
    page: {
      width: size.width, height: size.height, background: '#ffffff',
      panelBorder: { ...DEFAULT_PANEL_BORDER, gutter: 16, fill: '#ffffff' },
    },
    panels, images, bubbles, effects: [], topology,
  };
  return {
    project: { version: 3, pages: [page], assets },
    preset: { id: preset.id, name: preset.name },
    warnings, panels: summaries, neededImages,
  };
}
