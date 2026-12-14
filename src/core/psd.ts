// Minimal PSD (Photoshop) writer: 8-bit RGBA, raw (uncompressed)
// channels, one full-canvas raster layer per entry plus the merged
// composite. Enough for Krita/Photoshop post-editing of an exported
// page, mirroring the ORA layer split (text / bubbles / art).
// Layer names are written both as the legacy Pascal string and as the
// Unicode 'luni' additional info so Japanese names survive.

export type PsdLayer = {
  name: string;
  /** RGBA pixels, width*height*4 bytes, top row first. */
  data: Uint8ClampedArray | Uint8Array;
};

export type PsdInput = {
  width: number;
  height: number;
  /** Layers top-first, as shown in a layers panel. */
  layers: PsdLayer[];
  /** Merged composite RGBA pixels. */
  merged: Uint8ClampedArray | Uint8Array;
};

class ByteWriter {
  private chunks: Uint8Array[] = [];
  length = 0;

  bytes(data: Uint8Array): void {
    this.chunks.push(data);
    this.length += data.length;
  }

  u8(value: number): void {
    this.bytes(Uint8Array.of(value & 0xff));
  }

  u16(value: number): void {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setUint16(0, value);
    this.bytes(b);
  }

  i16(value: number): void {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setInt16(0, value);
    this.bytes(b);
  }

  u32(value: number): void {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, value);
    this.bytes(b);
  }

  i32(value: number): void {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setInt32(0, value);
    this.bytes(b);
  }

  ascii(text: string): void {
    this.bytes(new TextEncoder().encode(text));
  }

  padToEven(): void {
    if (this.length % 2) this.u8(0);
  }

  concat(): Uint8Array {
    const out = new Uint8Array(this.length);
    let offset = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  }
}

// One channel plane (R, G, B, or A) extracted from RGBA pixels.
function plane(data: Uint8ClampedArray | Uint8Array, channel: number, pixels: number): Uint8Array {
  const out = new Uint8Array(pixels);
  for (let i = 0; i < pixels; i++) out[i] = data[i * 4 + channel];
  return out;
}

const CHANNEL_IDS = [-1, 0, 1, 2]; // alpha, R, G, B
const CHANNEL_INDEX = [3, 0, 1, 2];

function layerRecord(name: string, width: number, height: number): Uint8Array {
  const w = new ByteWriter();
  const pixels = width * height;
  w.i32(0); // top
  w.i32(0); // left
  w.i32(height); // bottom
  w.i32(width); // right
  w.u16(CHANNEL_IDS.length);
  for (const id of CHANNEL_IDS) {
    w.i16(id);
    w.u32(pixels + 2); // channel data length including compression field
  }
  w.ascii('8BIM');
  w.ascii('norm');
  w.u8(255); // opacity
  w.u8(0); // clipping
  w.u8(0); // flags (visible)
  w.u8(0); // filler

  const extra = new ByteWriter();
  extra.u32(0); // layer mask data
  extra.u32(0); // blending ranges
  // Legacy Pascal name, padded to a multiple of 4 bytes total.
  const nameBytes = new TextEncoder().encode(name).slice(0, 255);
  extra.u8(nameBytes.length);
  extra.bytes(nameBytes);
  while (extra.length % 4 !== 0) extra.u8(0);
  // Unicode name ('luni'): UTF-16BE with a character count.
  const luni = new ByteWriter();
  luni.u32(name.length);
  for (let i = 0; i < name.length; i++) luni.u16(name.charCodeAt(i));
  extra.ascii('8BIM');
  extra.ascii('luni');
  extra.u32(luni.length);
  extra.bytes(luni.concat());
  if (luni.length % 2) extra.u8(0);

  w.u32(extra.length);
  w.bytes(extra.concat());
  return w.concat();
}

export function createPsd(input: PsdInput): Uint8Array {
  const { width, height } = input;
  const pixels = width * height;
  // PSD stores layer records bottom-first.
  const layers = [...input.layers].reverse();

  const layerInfo = new ByteWriter();
  layerInfo.i16(layers.length);
  for (const layer of layers) layerInfo.bytes(layerRecord(layer.name, width, height));
  for (const layer of layers) {
    for (const channel of CHANNEL_INDEX) {
      layerInfo.u16(0); // raw compression
      layerInfo.bytes(plane(layer.data, channel, pixels));
    }
  }
  layerInfo.padToEven();

  const layerAndMask = new ByteWriter();
  layerAndMask.u32(layerInfo.length);
  layerAndMask.bytes(layerInfo.concat());
  layerAndMask.u32(0); // global layer mask info

  const w = new ByteWriter();
  w.ascii('8BPS');
  w.u16(1); // version
  w.bytes(new Uint8Array(6)); // reserved
  w.u16(4); // channels (RGBA)
  w.u32(height);
  w.u32(width);
  w.u16(8); // depth
  w.u16(3); // color mode: RGB
  w.u32(0); // color mode data
  w.u32(0); // image resources
  w.u32(layerAndMask.length);
  w.bytes(layerAndMask.concat());
  // Merged image data: raw R, G, B, A planes.
  w.u16(0);
  for (const channel of [0, 1, 2, 3]) w.bytes(plane(input.merged, channel, pixels));
  return w.concat();
}
