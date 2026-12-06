import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial } from "three";

const palette = {
  mavi: "#4b8af1", sarı: "#ecc743", yeşil: "#58c791", kırmızı: "#ec6b6b",
} as const;
type Color = keyof typeof palette;
type Triple = readonly [number, number, number];
type Part = Readonly<{ kind: "kutu" | "silindir"; color: Color; dimensions: Triple; center: Triple }>;
export type PrimitivePlan = readonly Part[];
export type PlanHistory = Readonly<{ current: PrimitivePlan | null; past: readonly (PrimitivePlan | null)[] }>;
export type PlanReview = Readonly<{ base: PlanHistory; next: PrimitivePlan }>;
export const emptyPlanHistory = (): PlanHistory => ({ current: null, past: [] });

const number = "-?(?:0|[1-9][0-9]{0,2})(?:[,.][0-9]{1,2})?";
const pair = `(${number})\\s*[x×]\\s*(${number})`;
const triple = `${pair}\\s*[x×]\\s*(${number})`;
const row = new RegExp(`^(mavi|sarı|yeşil|kırmızı) (kutu|silindir) ${pair}(?:\\s*[x×]\\s*(${number}))? mm; merkez ${triple} mm$`, "u");
const mm = (value: string) => Number(value.replace(",", "."));

export function reviewPrimitivePlan(base: PlanHistory, raw: string): PlanReview | null {
  if (!raw || raw.length > 420) return null;
  const lines = raw.normalize("NFC").toLocaleLowerCase("tr-TR").trim().split(/\r?\n/u);
  if (lines.length < 2 || lines.length > 4) return null;
  const next: Part[] = [];
  for (const line of lines) {
    const [, color, kind, u, v, w, x, y, z] = row.exec(line.trim()) ?? [];
    if (!color || (kind === "kutu") !== Boolean(w)) return null;
    const dimensions: Triple = [mm(u), mm(v), w ? mm(w) : mm(u)];
    const center: Triple = [mm(x), mm(y), mm(z)];
    if (dimensions.some(value => value < 2 || value > 200) || center.some(value => Math.abs(value) > 250)) return null;
    const part = { kind, color, dimensions, center } as Part;
    if (next.some(other => other.dimensions.every((size, i) =>
      Math.abs(other.center[i] - center[i]) < (size + dimensions[i]) / 2 - 1e-8))) return null;
    next.push(part);
  }
  return { base, next };
}

export function applyPrimitivePlan(history: PlanHistory, review: PlanReview): PlanHistory {
  return review.base === history ? { current: review.next, past: [history.current, ...history.past].slice(0, 8) } : history;
}

export function undoPrimitivePlan(history: PlanHistory): PlanHistory {
  return history.past.length ? { current: history.past[0], past: history.past.slice(1) } : history;
}

export function primitiveColor(part: Part) { return palette[part.color]; }

export function makePrimitivePlan(parts: PrimitivePlan): Group {
  const group = new Group();
  group.name = "Yerel geometrik kompozisyon";
  parts.forEach((part, index) => {
    const [x, y, z] = part.dimensions.map(value => value / 1000);
    const geometry = part.kind === "kutu" ? new BoxGeometry(x, y, z) : new CylinderGeometry(x / 2, x / 2, y, 32);
    const mesh = new Mesh(geometry, new MeshStandardMaterial({ color: primitiveColor(part) }));
    mesh.name = `Parça ${index + 1} · ${part.color} ${part.kind}`;
    mesh.position.set(...part.center.map(value => value / 1000) as [number, number, number]);
    group.add(mesh);
  });
  return group;
}
