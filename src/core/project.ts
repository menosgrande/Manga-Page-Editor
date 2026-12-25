import { FONT_VALUES } from './fonts';
import type { EffectItem, ImageAsset, ImageItem, PageData, Panel, PanelBorderSettings, Project, Bubble, PanelTopology } from './types';
import { validatePanelTopology } from './topology';
import { clampPan, containFit, coverFit, coversBounds, type Bounds, type Placement } from './image-placement';

export const DEFAULT_PANEL_BORDER: PanelBorderSettings = { color: '#111111', visible: true, width: 5, outerWidth: 5, gutter: 0, fill: 'none' };

export const PANEL_BORDER_WIDTH_OPTIONS = [2, 3, 5, 8, 12, 16];
export const PANEL_GUTTER_OPTIONS = [0, 4, 8, 12, 16, 24];

/** How many placements reference each asset, across every page. */
export function assetUsageCounts(pages: PageData[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const page of pages) {
    for (const image of page.images) {
      if (image.assetId) counts.set(image.assetId, (counts.get(image.assetId) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Assets that belong in a saved project / autosave: everything a placement
 * references, plus library-registered material that is not placed yet.
 * Unregistered, unreferenced assets (a replaced image's old source) drop
 * out so the file does not accumulate dead image data.
 */
export function assetsForSave(pages: PageData[], assets: ImageAsset[]): ImageAsset[] {
  const used = assetUsageCounts(pages);
  return assets.filter((asset) => asset.library || used.has(asset.id));
}

/** Library material with no placement on any page, in registration order. */
export function unusedAssets(pages: PageData[], assets: ImageAsset[]): ImageAsset[] {
  const used = assetUsageCounts(pages);
  return assets.filter((asset) => !used.has(asset.id));
}

export function normalizeHexColor(value: unknown): string | null {
  if (value === 'white') return '#ffffff';
  if (value === 'black') return '#000000';
  if (typeof value !== 'string') return null;
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return null;
  const hex = match[1].toLowerCase();
  return '#' + (hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex);
}

export function normalizePanelBorder(value: unknown): PanelBorderSettings {
  if (value === undefined) return { ...DEFAULT_PANEL_BORDER };
  const color = isRecord(value) ? normalizeHexColor(value.color) : null;
  if (!isRecord(value) || !color || typeof value.visible !== 'boolean') {
    throw new Error('ページ設定が不正です');
  }
  const width = normalizeBorderWidth(value.width);
  const outerWidth = normalizeBorderWidth(value.outerWidth);
  const gutter = typeof value.gutter === 'number' && Number.isFinite(value.gutter)
    ? Math.min(64, Math.max(0, value.gutter)) : 0;
  let fill = 'none';
  if (value.fill !== undefined) {
    const normalized = value.fill === 'none' || value.fill === 'tone' ? value.fill : normalizeHexColor(value.fill);
    if (!normalized) throw new Error('ページ設定が不正です');
    fill = normalized;
  }
  return { color, visible: value.visible, width, outerWidth, gutter, fill };
}

function normalizeBorderWidth(value: unknown): number {
  if (value === undefined) return DEFAULT_PANEL_BORDER.width;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 40) {
    throw new Error('ページ設定が不正です');
  }
  return value;
}

export function splitPanelImagePlacements(
  images: ImageItem[],
  sourcePanelId: string,
  leftPanelId: string,
  rightPanelId: string,
  createId: () => string = () => crypto.randomUUID(),
): ImageItem[] {
  const next = [...images];
  for (const image of images.filter((item) => item.panelId === sourcePanelId)) {
    const index = next.findIndex((item) => item.id === image.id);
    if (index >= 0) next[index] = { ...image, panelId: leftPanelId };
    // Cover/background images continue into the new panel so neither side
    // loses its backdrop; foreground cutouts stay where they were placed.
    if (image.coverMode || image.backgroundFixed) {
      next.push({ ...image, id: createId(), panelId: rightPanelId });
    }
  }
  return next;
}


// Replaces the source asset of one placement, keeping the framing the user
// already chose: panel, rotation, opacity and aspect lock survive, the
// placement center stays put, and the zoom level relative to the panel fit
// (cover when the old placement covered the panel, contain otherwise) is
// preserved for the new aspect ratio. Cover placements are pan-clamped so
// the replacement can never reveal empty margins. Flip is reset because it
// was a choice about the old image's content. Other placements sharing the
// old asset are untouched; the old asset drops out at serialization time
// once nothing references it.
export function replaceImageAsset(
  images: ImageItem[],
  imageId: string,
  asset: ImageAsset,
  bounds?: Bounds,
  mode: 'frame' | 'keepRect' = 'frame',
): ImageItem[] {
  if (!Number.isFinite(asset.width) || !Number.isFinite(asset.height) || asset.width <= 0 || asset.height <= 0) {
    throw new Error('画像データが不正です');
  }
  const aspect = asset.width / asset.height;
  return images.map((image) => {
    if (image.id !== imageId) return image;
    if (mode === 'keepRect') {
      // Standing-sprite replacement: keep the exact rectangle, fitting the
      // new image inside it bottom-aligned so feet stay on the ground.
      const scale = Math.min(image.width / asset.width, image.height / asset.height);
      const width = asset.width * scale;
      const height = asset.height * scale;
      const placement = {
        x: image.x + (image.width - width) / 2,
        y: image.y + image.height - height,
        width,
        height,
      };
      return { ...image, assetId: asset.id, src: undefined, name: asset.name, ...placement, flipX: undefined };
    }
    const center = { x: image.x + image.width / 2, y: image.y + image.height / 2 };
    let placement: Placement;
    if (bounds) {
      const covered = coversBounds(image, bounds);
      const oldAspect = image.width / image.height;
      const oldBase = covered ? coverFit(oldAspect, bounds) : containFit(oldAspect, bounds);
      const zoomRatio = oldBase.width > 0 ? image.width / oldBase.width : 1;
      const newBase = covered ? coverFit(aspect, bounds) : containFit(aspect, bounds);
      const width = newBase.width * zoomRatio;
      placement = { x: center.x - width / 2, y: center.y - width / aspect / 2, width, height: width / aspect };
      if (covered && image.rotation === 0) placement = clampPan(placement, bounds);
    } else {
      const width = image.width;
      placement = { x: center.x - width / 2, y: center.y - width / aspect / 2, width, height: width / aspect };
    }
    return { ...image, assetId: asset.id, src: undefined, name: asset.name, ...placement, flipX: undefined };
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export interface NormalizeReport {
  project: Project;
  /** Human-readable summaries of repairs applied while loading. */
  repairs: string[];
}

const BUBBLE_KINDS = ['oval', 'shout', 'rounded', 'rect', 'cloud', 'hex', 'tag'];

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Validates a loaded project strictly: structural damage (missing data,
 * duplicate ids, non-finite geometry, broken topology) is rejected with a
 * specific message, while safely repairable problems (dangling panel
 * references, out-of-range values, unknown bubble kinds) are fixed and
 * reported so the caller can tell the user what was repaired.
 */
export function normalizeProjectWithReport(input: unknown): NormalizeReport {
  if (!isRecord(input) || (input.version !== 1 && input.version !== 2 && input.version !== 3)) {
    throw new Error('未対応のプロジェクト形式です');
  }
  const repairCounts = new Map<string, number>();
  const repair = (label: string) => repairCounts.set(label, (repairCounts.get(label) ?? 0) + 1);

  const seenIds = new Set<string>();
  const requireId = (value: unknown, label: string): string => {
    if (typeof value !== 'string' || !value) throw new Error(`${label}のIDが不正です`);
    if (seenIds.has(value)) throw new Error(`${label}のIDが重複しています`);
    seenIds.add(value);
    return value;
  };

  const sanitizeLayer = <T extends { zIndex?: number; hidden?: boolean; locked?: boolean; groupId?: string }>(item: T): T => ({
    ...item,
    zIndex: typeof item.zIndex === 'number' && Number.isFinite(item.zIndex) ? item.zIndex : undefined,
    hidden: item.hidden === true ? true : undefined,
    locked: item.locked === true ? true : undefined,
    groupId: typeof item.groupId === 'string' && item.groupId ? item.groupId : undefined,
  });

  const assets: ImageAsset[] = [];
  if ((input.version === 2 || input.version === 3) && Array.isArray(input.assets)) {
    for (const raw of input.assets) {
      if (!isRecord(raw) || typeof raw.src !== 'string' || !raw.src ||
          !isFiniteNumber(raw.width) || !isFiniteNumber(raw.height) || raw.width <= 0 || raw.height <= 0) {
        throw new Error('画像データが不正です');
      }
      const id = requireId(raw.id, '画像');
      assets.push({ id, src: raw.src, name: typeof raw.name === 'string' ? raw.name : '', width: raw.width, height: raw.height, hasAlpha: typeof raw.hasAlpha === 'boolean' ? raw.hasAlpha : undefined, library: raw.library === true ? true : undefined });
    }
  }
  const assetsBySource = new Map(assets.map((asset) => [asset.src, asset]));

  const normalizePage = (rawPage: unknown, prefix: string, fixedId: string | null): PageData => {
    if (!isRecord(rawPage) || !isRecord(rawPage.page) || !Array.isArray(rawPage.panels) || !Array.isArray(rawPage.images) || !Array.isArray(rawPage.bubbles)) {
      throw new Error('プロジェクトの必須データが不足しています');
    }
    const page = rawPage.page as PageData['page'];
    if (!isFiniteNumber(page.width) || !isFiniteNumber(page.height) ||
        page.width < 50 || page.width > 10000 || page.height < 50 || page.height > 10000 ||
        (page.background !== 'transparent' && !normalizeHexColor(page.background))) {
      throw new Error(`${prefix}ページ設定が不正です`);
    }

    if (!rawPage.panels.length) throw new Error(`${prefix}コマがありません`);
    const panels: Panel[] = rawPage.panels.map((raw) => {
      if (!isRecord(raw)) throw new Error(`${prefix}コマデータが不正です`);
      const id = requireId(raw.id, `${prefix}コマ`);
      if (!Array.isArray(raw.points) || raw.points.length < 3) throw new Error(`${prefix}コマの形状データが不正です`);
      const points = raw.points.map((point) => {
        if (!isRecord(point) || !isFiniteNumber(point.x) || !isFiniteNumber(point.y)) {
          throw new Error(`${prefix}コマの形状データが不正です`);
        }
        return { x: point.x, y: point.y };
      });
      let strokeWidth = 5;
      if (isFiniteNumber(raw.strokeWidth) && raw.strokeWidth >= 0) strokeWidth = raw.strokeWidth;
      else repair('コマ枠線幅を補正');
      const panel: Panel = { id, points, strokeWidth };
      if (raw.fill !== undefined) {
        const fill = raw.fill === 'none' || raw.fill === 'tone' || raw.fill === 'tone-light' || raw.fill === 'tone-dark' ? raw.fill : normalizeHexColor(raw.fill);
        if (fill) panel.fill = fill; else repair('コマの見た目設定を補正');
      }
      if (raw.borderColor !== undefined) {
        const borderColor = normalizeHexColor(raw.borderColor);
        if (borderColor) panel.borderColor = borderColor; else repair('コマの見た目設定を補正');
      }
      if (raw.borderWidth !== undefined) {
        if (isFiniteNumber(raw.borderWidth) && raw.borderWidth >= 0 && raw.borderWidth <= 40) panel.borderWidth = raw.borderWidth;
        else repair('コマの見た目設定を補正');
      }
      if (raw.borderStyle !== undefined) {
        if (raw.borderStyle === 'solid' || raw.borderStyle === 'dashed' || raw.borderStyle === 'double' || raw.borderStyle === 'rounded') panel.borderStyle = raw.borderStyle;
        else repair('コマの見た目設定を補正');
      }
      if (raw.borderVisible !== undefined) {
        if (typeof raw.borderVisible === 'boolean') panel.borderVisible = raw.borderVisible;
        else repair('コマの見た目設定を補正');
      }
      return panel;
    });
    const panelIds = new Set(panels.map((panel) => panel.id));

    const bubbles: Bubble[] = rawPage.bubbles.map((raw) => {
      if (!isRecord(raw)) throw new Error(`${prefix}吹き出しデータが不正です`);
      const id = requireId(raw.id, `${prefix}吹き出し`);
      if (!isFiniteNumber(raw.x) || !isFiniteNumber(raw.y) || !isFiniteNumber(raw.tailX) || !isFiniteNumber(raw.tailY) ||
          !isFiniteNumber(raw.width) || !isFiniteNumber(raw.height) || raw.width <= 0 || raw.height <= 0) {
        throw new Error(`${prefix}吹き出しの配置データが不正です`);
      }
      let text = '';
      if (typeof raw.text === 'string') text = raw.text;
      else repair('吹き出しのテキストを補正');
      let fontSize = 24;
      if (isFiniteNumber(raw.fontSize)) {
        fontSize = clamp(raw.fontSize, 8, 96);
        if (fontSize !== raw.fontSize) repair('文字サイズを範囲内に補正');
      } else repair('文字サイズを補正');
      let kind: Bubble['kind'] = 'oval';
      if (typeof raw.kind === 'string' && BUBBLE_KINDS.includes(raw.kind)) kind = raw.kind as Bubble['kind'];
      else repair('吹き出し形状を補正');
      const optionalNumber = (value: unknown, min: number, max: number): number | undefined =>
        isFiniteNumber(value) ? clamp(value, min, max) : undefined;
      const rawExtraTails = Array.isArray(raw.extraTails) ? raw.extraTails : [];
      const extraTails = rawExtraTails
        .filter((tail) => isRecord(tail) && isFiniteNumber(tail.x) && isFiniteNumber(tail.y))
        .slice(0, 3)
        .map((tail) => {
          const t = tail as { x: number; y: number; baseAngle?: unknown };
          const baseAngle = isFiniteNumber(t.baseAngle) ? clamp(t.baseAngle, -0.7, 0.7) : undefined;
          return baseAngle === undefined ? { x: t.x, y: t.y } : { x: t.x, y: t.y, baseAngle };
        });
      if (extraTails.length !== rawExtraTails.length) repair('不正なトゲを除去');
      return sanitizeLayer({
        id,
        x: raw.x, y: raw.y, width: raw.width, height: raw.height,
        tailX: raw.tailX, tailY: raw.tailY,
        text, fontSize, kind,
        vertical: raw.vertical === true,
        fontFamily: typeof raw.fontFamily === 'string' && FONT_VALUES.has(raw.fontFamily) ? raw.fontFamily : undefined,
        fill: raw.fill === 'none' ? 'none' : normalizeHexColor(raw.fill) ?? undefined,
        fillOpacity: optionalNumber(raw.fillOpacity, 0, 1),
        strokeColor: normalizeHexColor(raw.strokeColor) ?? undefined,
        strokeWidth: optionalNumber(raw.strokeWidth, 0, 20),
        strokeStyle: raw.strokeStyle === 'dotted' || raw.strokeStyle === 'wavy' ? raw.strokeStyle : undefined,
        textArc: optionalNumber(raw.textArc, -1, 1),
        glyphRotation: optionalNumber(raw.glyphRotation, -45, 45),
        glyphRotationJitter: optionalNumber(raw.glyphRotationJitter, 0, 30),
        halo: typeof raw.halo === 'boolean' ? raw.halo : undefined,
        textColor: normalizeHexColor(raw.textColor) ?? undefined,
        bold: typeof raw.bold === 'boolean' ? raw.bold : undefined,
        italic: typeof raw.italic === 'boolean' ? raw.italic : undefined,
        textAlign: raw.textAlign === 'start' || raw.textAlign === 'center' || raw.textAlign === 'end' ? raw.textAlign : undefined,
        textStrokeColor: normalizeHexColor(raw.textStrokeColor) ?? undefined,
        textStrokeWidth: optionalNumber(raw.textStrokeWidth, 0, 24),
        textStroke2Color: normalizeHexColor(raw.textStroke2Color) ?? undefined,
        textStroke2Width: optionalNumber(raw.textStroke2Width, 0, 20),
        haloColor: normalizeHexColor(raw.haloColor) ?? undefined,
        doubleFrame: raw.doubleFrame === true || raw.halo === true ? true : undefined,
        thoughtTail: raw.thoughtTail === true ? true : undefined,
        tailWidth: optionalNumber(raw.tailWidth, 8, 80),
        // Legacy bubbles without a stored tail length would stretch to
        // their far stored tip now that the length cap is generous;
        // give them the short default so they load as a small tail.
        tailLength: optionalNumber(raw.tailLength, 4, 240) ?? 13,
        tailFixed: typeof raw.tailFixed === 'boolean' ? raw.tailFixed : undefined,
        tailHidden: typeof raw.tailHidden === 'boolean' ? raw.tailHidden : undefined,
        lineSpacing: optionalNumber(raw.lineSpacing, 0.8, 2.4),
        letterSpacing: optionalNumber(raw.letterSpacing, -2, 12),
        extraTails: extraTails.length ? extraTails : undefined,
        tailCurve: optionalNumber(raw.tailCurve, -1, 1),
        tailBaseAngle: optionalNumber(raw.tailBaseAngle, -0.7, 0.7),
        tailSharpness: optionalNumber(raw.tailSharpness, 0, 1),
        bluntness: optionalNumber(raw.bluntness, 0, 1),
        tailBluntness: optionalNumber(raw.tailBluntness, 0, 1),
        wobble: optionalNumber(raw.wobble, 0, 1),
        wobbleSeed: optionalNumber(raw.wobbleSeed, 0, 100),
        cloudBumps: optionalNumber(raw.cloudBumps, 4, 20),
        shoutSpikes: optionalNumber(raw.shoutSpikes, 6, 40),
        shoutOuter: optionalNumber(raw.shoutOuter, 0.6, 1.5),
        // Legacy files stored only the valley depth; convert it to the
        // inner radius so the shape is unchanged.
        shoutInner: optionalNumber(raw.shoutInner, 0.25, 0.95)
          ?? (() => { const depth = optionalNumber(raw.shoutDepth, 0.1, 0.6); return depth === undefined ? undefined : 1 - depth; })(),
        zIndex: raw.zIndex as number | undefined,
        hidden: raw.hidden as boolean | undefined,
        locked: raw.locked as boolean | undefined,
        groupId: raw.groupId as string | undefined,
        panelId: typeof raw.panelId === 'string' && panelIds.has(raw.panelId) ? raw.panelId : null,
        clipToPanel: typeof raw.clipToPanel === 'boolean' ? raw.clipToPanel : undefined,
        manualSize: typeof raw.manualSize === 'boolean' ? raw.manualSize : undefined,
        speaker: typeof raw.speaker === 'string' && raw.speaker.length <= 40 ? raw.speaker : undefined,
        textOffsetX: optionalNumber(raw.textOffsetX, -400, 400),
        textOffsetY: optionalNumber(raw.textOffsetY, -400, 400),
      });
    });

    let topology: PanelTopology | undefined;
    if (rawPage.topology !== undefined) {
      if (!isRecord(rawPage.topology) || !Array.isArray(rawPage.topology.vertices) || !Array.isArray(rawPage.topology.boundaries) || !Array.isArray(rawPage.topology.edges) || !Array.isArray(rawPage.topology.halfEdges) || !Array.isArray(rawPage.topology.faces) || !isRecord(rawPage.topology.page)) {
        throw new Error(`${prefix}コマ境界データが不正です`);
      }
      topology = rawPage.topology as unknown as PanelTopology;
      if (topology.version !== 1 || topology.faces.length === 0 || topology.page.width !== page.width || topology.page.height !== page.height || validatePanelTopology(topology).length) {
        throw new Error(`${prefix}コマ境界データの整合性がありません`);
      }
    }

    const images: ImageItem[] = rawPage.images.map((raw) => {
      if (!isRecord(raw)) throw new Error(`${prefix}画像データが不正です`);
      const id = requireId(raw.id, `${prefix}画像`);
      if (!isFiniteNumber(raw.x) || !isFiniteNumber(raw.y) || !isFiniteNumber(raw.rotation) ||
          !isFiniteNumber(raw.width) || !isFiniteNumber(raw.height) || raw.width <= 0 || raw.height <= 0) {
        throw new Error(`${prefix}画像の配置データが不正です`);
      }
      let opacity = 1;
      if (isFiniteNumber(raw.opacity)) {
        opacity = clamp(raw.opacity, 0, 1);
        if (opacity !== raw.opacity) repair('画像の不透明度を補正');
      } else repair('画像の不透明度を補正');
      let panelId: string | null = null;
      if (typeof raw.panelId === 'string' && panelIds.has(raw.panelId)) panelId = raw.panelId;
      else if (raw.panelId !== null && raw.panelId !== undefined) repair('参照先のない画像配置をコマ外へ移動');
      const base: ImageItem = sanitizeLayer({
        id,
        assetId: typeof raw.assetId === 'string' ? raw.assetId : undefined,
        src: typeof raw.src === 'string' ? raw.src : undefined,
        name: typeof raw.name === 'string' ? raw.name : '',
        x: raw.x, y: raw.y, width: raw.width, height: raw.height, rotation: raw.rotation,
        panelId, opacity,
        keepAspectRatio: typeof raw.keepAspectRatio === 'boolean' ? raw.keepAspectRatio : undefined,
        flipX: typeof raw.flipX === 'boolean' ? raw.flipX : undefined,
        coverMode: typeof raw.coverMode === 'boolean' ? raw.coverMode : undefined,
        focalX: isFiniteNumber(raw.focalX) ? clamp(raw.focalX, 0, 1) : undefined,
        focalY: isFiniteNumber(raw.focalY) ? clamp(raw.focalY, 0, 1) : undefined,
        backgroundFixed: typeof raw.backgroundFixed === 'boolean' ? raw.backgroundFixed : undefined,
        grayscale: typeof raw.grayscale === 'boolean' ? raw.grayscale : undefined,
        contrast: isFiniteNumber(raw.contrast) ? clamp(raw.contrast, 0.3, 2.5) : undefined,
        zIndex: raw.zIndex as number | undefined,
        hidden: raw.hidden as boolean | undefined,
        locked: raw.locked as boolean | undefined,
        groupId: raw.groupId as string | undefined,
      });
      if (base.assetId && assets.some((asset) => asset.id === base.assetId)) return base;
      if (!base.src) throw new Error(`${prefix}画像データまたは参照先がありません`);
      let asset = assetsBySource.get(base.src);
      if (!asset) {
        asset = { id: crypto.randomUUID(), src: base.src, name: base.name, width: base.width, height: base.height };
        assets.push(asset);
        assetsBySource.set(base.src, asset);
      }
      return { ...base, assetId: asset.id, src: undefined };
    });

    // The page-background slot is retired: a saved background becomes a
    // locked image covering the whole page, behind everything else.
    let backgroundAssetId: string | undefined;
    if (typeof page.backgroundAssetId === 'string' && assets.some((asset) => asset.id === page.backgroundAssetId)) {
      const asset = assets.find((item) => item.id === page.backgroundAssetId)!;
      const bounds: Bounds = { left: 0, top: 0, right: page.width, bottom: page.height, width: page.width, height: page.height };
      images.unshift({
        id: `page-background-${asset.id}`,
        assetId: asset.id,
        name: 'ページ背景',
        ...coverFit(asset.width / asset.height, bounds),
        rotation: 0,
        panelId: null,
        opacity: 1,
        keepAspectRatio: true,
        coverMode: true,
        locked: true,
        zIndex: -1000,
      });
    } else if (page.backgroundAssetId !== undefined) {
      repair('参照先のない背景画像を削除');
    }

    const rawEffects = Array.isArray(rawPage.effects) ? rawPage.effects : [];
    const effects: EffectItem[] = rawEffects.map((raw) => {
      if (!isRecord(raw)) throw new Error(`${prefix}効果線データが不正です`);
      const id = requireId(raw.id, `${prefix}効果線`);
      if ((raw.kind !== 'concentration' && raw.kind !== 'speed') ||
          !isFiniteNumber(raw.x) || !isFiniteNumber(raw.y) ||
          !isFiniteNumber(raw.width) || !isFiniteNumber(raw.height) || raw.width <= 0 || raw.height <= 0) {
        throw new Error(`${prefix}効果線データが不正です`);
      }
      const optional = (value: unknown, min: number, max: number) =>
        isFiniteNumber(value) ? clamp(value, min, max) : undefined;
      return sanitizeLayer({
        id,
        kind: raw.kind,
        x: raw.x, y: raw.y, width: raw.width, height: raw.height,
        panelId: typeof raw.panelId === 'string' && panelIds.has(raw.panelId) ? raw.panelId : null,
        color: normalizeHexColor(raw.color) ?? undefined,
        opacity: optional(raw.opacity, 0, 1),
        density: optional(raw.density, 4, 240),
        innerRadius: optional(raw.innerRadius, 0.02, 0.9),
        angle: optional(raw.angle, -180, 180),
        lineWidth: optional(raw.lineWidth, 0.5, 12),
        seed: optional(raw.seed, 0, 1000),
        zIndex: raw.zIndex as number | undefined,
        hidden: raw.hidden as boolean | undefined,
        locked: raw.locked as boolean | undefined,
        groupId: raw.groupId as string | undefined,
      });
    });

    const id = fixedId ?? requireId(rawPage.id, `${prefix}ページ`);
    return {
      id,
      page: { width: page.width, height: page.height, background: page.background === 'transparent' ? 'transparent' : normalizeHexColor(page.background)!, panelBorder: normalizePanelBorder(page.panelBorder), backgroundAssetId, pageNumber: page.pageNumber === true ? true : undefined, panelArea: isRecord(page.panelArea) && isFiniteNumber(page.panelArea.x) && isFiniteNumber(page.panelArea.y) && isFiniteNumber(page.panelArea.width) && isFiniteNumber(page.panelArea.height) && page.panelArea.width >= 80 && page.panelArea.height >= 80 ? { x: clamp(page.panelArea.x, 0, page.width), y: clamp(page.panelArea.y, 0, page.height), width: clamp(page.panelArea.width, 80, page.width), height: clamp(page.panelArea.height, 80, page.height) } : undefined, print: isRecord(page.print) && isFiniteNumber(page.print.bleed) && isFiniteNumber(page.print.safe) ? { bleed: clamp(page.print.bleed, 0, 200), safe: clamp(page.print.safe, 0, 400) } : undefined },
      panels,
      images,
      bubbles,
      effects,
      ...(topology ? { topology } : {}),
    };
  };

  let pages: PageData[];
  if (input.version === 3) {
    if (!Array.isArray(input.pages) || !input.pages.length) {
      throw new Error('ページがありません');
    }
    pages = input.pages.map((rawPage, index) => normalizePage(rawPage, `ページ${index + 1}の`, null));
  } else {
    if (!isRecord(input.page) || !Array.isArray(input.panels) || !Array.isArray(input.images) || !Array.isArray(input.bubbles)) {
      throw new Error('プロジェクトの必須データが不足しています');
    }
    const legacyId = seenIds.has('page-1') ? `page-${crypto.randomUUID()}` : 'page-1';
    seenIds.add(legacyId);
    pages = [normalizePage(
      { page: input.page, panels: input.panels, images: input.images, bubbles: input.bubbles, topology: input.version === 2 ? input.topology : undefined },
      '',
      legacyId,
    )];
  }

  // An asset saved without any placement is library material by
  // definition; flag it so the next save keeps it even if the file
  // predates the library flag.
  const usedAssetIds = new Set(pages.flatMap((page) => page.images.map((image) => image.assetId)));
  for (const asset of assets) {
    if (!usedAssetIds.has(asset.id)) asset.library = true;
  }

  const repairs = [...repairCounts.entries()].map(([label, count]) => (count > 1 ? `${label}（${count}件）` : label));
  return {
    project: { version: 3, pages, assets },
    repairs,
  };
}

export function normalizeProject(input: unknown): Project {
  return normalizeProjectWithReport(input).project;
}
