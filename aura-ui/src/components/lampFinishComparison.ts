import { Box3, Color, PerspectiveCamera, Vector3, type Mesh, type MeshStandardMaterial } from "three";
import { makeLampFinishVariant, type LampFinish } from "./creativeScenes.ts";
import type { LampSceneState } from "./lampDesign.ts";

export const LAMP_FINISH_VIEW = { width: 240, height: 190 } as const;

export function compareLampFinishes(state: LampSceneState) {
  const finishes: readonly LampFinish[] = ["matte", "metal"];
  const models = finishes.map(finish => makeLampFinishVariant(state, finish));
  const size = new Box3().setFromObject(models[0], true);
  const target = size.getCenter(new Vector3());
  const radius = size.getSize(new Vector3()).length() / 2;
  const camera = new PerspectiveCamera(35, LAMP_FINISH_VIEW.width / LAMP_FINISH_VIEW.height, 0.1, 100);
  camera.position.copy(target).addScaledVector(new Vector3(1, .53, 2).normalize(), radius * 3.8);
  camera.lookAt(target);
  camera.updateMatrixWorld(true);
  const cameraMatrix = camera.matrixWorld.toArray(), projectionMatrix = camera.projectionMatrix.toArray();
  const light = new Vector3(-.5, 1, 1.8).normalize();
  const white = new Color(0xffffff);
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), center = new Vector3(), normal = new Vector3();
  const view = new Vector3(), halfway = new Vector3(), projected = new Vector3();
  const geometries = new Set<Mesh["geometry"]>(), materials = new Set<MeshStandardMaterial>();
  function project(v: Vector3) {
    projected.copy(v).project(camera);
    return ((projected.x / 2 + .5) * LAMP_FINISH_VIEW.width).toFixed(2) + "," +
      ((.5 - projected.y / 2) * LAMP_FINISH_VIEW.height).toFixed(2);
  }
  try {
    const frames = models.map((model, index) => {
      model.updateMatrixWorld(true);
      const polygons: Array<{ points: string; color: string; depth: number }> = [];
      model.traverse(object => {
        const mesh = object as Mesh<import("three").BufferGeometry, MeshStandardMaterial>;
        if (!mesh.isMesh) return;
        geometries.add(mesh.geometry);
        materials.add(mesh.material);
        const vertices = mesh.geometry.getAttribute("position");
        const indices = mesh.geometry.index;
        const count = indices?.count ?? vertices.count;
        const { color, metalness, roughness } = mesh.material;
        const load = (v: Vector3, i: number) => v.fromBufferAttribute(vertices, indices ? indices.getX(i) : i).applyMatrix4(mesh.matrixWorld);
        for (let i = 0; i + 2 < count; i += 3) {
          load(a, i); load(b, i + 1); load(c, i + 2);
          center.copy(a).add(b).add(c).multiplyScalar(1 / 3);
          view.copy(camera.position).sub(center).normalize();
          normal.subVectors(b, a).cross(projected.subVectors(c, a)).normalize();
          if (normal.dot(view) <= 0) continue;
          const direct = Math.max(0, normal.dot(light));
          halfway.copy(view).add(light).normalize();
          const highlight = direct * Math.pow(Math.max(0, normal.dot(halfway)), 2 + 40 * (1 - roughness));
          const gain = .27 + direct * .65 * (1 - metalness * .7);
          const surface = color.clone().multiplyScalar(gain).add(
            color.clone().lerp(white, 1 - metalness).multiplyScalar(highlight * (.14 + metalness * .75)),
          );
          polygons.push({ points: [a, b, c].map(project).join(" "), color: "#" + surface.getHexString(),
            depth: projected.copy(center).project(camera).z });
        }
      });
      return { finish: finishes[index], cameraMatrix, projectionMatrix,
        polygons: polygons.sort((left, right) => right.depth - left.depth).map(({ points, color }) => ({ points, color })) };
    });
    return frames;
  } finally {
    geometries.forEach(geometry => geometry.dispose());
    materials.forEach(material => material.dispose());
  }
}
