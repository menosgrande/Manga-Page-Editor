// Guards for raster export. Browsers silently clamp or fail canvas
// allocation past their limits, which used to surface as an empty file
// or a generic failure. Check up front and say what to change instead.

export const MAX_EXPORT_CANVAS_SIDE = 16384;
export const MAX_EXPORT_CANVAS_AREA = 64_000_000;

export interface ExportCanvasCheck {
  ok: boolean;
  width: number;
  height: number;
  /** User-facing reason when ok is false. */
  error?: string;
}

export function checkExportCanvasSize(
  pageWidth: number,
  pageHeight: number,
  scale: number,
): ExportCanvasCheck {
  const width = Math.round(pageWidth * scale);
  const height = Math.round(pageHeight * scale);
  if (!(width > 0) || !(height > 0)) {
    return { ok: false, width, height, error: '出力サイズが不正です。ページ寸法を確認してください' };
  }
  if (width > MAX_EXPORT_CANVAS_SIDE || height > MAX_EXPORT_CANVAS_SIDE || width * height > MAX_EXPORT_CANVAS_AREA) {
    return {
      ok: false,
      width,
      height,
      error: `出力サイズ ${width}×${height}px がブラウザの上限を超えています。出力倍率を下げてください`,
    };
  }
  return { ok: true, width, height };
}

/** An export result only counts when it actually contains bytes. */
export function isNonEmptyBlob(blob: Blob | null | undefined): blob is Blob {
  return !!blob && blob.size > 0;
}
