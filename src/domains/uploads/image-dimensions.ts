export interface ImageDimensions {
  width: number;
  height: number;
}

type DimensionsReader = (content: Buffer) => ImageDimensions | undefined;

const PNG_HEADER_LENGTH = 24;
const WEBP_CHUNK_OFFSET = 12;
const WEBP_SIZE_MASK = 0x3fff;
const JPEG_SIZE_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

const fits = (content: Buffer, end: number) => content.length >= end;

const readPng: DimensionsReader = (content) => {
  if (!fits(content, PNG_HEADER_LENGTH)) return undefined;
  return { width: content.readUInt32BE(16), height: content.readUInt32BE(20) };
};

function jpegSizeAt(content: Buffer, offset: number): ImageDimensions | undefined {
  if (!fits(content, offset + 9)) return undefined;
  return { height: content.readUInt16BE(offset + 5), width: content.readUInt16BE(offset + 7) };
}

function nextJpegSegment(content: Buffer, offset: number): number | undefined {
  if (!fits(content, offset + 4) || content[offset] !== 0xff) return undefined;
  return offset + 2 + content.readUInt16BE(offset + 2);
}

const readJpeg: DimensionsReader = (content) => {
  let offset: number | undefined = 2;
  while (offset !== undefined && !JPEG_SIZE_MARKERS.has(content[offset + 1] ?? -1)) {
    offset = nextJpegSegment(content, offset);
  }
  return offset === undefined ? undefined : jpegSizeAt(content, offset);
};

const webpChunkReaders: Record<string, DimensionsReader> = {
  'VP8 ': (content) =>
    fits(content, 30)
      ? {
          width: content.readUInt16LE(26) & WEBP_SIZE_MASK,
          height: content.readUInt16LE(28) & WEBP_SIZE_MASK,
        }
      : undefined,
  VP8L: (content) => {
    if (!fits(content, 25)) return undefined;
    const bits = content.readUInt32LE(21);
    return { width: (bits & WEBP_SIZE_MASK) + 1, height: ((bits >>> 14) & WEBP_SIZE_MASK) + 1 };
  },
  VP8X: (content) =>
    fits(content, 30)
      ? { width: content.readUIntLE(24, 3) + 1, height: content.readUIntLE(27, 3) + 1 }
      : undefined,
};

const readWebp: DimensionsReader = (content) => {
  const chunk = content.toString('ascii', WEBP_CHUNK_OFFSET, WEBP_CHUNK_OFFSET + 4);
  return webpChunkReaders[chunk]?.(content);
};

const readersByMimeType: Record<string, DimensionsReader> = {
  'image/png': readPng,
  'image/jpeg': readJpeg,
  'image/webp': readWebp,
};

export function readImageDimensions(
  content: Buffer,
  mimeType: string,
): ImageDimensions | undefined {
  return readersByMimeType[mimeType]?.(content);
}

export function meetsMinimum(size: ImageDimensions, minimum: ImageDimensions): boolean {
  return size.width >= minimum.width && size.height >= minimum.height;
}
