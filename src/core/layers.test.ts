import { describe, expect, it } from 'vitest';
import {
  BORDERS_Z,
  canMoveInGroup,
  groupLayerEntries,
  layerEntries,
  movedZ,
  movedZInGroup,
  reorderedZInGroup,
} from './layers';
import type { Bubble, ImageItem } from './types';

const image = (id: string, zIndex?: number, panelId: string | null = null): ImageItem => ({
  id, name: id, x: 0, y: 0, width: 100, height: 100, rotation: 0, panelId, opacity: 1, zIndex,
});
const bubble = (id: string, zIndex?: number, panelId: string | null = null): Bubble => ({
  id, x: 0, y: 0, width: 100, height: 50, tailX: 50, tailY: 100, text: '', fontSize: 20, vertical: false, kind: 'oval', zIndex, panelId,
});

describe('layer ordering', () => {
  it('defaults to images below borders below bubbles', () => {
    const entries = layerEntries([image('i1'), image('i2')], [bubble('b1')]);
    expect(entries.map((e) => e.id)).toEqual(['i1', 'i2', 'borders', 'b1']);
  });

  it('moves a bubble behind the borders one step at a time', () => {
    const entries = layerEntries([image('i1')], [bubble('b1')]);
    const z1 = movedZ(entries, 'b1', 'down');
    expect(z1).not.toBeNull();
    expect(z1!).toBeLessThan(BORDERS_Z);
    expect(z1!).toBeGreaterThan(0);
    const moved = layerEntries([image('i1')], [bubble('b1', z1!)]);
    expect(moved.map((e) => e.id)).toEqual(['i1', 'b1', 'borders']);
    const z2 = movedZ(moved, 'b1', 'down');
    expect(z2!).toBeLessThan(0);
  });

  it('moves an image in front of the borders', () => {
    const entries = layerEntries([image('i1')], [bubble('b1')]);
    const z = movedZ(entries, 'i1', 'up');
    expect(z!).toBeGreaterThan(BORDERS_Z);
    expect(z!).toBeLessThan(10000);
  });

  it('returns null at the extremes and for unknown ids', () => {
    const entries = layerEntries([image('i1')], [bubble('b1')]);
    expect(movedZ(entries, 'b1', 'up')).toBeNull();
    expect(movedZ(entries, 'i1', 'down')).toBeNull();
    expect(movedZ(entries, 'missing', 'up')).toBeNull();
  });

  it('honors explicit zIndex values', () => {
    const entries = layerEntries([image('i1', 20000)], [bubble('b1', -5)]);
    expect(entries.map((e) => e.id)).toEqual(['b1', 'borders', 'i1']);
  });
});

// The bundled sample page shape: three panels, each with one image and one
// bubble, all at default z. Page-wide stepping made a bubble swap with
// other panels' layers first, so the arrows looked broken.
describe('per-panel layer stacks', () => {
  const sample = () => ({
    images: [image('i1', undefined, 'p1'), image('i2', undefined, 'p2'), image('i3', undefined, 'p3')],
    bubbles: [bubble('b1', undefined, 'p1'), bubble('b2', undefined, 'p2'), bubble('b3', undefined, 'p3')],
  });

  it('shows the frame between the bubble and the image of its own panel', () => {
    const { images, bubbles } = sample();
    expect(groupLayerEntries(images, bubbles, 'p1').map((e) => e.id)).toEqual(['i1', 'borders', 'b1']);
  });

  it('steps a bubble behind the frame first, then behind its panel image', () => {
    const { images, bubbles } = sample();
    const z1 = movedZInGroup(images, bubbles, 'b1', 'down');
    expect(z1).not.toBeNull();
    expect(z1!).toBeLessThan(BORDERS_Z);
    expect(z1!).toBeGreaterThan(0); // still in front of its own image (z 0)
    const stepped = bubbles.map((b) => (b.id === 'b1' ? { ...b, zIndex: z1! } : b));
    expect(groupLayerEntries(images, stepped, 'p1').map((e) => e.id)).toEqual(['i1', 'b1', 'borders']);
    // Other panels are untouched.
    expect(groupLayerEntries(images, stepped, 'p2').map((e) => e.id)).toEqual(['i2', 'borders', 'b2']);

    const z2 = movedZInGroup(images, stepped, 'b1', 'down');
    expect(z2!).toBeLessThan(0);
    const behind = stepped.map((b) => (b.id === 'b1' ? { ...b, zIndex: z2! } : b));
    expect(groupLayerEntries(images, behind, 'p1').map((e) => e.id)).toEqual(['b1', 'i1', 'borders']);
    expect(canMoveInGroup(images, behind, 'b1', 'down')).toBe(false);
    expect(canMoveInGroup(images, behind, 'b1', 'up')).toBe(true);
  });

  it('steps an image in front of the frame first, then in front of the bubble', () => {
    const { images, bubbles } = sample();
    expect(canMoveInGroup(images, bubbles, 'b1', 'up')).toBe(false);
    expect(canMoveInGroup(images, bubbles, 'i1', 'down')).toBe(false);
    const z1 = movedZInGroup(images, bubbles, 'i1', 'up');
    expect(z1!).toBeGreaterThan(BORDERS_Z);
    expect(z1!).toBeLessThan(10000); // still behind its own bubble
    const stepped = images.map((i) => (i.id === 'i1' ? { ...i, zIndex: z1! } : i));
    expect(groupLayerEntries(stepped, bubbles, 'p1').map((e) => e.id)).toEqual(['borders', 'i1', 'b1']);
    const z2 = movedZInGroup(stepped, bubbles, 'i1', 'up');
    expect(z2!).toBeGreaterThan(10000);
    expect(z2!).toBeLessThan(10001); // does not jump over the next panel's bubble
  });

  it('drag-reorders inside the panel without collapsing layers behind the frame', () => {
    const { images, bubbles } = sample();
    // Drop b1 on the back side of its panel image: behind the image.
    const z = reorderedZInGroup(images, bubbles, 'b1', 'i1', false);
    expect(z!).toBeLessThan(0);
    // Drop b1 on the back side of the frame row: behind the frame, in
    // front of the image.
    const zFrame = reorderedZInGroup(images, bubbles, 'b1', 'borders', false);
    expect(zFrame!).toBeLessThan(BORDERS_Z);
    expect(zFrame!).toBeGreaterThan(0);
    // Other items keep their z: nothing else falls behind the frame.
    const moved = bubbles.map((b) => (b.id === 'b1' ? { ...b, zIndex: zFrame! } : b));
    expect(groupLayerEntries(images, moved, 'p2').map((e) => e.id)).toEqual(['i2', 'borders', 'b2']);
  });

  it('refuses drag-reorder across panels and no-op drops', () => {
    const { images, bubbles } = sample();
    expect(reorderedZInGroup(images, bubbles, 'b1', 'i2', true)).toBeNull();
    expect(reorderedZInGroup(images, bubbles, 'b1', 'borders', true)).toBeNull();
    expect(reorderedZInGroup(images, bubbles, 'i1', 'borders', false)).toBeNull();
  });

  it('treats loose items as their own stack with the frame', () => {
    const images = [image('i1')];
    const bubbles = [bubble('b1')];
    expect(groupLayerEntries(images, bubbles, null).map((e) => e.id)).toEqual(['i1', 'borders', 'b1']);
    expect(movedZInGroup(images, bubbles, 'b1', 'down')!).toBeLessThan(BORDERS_Z);
  });
});
