import { deflateSync } from 'node:zlib';

/** 5x7 uppercase letters; anything else falls back to M. */
const FONT: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
};

function initial(name: string): string {
  const cleaned = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  const letter = [...cleaned].find((char) => /[A-Za-z]/.test(char));
  return letter ? letter.toUpperCase() : 'M';
}

interface Rgba {
  r: number;
  g: number;
  b: number;
}

function color(hex: string): Rgba {
  const value = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!value) return { r: 36, g: 111, b: 229 };
  const n = Number.parseInt(value[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function contrast(bg: Rgba): [number, number, number, number] {
  const luminance = (0.2126 * bg.r + 0.7152 * bg.g + 0.0722 * bg.b) / 255;
  return luminance > 0.62 ? [32, 33, 36, 255] : [255, 255, 255, 255];
}

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const name = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])), 0);
  return Buffer.concat([length, name, data, crc]);
}

/** A square PNG with the brand colour and the product's initial. */
export function brandIcon(size: number, primaryColor: string, productName: string): Buffer {
  const side = Math.max(64, Math.min(1024, Math.round(size)));
  const bg = color(primaryColor);
  const ink = contrast(bg);
  const pixels = Buffer.alloc(side * side * 4);
  for (let i = 0; i < side * side; i += 1) {
    pixels[i * 4] = bg.r;
    pixels[i * 4 + 1] = bg.g;
    pixels[i * 4 + 2] = bg.b;
    pixels[i * 4 + 3] = 255;
  }

  const glyph = FONT[initial(productName)] ?? FONT.M;
  const pixel = Math.max(1, Math.floor((side * 0.46) / 7));
  const width = pixel * 5;
  const height = pixel * 7;
  const left = Math.floor((side - width) / 2);
  const top = Math.floor((side - height) / 2);
  for (let y = 0; y < 7; y += 1) {
    for (let x = 0; x < 5; x += 1) {
      if (glyph[y][x] !== '1') continue;
      for (let dy = 0; dy < pixel; dy += 1) {
        for (let dx = 0; dx < pixel; dx += 1) {
          const px = left + x * pixel + dx;
          const py = top + y * pixel + dy;
          const offset = (py * side + px) * 4;
          pixels[offset] = ink[0];
          pixels[offset + 1] = ink[1];
          pixels[offset + 2] = ink[2];
          pixels[offset + 3] = 255;
        }
      }
    }
  }

  const raw = Buffer.alloc(side * (side * 4 + 1));
  for (let y = 0; y < side; y += 1) {
    raw[y * (side * 4 + 1)] = 0;
    pixels.copy(raw, y * (side * 4 + 1) + 1, y * side * 4, (y + 1) * side * 4);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(side, 0);
  header.writeUInt32BE(side, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
