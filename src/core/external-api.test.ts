import { describe, expect, it } from 'vitest';
import {
  externalError,
  externalSuccess,
  parseExportPngParams,
  parseExternalRequest,
  parseLoadProjectParams,
  parseAllowedExternalOrigins,
  isExternalOriginAllowed,
} from './external-api';

describe('external postMessage interface', () => {
  it('ignores messages not addressed to MPE', () => {
    expect(parseExternalRequest({ type: 'other' }).kind).toBe('ignore');
    expect(parseExternalRequest('mpe:request').kind).toBe('ignore');
    expect(parseExternalRequest(null).kind).toBe('ignore');
  });

  it('parses a valid request and rejects unknown methods', () => {
    const ok = parseExternalRequest({ type: 'mpe:request', id: 'a1', method: 'getProject' });
    expect(ok.kind).toBe('request');
    if (ok.kind === 'request') expect(ok.request).toEqual({ id: 'a1', method: 'getProject', params: {} });
    const bad = parseExternalRequest({ type: 'mpe:request', id: 2, method: 'deleteAll' });
    expect(bad).toMatchObject({ kind: 'error', id: 2, code: 'unknown_method' });
    const noId = parseExternalRequest({ type: 'mpe:request', method: 'ping' });
    expect(noId).toMatchObject({ kind: 'error', code: 'invalid_request' });
  });

  it('defaults loadProject to the external slot and validates params', () => {
    expect(parseLoadProjectParams({ project: { version: 3 } }).slotId).toBe('external');
    expect(parseLoadProjectParams({ project: {}, slotId: 'work-1' }).slotId).toBe('work-1');
    expect(() => parseLoadProjectParams({ project: {}, slotId: '../evil' })).toThrow();
    expect(() => parseLoadProjectParams({ project: {}, slotId: 'main' })).toThrow();
    expect(() => parseLoadProjectParams({ project: {}, slotId: 42 })).toThrow();
    expect(() => parseLoadProjectParams({})).toThrow();
    expect(parseExportPngParams({})).toEqual({});
    expect(parseExportPngParams({ scale: 3 })).toEqual({ scale: 3 });
    expect(() => parseExportPngParams({ scale: 8 })).toThrow();
  });

  it('allows same-origin and explicitly listed origins only', () => {
    const allowed = parseAllowedExternalOrigins('?mpeAllowOrigin=https://host.example/path&mpeAllowOrigin=https://a.example,http://b.example:8080&mpeAllowOrigin=*&mpeAllowOrigin=javascript:alert(1)');
    expect(allowed).toEqual(['https://host.example', 'https://a.example', 'http://b.example:8080']);
    expect(isExternalOriginAllowed('https://editor.example', 'https://editor.example', allowed)).toBe(true);
    expect(isExternalOriginAllowed('https://host.example', 'https://editor.example', allowed)).toBe(true);
    expect(isExternalOriginAllowed('https://evil.example', 'https://editor.example', allowed)).toBe(false);
    expect(isExternalOriginAllowed('null', 'https://editor.example', allowed)).toBe(false);
    expect(isExternalOriginAllowed('', 'https://editor.example', allowed)).toBe(false);
  });

  it('builds documented response envelopes', () => {
    expect(externalSuccess('a', { pong: true })).toEqual({ type: 'mpe:response', id: 'a', ok: true, result: { pong: true } });
    expect(externalError('a', 'x', 'y')).toEqual({ type: 'mpe:response', id: 'a', ok: false, error: { code: 'x', message: 'y' } });
  });
});
