import { Box3, BoxGeometry, Group, Mesh, MeshStandardMaterial } from "three";
import { parseTurkishMeasure } from "./turkishMeasure.ts";

export const FURNITURE_CONTACT_TOLERANCE = 0.001;
export const FURNITURE_IDS = ["sol-kursu", "sag-kursu"] as const;

export function parseFurnitureOffset(value: string) {
  if (value.length > 32 || /[\r\n]/u.test(value)) return null;
  const clean = value.normalize("NFC").toLocaleLowerCase("tr-TR").trim().replace(/^−/u, "-");
  const parsed = /^-?0[,.]\d{3}$/u.test(clean) ? clean : parseTurkishMeasure(clean);
  if (parsed === null) return null;
  const offset = Number(parsed.replace(",", "."));
  return offset >= -0.25 && offset <= 0.5 ? offset : null;
}

// Dedicated axis-aligned solid fixture; no collision claim for arbitrary meshes.
export function makeFurnitureContact(offset: number) {
  if (!Number.isFinite(offset) || offset < -0.25 || offset > 0.5) return null;
  const scene = new Group();
  scene.name = "İki kürsü maketi";
  FURNITURE_IDS.forEach((id, i) => {
    const stand = new Mesh(new BoxGeometry(.5, .75, .5),
      new MeshStandardMaterial({ color: i ? 0x99713e : 0x3e6e9a }));
    stand.name = id;
    stand.position.set(i ? .5 + offset : 0, .375, 0);
    scene.add(stand);
  });
  return scene;
}

export function reviewFurnitureContact(offset: number) {
  const scene = makeFurnitureContact(offset);
  if (!scene) return null;
  const [left, right] = scene.children as Mesh[];
  try {
    const leftBounds = new Box3().setFromObject(left, true);
    const rightBounds = new Box3().setFromObject(right, true);
    // Stabilize machine rounding at exactly ±tolerance for this fixed-scale pair.
    const delta = rightBounds.min.x - leftBounds.max.x;
    const distance = Math.round(delta * 1e12) / 1e12 || 0;
    const state = distance > FURNITURE_CONTACT_TOLERANCE ? "gap"
      : distance < -FURNITURE_CONTACT_TOLERANCE ? "overlap" : "contact";
    return { offset, distance, state, tolerance: FURNITURE_CONTACT_TOLERANCE,
      spans: [[leftBounds.min.x, leftBounds.max.x], [rightBounds.min.x, rightBounds.max.x]] };
  } finally {
    for (const stand of [left, right]) {
      stand.geometry.dispose();
      (stand.material as MeshStandardMaterial).dispose();
    }
  }
}
