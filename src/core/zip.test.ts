import { describe, expect, it } from 'vitest';
import { crc32, createZip } from './zip';

describe('zip writer', () => {
  it('computes the standard CRC-32 check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('produces a readable store-method archive', async () => {
    const blob = createZip([
      { name: 'manga-page-01.png', data: new Uint8Array([1, 2, 3]) },
      { name: 'manga-page-02.png', data: new Uint8Array([4, 5]) },
    ]);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    // Local header of the first entry.
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(8, true)).toBe(0); // store
    // End of central directory record.
    const endOffset = bytes.length - 22;
    expect(view.getUint32(endOffset, true)).toBe(0x06054b50);
    expect(view.getUint16(endOffset + 10, true)).toBe(2);
    const centralOffset = view.getUint32(endOffset + 16, true);
    expect(view.getUint32(centralOffset, true)).toBe(0x02014b50);
    // Entry data is stored verbatim after its local header.
    const nameLength = view.getUint16(26, true);
    expect([...bytes.slice(30 + nameLength, 30 + nameLength + 3)]).toEqual([1, 2, 3]);
  });
});
