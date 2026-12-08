import type { Bubble, ImageItem } from './types';

/** Panel borders sit between images and bubbles by default. */
export const BORDERS_Z = 5000;

export type LayerKind = 'image' | 'bubble' | 'borders';

export interface LayerEntry {
  id: string;
  kind: LayerKind;
  z: number;
}

export function effectiveZ(kind: 'image' | 'bubble', index: number, zIndex?: number): number {
  if (typeof zIndex === 'number' && Number.isFinite(zIndex)) return zIndex;
  return kind === 'bubble' ? 10000 + index : index;
}

/** All layers sorted back-to-front, including the panel borders layer. */
export function layerEntries(images: ImageItem[], bubbles: Bubble[]): LayerEntry[] {
  const entries: LayerEntry[] = [
    ...images.map((image, index) => ({ id: image.id, kind: 'image' as const, z: effectiveZ('image', index, image.zIndex) })),
    { id: 'borders', kind: 'borders' as const, z: BORDERS_Z },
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
