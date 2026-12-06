import { Box3, EdgesGeometry, PerspectiveCamera, Vector3, type Mesh, type MeshStandardMaterial } from "three";
import { makeCreativeScene } from "./creativeScenes.ts";
import type { LampSceneState } from "./lampDesign.ts";

export const LAMP_CAMERA_DURATION = 3000;
const VIEW = { width: 300, height: 190, fov: 36 };
type Vector = readonly [number, number, number];
type CameraFrame = Readonly<{ atMs: number; position: Vector; lookAt: Vector }>;
const tuple = (v: Vector3): Vector => [v.x, v.y, v.z];

export function prepareLampCameraPath(state: LampSceneState) {
  const model = makeCreativeScene("lamp-v1", "", undefined, undefined, state);
  model.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(model);
  const lookAt = tuple(bounds.getCenter(new Vector3()));
  const radius = bounds.getSize(new Vector3()).length() / 2;
  const distance = radius * 3.8;
  const meshes: Array<{ positions: Vector[]; color: string }> = [];
  const materials = new Set<MeshStandardMaterial>();
  model.traverse(node => {
    const mesh = node as Mesh<import("three").BufferGeometry, MeshStandardMaterial>;
    if (!mesh.isMesh) return;
    const edges = new EdgesGeometry(mesh.geometry, 28);
    const points = edges.getAttribute("position");
    const positions = Array.from({ length: points.count }, (_, i) =>
      tuple(new Vector3().fromBufferAttribute(points, i).applyMatrix4(mesh.matrixWorld)));
    meshes.push({ positions, color: "#" + mesh.material.color.getHexString() });
    edges.dispose();
    mesh.geometry.dispose();
    materials.add(mesh.material);
  });
  materials.forEach(material => material.dispose());

  const frameAt = (atMs: number): CameraFrame | null => {
    if (!Number.isSafeInteger(atMs) || atMs < 0 || atMs > LAMP_CAMERA_DURATION) return null;
    const angle = (-36 + 72 * atMs / LAMP_CAMERA_DURATION) * Math.PI / 180;
    return { atMs, lookAt, position: [lookAt[0] + distance * Math.sin(angle),
      lookAt[1] + distance * .25, lookAt[2] + distance * Math.cos(angle)] };
  };
  const camera = new PerspectiveCamera(VIEW.fov, VIEW.width / VIEW.height, .1, 100);
  const projected = new Vector3();
  const project = (point: Vector) => {
    const { x, y } = projected.fromArray(point).project(camera);
    return ((x + 1) * VIEW.width / 2).toFixed(2) + " " + ((1 - y) * VIEW.height / 2).toFixed(2);
  };
  return {
    frameAt,
    preview(atMs: number) {
      const frame = frameAt(atMs);
      if (!frame) return null;
      camera.position.fromArray(frame.position);
      camera.lookAt(...frame.lookAt);
      camera.updateMatrixWorld(true);
      return meshes.map(({ positions, color }) => ({
        color,
        path: positions.map((point, index) => (index % 2 ? "L" : "M") + project(point)).join(""),
      }));
    },
    serialize() {
      return JSON.stringify({ schema: "aura.lamp-camera-path.v1", fov: VIEW.fov,
        durationMs: LAMP_CAMERA_DURATION, interpolation: "orbit-y",
        frames: [0, LAMP_CAMERA_DURATION / 2, LAMP_CAMERA_DURATION].map(frameAt) });
    },
  };
}
