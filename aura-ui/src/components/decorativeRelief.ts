import { ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Shape } from "three";

const colors = { "sarı": 0xffc948, "mavi": 0x448bdb, "kırmızı": 0xbb525b } as const;
type Color = keyof typeof colors;
type Profile = { outline: "daire" | "yaprak"; color: Color };

export function parseDecorativeReliefBrief(raw: string): Profile | null {
  if (raw.length > 120 || /[\r\n]/.test(raw)) return null;
  const command = raw.normalize("NFC").toLocaleLowerCase("tr-TR").trim()
    .replace(/[.!?]+$/, "").replace(/^(?:hey )?aura[ ,]+/, "").replace(/\s+/g, " ");
  const match = /^(sarı|mavi|kırmızı) (daireden|yapraktan) (?:dekoratif )?(?:duvar )?rozet(?:i)? (?:tasarla|oluştur)$/.exec(command);
  return match ? { color: match[1] as Color, outline: match[2] === "daireden" ? "daire" : "yaprak" } : null;
}

export const reliefTitle = (p: Profile) => `Dekoratif duvar rozeti · ${p.color} · ${p.outline}`;
export function reliefProfileFromTitle(title: string): Profile {
  const match = /^Dekoratif duvar rozeti · (sarı|mavi|kırmızı) · (daire|yaprak)$/.exec(title);
  return match ? { color: match[1] as Color, outline: match[2] as Profile["outline"] } : { color: "sarı", outline: "daire" };
}
export const reliefInk = (p: Profile) => colors[p.color];

export function reliefOutline(p: Profile, radius = 1): Array<readonly [number, number]> {
  return Array.from({ length: 64 }, (_, step) => {
    const t = step * (Math.PI * 2 / 64);
    const contour = p.outline === "daire" ? 1 : .86 + .11 * Math.cos(5 * t);
    return [radius * contour * Math.cos(t), radius * contour * Math.sin(t)] as const;
  });
}
export function makeRelief(p: Profile) {
  function layer(label: string, radius: number, depth: number, z: number, color: number, direction: number[]) {
    const points = reliefOutline(p, radius);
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
