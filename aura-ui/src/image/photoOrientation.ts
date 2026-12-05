export type PhotoOrientation = 0 | 1 | 2 | 3;
type Size = { width: number; height: number };
type Pixels = Size & { data: Uint8ClampedArray };

export function turnPhoto(orientation: PhotoOrientation, step: 1 | -1): PhotoOrientation {
  return ((orientation + step + 4) % 4) as PhotoOrientation;
}

export function orientedPhotoSize(size: Size, orientation: PhotoOrientation): Size {
  return orientation === 1 || orientation === 3 ? { width: size.height, height: size.width }
    : { width: size.width, height: size.height };
}

/** A quarter turn is a bijection of original RGBA pixels, not resampling. */
export function orientPhotoPixels(source: Pixels, orientation: PhotoOrientation): Pixels {
  if (orientation === 0) return source;
  const { width, height } = orientedPhotoSize(source, orientation);
  const data = new Uint8ClampedArray(source.data.length);
  for (let y = 0; y < source.height; y++) {
    for (let x = 0; x < source.width; x++) {
      const col = orientation === 1 ? source.height - 1 - y : orientation === 2 ? source.width - 1 - x : y;
      const row = orientation === 1 ? x : orientation === 2 ? source.height - 1 - y : source.width - 1 - x;
      let from = (y * source.width + x) * 4;
      let to = (row * width + col) * 4;
      data[to++] = source.data[from++];
      data[to++] = source.data[from++];
      data[to++] = source.data[from++];
      data[to] = source.data[from];
    }
  }
  return { data, width, height };
}
