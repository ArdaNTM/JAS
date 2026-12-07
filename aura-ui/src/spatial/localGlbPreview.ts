import { Matrix4, Quaternion, Vector3 } from "three";

export const MAX_LOCAL_GLB_BYTES = 4 * 1024 * 1024;
const MAX_JSON = 256 * 1024;
const MAX_TRIANGLES = 150_000;
const DRAW_TRIANGLES = 900;
export const MAX_PLACEMENT_EXPORT_TRIANGLES = 60_000;

type Point = [number, number, number];
type RecordValue = Record<string, unknown>;
export type LocalGlbPart = { label: string; totalTriangles: number; points: Point[] };
export type LocalGlbInstance = LocalGlbPart & {
  id: string;
  nodeIndex: number;
  primitiveIndex: number;
  origin: Point;
  bounds: { min: Point; max: Point };
};
export type LocalGlbModel = { parts: LocalGlbPart[]; assembly: LocalGlbPart | null; instances: LocalGlbInstance[] };
type PrimitiveSource = {
  part: LocalGlbPart; vertexIndex: (corner: number) => number; readPoint: (index: number) => Point;
};
const placementSources = new WeakMap<LocalGlbInstance, { source: PrimitiveSource; transform: Matrix4 }>();

function safeLabel(value: unknown): string {
  return typeof value === "string" ? value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").trim().slice(0, 60) : "";
}

function bad(): never {
  throw new Error("GLB geçersiz veya desteklenen bağımsız üçgen geometrisi sınırlarının dışında.");
}

function record(value: unknown): RecordValue {
  if (!value || typeof value !== "object" || Array.isArray(value)) bad();
  return value as RecordValue;
}

function uint(value: unknown, limit: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > limit) bad();
  return value;
}

function array(value: unknown, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) bad();
  return value;
}

function entry(values: unknown[], index: unknown): RecordValue {
  return record(values[uint(index, values.length - 1)]);
}

const EMISSIVE_METADATA = "KHR_materials_emissive_strength";
const RESOURCE_KEYS = new Set(["uri", "extensionsRequired", "images", "textures", "skins", "animations"]);
function checkLocalJson(value: unknown, level = 0): void {
  if (!value || typeof value !== "object") return;
  if (level > 24) bad();
  for (const [key, val] of Object.entries(value)) {
    if (RESOURCE_KEYS.has(key)) bad();
    // AURA's exporter writes emissive intensity; allow this inert numeric
    // metadata only. No extension handlers or materials are run.
    if (key === "extensionsUsed") {
      if (!Array.isArray(val) || val.length !== 1 || val[0] !== EMISSIVE_METADATA) bad();
    } else if (key === "extensions") {
      const ext = record(val);
      if (Object.keys(ext).length !== 1) bad();
      const scalar = record(ext[EMISSIVE_METADATA]);
      if (Object.keys(scalar).length !== 1 || typeof scalar.emissiveStrength !== "number"
        || !Number.isFinite(scalar.emissiveStrength) || scalar.emissiveStrength < 0) bad();
    }
    checkLocalJson(val, level + 1);
  }
}

// Reads positions and triangle indices directly. No glTF loader, decoder, URL
// resolver or embedded resources are involved. Raw parts and the bounded static
// assembly are separate so a local part can still be inspected by itself.
export function readLocalGlbModel(bytes: ArrayBuffer): LocalGlbModel {
  if (bytes.byteLength < 32 || bytes.byteLength > MAX_LOCAL_GLB_BYTES) bad();
  const data = new DataView(bytes);
  const u32 = (offset: number) => data.getUint32(offset, true);
  if (u32(0) !== 0x46546c67 || u32(4) !== 2 || u32(8) !== bytes.byteLength) bad();
  const jsonSize = u32(12);
  const binHeader = 20 + jsonSize;
  if (!jsonSize || jsonSize > MAX_JSON || jsonSize % 4 || u32(16) !== 0x4e4f534a || binHeader + 8 > bytes.byteLength) bad();
  const binBytes = u32(binHeader);
  const binStart = binHeader + 8;
  if (u32(binHeader + 4) !== 0x004e4942 || binBytes % 4 || binStart + binBytes !== bytes.byteLength) bad();
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes, 20, jsonSize)));
  } catch {
    bad();
  }
  checkLocalJson(json);
  const root = record(json);
  if (record(root.asset).version !== "2.0") bad();
  const buffers = array(root.buffers, 1);
  const views = array(root.bufferViews, 512);
  const accessors = array(root.accessors, 512);
  const meshes = array(root.meshes, 64);
  const size = uint(entry(buffers, 0).byteLength, binBytes);
  if (binBytes - size > 3) bad();

  function span(index: unknown, type: "VEC3" | "SCALAR") {
    const accessor = entry(accessors, index);
    if (accessor.type !== type || "sparse" in accessor || ("normalized" in accessor && accessor.normalized !== false)) bad();
    const view = entry(views, accessor.bufferView);
    if (view.buffer !== 0) bad();
    const component = accessor.componentType;
    const element = type === "VEC3" ? (component === 5126 ? 12 : 0)
      : component === 5125 ? 4 : component === 5123 ? 2 : component === 5121 ? 1 : 0;
    if (!element) bad();
    const viewLength = uint(view.byteLength, size);
    const viewStart = uint(view.byteOffset ?? 0, size);
    const offset = uint(accessor.byteOffset ?? 0, viewLength);
    const count = uint(accessor.count, MAX_TRIANGLES * 3);
    const stride = uint(view.byteStride ?? element, 252);
    const align = type === "VEC3" ? 4 : element;
    if (!count || stride < element || stride % align || (viewStart + offset) % align
      || viewStart + viewLength > size || offset + (count - 1) * stride + element > viewLength) bad();
    if (type === "SCALAR" && "byteStride" in view) bad();
    return { start: binStart + viewStart + offset, count, stride, element };
  }

  let total = 0;
  let totalPositions = 0;
  let ordinal = 0;
  const parts: LocalGlbPart[] = [];
  const byMesh: PrimitiveSource[][] = [];
  for (const item of meshes) {
    const meshParts: PrimitiveSource[] = [];
    byMesh.push(meshParts);
    const mesh = record(item);
    const primitives = array(mesh.primitives, 16);
    for (const item of primitives) {
      if (++ordinal > 64) bad();
      const p = record(item);
      if ((p.mode ?? 4) !== 4 || "targets" in p) bad();
      const pos = span(record(p.attributes).POSITION, "VEC3");
      const idx = "indices" in p ? span(p.indices, "SCALAR") : null;
      const count = idx?.count ?? pos.count;
      if (count < 3 || count % 3) bad();
      const triangles = count / 3;
      total += triangles;
      totalPositions += pos.count;
      if (total > MAX_TRIANGLES || totalPositions > MAX_TRIANGLES * 3) bad();
      function readPoint(k: number): Point {
        const start = pos.start + k * pos.stride;
        return [data.getFloat32(start, true), data.getFloat32(start + 4, true), data.getFloat32(start + 8, true)];
      }
      for (let k = 0; k < pos.count; k++) {
        if (readPoint(k).some(x => !Number.isFinite(x) || Math.abs(x) > 1e9)) bad();
      }
      function vertex(k: number): number {
        if (!idx) return k;
        const start = idx.start + k * idx.stride;
        return idx.element === 4 ? u32(start) : idx.element === 2 ? data.getUint16(start, true) : data.getUint8(start);
      }
      for (let k = 0; k < count; k++) if (vertex(k) >= pos.count) bad();
      const points: Point[] = [];
      const step = Math.ceil(triangles / DRAW_TRIANGLES);
      for (let k = 0; k < triangles; k += step) {
        for (let j = 0; j < 3; j++) points.push(readPoint(vertex(3 * k + j)));
      }
      const name = safeLabel(mesh.name);
      const part = { label: name ? "Parça " + ordinal + ": " + name : "Parça " + ordinal, totalTriangles: triangles, points };
      parts.push(part);
      meshParts.push({ part, readPoint, vertexIndex: vertex });
    }
  }
  if (!parts.length) bad();
  return { parts, ...assemble(root, byMesh) };
}

export function readLocalGlb(bytes: ArrayBuffer): LocalGlbPart[] {
  return readLocalGlbModel(bytes).parts;
}

function numbers(value: unknown, length: number, abs: number): number[] {
  const values = array(value, length);
  if (values.length !== length) bad();
  return values.map(item => {
    if (typeof item !== "number" || !Number.isFinite(item) || Math.abs(item) > abs) bad();
    return item;
  });
}

function nodeTransform(node: RecordValue): Matrix4 {
  if ("matrix" in node) {
    if ("translation" in node || "rotation" in node || "scale" in node) bad();
    const m = numbers(node.matrix, 16, 1e9);
    if (m[3] !== 0 || m[7] !== 0 || m[11] !== 0 || m[15] !== 1) bad();
    return new Matrix4().fromArray(m);
  }
  const position = new Vector3(...numbers(node.translation ?? [0, 0, 0], 3, 1e9));
  const size = new Vector3(...numbers(node.scale ?? [1, 1, 1], 3, 1e4));
  const q = new Quaternion(...numbers(node.rotation ?? [0, 0, 0, 1], 4, 1.001));
  if (Math.abs(q.lengthSq() - 1) > 0.002 || !size.x || !size.y || !size.z) bad();
  return new Matrix4().compose(position, q.normalize(), size);
}

function assemble(root: RecordValue, meshes: PrimitiveSource[][]): Pick<LocalGlbModel, "assembly" | "instances"> {
  if (!("scenes" in root)) return { assembly: null, instances: [] };
  const scenes = array(root.scenes, 16);
  const scene = entry(scenes, root.scene ?? 0);
  const roots = array(scene.nodes ?? [], 128);
  const nodes = array(root.nodes ?? [], 128);
  const visited = new Set<number>();
  const placements: Array<{ source: PrimitiveSource; transform: Matrix4; nodeIndex: number; primitiveIndex: number; name: string }> = [];
  let totalTriangles = 0;

  function visit(index: unknown, parent: Matrix4, depth: number) {
    const id = uint(index, nodes.length - 1);
    if (depth > 32 || visited.has(id)) bad(); // Reject cycles and multiple parents.
    visited.add(id);
    const node = entry(nodes, id);
    const transform = new Matrix4().multiplyMatrices(parent, nodeTransform(node));
    if (transform.elements.some(x => !Number.isFinite(x) || Math.abs(x) > 1e9)) bad();
    if ("mesh" in node) {
      const primitives = meshes[uint(node.mesh, meshes.length - 1)];
      for (const [primitiveIndex, source] of primitives.entries()) {
        totalTriangles += source.part.totalTriangles;
        placements.push({ source, transform, nodeIndex: id, primitiveIndex, name: safeLabel(node.name) });
        if (placements.length > 128 || totalTriangles > MAX_TRIANGLES) bad();
      }
    }
    for (const child of array(node.children ?? [], 128)) visit(child, transform, depth + 1);
  }
  const origin = new Matrix4();
  for (const index of roots) visit(index, origin, 0);
  if (!placements.length) return { assembly: null, instances: [] };

  const perPart = Math.floor(DRAW_TRIANGLES / placements.length);
  const v = new Vector3();
  const instances = placements.map(({ source, transform, nodeIndex, primitiveIndex, name }): LocalGlbInstance => {
    const { totalTriangles } = source.part;
    const stride = Math.ceil(totalTriangles / perPart);
    const origin = v.set(0, 0, 0).applyMatrix4(transform).toArray();
    const min: Point = [Infinity, Infinity, Infinity], max: Point = [-Infinity, -Infinity, -Infinity];
    const points: Point[] = [];
    // The global placed triangle cap bounds this full pass. Extents must not
    // depend on which triangles the small SVG wireframe happens to sample.
    for (let i = 0; i < totalTriangles * 3; i++) {
      v.set(...source.readPoint(source.vertexIndex(i))).applyMatrix4(transform);
      if (![v.x, v.y, v.z].every(x => Number.isFinite(x) && Math.abs(x) <= 1e9)) bad();
      min[0] = Math.min(min[0], v.x); max[0] = Math.max(max[0], v.x);
      min[1] = Math.min(min[1], v.y); max[1] = Math.max(max[1], v.y);
      min[2] = Math.min(min[2], v.z); max[2] = Math.max(max[2], v.z);
      if (Math.floor(i / 3) % stride === 0) points.push(v.toArray());
    }
    const label = `Düğüm ${nodeIndex + 1} · Geometri ${primitiveIndex + 1}` + (name ? `: ${name}` : "");
    const instance = { id: `${nodeIndex}:${primitiveIndex}`, nodeIndex, primitiveIndex, label, totalTriangles, points, origin, bounds: { min, max } };
    placementSources.set(instance, { source, transform });
    return instance;
  });
  return { instances, assembly: { label: "Birleşik sahne", totalTriangles, points: instances.flatMap(part => part.points) } };
}

export class LocalGlbPlacementError extends Error {}

type CopyDisplacement = { axis: 0 | 1 | 2; metres: number };
export type LocalGlbCopyReview = Readonly<{
  origin: readonly number[]; min: readonly number[]; max: readonly number[]; kind: "translation" | "rotation";
}>;
type CopyReviewScope = { placement: LocalGlbInstance } & ({ displacement: CopyDisplacement } | { bytes: ArrayBuffer });
const copyReviews = new WeakMap<LocalGlbCopyReview, CopyReviewScope>();

export function reviewLocalGlbCopy(
  placement: LocalGlbInstance, axis: string, distance: string,
): LocalGlbCopyReview | null {
  const axes = ["X", "Y", "Z"];
  const index = axes.indexOf(axis);
  if (index < 0 || !/^[+-]?\d{1,4}(?:[.,]\d{1,2})?$/u.test(distance) ||
      !placementSources.has(placement) || placement.totalTriangles > MAX_PLACEMENT_EXPORT_TRIANGLES) return null;
  const metres = Number(distance.replace(",", ".")) / 1000;
  if (!Number.isFinite(metres) || !metres || Math.abs(metres) > 5) return null;
  const shift = (values: Point) => values.map((value, i) => value + (i === index ? metres : 0));
  const origin = shift(placement.origin), min = shift(placement.bounds.min), max = shift(placement.bounds.max);
  if ([...origin, ...min, ...max].some(x => !Number.isFinite(x) || Math.abs(x) > 1e9) ||
      origin[index] === placement.origin[index]) return null;
  const review = Object.freeze({ kind: "translation" as const, origin: Object.freeze(origin), min: Object.freeze(min), max: Object.freeze(max) });
  copyReviews.set(review, { placement, displacement: { axis: index as 0 | 1 | 2, metres } });
  return review;
}

/** Rotate referenced positions about the selected placement origin on a scene axis. */
export function reviewLocalGlbRotation(
  placement: LocalGlbInstance, axis: string, angle: string,
): LocalGlbCopyReview | null {
  if ((axis !== "X" && axis !== "Y" && axis !== "Z") || !/^[+-]?\d{1,3}(?:[.,]\d{1,2})?$/u.test(angle)) return null;
  const degrees = Number(angle.replace(",", "."));
  if (!degrees || Math.abs(degrees) > 180) return null;
  const radians = degrees * Math.PI / 180;
  const rotation = new Matrix4();
  if (axis === "X") rotation.makeRotationX(radians);
  else if (axis === "Y") rotation.makeRotationY(radians);
  else rotation.makeRotationZ(radians);
  try {
    const { bytes, origin, min, max } = encodeLocalGlbPlacement(placement, undefined, rotation);
    // Keep the exact reviewed geometry private. Each approved save gets an independent buffer.
    const review = Object.freeze({ kind: "rotation" as const, origin: Object.freeze(origin),
      min: Object.freeze(min.map((v, i) => v + origin[i])), max: Object.freeze(max.map((v, i) => v + origin[i])) });
    copyReviews.set(review, { placement, bytes });
    return review;
  } catch (reason) {
    if (reason instanceof LocalGlbPlacementError) return null;
    throw reason;
  }
}

export function exportReviewedGlbCopy(placement: LocalGlbInstance, review: LocalGlbCopyReview): ArrayBuffer {
  const scope = copyReviews.get(review);
  if (!scope || scope.placement !== placement) throw new LocalGlbPlacementError("Bu önizleme artık seçili yerleşime ait değil.");
  return "bytes" in scope ? scope.bytes.slice(0) : encodeLocalGlbPlacement(placement, scope.displacement).bytes;
}

export function exportLocalGlbPlacement(placement: LocalGlbInstance): ArrayBuffer {
  return encodeLocalGlbPlacement(placement).bytes;
}

/**
 * Export only the reviewed placement's referenced positions and winding.
 * Bake the composed linear transform (including shear) into local positions,
 * retaining the exact origin as a numeric node translation.
 */
function encodeLocalGlbPlacement(placement: LocalGlbInstance, displacement?: CopyDisplacement, rotation?: Matrix4) {
  const resolved = placementSources.get(placement);
  if (!resolved || resolved.source.part.totalTriangles > MAX_PLACEMENT_EXPORT_TRIANGLES) {
    throw new LocalGlbPlacementError("Bu yerleşim ayrı GLB kopyası için desteklenen sınırın dışında.");
  }
  const { source, transform } = resolved;
  const e = rotation ? rotation.multiply(transform).elements : transform.elements;
  const { elements: sourceTransform } = transform;
  const origin = [sourceTransform[12], sourceTransform[13], sourceTransform[14]];
  if (displacement) origin[displacement.axis] += displacement.metres;
  const determinant = transform.determinant();
  if (!Number.isFinite(determinant) || determinant === 0) {
    throw new LocalGlbPlacementError("Bu yerleşimin dönüşümü ayrı GLB kopyası için geçerli değil.");
  }
  const referenced = new Map<number, number>();
  const count = source.part.totalTriangles * 3;
  const positions = new Float32Array(count * 3);
  const elements = new Uint32Array(count);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    // Composing a negative determinant into positions requires swapping the
    // other two corners to retain the source placement's front face.
    const corner = determinant < 0 && i % 3 !== 0 ? i + (i % 3 === 1 ? 1 : -1) : i;
    const sourceIndex = source.vertexIndex(corner);
    let next = referenced.get(sourceIndex);
    if (next === undefined) {
      next = referenced.size;
      const [x, y, z] = source.readPoint(sourceIndex);
      const point = [e[0] * x + e[4] * y + e[8] * z, e[1] * x + e[5] * y + e[9] * z, e[2] * x + e[6] * y + e[10] * z];
      for (let axis = 0; axis < 3; axis++) {
        const value = Math.fround(point[axis]);
        if (!Number.isFinite(value) || Math.abs(value) > 1e9 || (point[axis] !== 0 && value === 0)
          || Math.abs(value + origin[axis]) > 1e9) {
          throw new LocalGlbPlacementError("Yerleşim koordinatları güvenli GLB kopyası sınırının dışında.");
        }
        min[axis] = Math.min(min[axis], value);
        max[axis] = Math.max(max[axis], value);
        positions[next * 3 + axis] = value;
      }
      referenced.set(sourceIndex, next);
    }
    elements[i] = next;
  }
  const positionBytes = referenced.size * 12;
  const componentType = referenced.size <= 65_536 ? 5123 : 5125;
  const indexBytes = count * (componentType === 5123 ? 2 : 4);
  const bufferBytes = positionBytes + indexBytes;
  const binLength = Math.ceil(bufferBytes / 4) * 4;
  const json = new TextEncoder().encode(JSON.stringify({
    asset: { version: "2.0" },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, translation: origin }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      { bufferView: 0, count: referenced.size, type: "VEC3", componentType: 5126, min, max },
      { bufferView: 1, count, type: "SCALAR", componentType, min: [0], max: [referenced.size - 1] },
    ],
    bufferViews: [
      { buffer: 0, byteLength: positionBytes, target: 34962 },
      { buffer: 0, byteOffset: positionBytes, byteLength: indexBytes, target: 34963 },
    ],
    buffers: [{ byteLength: bufferBytes }],
  }));
  const jsonLength = Math.ceil(json.length / 4) * 4;
  const result = new ArrayBuffer(28 + jsonLength + binLength);
  if (result.byteLength > MAX_LOCAL_GLB_BYTES) throw new LocalGlbPlacementError("Ayrı GLB kopyası 4 MB sınırını aşıyor.");
  const view = new DataView(result);
  const u32 = (offset: number, value: number) => view.setUint32(offset, value, true);
  u32(0, 0x46546c67); u32(4, 2); u32(8, result.byteLength);
  u32(12, jsonLength); u32(16, 0x4e4f534a);
  new Uint8Array(result, 20, jsonLength).fill(0x20);
  new Uint8Array(result, 20, json.length).set(json);
  u32(20 + jsonLength, binLength); u32(24 + jsonLength, 0x004e4942);
  const start = 28 + jsonLength;
  for (let i = 0; i < referenced.size * 3; i++) view.setFloat32(start + 4 * i, positions[i], true);
  for (let i = 0; i < count; i++) {
    if (componentType === 5123) view.setUint16(start + positionBytes + 2 * i, elements[i], true);
    else view.setUint32(start + positionBytes + 4 * i, elements[i], true);
  }
  return { bytes: result, origin, min, max };
}

export function projectLocalPart(part: LocalGlbPart, yawDegrees: number, pitchDegrees: number): string {
  return projectLocalParts([part], yawDegrees, pitchDegrees)[0];
}

export type SvgPoint = readonly [number, number];

/** Apply one projection frame to every part, preserving assembled placement. */
export function projectLocalVertices(parts: readonly LocalGlbPart[], yawDegrees: number, pitchDegrees: number): SvgPoint[][] {
  const yaw = Math.PI / 180 * yawDegrees;
  const pitch = Math.PI / 180 * pitchDegrees;
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const part of parts) for (const point of part.points) for (let i = 0; i < 3; i++) {
    min[i] = Math.min(min[i], point[i]);
    max[i] = Math.max(max[i], point[i]);
  }
  const center = min.map((v, i) => (v + max[i]) * 0.5);
  const scale = 110 / (Math.hypot(...max.map((v, i) => v - min[i])) || 1);
  return parts.map(part => part.points.map((point): SvgPoint => {
    const [x, y, z] = point.map((v, i) => (v - center[i]) * scale);
    const rest = -x * sy + z * cy;
    return [Number((160 + x * cy + z * sy).toFixed(2)), Number((100 - y * cp + rest * sp).toFixed(2))];
  }));
}

export function triangleSvgPath(points: readonly SvgPoint[]): string {
  const coords = points.map(([x, y]) => x.toFixed(2) + " " + y.toFixed(2));
  const commands: string[] = [];
  for (let i = 0; i < coords.length; i += 3) commands.push("M" + coords[i] + "L" + coords[i + 1] + "L" + coords[i + 2] + "Z");
  return commands.join("");
}

export function projectLocalParts(parts: readonly LocalGlbPart[], yawDegrees: number, pitchDegrees: number): string[] {
  return projectLocalVertices(parts, yawDegrees, pitchDegrees).map(triangleSvgPath);
}
