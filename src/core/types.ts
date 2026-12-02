export type Point = { x: number; y: number };
export type Panel = { id: string; points: Point[]; strokeWidth: number };
export type ImageItem = {
  id: string; src: string; name: string; x: number; y: number;
  width: number; height: number; rotation: number; panelId: string | null; opacity: number;
};
export type Bubble = {
  id: string; x: number; y: number; width: number; height: number;
  tailX: number; tailY: number; text: string; fontSize: number;
  vertical: boolean; kind: 'oval' | 'shout';
};
export type Project = {
  version: 1;
  page: { width: number; height: number; background: 'transparent' | 'white' };
  panels: Panel[]; images: ImageItem[]; bubbles: Bubble[];
};
export const PAGE_W = 800;
export const PAGE_H = 1131;
export const uid = () => crypto.randomUUID();
