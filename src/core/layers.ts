import type { Bubble, EffectItem, ImageItem } from './types';

/** Panel borders sit between images and bubbles by default. */
export const BORDERS_Z = 5000;

export type LayerKind = 'image' | 'bubble' | 'effect' | 'borders';

export interface LayerEntry {
  id: string;
  kind: LayerKind;
  z: number;
}

export function effectiveZ(kind: 'image' | 'bubble' | 'effect', index: number, zIndex?: number): number {
  if (typeof zIndex === 'number' && Number.isFinite(zIndex)) return zIndex;
  // Effects sit above the panel frame but below bubbles by default.
  return kind === 'bubble' ? 10000 + index : kind === 'effect' ? 6000 + index : index;
}

/** All layers sorted back-to-front, including the panel borders layer. */
export function layerEntries(images: ImageItem[], bubbles: Bubble[], effects: EffectItem[] = []): LayerEntry[] {
  const entries: LayerEntry[] = [
    ...images.map((image, index) => ({ id: image.id, kind: 'image' as const, z: effectiveZ('image', index, image.zIndex) })),
    { id: 'borders', kind: 'borders' as const, z: BORDERS_Z },
    ...effects.map((effect, index) => ({ id: effect.id, kind: 'effect' as const, z: effectiveZ('effect', index, effect.zIndex) })),
    ...bubbles.map((bubble, index) => ({ id: bubble.id, kind: 'bubble' as const, z: effectiveZ('bubble', index, bubble.zIndex) })),
  ];
  return entries.sort((a, b) => a.z - b.z);
}

/**
 * The z value that moves a layer one step toward the front ('up') or back
 * ('down'), crossing the borders layer when needed. Null at the extremes.
 */
export function movedZ(entries: LayerEntry[], id: string, direction: 'up' | 'down'): number | null {
  const index = entries.findIndex((entry) => entry.id === id);
  if (index < 0) return null;
  const step = direction === 'up' ? 1 : -1;
  const neighbor = entries[index + step];
  if (!neighbor) return null;
  const beyond = entries[index + step * 2];
  if (!beyond) return neighbor.z + step;
  return (neighbor.z + beyond.z) / 2;
}

/**
 * The layer stack of one panel (panelId null = loose items outside any
 * panel), back-to-front, with the panel borders (コマ枠) as a member of the
 * stack at their true position.
 *
 * Layer operations work inside this stack, never on the page-wide order:
 * a bubble's neighbour is the next layer in its own panel — typically the
 * panel frame first, then the panel image — so one arrow press moves the
 * row one step in the grouped list and flips the canvas order against
 * exactly that neighbour. Stepping through other panels' layers (the old
 * page-wide behaviour) changed nothing visible in the bubble's own panel.
 */
export function groupLayerEntries(images: ImageItem[], bubbles: Bubble[], panelId: string | null, effects: EffectItem[] = []): LayerEntry[] {
  const entries: LayerEntry[] = [
    ...images
      .map((image, index) => ({ image, z: effectiveZ('image', index, image.zIndex) }))
      .filter(({ image }) => (image.panelId ?? null) === panelId)
      .map(({ image, z }) => ({ id: image.id, kind: 'image' as const, z })),
    { id: 'borders', kind: 'borders' as const, z: BORDERS_Z },
    ...effects
      .map((effect, index) => ({ effect, z: effectiveZ('effect', index, effect.zIndex) }))
      .filter(({ effect }) => (effect.panelId ?? null) === panelId)
      .map(({ effect, z }) => ({ id: effect.id, kind: 'effect' as const, z })),
    ...bubbles
      .map((bubble, index) => ({ bubble, z: effectiveZ('bubble', index, bubble.zIndex) }))
      .filter(({ bubble }) => (bubble.panelId ?? null) === panelId)
      .map(({ bubble, z }) => ({ id: bubble.id, kind: 'bubble' as const, z })),
  ];
  return entries.sort((a, b) => a.z - b.z);
}

/** Which panel stack an item belongs to; undefined when the id is unknown. */
export function layerPanelId(images: ImageItem[], bubbles: Bubble[], id: string, effects: EffectItem[] = []): string | null | undefined {
  const item = [...images, ...bubbles, ...effects].find((entry) => entry.id === id);
  return item ? (item.panelId ?? null) : undefined;
}

/** True when the item can still move one step inside its own panel stack. */
export function canMoveInGroup(
  images: ImageItem[],
  bubbles: Bubble[],
  id: string,
  direction: 'up' | 'down',
  effects: EffectItem[] = [],
): boolean {
  const panelId = layerPanelId(images, bubbles, id, effects);
  if (panelId === undefined) return false;
  const stack = groupLayerEntries(images, bubbles, panelId, effects);
  const index = stack.findIndex((entry) => entry.id === id);
  if (index < 0) return false;
  const neighbor = stack[index + (direction === 'up' ? 1 : -1)];
  return neighbor !== undefined;
}

/**
 * The z value that moves an item one step toward the front ('up') or back
 * ('down') inside its own panel stack, crossing the panel frame when the
 * frame is the neighbour. Null at the front/back end of the stack.
 *
 * The new z sits between the neighbour and the next entry of the same
 * stack (or half a step past the neighbour at the end), so the item keeps
 * its side of the frame unless the frame itself was crossed, and other
 * panels' ordering is left alone.
 */
export function movedZInGroup(
  images: ImageItem[],
  bubbles: Bubble[],
  id: string,
  direction: 'up' | 'down',
  effects: EffectItem[] = [],
): number | null {
  const panelId = layerPanelId(images, bubbles, id, effects);
  if (panelId === undefined) return null;
  const stack = groupLayerEntries(images, bubbles, panelId, effects);
  const index = stack.findIndex((entry) => entry.id === id);
  if (index < 0) return null;
  const step = direction === 'up' ? 1 : -1;
  const neighbor = stack[index + step];
  if (!neighbor) return null;
  const beyond = stack[index + step * 2];
  if (!beyond) return neighbor.z + step * 0.5;
  return (neighbor.z + beyond.z) / 2;
}

/**
 * The z value for drag-reordering an item inside its own panel stack:
 * dropped on the front side ('before' in the front-to-back list) or the
 * back side of the target row, which may be the panel frame row. Only the
 * dragged item's z changes, landing between its new neighbours in the
 * stack, so a drag can never collapse every layer behind the frame.
 * Null when the target is in another panel or the order would not change.
 */
export function reorderedZInGroup(
  images: ImageItem[],
  bubbles: Bubble[],
  draggedId: string,
  targetId: string,
  before: boolean,
  effects: EffectItem[] = [],
): number | null {
  const panelId = layerPanelId(images, bubbles, draggedId, effects);
  if (panelId === undefined || draggedId === targetId) return null;
  if (targetId !== 'borders' && layerPanelId(images, bubbles, targetId, effects) !== panelId) return null;
  const stack = groupLayerEntries(images, bubbles, panelId, effects);
  const from = stack.findIndex((entry) => entry.id === draggedId);
  if (from < 0) return null;
  const rest = stack.filter((entry) => entry.id !== draggedId);
  const targetIndex = rest.findIndex((entry) => entry.id === targetId);
  if (targetIndex < 0) return null;
  // 'before' is the front side of the target row in the front-to-back
  // list, which is the slot just above the target in back-to-front order.
  const insertAt = before ? targetIndex + 1 : targetIndex;
  if (insertAt === from) return null;
  const below = rest[insertAt - 1];
  const above = rest[insertAt];
  if (below && above) return (below.z + above.z) / 2;
  if (below) return below.z + 0.5;
  if (above) return above.z - 0.5;
  return null;
}
