import { describe, expect, it } from 'vitest';
import { checkExportCanvasSize, isNonEmptyBlob } from './export-guard';

describe('export canvas guard', () => {
  it('accepts a normal page at 4x', () => {
    expect(checkExportCanvasSize(728, 1031, 4)).toEqual({ ok: true, width: 2912, height: 4124 });
  });

  it('rejects a huge page at 4x with a specific message', () => {
    const check = checkExportCanvasSize(10000, 10000, 4);
    expect(check.ok).toBe(false);
    expect(check.error).toContain('40000×40000px');
    expect(check.error).toContain('倍率を下げて');
  });

  it('rejects by area even when each side is within the side limit', () => {
    expect(checkExportCanvasSize(9000, 9000, 1).ok).toBe(false);
  });

  it('rejects empty blobs', () => {
    expect(isNonEmptyBlob(new Blob([]))).toBe(false);
    expect(isNonEmptyBlob(new Blob(['x']))).toBe(true);
    expect(isNonEmptyBlob(null)).toBe(false);
  });
});
