import { BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial } from "three";
import type { SilhouetteVolume } from "./orthographicSilhouette.ts";

type XYZ = readonly [number, number, number];
// Corner winding points outward. Shared voxel faces are never emitted.
const faces: readonly { normal: XYZ; corners: readonly XYZ[] }[] = [
  { normal: [1, 0, 0], corners: [[1,0,0],[1,1,0],[1,1,1],[1,0,1]] },
  { normal: [-1, 0, 0], corners: [[0,0,0],[0,0,1],[0,1,1],[0,1,0]] },
  { normal: [0, 1, 0], corners: [[0,1,0],[0,1,1],[1,1,1],[1,1,0]] },
  { normal: [0, -1, 0], corners: [[0,0,0],[1,0,0],[1,0,1],[0,0,1]] },
  { normal: [0, 0, 1], corners: [[0,0,1],[1,0,1],[1,1,1],[0,1,1]] },
  { normal: [0, 0, -1], corners: [[0,0,0],[0,1,0],[1,1,0],[1,0,0]] },
];
export function makeSilhouetteVolumeMesh(volume: SilhouetteVolume) {
  const { width, height, depth, filled, cellMm } = volume;
  const meters = cellMm / 1000;
  const occupied = new Set(filled);
  const vertices: number[] = [], normals: number[] = [], triangles: number[] = [];
  for (const id of filled) {
    const x = id % width, z = Math.floor(id / width) % depth, y = Math.floor(id / (width * depth));
    for (const { normal, corners } of faces) {
      const nx = x + normal[0], ny = y + normal[1], nz = z + normal[2];
      if (nx >= 0 && nx < width && ny >= 0 && ny < height && nz >= 0 && nz < depth
        && occupied.has((ny * depth + nz) * width + nx)) continue;
      const base = vertices.length / 3;
      for (const [a,b,c] of corners) {
        vertices.push((x+a) * meters, (y+b) * meters, (z+c) * meters);
        normals.push(...normal);
      }
      triangles.push(base, base+1, base+2, base, base+2, base+3);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setIndex(triangles);
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ color: 0x26749b, roughness: .8 }));
  mesh.name = "Üç silüetten yaklaşık hacim";
  return mesh;
}
