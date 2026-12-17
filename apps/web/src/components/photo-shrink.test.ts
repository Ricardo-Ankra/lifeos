import { describe, expect, it } from 'vitest';
import { fitWithin, PhotoShrinkError, shrinkPhoto } from './photo-shrink';

function bitmap(width: number, height: number) {
  let closed = 0;
  const b = {
    width,
    height,
    close() {
      closed += 1;
    },
  };
  return { b: b as unknown as ImageBitmap, closedCount: () => closed };
}

describe('fitWithin', () => {
  it('keeps the aspect ratio with the longest side at 1280', () => {
    expect(fitWithin(4032, 3024, 1280)).toEqual({ width: 1280, height: 960 });
    expect(fitWithin(3024, 4032, 1280)).toEqual({ width: 960, height: 1280 });
  });
  it('never enlarges a small photo', () => {
    expect(fitWithin(800, 600, 1280)).toEqual({ width: 800, height: 600 });
  });
  it('rounds to whole pixels and never goes below 1', () => {
    expect(fitWithin(5000, 3333, 1280)).toEqual({ width: 1280, height: 853 });
    expect(fitWithin(10000, 1, 1280)).toEqual({ width: 1280, height: 1 });
  });
});

describe('shrinkPhoto', () => {
  it('turns a decode failure into PhotoShrinkError', async () => {
    await expect(
      shrinkPhoto(new Blob(['x']), {
        decode: async () => {
          throw new Error('heic');
        },
      }),
    ).rejects.toBeInstanceOf(PhotoShrinkError);
  });

  it('encodes at the fitted size and closes the bitmap', async () => {
    const { b, closedCount } = bitmap(4032, 3024);
    const sizes: { width: number; height: number }[] = [];
    const out = new Blob(['jpg'], { type: 'image/jpeg' });
    const result = await shrinkPhoto(new Blob(['x']), {
      decode: async () => b,
      encode: async (_bm, size) => {
        sizes.push(size);
        return out;
      },
    });
    expect(sizes).toEqual([{ width: 1280, height: 960 }]);
    expect(result).toBe(out);
    expect(closedCount()).toBe(1);
  });

  it('turns an encode failure into PhotoShrinkError and still closes the bitmap', async () => {
    const { b, closedCount } = bitmap(100, 100);
    await expect(
      shrinkPhoto(new Blob(['x']), {
        decode: async () => b,
        encode: async () => {
          throw new Error('canvas');
        },
      }),
    ).rejects.toBeInstanceOf(PhotoShrinkError);
    expect(closedCount()).toBe(1);
  });
});
