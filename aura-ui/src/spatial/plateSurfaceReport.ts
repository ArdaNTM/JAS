import { Vector3, type BufferGeometry } from "three";

/** Surface consistency only; no material, durability or manufacturing claim. */
export function inspectPlateSurface(geometry: BufferGeometry) {
  const positions = geometry.getAttribute("position"), normals = geometry.getAttribute("normal");
  const index = geometry.getIndex();
  const count = index?.count ?? positions?.count ?? 0;
  if (!positions || positions.itemSize < 3 || !count || count > 900 || count % 3) return null;
  let zeroArea = 0, incorrectNormals = 0;
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), cross = new Vector3(), edge = new Vector3(), normal = new Vector3();
  for (let i = 0; i < count; i += 3) {
    const vertices = [0, 1, 2].map(offset => index ? index.getX(i + offset) : i + offset);
    if (vertices.some(id => !Number.isInteger(id) || id < 0 || id >= positions.count)) return null;
    a.fromBufferAttribute(positions, vertices[0]);
    b.fromBufferAttribute(positions, vertices[1]);
    c.fromBufferAttribute(positions, vertices[2]);
    if (![a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z].every(Number.isFinite)) return null;
    cross.crossVectors(b.sub(a), edge.copy(c).sub(a));
    if (cross.lengthSq() === 0) { zeroArea++; continue; }
    cross.normalize();
    if (!normals || normals.itemSize < 3 || vertices.some(id => {
      if (id >= normals.count) return true;
      normal.fromBufferAttribute(normals, id);
      return ![normal.x, normal.y, normal.z].every(Number.isFinite) || Math.abs(normal.length() - 1) > .001 || cross.dot(normal) < .999;
    })) incorrectNormals++;
  }
  return { triangles: count / 3, zeroArea, incorrectNormals };
}
