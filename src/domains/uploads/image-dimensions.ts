export interface ImageDimensions {
  width: number;
  height: number;
}

type DimensionsReader = (content: Buffer) => ImageDimensions | undefined;

const PNG = { widthOffset: 16, heightOffset: 20, headerLength: 24 } as const;

const JPEG = {
  firstSegmentOffset: 2,
  markerPrefix: 0xff,
  segmentLengthOffset: 2,
  sofHeightOffset: 5,
  sofWidthOffset: 7,
  sofLength: 9,
  sizeMarkers: new Set([
    0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
  ]),
} as const;

const WEBP = {
  chunkOffset: 12,
  chunkNameLength: 4,
  sizeMask: 0x3fff,
  lossyWidthOffset: 26,
  lossyHeightOffset: 28,
  lossyLength: 30,
  losslessBitsOffset: 21,
  losslessLength: 25,
  losslessHeightShift: 14,
  extendedWidthOffset: 24,
  extendedHeightOffset: 27,
  extendedSizeBytes: 3,
  extendedLength: 30,
} as const;

const fits = (content: Buffer, end: number) => content.length >= end;

function readPng(content: Buffer): ImageDimensions | undefined {
  if (!fits(content, PNG.headerLength)) return undefined;
  return {
    width: content.readUInt32BE(PNG.widthOffset),
    height: content.readUInt32BE(PNG.heightOffset),
  };
}

function jpegSizeAt(content: Buffer, offset: number): ImageDimensions | undefined {
  if (!fits(content, offset + JPEG.sofLength)) return undefined;
  return {
    height: content.readUInt16BE(offset + JPEG.sofHeightOffset),
    width: content.readUInt16BE(offset + JPEG.sofWidthOffset),
  };
}

function nextJpegSegment(content: Buffer, offset: number): number | undefined {
  const lengthOffset = offset + JPEG.segmentLengthOffset;
  if (!fits(content, lengthOffset + 2) || content[offset] !== JPEG.markerPrefix) return undefined;
  return lengthOffset + content.readUInt16BE(lengthOffset);
}

function readJpeg(content: Buffer): ImageDimensions | undefined {
  let offset: number | undefined = JPEG.firstSegmentOffset;
  while (offset !== undefined && !JPEG.sizeMarkers.has(content[offset + 1] ?? -1)) {
    offset = nextJpegSegment(content, offset);
  }
  return offset === undefined ? undefined : jpegSizeAt(content, offset);
}

function readWebpLossy(content: Buffer): ImageDimensions | undefined {
  if (!fits(content, WEBP.lossyLength)) return undefined;
  return {
    width: content.readUInt16LE(WEBP.lossyWidthOffset) & WEBP.sizeMask,
    height: content.readUInt16LE(WEBP.lossyHeightOffset) & WEBP.sizeMask,
  };
}

function readWebpLossless(content: Buffer): ImageDimensions | undefined {
  if (!fits(content, WEBP.losslessLength)) return undefined;
  const bits = content.readUInt32LE(WEBP.losslessBitsOffset);
  return {
    width: (bits & WEBP.sizeMask) + 1,
    height: ((bits >>> WEBP.losslessHeightShift) & WEBP.sizeMask) + 1,
  };
}

function readWebpExtended(content: Buffer): ImageDimensions | undefined {
  if (!fits(content, WEBP.extendedLength)) return undefined;
  return {
    width: content.readUIntLE(WEBP.extendedWidthOffset, WEBP.extendedSizeBytes) + 1,
    height: content.readUIntLE(WEBP.extendedHeightOffset, WEBP.extendedSizeBytes) + 1,
  };
}

const webpChunkReaders: Record<string, DimensionsReader> = {
  'VP8 ': readWebpLossy,
  VP8L: readWebpLossless,
  VP8X: readWebpExtended,
};

function readWebp(content: Buffer): ImageDimensions | undefined {
  const chunkEnd = WEBP.chunkOffset + WEBP.chunkNameLength;
  return webpChunkReaders[content.toString('ascii', WEBP.chunkOffset, chunkEnd)]?.(content);
}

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
