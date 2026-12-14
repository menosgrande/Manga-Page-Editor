import { buildPanelTopology } from './topology';
import { panelBounds, panelDisplayBounds, remapImageToBounds } from './image-placement';
import type { Bubble, EffectItem, ImageItem, Panel, PanelTopology, Point } from './types';

export type PageDimensions = { width: number; height: number };

export interface PagePreset extends PageDimensions {
  label: string;
}

export const PAGE_PRESETS: PagePreset[] = [
  { label: 'A4 縦', width: 800, height: 1131 },
  { label: 'A4 横', width: 1131, height: 800 },
  { label: 'B5 縦', width: 728, height: 1031 },
  { label: 'B5 横', width: 1031, height: 728 },
  { label: 'A5 縦', width: 559, height: 794 },
  { label: 'A5 横', width: 794, height: 559 },
  { label: 'SNS 1:1', width: 1080, height: 1080 },
  { label: 'SNS 4:5', width: 1080, height: 1350 },
  { label: 'SNS 16:9 横', width: 1920, height: 1080 },
];

export const PAGE_SIZE_MIN = 50;
export const PAGE_SIZE_MAX = 10000;

export type ResizedPageContent = {
  panels: Panel[];
  images: ImageItem[];
  bubbles: Bubble[];
  effects: EffectItem[];
  topology: PanelTopology;
};

export function resizePageContents(
  panels: Panel[],
  images: ImageItem[],
  bubbles: Bubble[],
  from: PageDimensions,
  to: PageDimensions,
  gutter = 0,
  effects: EffectItem[] = [],
): ResizedPageContent {
  const scaleX = to.width / from.width;
  const scaleY = to.height / from.height;
  const scale = Math.min(scaleX, scaleY);
  const offsetX = (to.width - from.width * scale) / 2;
  const offsetY = (to.height - from.height * scale) / 2;
  const mapPanelPoint = (point: Point): Point => ({ x: point.x * scaleX, y: point.y * scaleY });

  const resizedPanels = panels.map((panel) => ({
    ...panel,
    points: panel.points.map(mapPanelPoint),
    strokeWidth: panel.strokeWidth * scale,
  }));
  const resizedTopology = buildPanelTopology(resizedPanels, to).topology;
  const oldTopology = gutter > 0 ? buildPanelTopology(panels, from).topology : undefined;
  const oldBoundsByPanel = new Map(panels.map((panel) => [panel.id,
    oldTopology ? panelDisplayBounds(oldTopology, panel.id, gutter) : panelBounds(panel.points)]));
  const newBoundsByPanel = new Map(resizedPanels.map((panel) => [panel.id,
    gutter > 0 ? panelDisplayBounds(resizedTopology, panel.id, gutter) : panelBounds(panel.points)]));
  const resizedImages = images.map((image) => {
    const oldBounds = image.panelId ? oldBoundsByPanel.get(image.panelId) : undefined;
    const newBounds = image.panelId ? newBoundsByPanel.get(image.panelId) : undefined;
    if (!oldBounds || !newBounds || oldBounds.width <= 0 || oldBounds.height <= 0) {
      return {
        ...image,
        x: image.x * scale + offsetX,
        y: image.y * scale + offsetY,
        width: image.width * scale,
        height: image.height * scale,
      };
    }
    // Keep the image anchored to its panel across the aspect change.
    return remapImageToBounds(image, oldBounds, newBounds);
  });
  const resizedBubbles = bubbles.map((bubble) => ({
    ...bubble,
    x: bubble.x * scale + offsetX,
    y: bubble.y * scale + offsetY,
    width: bubble.width * scale,
    height: bubble.height * scale,
    tailX: bubble.tailX * scale + offsetX,
    tailY: bubble.tailY * scale + offsetY,
    extraTails: bubble.extraTails?.map((tail) => ({ ...tail, x: tail.x * scale + offsetX, y: tail.y * scale + offsetY })),
    fontSize: bubble.fontSize * scale,
    tailWidth: bubble.tailWidth === undefined ? undefined : bubble.tailWidth * scale,
    tailLength: bubble.tailLength === undefined ? undefined : bubble.tailLength * scale,
    letterSpacing: bubble.letterSpacing === undefined ? undefined : bubble.letterSpacing * scale,
  }));

  const resizedEffects = effects.map((effect) => ({
    ...effect,
    x: effect.x * scale + offsetX,
    y: effect.y * scale + offsetY,
    width: effect.width * scale,
    height: effect.height * scale,
    lineWidth: effect.lineWidth === undefined ? undefined : effect.lineWidth * scale,
  }));

  return {
    panels: resizedPanels,
    images: resizedImages,
    bubbles: resizedBubbles,
    effects: resizedEffects,
    topology: resizedTopology,
  };
}
