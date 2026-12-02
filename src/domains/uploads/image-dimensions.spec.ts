import { describe, expect, it } from 'vitest';

import { meetsMinimum, readImageDimensions } from './image-dimensions';

function png(width: number, height: number): Buffer {
  const content = Buffer.alloc(24);
  content.writeUInt32BE(width, 16);
  content.writeUInt32BE(height, 20);
  return content;
}

function jpeg(width: number, height: number): Buffer {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]);
  const sof = Buffer.alloc(11);
  sof.set([0xff, 0xc0, 0x00, 0x11, 0x08]);
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof]);
}

function webp(chunk: string, size: Buffer, offset: number): Buffer {
  const content = Buffer.alloc(30);
  content.write('RIFF', 0, 'ascii');
  content.write('WEBP', 8, 'ascii');
  content.write(chunk, 12, 'ascii');
  size.copy(content, offset);
  return content;
}

function webpLossy(width: number, height: number): Buffer {
  const size = Buffer.alloc(4);
  size.writeUInt16LE(width, 0);
  size.writeUInt16LE(height, 2);
  return webp('VP8 ', size, 26);
}

function webpLossless(width: number, height: number): Buffer {
  const size = Buffer.alloc(4);
  size.writeUInt32LE((width - 1) | ((height - 1) << 14), 0);
  return webp('VP8L', size, 21);
}

function webpExtended(width: number, height: number): Buffer {
  const size = Buffer.alloc(6);
  size.writeUIntLE(width - 1, 0, 3);
  size.writeUIntLE(height - 1, 3, 3);
  return webp('VP8X', size, 24);
}

describe('readImageDimensions', () => {
  it('lê largura e altura do cabeçalho do PNG', () => {
    expect(readImageDimensions(png(2400, 3360), 'image/png')).toEqual({
      width: 2400,
      height: 3360,
    });
  });

  it('lê o tamanho do JPEG no marcador SOF, pulando os segmentos anteriores', () => {
    expect(readImageDimensions(jpeg(1200, 1600), 'image/jpeg')).toEqual({
      width: 1200,
      height: 1600,
    });
  });

  it('lê os três formatos de WEBP', () => {
    expect(readImageDimensions(webpLossy(800, 1000), 'image/webp')).toEqual({
      width: 800,
      height: 1000,
    });
    expect(readImageDimensions(webpLossless(1200, 1600), 'image/webp')).toEqual({
      width: 1200,
      height: 1600,
    });
    expect(readImageDimensions(webpExtended(4000, 5000), 'image/webp')).toEqual({
      width: 4000,
      height: 5000,
    });
  });

  it('não inventa tamanho para arquivo cortado ou tipo desconhecido', () => {
    expect(readImageDimensions(Buffer.alloc(10), 'image/png')).toBeUndefined();
    expect(readImageDimensions(Buffer.from([0xff, 0xd8, 0x00]), 'image/jpeg')).toBeUndefined();
    expect(readImageDimensions(jpeg(1, 1).subarray(0, 14), 'image/jpeg')).toBeUndefined();
    expect(readImageDimensions(webp('VP8?', Buffer.alloc(0), 0), 'image/webp')).toBeUndefined();
    expect(readImageDimensions(png(1, 1), 'image/gif')).toBeUndefined();
  });

  it('não lê WEBP cortado antes do tamanho', () => {
    const cut = (content: Buffer) => content.subarray(0, 20);

    expect(readImageDimensions(cut(webpLossy(1, 1)), 'image/webp')).toBeUndefined();
    expect(readImageDimensions(cut(webpLossless(1, 1)), 'image/webp')).toBeUndefined();
    expect(readImageDimensions(cut(webpExtended(1, 1)), 'image/webp')).toBeUndefined();
  });
});

describe('meetsMinimum', () => {
  const minimum = { width: 1200, height: 1600 };

  it('aceita o mínimo exato e recusa se faltar largura ou altura', () => {
    expect(meetsMinimum({ width: 1200, height: 1600 }, minimum)).toBe(true);
    expect(meetsMinimum({ width: 1199, height: 2000 }, minimum)).toBe(false);
    expect(meetsMinimum({ width: 2000, height: 1599 }, minimum)).toBe(false);
  });
});
