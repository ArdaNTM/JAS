import assert from "node:assert/strict";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import { changeLamp } from "../src/components/lampDesign.ts";
import { confirmLampFinish, parseLampFinishBrief, previewLampFinish } from "../src/components/lampFinishBrief.ts";

export async function makeLampFinishPair() {
  const scope = { kind: "lamp", history: changeLamp(null, { kind: "new", color: "mavi" }) };
  const old = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  try {
    async function variant(label) {
      const intent = parseLampFinishBrief(`Lambanın dış yüzeyini ${label} yap.`);
      const history = confirmLampFinish(scope, previewLampFinish(scope, intent));
      assert.ok(history);
      const data = await exportCreativeGlb(makeCreativeScene("lamp-v1", "", undefined, undefined,
        { modelId: "lamp-v1", design: history.current }));
      const { scene } = await new GLTFLoader().parseAsync(data, "");
      scene.updateMatrixWorld(true);
      const parts = [];
      scene.traverse(mesh => { if (mesh.isMesh) parts.push({
        id: mesh.parent.userData.lampPartId,
        transform: mesh.matrixWorld.toArray(),
        position: Array.from(mesh.geometry.getAttribute("position").array),
        normals: Array.from(mesh.geometry.getAttribute("normal").array),
        index: Array.from(mesh.geometry.index.array),
        color: mesh.material.color.toArray(),
        surface: [mesh.material.roughness, mesh.material.metalness],
      }); });
      return { data, parts };
    }
    const matte = await variant("mat"), metal = await variant("metalik");
    const geometry = ({ surface, ...part }) => part;
    assert.equal(matte.parts.length, 6);
    assert.deepEqual(matte.parts.map(geometry), metal.parts.map(geometry));
    const changed = matte.parts.flatMap((part, i) => String(part.surface) === String(metal.parts[i].surface) ? [] : [{
      id: part.id, matte: part.surface, metal: metal.parts[i].surface,
    }]);
    assert.deepEqual(changed.map(part => part.id), ["lamba-abajur", "lamba-govde", "lamba-taban"]);
    assert.ok(changed.every(part => part.matte[0] === .82 && part.matte[1] === 0
      && part.metal[0] === .26 && part.metal[1] === .83));
    return { matte: matte.data, metal: metal.data, changed };
  } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
}
