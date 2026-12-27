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
  // An explicit slot must be valid and must not be 'main': invalid values are
  // rejected, never rounded to 'main' (that rounding was an overwrite hole).
  if (params.slotId === undefined) return { project: params.project, slotId: 'external' };
  if (typeof params.slotId !== 'string' || !/^[a-z0-9][a-z0-9-]{0,31}$/.test(params.slotId) || params.slotId === 'main') {
    throw new Error("params.slotIdは'main'以外の[a-z0-9][a-z0-9-]{0,31}で指定してください");
  }
  return { project: params.project, slotId: params.slotId };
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

/**
 * Origins allowed to call non-ping methods, from the editor URL:
 *   ?mpeAllowOrigin=https://host.example
 * Repeatable and comma-separated. Only http(s) origins are kept; paths,
 * wildcards and malformed values are dropped. Same-origin callers are
 * always allowed; everyone else is denied by default.
 */
export function parseAllowedExternalOrigins(search: string): string[] {
  const allowed: string[] = [];
  for (const value of new URLSearchParams(search).getAll('mpeAllowOrigin')) {
    for (const part of value.split(',')) {
      try {
        const url = new URL(part.trim());
        if ((url.protocol === 'https:' || url.protocol === 'http:') && !allowed.includes(url.origin)) {
          allowed.push(url.origin);
        }
      } catch { /* malformed entry: ignore */ }
    }
  }
  return allowed;
}

export function isExternalOriginAllowed(origin: string, selfOrigin: string, allowedOrigins: readonly string[]): boolean {
  if (!origin || origin === 'null') return false;
  return origin === selfOrigin || allowedOrigins.includes(origin);
}

/** Upper bound for a URL-carried project (encoded length). Larger projects
 * belong in loadProject / file load; URLs are for small generated pages. */
export const MAX_URL_PROJECT_CHARS = 1_500_000;

/**
 * Project injection via URL parameters, for hosts that can only open a
 * link: ?mpeProject=<base64url UTF-8 JSON>&mpeSlot=<slotId>
 * The slot defaults to 'external' and may never be 'main', so opening the
 * link cannot overwrite the user's main autosave. Returns null when the
 * parameter is absent; throws with a user-facing message when present
 * but invalid.
 */
export function parseUrlProjectParams(search: string): { project: unknown; slotId: string } | null {
  const params = new URLSearchParams(search);
  const encoded = params.get('mpeProject');
  if (encoded === null) return null;
  if (encoded.length > MAX_URL_PROJECT_CHARS) {
    throw new Error('URLのプロジェクトが大きすぎます（loadProjectかファイル読み込みを使ってください）');
  }
  const slotParam = params.get('mpeSlot');
  let slotId = 'external';
  if (slotParam !== null) {
    if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(slotParam) || slotParam === 'main') {
      throw new Error("mpeSlotは'main'以外の[a-z0-9][a-z0-9-]{0,31}で指定してください");
    }
    slotId = slotParam;
  }
  let json: string;
  try {
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    json = new TextDecoder().decode(bytes);
  } catch {
    throw new Error('URLのプロジェクトを復号できませんでした（base64url形式で指定してください）');
  }
  try {
    return { project: JSON.parse(json) as unknown, slotId };
  } catch {
    throw new Error('URLのプロジェクトがJSONとして読めませんでした');
  }
}
