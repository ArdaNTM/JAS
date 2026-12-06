import { ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Shape } from "three";

export const BOOKMARK_MM = { width: 30, length: 130, thickness: 2 } as const;
export type BookmarkVariant = Readonly<{ id: "A" | "B"; cornerMm: number }>;
export type BookmarkVariants = Readonly<{ original: BookmarkVariant; variant: BookmarkVariant | null }>;
type CornerReview = Readonly<{ base: BookmarkVariants; next: BookmarkVariant }>;

export function beginBookmarkVariants(): BookmarkVariants {
  return { original: { id: "A", cornerMm: 0 }, variant: null };
}

export function previewBookmarkCorner(base: BookmarkVariants, raw: string): CornerReview | null {
  const clean = raw.trim();
  if (!/^(?:[0-5](?:[.,]\d{1,2})?|6(?:[.,]0{1,2})?)$/u.test(clean)) return null;
  const cornerMm = Number(clean.replace(",", "."));
  if (cornerMm < 0.5 || cornerMm > 6 || cornerMm === base.variant?.cornerMm) return null;
  return { base, next: { id: "B", cornerMm } };
}

export function applyBookmarkCorner(base: BookmarkVariants, review: CornerReview): BookmarkVariants {
  return review.base === base ? { original: base.original, variant: review.next } : base;
}

export function bookmarkOutline(cornerMm: number): readonly (readonly [number, number])[] {
  const { width: w, length: l } = BOOKMARK_MM;
  const c = cornerMm;
  return c === 0 ? [[0, 0], [w, 0], [w, l], [0, l]]
    : [[c, 0], [w - c, 0], [w, c], [w, l - c], [w - c, l], [c, l], [0, l - c], [0, c]];
}

export function makeBookmarkVariant(variant: BookmarkVariant): Group {
  const outline = bookmarkOutline(variant.cornerMm);
  const contour = new Shape();
  outline.forEach(([x, y], i) => i === 0 ? contour.moveTo(x / 1000, y / 1000) : contour.lineTo(x / 1000, y / 1000));
  contour.closePath();
  const geometry = new ExtrudeGeometry(contour, { depth: BOOKMARK_MM.thickness / 1000, bevelEnabled: false });
  const scene = new Group();
  scene.name = `Kitap ayracı ${variant.id}`;
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ color: 0x327f9b, roughness: 0.7 }));
  mesh.name = `AyracGövdesi-${variant.id}`;
  scene.add(mesh);
  return scene;
}
