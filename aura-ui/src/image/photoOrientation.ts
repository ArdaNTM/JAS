export type PhotoOrientation = 0 | 1 | 2 | 3;
export type PhotoReflection = Readonly<{ horizontal: boolean; vertical: boolean }>;
export const NO_PHOTO_REFLECTION: PhotoReflection = Object.freeze({ horizontal: false, vertical: false });
type Size = { width: number; height: number };
type Pixels = Size & { data: Uint8ClampedArray };

export function turnPhoto(orientation: PhotoOrientation, step: 1 | -1): PhotoOrientation {
  return ((orientation + step + 4) % 4) as PhotoOrientation;
}

export function orientedPhotoSize(size: Size, orientation: PhotoOrientation): Size {
  return orientation === 1 || orientation === 3 ? { width: size.height, height: size.width }
    : { width: size.width, height: size.height };
}

/** Turn and then reflect along the displayed axes in a single RGBA pass. */
export function orientPhotoPixels(source: Pixels, orientation: PhotoOrientation, reflection: PhotoReflection = NO_PHOTO_REFLECTION): Pixels {
  if (orientation === 0 && !reflection.horizontal && !reflection.vertical) return source;
  const { width, height } = orientedPhotoSize(source, orientation);
  const data = new Uint8ClampedArray(source.data.length);
  for (let y = 0; y < source.height; y++) {
    for (let x = 0; x < source.width; x++) {
      const col = orientation === 1 ? source.height - 1 - y : orientation === 2 ? source.width - 1 - x : orientation === 3 ? y : x;
      const row = orientation === 1 ? x : orientation === 2 ? source.height - 1 - y : orientation === 3 ? source.width - 1 - x : y;
      let from = (y * source.width + x) * 4;
      const outputCol = reflection.horizontal ? width - 1 - col : col;
      const outputRow = reflection.vertical ? height - 1 - row : row;
      let to = (outputRow * width + outputCol) * 4;
      data[to++] = source.data[from++];
      data[to++] = source.data[from++];
      data[to++] = source.data[from++];
      data[to] = source.data[from];
    }
  }
  return { data, width, height };
}
