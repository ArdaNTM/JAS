import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { Box3, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as decoder from "../src/spatial/localGlbPreview.ts";
import { checkPrimitiveQuarterTurnHistory } from "./primitive-assembly-evidence.mjs";

export function mountPreview(downloads = []) {
  const source = readFileSync(new URL("../src/components/LocalGlbPreview.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } });
  const state = [], refs = [], mod = { exports: {} };
  let s, r, visible;
  const urls = new Map();
  const jsx = (type, props) => ({ type, props });
  new Function("require", "module", "exports", "URL", "document", "window", outputText)(id => ({
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: Symbol("Fragment") },
    react: {
      useContext: () => visible, useEffect() {}, useLayoutEffect: fn => { fn(); }, useMemo: fn => fn(),
      useRef(initial) { return refs[r++] ??= { current: initial }; },
      useState(initial) { const i = s++; if (!(i in state)) state[i] = initial; return [state[i], value => { state[i] = value; }]; },
    },
    "../spatial/localGlbPreview": decoder,
    "./drawerImageVisibility": { DrawerImageVisibility: {} },
  })[id], mod, mod.exports, {
    createObjectURL(blob) { const key = "blob:test-" + (urls.size + 1); urls.set(key, blob); return key; },
    revokeObjectURL(key) { urls.delete(key); },
  }, { createElement: () => ({ click() { downloads.push({ name: this.download, blob: urls.get(this.href) }); } }) },
  { setTimeout: fn => fn() });
  return (open = true, blocked = false) => { s = r = 0; visible = open; return mod.exports.default({ blocked }); };
}
export const content = n => Array.isArray(n) ? n.map(content).join("") : n?.props
  ? content(n.props.children) : (typeof n === "number" || typeof n === "string") ? String(n) : "";
export function all(n, predicate) {
  return Array.isArray(n) ? n.flatMap(e => all(e, predicate)) : n?.props
    ? [...(predicate(n) ? [n] : []), ...all(n.props.children, predicate)] : [];
}

export async function checkScopedGlbCopy({ beforeExplicitCopy } = {}) {
  const downloads = [], render = mountPreview(downloads), node = type => all(render(), n => n.type === type);
  const control = n => n.type === "button" && content(n) === "Seçili yerleşimi ayrı GLB olarak indir";
  const download = () => all(render(), control)[0]?.props.onClick;
  const select = id => node("select")[0].props.onChange({ currentTarget: { value: id } });
  let retired = null;
  const verified = {};
  const mm = n => Math.round(n * 1e5) / 100;
  const evidence = await checkPrimitiveQuarterTurnHistory({
    async inspectGlb(blob, key) {
      const file = new File([blob], key + ".glb"), original = await file.arrayBuffer();
      const model = decoder.readLocalGlbModel(original);
      assert.equal(model.instances.length, 3);
      const desired = model.instances.find(instance => instance.origin.map(mm).join() === "6.25,1,0");
      assert.ok(desired);
      const count = downloads.length;
      node("input")[0].props.onChange({ currentTarget: { files: [file], value: "seçildi" } });
      assert.equal(download(), undefined);
      retired?.();
      assert.equal(downloads.length, count, "previous file cannot be downloaded while the new file is awaiting its open click");
      node("button").find(value => content(value) === "Seçtiğim GLB’yi yerelde aç").props.onClick();
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(download(), undefined, "opening local file is not approval for any part");
      select(model.instances.find(instance => instance.id !== desired.id).id);
      const previousSelection = download();
      select(desired.id);
      previousSelection();
      assert.equal(downloads.length, count, "retired selection cannot export a different placement");
      await beforeExplicitCopy?.(key);
      assert.equal(downloads.length, count, "other input never substitutes for the explicit copy click");
      const action = download();
      assert.ok(action);
      action();
      assert.equal(downloads.length, count + 1);
      retired = action;
      const copy = await downloads.at(-1).blob.arrayBuffer();
      const { scene } = await new GLTFLoader().parseAsync(copy, "");
      scene.updateMatrixWorld(true);
      const meshes = [];
      scene.traverse(mesh => { if (mesh.isMesh) meshes.push(mesh); });
      assert.equal(meshes.length, 1);
      const bounds = new Box3().setFromObject(meshes[0], true).getSize(new Vector3()).toArray().map(mm);
      const center = meshes[0].getWorldPosition(new Vector3()).toArray().map(mm);
      const triangles = meshes[0].geometry.getIndex().count / 3;
      assert.deepEqual(center, [6.25, 1, 0]);
      assert.equal(triangles, 12);
      assert.deepEqual(await file.arrayBuffer(), original, "source file bytes unchanged");
      verified[key] = { bounds, center, triangles };
    },
  });
  assert.equal(evidence.neighborsUnchanged, true);
  assert.deepEqual(verified.applied.bounds, [20, 14, 30]);
  assert.deepEqual(verified.undone.bounds, [30, 14, 20]);
  return {
    centerMm: verified.applied.center, appliedBoundsMm: verified.applied.bounds, undoneBoundsMm: verified.undone.bounds,
    trianglesEach: verified.applied.triangles, sourcePlacementCount: 3, exportedPlacementCount: 1,
    staleSelectionAndFileRejected: true, sourceUnchanged: true,
  };
}
