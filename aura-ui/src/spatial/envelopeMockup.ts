import { BoxGeometry, Mesh, MeshStandardMaterial } from "three";
import type { Envelope } from "./orthographicEnvelope";

export const MOCKUP_AXES = ["width", "height", "depth"] as const;
export type EnvelopeMockup = Readonly<{ kind: "envelope-box-v1"; dimensionsMm: Envelope }>;

export function createEnvelopeMockup(dimensions: Envelope): EnvelopeMockup | null {
  if (!MOCKUP_AXES.every(axis => {
    const value = dimensions[axis];
    return Number.isFinite(value) && value >= 1 && value <= 10000;
  })) return null;
  const { width, height, depth } = dimensions;
  return Object.freeze({ kind: "envelope-box-v1", dimensionsMm: Object.freeze({ width, height, depth }) });
}

/** Approximate illustrative solid only. glTF uses meters and Y-up. */
export function makeEnvelopeMockupMesh(draft: EnvelopeMockup) {
  const { width, height, depth } = draft.dimensionsMm;
  const mesh = new Mesh(new BoxGeometry(width / 1000, height / 1000, depth / 1000),
    new MeshStandardMaterial({ color: "#328ebd" }));
  mesh.name = "Temsili çevre kutusu";
  return mesh;
}
