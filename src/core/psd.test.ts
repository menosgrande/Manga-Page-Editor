import { describe, expect, it } from 'vitest';
import { createPsd } from './psd';

// Parses the written PSD back with an independent reader so a malformed
// section length or channel layout fails here, not in Krita.
function parsePsd(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;
  const ascii = (n: number) => {
    const text = new TextDecoder().decode(bytes.slice(pos, pos + n));
    pos += n;
    return text;
  };
  const u16 = () => { const v = view.getUint16(pos); pos += 2; return v; };
  const i16 = () => { const v = view.getInt16(pos); pos += 2; return v; };
  const u32 = () => { const v = view.getUint32(pos); pos += 4; return v; };
  const i32 = () => { const v = view.getInt32(pos); pos += 4; return v; };

  expect(ascii(4)).toBe('8BPS');
  expect(u16()).toBe(1);
  pos += 6;
  const channels = u16();
  const height = u32();
  const width = u32();
  const depth = u16();
  const colorMode = u16();
  { const n = u32(); pos += n; } // color mode data
  { const n = u32(); pos += n; } // image resources
  const layerAndMaskLength = u32();
  const layerAndMaskEnd = pos + layerAndMaskLength;
  const layerInfoLength = u32();
  const layerInfoEnd = pos + layerInfoLength;
  const layerCount = i16();
  const layers: { name: string; channels: { id: number; length: number }[] }[] = [];
  for (let i = 0; i < layerCount; i++) {
    i32(); i32(); i32(); i32(); // bounds
    const channelCount = u16();
    const channelList = [];
    for (let c = 0; c < channelCount; c++) channelList.push({ id: i16(), length: u32() });
    expect(ascii(4)).toBe('8BIM');
    expect(ascii(4)).toBe('norm');
    pos += 4; // opacity, clipping, flags, filler
    const extraLength = u32();
    const extraEnd = pos + extraLength;
    { const n = u32(); pos += n; } // mask data
    { const n = u32(); pos += n; } // blending ranges
    const nameLength = bytes[pos];
    pos += 1 + nameLength;
    while ((pos - (extraEnd - extraLength)) % 4 !== 0) pos++;
    let unicodeName = '';
    while (pos < extraEnd) {
      expect(ascii(4)).toBe('8BIM');
      const key = ascii(4);
      const length = u32();
      if (key === 'luni') {
        const count = u32();
        for (let c = 0; c < count; c++) unicodeName += String.fromCharCode(u16());
        if (length % 2) pos++;
      } else {
        pos += length + (length % 2);
      }
    }
    expect(pos).toBe(extraEnd);
    layers.push({ name: unicodeName, channels: channelList });
  }
  // Channel image data follows the records, in record order.
  const channelData: Uint8Array[][] = [];
  for (const layer of layers) {
    const planes: Uint8Array[] = [];
    for (const channel of layer.channels) {
      expect(u16()).toBe(0); // raw
      planes.push(bytes.slice(pos, pos + channel.length - 2));
      pos += channel.length - 2;
    }
    channelData.push(planes);
  }
  if ((layerInfoEnd - pos) % 2 === 1) pos++;
  expect(pos).toBe(layerInfoEnd);
  { const n = u32(); pos += n; } // global layer mask info
  expect(pos).toBe(layerAndMaskEnd);
  expect(u16()).toBe(0); // merged compression
  const mergedPlanes: Uint8Array[] = [];
  for (let c = 0; c < channels; c++) {
    mergedPlanes.push(bytes.slice(pos, pos + width * height));
    pos += width * height;
  }
  expect(pos).toBe(bytes.length);
  return { width, height, depth, colorMode, layers, channelData, mergedPlanes };
}

describe('createPsd', () => {
  it('writes a parseable layered PSD with Japanese layer names', () => {
    const width = 3;
    const height = 2;
    const pixels = width * height;
    const make = (r: number, g: number, b: number, a: number) => {
      const data = new Uint8ClampedArray(pixels * 4);
      for (let i = 0; i < pixels; i++) data.set([r, g, b, a], i * 4);
      return data;
    };
    const psd = createPsd({
      width,
      height,
      layers: [
        { name: '文字', data: make(10, 20, 30, 255) },
        { name: '吹き出し', data: make(200, 210, 220, 128) },
        { name: 'コマ・画像', data: make(1, 2, 3, 255) },
      ],
      merged: make(50, 60, 70, 255),
    });
    const parsed = parsePsd(psd);
    expect(parsed.width).toBe(3);
    expect(parsed.height).toBe(2);
    expect(parsed.depth).toBe(8);
    expect(parsed.colorMode).toBe(3);
    // Records are stored bottom-first.
    expect(parsed.layers.map((l) => l.name)).toEqual(['コマ・画像', '吹き出し', '文字']);
    // Bottom layer channels: alpha, R, G, B planes of (1,2,3,255).
    expect([...parsed.channelData[0][0]]).toEqual(new Array(pixels).fill(255));
    expect([...parsed.channelData[0][1]]).toEqual(new Array(pixels).fill(1));
    expect([...parsed.channelData[0][2]]).toEqual(new Array(pixels).fill(2));
    expect([...parsed.channelData[0][3]]).toEqual(new Array(pixels).fill(3));
    // Middle layer alpha is 128.
    expect([...parsed.channelData[1][0]]).toEqual(new Array(pixels).fill(128));
    // Merged planes R,G,B,A.
    expect([...parsed.mergedPlanes[0]]).toEqual(new Array(pixels).fill(50));
    expect([...parsed.mergedPlanes[3]]).toEqual(new Array(pixels).fill(255));
  });

  it('handles odd layer-info lengths with padding', () => {
    const data = new Uint8ClampedArray(4);
    const psd = createPsd({
      width: 1,
      height: 1,
      layers: [{ name: 'a', data }],
      merged: data,
    });
    const parsed = parsePsd(psd);
    expect(parsed.layers.map((l) => l.name)).toEqual(['a']);
  });
});
