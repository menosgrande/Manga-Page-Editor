export type Point = { x: number; y: number };
export type Panel = { id: string; points: Point[]; strokeWidth: number };
export type ImageAsset = { id: string; src: string; name: string; width: number; height: number };
export type ImageItem = {
  id: string; assetId?: string; src?: string; name: string; x: number; y: number;
  width: number; height: number; rotation: number; panelId: string | null; opacity: number;
};
export type Bubble = {
  id: string; x: number; y: number; width: number; height: number;
  tailX: number; tailY: number; text: string; fontSize: number;
  vertical: boolean; kind: 'oval' | 'shout' | 'rounded' | 'rect' | 'cloud'; fontFamily?: 'Noto Sans JP' | 'Noto Serif JP';
  tailWidth?: number; tailLength?: number;
};
export type Project = {
  version: 2;
  page: { width: number; height: number; background: 'transparent' | 'white' };
  panels: Panel[]; assets: ImageAsset[]; images: ImageItem[]; bubbles: Bubble[];
};
export type LegacyProject = {
  version: 1;
  page: { width: number; height: number; background: 'transparent' | 'white' };
  panels: Panel[]; images: ImageItem[]; bubbles: Bubble[];
};
export const PAGE_W = 800;
export const PAGE_H = 1131;
export const uid = () => crypto.randomUUID();
