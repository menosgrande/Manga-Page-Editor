import { buildPanelTopology } from './topology';
import { clampPan, coverFit, coversBounds, panelBounds } from './image-placement';
import type { Bubble, ImageItem, Panel, PanelTopology, Point } from './types';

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
  topology: PanelTopology;
};

export function resizePageContents(
  panels: Panel[],
  images: ImageItem[],
  bubbles: Bubble[],
  from: PageDimensions,
  to: PageDimensions,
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
  const oldBoundsByPanel = new Map(panels.map((panel) => [panel.id, panelBounds(panel.points)]));
  const newBoundsByPanel = new Map(resizedPanels.map((panel) => [panel.id, panelBounds(panel.points)]));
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
    // Keep the image anchored to its panel: the center keeps its relative
    // position inside the panel, and a placement that covered the panel
    // keeps covering it (with the same zoom ratio) after the aspect change.
    const aspect = image.width / image.height;
    const relativeCenterX = (image.x + image.width / 2 - oldBounds.left) / oldBounds.width;
    const relativeCenterY = (image.y + image.height / 2 - oldBounds.top) / oldBounds.height;
    const covered = image.rotation === 0 && coversBounds(image, oldBounds);
    let width: number;
    if (covered) {
      const oldBase = coverFit(aspect, oldBounds);
      const zoomRatio = oldBase.width > 0 ? image.width / oldBase.width : 1;
      width = coverFit(aspect, newBounds).width * zoomRatio;
    } else {
      width = image.width * Math.min(newBounds.width / oldBounds.width, newBounds.height / oldBounds.height);
    }
    const height = width / aspect;
    let placement = {
      x: newBounds.left + relativeCenterX * newBounds.width - width / 2,
      y: newBounds.top + relativeCenterY * newBounds.height - height / 2,
      width,
      height,
    };
    if (covered) placement = clampPan(placement, newBounds);
    return { ...image, ...placement };
  });
  const resizedBubbles = bubbles.map((bubble) => ({
    ...bubble,
    x: bubble.x * scale + offsetX,
    y: bubble.y * scale + offsetY,
    width: bubble.width * scale,
    height: bubble.height * scale,
    tailX: bubble.tailX * scale + offsetX,
    tailY: bubble.tailY * scale + offsetY,
    extraTails: bubble.extraTails?.map((tail) => ({ x: tail.x * scale + offsetX, y: tail.y * scale + offsetY })),
    fontSize: bubble.fontSize * scale,
    tailWidth: bubble.tailWidth === undefined ? undefined : bubble.tailWidth * scale,
    tailLength: bubble.tailLength === undefined ? undefined : bubble.tailLength * scale,
    letterSpacing: bubble.letterSpacing === undefined ? undefined : bubble.letterSpacing * scale,
  }));

  return {
    panels: resizedPanels,
    images: resizedImages,
    bubbles: resizedBubbles,
    topology: buildPanelTopology(resizedPanels, to).topology,
  };
}
