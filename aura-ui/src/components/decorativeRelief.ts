import { ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Shape } from "three";
import { validReliefWidth } from "./reliefWidthEdit.ts";

const colors = { "sarı": 0xffc948, "mavi": 0x448bdb, "kırmızı": 0xbb525b } as const;
type Color = keyof typeof colors;
const outlines = { daireden: "daire", yapraktan: "yaprak", altıgenden: "altıgen" } as const;
export type ReliefProfile = { outline: typeof outlines[keyof typeof outlines]; color: Color };

export function parseDecorativeReliefBrief(raw: string): ReliefProfile | null {
  if (raw.length > 120 || /[\r\n]/.test(raw)) return null;
  const command = raw.normalize("NFC").toLocaleLowerCase("tr-TR").trim()
    .replace(/[.!?]+$/, "").replace(/^(?:hey )?aura[ ,]+/, "").replace(/\s+/g, " ");
  const match = /^(sarı|mavi|kırmızı) (daireden|yapraktan|altıgenden) (?:dekoratif )?(?:duvar )?rozet(?:i)? (?:tasarla|oluştur)$/.exec(command);
  return match ? { color: match[1] as Color, outline: outlines[match[2] as keyof typeof outlines] } : null;
}

export const reliefTitle = (p: ReliefProfile) => `Dekoratif duvar rozeti · ${p.color} · ${p.outline}`;
export function reliefProfileFromTitle(title: string): ReliefProfile {
  const match = /^Dekoratif duvar rozeti · (sarı|mavi|kırmızı) · (daire|yaprak|altıgen)$/.exec(title);
  return match ? { color: match[1] as Color, outline: match[2] as ReliefProfile["outline"] } : { color: "sarı", outline: "daire" };
}
export const reliefInk = (p: ReliefProfile) => colors[p.color];

export function reliefOutline(p: ReliefProfile, radius = 1): Array<readonly [number, number]> {
  const count = p.outline === "altıgen" ? 6 : 64;
  return Array.from({ length: count }, (_, step) => {
    const t = step * (Math.PI * 2 / count);
    const contour = p.outline === "yaprak" ? .86 + .11 * Math.cos(5 * t) : 1;
    return [radius * contour * Math.cos(t), radius * contour * Math.sin(t)] as const;
  });
}
export function naturalReliefWidth(p: ReliefProfile) {
  const x = reliefOutline(p).map(([v]) => v);
  return Math.max(...x) - Math.min(...x);
}

export function makeRelief(p: ReliefProfile, width?: number) {
  const xyScale = width !== undefined && validReliefWidth(width) ? width / naturalReliefWidth(p) : 1;
  function layer(label: string, radius: number, depth: number, z: number, color: number, direction: number[]) {
    const points = reliefOutline(p, radius * xyScale);
    const outline = new Shape();
    outline.moveTo(...points[0]);
    points.slice(1).forEach(([x, y]) => outline.lineTo(x, y));
    outline.closePath();
    const geometry = new ExtrudeGeometry(outline, { depth, bevelEnabled: false });
    const holder = new Group();
    holder.name = label;
    holder.userData.explodeDirection = direction;
    const mesh = new Mesh(geometry, new MeshStandardMaterial({ color, metalness: .32, roughness: .43 }));
    mesh.position.z = z;
    holder.add(mesh);
    return holder;
  }
  const model = new Group();
  model.name = "Dekoratif rölyef";
  model.add(
    layer("Ana plaka", 1, .14, -.11, 0x36435a, [0, 0, -1]),
    layer("Rölyef yüzü", .90, .085, .03, reliefInk(p), [0, 0, 1]),
    layer("Merkez deseni", .36, .12, .115, 0x5e7189, [0, 1, .6]),
  );
  return model;
}
