import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { changeToyRobot, parseToyRobotDesign } from "../src/components/toyRobotDesign.ts";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";

export async function makeToyFrontViewFixture() {
  const request = parseToyRobotDesign("Bir mavi oyuncak robot tasarla.");
  assert.deepEqual(request, { kind: "new", color: "mavi" });
  const { current: design } = changeToyRobot(null, request);
  const old = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) {
      void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); });
    }
  };
  try {
    const bytes = await exportCreativeGlb(makeCreativeScene("toy-robot-v1", "", { modelId: "toy-robot-v1", design }));
    const { scene } = await new GLTFLoader().parseAsync(bytes, "");
    const meshesByPart = {};
    let meshCount = 0;
    scene.traverse(item => {
      if (!item.isMesh) return;
      meshCount++;
      let parent = item.parent;
      for (; parent; parent = parent.parent) {
        const part = parent.userData.partId || ({
          Baş: "baş", Gövde: "gövde", Eklem_ve_uzuvlar: "bacaklar",
        })[parent.name];
        if (!part) continue;
        meshesByPart[part] = (meshesByPart[part] || 0) + 1;
        break;
      }
    });
    assert.equal(meshCount, 22);
    assert.deepEqual(meshesByPart, { bacaklar: 4, gövde: 5, "toy.arm.left": 2, "toy.arm.right": 2, baş: 9 });
    return { bytes, meshCount, meshesByPart };
  } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { bytes } = await makeToyFrontViewFixture();
  const output = await mkdtemp(join(tmpdir(), "aura-es027-"));
  await writeFile(join(output, "oyuncak-robot.glb"), new Uint8Array(bytes), { flag: "wx" });
  console.log(output);
}
