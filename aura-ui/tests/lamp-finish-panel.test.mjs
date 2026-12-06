import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("production lamp comparison is opt-in and renders two pictures from the same typed draft", async () => {
  const viewport = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.match(viewport, /active && creative === "lamp-v1" && lampSceneState &&\s+<LampFinishPanel key=/);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel, FinishFrames } = await vite.ssrLoadModule("/src/components/LampFinishPanel.tsx");
    const props = { design: { modelId: "lamp-v1", design: { color: "kırmızı", scale: 120, shadeWidth: 140 } } };
    const closed = renderToStaticMarkup(createElement(Panel, props));
    assert.match(closed, /Masa lambası: mat ve metalik yüzey/);
    assert.doesNotMatch(closed, /polygon/);
    const open = renderToStaticMarkup(createElement(FinishFrames, props));
    const pictures = open.match(/<svg[\s\S]*?<\/svg>/g);
    const polygons = picture => Array.from(picture.matchAll(/<polygon points="([^"]+)" fill="([^"]+)"/g), match => match.slice(1, 3));
    assert.equal(pictures.length, 2);
    assert.match(pictures[0], /Mat yüzey/);
    assert.match(pictures[1], /Metalik yüzey/);
    const [a, b] = pictures.map(polygons);
    assert.ok(a.length > 100);
    assert.deepEqual(a.map(p => p[0]), b.map(p => p[0]));
    assert.notDeepEqual(a.map(p => p[1]), b.map(p => p[1]));
  } finally { await vite.close(); }
});

test("explicit typed finish persists locally and its undo restores the actual GLB material", async () => {
  const { applyLampFinish, changeLamp, lampSceneKey, parseLampDesign } = await import("../src/components/lampDesign.ts");
  const { applyLampProject, readLampProject, serializeLampProject } = await import("../src/components/lampProject.ts");
  const { makeCreativeScene } = await import("../src/components/creativeScenes.ts");
  const { exportCreativeGlb } = await import("../src/components/creativeGlb.ts");
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const { compareLampFinishes } = await import("../src/components/lampFinishComparison.ts");
  const initial = changeLamp(null, parseLampDesign("Bir mavi masa lambası tasarla"));
  const state = history => ({ modelId: "lamp-v1", design: history.current });
  const a = compareLampFinishes(state(initial));
  assert.equal(a.length, 2);
  assert.equal(initial.current.finish, undefined);
  const updated = applyLampFinish(initial, initial.current, "metal");
  assert.notEqual(updated, initial);
  assert.notEqual(lampSceneKey(state(updated)), lampSceneKey(state(initial)));
  assert.equal(applyLampFinish(initial, { ...initial.current }, "metal"), initial);
  assert.equal(applyLampFinish(initial, initial.current, "invalid"), initial);
  assert.equal(applyLampFinish(updated, updated.current, "metal"), updated);
  const restored = changeLamp(updated, parseLampDesign("Geri al"));
  assert.equal(restored.current, initial.current);
  assert.equal(changeLamp(restored, parseLampDesign("Yinele")).current, updated.current);
  const v1 = serializeLampProject(initial.current);
  const v2 = serializeLampProject(updated.current);
  assert.equal(JSON.parse(v1).version, 1);
  assert.equal(JSON.parse(v2).version, 2);
  assert.equal((await readLampProject(new Blob([v1]))).design.finish, undefined);
  const file = await readLampProject(new Blob([v2]));
  assert.equal(file.kind, "ready");
  assert.equal(file.design.finish, "metal");
  const wrongVersion = { ...JSON.parse(v2), version: 1 };
  assert.equal((await readLampProject(new Blob([JSON.stringify(wrongVersion)]))).kind, "invalid");
  const invalidFinish = JSON.parse(v2);
  invalidFinish.design.finish = "invalid";
  assert.equal((await readLampProject(new Blob([JSON.stringify(invalidFinish)]))).kind, "invalid");
  const reloaded = applyLampProject(initial, initial, file.design);
  assert.deepEqual(reloaded.current, updated.current);
  const originalReader = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  try {
    async function reopen(history) {
      const glb = await exportCreativeGlb(makeCreativeScene("lamp-v1", "Eski başlık", undefined, undefined, state(history)));
      const { scene } = await new GLTFLoader().parseAsync(glb, "");
      scene.updateMatrixWorld(true);
      const meshes = [];
      scene.traverse(node => { if (node.isMesh) meshes.push({
        fixed: { name: node.name, matrix: node.matrixWorld.toArray(), rgb: node.material.color.toArray(),
          positions: [...node.geometry.getAttribute("position").array], indices: [...node.geometry.index.array] },
        surface: [node.material.roughness, node.material.metalness],
      }); });
      return meshes;
    }
    const before = await reopen(initial), applied = await reopen(reloaded), undone = await reopen(restored);
    assert.deepEqual(undone, before);
    assert.deepEqual(applied.map(x => x.fixed), before.map(x => x.fixed));
    const changed = applied.filter((mesh, i) => mesh.surface.some((v, j) => v !== before[i].surface[j]));
    assert.equal(changed.length, 3);
    changed.forEach(mesh => assert.deepEqual(mesh.surface, [.26, .83]));
  } finally { if (originalReader === undefined) delete globalThis.FileReader; else globalThis.FileReader = originalReader; }
});

test("production chooser waits for apply and invalidates on supersession, close, lock, and scene revision", async () => {
  const designApi = await import("../src/components/lampDesign.ts");
  const ts = (await import("typescript")).default;
  const source = readFileSync(new URL("../src/components/LampFinishPanel.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source.replace("import.meta.env.SSR", "false"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
  let hooks = [], i = 0, after = [], applied = [];
  const effect = (setup, deps) => {
    const index = i++, old = hooks[index];
    if (!old || deps.some((v, j) => v !== old.deps[j])) after.push(() => {
      old?.cleanup();
      hooks[index] = { deps, cleanup: setup() };
    });
  };
  const react = {
    useRef(value) { const j = i++; return hooks[j] ??= { current: value }; },
    useState(value) { const j = i++; if (!(j in hooks)) hooks[j] = value; return [hooks[j], v => { hooks[j] = v; }]; },
    useEffect: effect, useLayoutEffect: effect,
  };
  const jsx = (type, props) => ({ type, props });
  const deps = { react, "react/jsx-runtime": { jsx, jsxs: jsx }, "./lampFinishComparison": {}, "./lampDesign": designApi };
  const module = { exports: {} };
  new Function("require", "module", "exports", outputText)(name => deps[name], module, module.exports);
  let design = { modelId: "lamp-v1", design: { color: "mavi", scale: 100, shadeWidth: 116 } };
  let locked = false;
  const onApply = (expected, finish) => applied.push([expected, finish]);
  const render = () => {
    i = 0; after = [];
    const output = module.exports.default({ design, onApply: locked ? undefined : onApply });
    after.forEach(fn => fn());
    return output;
  };
  const find = (node, text) => {
    if (!node || typeof node !== "object") return undefined;
    if (node.type === "button" && [node.props.children].flat().join("") === text) return node.props;
    for (const child of [node.props?.children].flat(Infinity)) {
      const hit = find(child, text); if (hit) return hit;
    }
  };
  const open = yes => render().props.onToggle({ currentTarget: { open: yes } });
  const choose = text => find(render(), text).onClick();
  const offer = () => find(render(), "Yüzeyi uygula");
  open(true);
  choose("Mat yüzey seç");
  const old = offer();
  assert.ok(old);
  assert.deepEqual(applied, []);
  choose("Metalik yüzey seç");
  old.onClick();
  const pending = offer();
  open(false);
  pending.onClick();
  assert.deepEqual(applied, []);
  open(true);
  choose("Mat yüzey seç");
  const stale = offer();
  design = { ...design, design: { ...design.design, scale: 95 } };
  render();
  stale.onClick();
  assert.equal(offer(), undefined);
  choose("Metalik yüzey seç");
  const blocked = offer();
  locked = true;
  render();
  blocked.onClick();
  assert.deepEqual(applied, []);
  locked = false;
  choose("Metalik yüzey seç");
  const fresh = offer();
  fresh.onClick();
  fresh.onClick();
  assert.deepEqual(applied, [[design.design, "metal"]]);
});
