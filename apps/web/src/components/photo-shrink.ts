// Browser-only: shrinks a photo before upload. Do not import server modules here.

export const PHOTO_MAX_SIDE = 1280;
export const PHOTO_QUALITY = 0.8;

export class PhotoShrinkError extends Error {
  constructor(message = 'Could not shrink the photo') {
    super(message);
    this.name = 'PhotoShrinkError';
  }
}

type Size = { width: number; height: number };

export function fitWithin(width: number, height: number, max: number): Size {
  const longest = Math.max(width, height);
  if (longest <= max) return { width, height };
  const scale = max / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

// createImageBitmap honours EXIF orientation by default.
function defaultDecode(file: Blob): Promise<ImageBitmap> {
  return createImageBitmap(file);
}

async function defaultEncode(bitmap: ImageBitmap, size: Size): Promise<Blob> {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(size.width, size.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new PhotoShrinkError();
    // JPEG has no alpha, so a transparent PNG would turn black.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    return canvas.convertToBlob({ type: 'image/jpeg', quality: PHOTO_QUALITY });
  }
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new PhotoShrinkError();
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size.width, size.height);
  ctx.drawImage(bitmap, 0, 0, size.width, size.height);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new PhotoShrinkError())),
      'image/jpeg',
      PHOTO_QUALITY,
    );
  });
}

export async function shrinkPhoto(
  file: Blob,
  deps: {
    decode?: (b: Blob) => Promise<ImageBitmap>;
    encode?: (bitmap: ImageBitmap, size: Size) => Promise<Blob>;
  } = {},
): Promise<Blob> {
  const decode = deps.decode ?? defaultDecode;
  const encode = deps.encode ?? defaultEncode;

  let bitmap: ImageBitmap;
  try {
    bitmap = await decode(file);
  } catch {
    throw new PhotoShrinkError('Could not open the photo');
  }

  try {
    const size = fitWithin(bitmap.width, bitmap.height, PHOTO_MAX_SIDE);
    return await encode(bitmap, size);
  } catch {
    throw new PhotoShrinkError('Could not shrink the photo');
  } finally {
    bitmap.close();
  }
}
