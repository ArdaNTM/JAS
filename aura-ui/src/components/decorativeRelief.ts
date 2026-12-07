import { ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Shape } from "three";
import { validReliefWidth } from "./reliefWidthEdit.ts";

import { naturalReliefWidth, reliefInk, reliefOutline, type ReliefProfile } from "./decorativeReliefBrief.ts";
export * from "./decorativeReliefBrief.ts";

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
