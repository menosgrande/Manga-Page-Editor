import type { ImageAsset, ImageItem, Panel, PanelBorderSettings, Project, Bubble, PanelTopology } from './types';
import { validatePanelTopology } from './topology';

export const DEFAULT_PANEL_BORDER: PanelBorderSettings = { color: 'white', visible: true };

export function normalizePanelBorder(value: unknown): PanelBorderSettings {
  if (value === undefined) return { ...DEFAULT_PANEL_BORDER };
  if (!isRecord(value) || (value.color !== 'white' && value.color !== 'black') || typeof value.visible !== 'boolean') {
    throw new Error('ページ設定が不正です');
  }
  return { color: value.color, visible: value.visible };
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
  const bubbles = input.bubbles as Bubble[];
  const sourceImages = input.images as ImageItem[];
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
