import { Box3, BoxGeometry, Group, Mesh, MeshStandardMaterial } from "three";
import { makeEnvelopeMockupMesh, type EnvelopeMockup } from "./envelopeMockup.ts";

export type Placement = Readonly<{ width: number; depth: number; x: number; z: number; lift: number }>;
const BASE_HEIGHT = 5;
const TOLERANCE_MM = 0.001;
const mm = (meters: number) => Math.round(meters * 1_000_000) / 1000;

export function parsePedestalNumber(text: string): number {
  const clean = text.trim();
  return /^-?\d{1,5}(?:[.,]\d{1,3})?$/.test(clean) ? Number(clean.replace(",", ".")) : NaN;
}

/** Analyze two actual, axis-aligned illustrative meshes in the same coordinate frame. */
export function makePedestalAssembly(draft: EnvelopeMockup, input: Placement) {
  const { width, depth, x, z, lift } = input;
  if (![width, depth].every(n => Number.isFinite(n) && n >= 1 && n <= 10_000)
    || ![x, z].every(n => Number.isFinite(n) && Math.abs(n) <= 10_000)
    || !Number.isFinite(lift) || Math.abs(lift) > 5_000) return null;
  const box = makeEnvelopeMockupMesh(draft);
  const base = new Mesh(new BoxGeometry(width / 1000, BASE_HEIGHT / 1000, depth / 1000), new MeshStandardMaterial({ color: "#697d8b" }));
  box.position.set(x / 1000, (BASE_HEIGHT + lift + draft.dimensionsMm.height / 2) / 1000, z / 1000);
  base.position.y = BASE_HEIGHT / 2000;
  base.name = "Temsili kaide";
  const assembly = new Group();
  assembly.name = "Temsili kutu ve kaide";
  assembly.add(base, box);
  return { assembly, base, box };
}

export function inspectEnvelopePedestal(draft: EnvelopeMockup, input: Placement) {
  const built = makePedestalAssembly(draft, input);
  if (!built) return null;
  const { base, box } = built;
  try {
    const a = new Box3().setFromObject(base, true);
    const b = new Box3().setFromObject(box, true);
    const footprint = (v: Box3) => ({ left: mm(v.min.x), right: mm(v.max.x), front: mm(v.min.z), back: mm(v.max.z) });
    const plate = footprint(a), block = footprint(b);
    const overlap = Math.min(plate.right, block.right) - Math.max(plate.left, block.left) > TOLERANCE_MM
      && Math.min(plate.back, block.back) - Math.max(plate.front, block.front) > TOLERANCE_MM;
    const clearance = mm(b.min.y - a.max.y);
    const overhang = {
      left: Math.max(0, mm((plate.left - block.left) / 1000)),
      right: Math.max(0, mm((block.right - plate.right) / 1000)),
      front: Math.max(0, mm((plate.front - block.front) / 1000)),
      back: Math.max(0, mm((block.back - plate.back) / 1000)),
    };
    const contact = !overlap ? "outside" : clearance > TOLERANCE_MM ? "gap"
      : clearance < -TOLERANCE_MM ? (b.max.y > a.min.y + TOLERANCE_MM / 1000 ? "intersection" : "below") : "level";
    return { plate, block, clearance, contact, overhang };
  } finally {
    box.geometry.dispose(); box.material.dispose(); base.geometry.dispose(); base.material.dispose();
  }
}

export type PedestalReport = NonNullable<ReturnType<typeof inspectEnvelopePedestal>>;
