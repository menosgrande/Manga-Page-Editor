import { buildPanelTopology } from './topology';
import type { Bubble, ImageItem, Panel, PanelTopology, Point } from './types';

export type PageDimensions = { width: number; height: number };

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
  const resizedImages = images.map((image) => ({
    ...image,
    x: image.x * scale + offsetX,
    y: image.y * scale + offsetY,
    width: image.width * scale,
    height: image.height * scale,
  }));
  const resizedBubbles = bubbles.map((bubble) => ({
    ...bubble,
    x: bubble.x * scale + offsetX,
    y: bubble.y * scale + offsetY,
    width: bubble.width * scale,
    height: bubble.height * scale,
    tailX: bubble.tailX * scale + offsetX,
    tailY: bubble.tailY * scale + offsetY,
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
