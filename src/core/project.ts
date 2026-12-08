import type { ImageAsset, ImageItem, Panel, PanelBorderSettings, Project, Bubble, PanelTopology } from './types';
import { validatePanelTopology } from './topology';
import { clampPan, containFit, coverFit, coversBounds, type Bounds, type Placement } from './image-placement';

export const DEFAULT_PANEL_BORDER: PanelBorderSettings = { color: 'white', visible: true, width: 5, outerWidth: 5 };

export const PANEL_BORDER_WIDTH_OPTIONS = [2, 3, 5, 8, 12, 16];

export function normalizePanelBorder(value: unknown): PanelBorderSettings {
  if (value === undefined) return { ...DEFAULT_PANEL_BORDER };
  if (!isRecord(value) || (value.color !== 'white' && value.color !== 'black') || typeof value.visible !== 'boolean') {
    throw new Error('ページ設定が不正です');
  }
  const width = normalizeBorderWidth(value.width);
  const outerWidth = normalizeBorderWidth(value.outerWidth);
  return { color: value.color, visible: value.visible, width, outerWidth };
}

function normalizeBorderWidth(value: unknown): number {
  if (value === undefined) return DEFAULT_PANEL_BORDER.width;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 1 || value > 40) {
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
    next.push({ ...image, id: createId(), panelId: rightPanelId });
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
): ImageItem[] {
  if (!Number.isFinite(asset.width) || !Number.isFinite(asset.height) || asset.width <= 0 || asset.height <= 0) {
    throw new Error('画像データが不正です');
  }
  const aspect = asset.width / asset.height;
  return images.map((image) => {
    if (image.id !== imageId) return image;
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

export function normalizeProject(input: unknown): Project {
  if (!isRecord(input) || (input.version !== 1 && input.version !== 2)) {
    throw new Error('未対応のプロジェクト形式です');
  }
  if (!isRecord(input.page) || !Array.isArray(input.panels) || !Array.isArray(input.images) || !Array.isArray(input.bubbles)) {
    throw new Error('プロジェクトの必須データが不足しています');
  }
  const page = input.page as Project['page'];
  const panels = input.panels as Panel[];
  const sanitizeLayer = <T extends { zIndex?: number; hidden?: boolean; locked?: boolean; groupId?: string }>(item: T): T => ({
    ...item,
    zIndex: typeof item.zIndex === 'number' && Number.isFinite(item.zIndex) ? item.zIndex : undefined,
    hidden: item.hidden === true ? true : undefined,
    locked: item.locked === true ? true : undefined,
    groupId: typeof item.groupId === 'string' && item.groupId ? item.groupId : undefined,
  });
  const bubbles = (input.bubbles as Bubble[]).map((bubble) => sanitizeLayer({
    ...bubble,
    extraTails: Array.isArray(bubble.extraTails)
      ? bubble.extraTails.filter((tail) => isRecord(tail) && Number.isFinite(tail.x) && Number.isFinite(tail.y)).slice(0, 3).map((tail) => ({ x: tail.x, y: tail.y }))
      : undefined,
    tailCurve: typeof bubble.tailCurve === 'number' && Number.isFinite(bubble.tailCurve) ? Math.max(-1, Math.min(1, bubble.tailCurve)) : undefined,
    tailSharpness: typeof bubble.tailSharpness === 'number' && Number.isFinite(bubble.tailSharpness) ? Math.max(0, Math.min(1, bubble.tailSharpness)) : undefined,
  }));
  const sourceImages = (input.images as ImageItem[]).map(sanitizeLayer);
  let topology: PanelTopology | undefined;
  if (input.version === 2 && input.topology !== undefined) {
    if (!isRecord(input.topology) || !Array.isArray(input.topology.vertices) || !Array.isArray(input.topology.boundaries) || !Array.isArray(input.topology.edges) || !Array.isArray(input.topology.halfEdges) || !Array.isArray(input.topology.faces) || !isRecord(input.topology.page)) {
      throw new Error('コマ境界データが不正です');
    }
    topology = input.topology as unknown as PanelTopology;
    if (topology.version !== 1 || topology.faces.length === 0 || topology.page.width !== page.width || topology.page.height !== page.height || validatePanelTopology(topology).length) {
      throw new Error('コマ境界データの整合性がありません');
    }
  }
  if (!Number.isFinite(page.width) || !Number.isFinite(page.height) ||
      (page.background !== 'white' && page.background !== 'transparent')) {
    throw new Error('ページ設定が不正です');
  }

  const assets: ImageAsset[] = input.version === 2 && Array.isArray(input.assets)
    ? [...input.assets as ImageAsset[]]
    : [];
  const assetsBySource = new Map(assets.map((asset) => [asset.src, asset]));
  const images = sourceImages.map((rawImage) => {
    const image = rawImage.flipX === undefined || typeof rawImage.flipX === 'boolean' ? rawImage : { ...rawImage, flipX: undefined };
    if (image.assetId && assets.some((asset) => asset.id === image.assetId)) return image;
    if (!image.src) throw new Error('画像データまたは参照先がありません');
    let asset = assetsBySource.get(image.src);
    if (!asset) {
      asset = {
        id: crypto.randomUUID(),
        src: image.src,
        name: image.name,
        width: image.width,
        height: image.height,
      };
      assets.push(asset);
      assetsBySource.set(image.src, asset);
    }
    return { ...image, assetId: asset.id, src: undefined };
  });

  return {
    version: 2,
    page: { ...page, panelBorder: normalizePanelBorder(page.panelBorder) },
    panels,
    assets,
    images,
    bubbles,
    ...(topology ? { topology } : {}),
  };
}
