import { sanitizeAutosaveSlotId } from './autosave';

/**
 * External interface over window.postMessage, so a host page (or another
 * tool embedding the editor in an iframe) can inject a project, read the
 * current project back, and request a PNG without driving the UI.
 *
 * Request:  { type: 'mpe:request', id: string|number, method, params? }
 * Response: { type: 'mpe:response', id, ok: true, result }
 *           { type: 'mpe:response', id, ok: false, error: { code, message } }
 *
 * Methods: 'ping' | 'loadProject' | 'getProject' | 'exportPng'.
 * See docs/EXTERNAL_API.md for the full contract.
 */

export const EXTERNAL_API_VERSION = 1;
export const EXTERNAL_METHODS = ['ping', 'loadProject', 'getProject', 'exportPng'] as const;
export type ExternalMethod = (typeof EXTERNAL_METHODS)[number];

export type ExternalRequest = {
  id: string | number;
  method: ExternalMethod;
  params: Record<string, unknown>;
};

export type ExternalParseResult =
  | { kind: 'ignore' }
  | { kind: 'error'; id: string | number | null; code: string; message: string }
  | { kind: 'request'; request: ExternalRequest };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Messages that are not addressed to MPE are ignored, never answered. */
export function parseExternalRequest(data: unknown): ExternalParseResult {
  if (!isRecord(data) || data.type !== 'mpe:request') return { kind: 'ignore' };
  const id = typeof data.id === 'string' || typeof data.id === 'number' ? data.id : null;
  if (id === null) {
    return { kind: 'error', id: null, code: 'invalid_request', message: 'id（文字列または数値）が必要です' };
  }
  if (typeof data.method !== 'string' || !(EXTERNAL_METHODS as readonly string[]).includes(data.method)) {
    return { kind: 'error', id, code: 'unknown_method', message: `未対応のmethodです: ${String(data.method)}` };
  }
  const params = data.params === undefined ? {} : data.params;
  if (!isRecord(params)) {
    return { kind: 'error', id, code: 'invalid_request', message: 'paramsはオブジェクトで指定してください' };
  }
  return { kind: 'request', request: { id, method: data.method as ExternalMethod, params } };
}

export function externalSuccess(id: string | number, result: unknown) {
  return { type: 'mpe:response', id, ok: true, result };
}

export function externalError(id: string | number | null, code: string, message: string) {
  return { type: 'mpe:response', id, ok: false, error: { code, message } };
}

/** loadProject params: the project JSON plus the autosave slot it should live in. */
export function parseLoadProjectParams(params: Record<string, unknown>): { project: unknown; slotId: string } {
  if (!('project' in params)) throw new Error('params.project（Project JSON）が必要です');
  // Default to a dedicated slot so injection never overwrites the main autosave.
  const slotId = params.slotId === undefined ? 'external' : sanitizeAutosaveSlotId(params.slotId);
  return { project: params.project, slotId };
}

/** exportPng params: optional scale 1-4 (defaults to the editor's current setting). */
export function parseExportPngParams(params: Record<string, unknown>): { scale?: number } {
  if (params.scale === undefined) return {};
  if (typeof params.scale !== 'number' || ![1, 2, 3, 4].includes(params.scale)) {
    throw new Error('params.scaleは1〜4の整数で指定してください');
  }
  return { scale: params.scale };
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('PNGの読み取りに失敗しました'));
    reader.readAsDataURL(blob);
  });
}
