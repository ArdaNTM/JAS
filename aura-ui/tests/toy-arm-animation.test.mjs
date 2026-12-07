import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { AnimationMixer, Euler, LoopOnce, MathUtils } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { exportToyArmAnimation, exportToyArmClip } from "../src/components/toyArmAnimation.ts";
import { planToyArmClip, previewToyArmAngle, toyArmMotion } from "../src/components/toyArmMotion.ts";

test("reopened GLB animates only the authored shoulder between validated keyframes", async () => {
  const title = "Oyuncak robot · mavi · ölçek %120 · sol kol 20° · sağ kol 15°";
  assert.equal(toyArmMotion(title, undefined, "toy.arm.left", 20, 2), null);
  assert.equal(toyArmMotion(title, undefined, "toy.arm.left", 61, 2), null);
  assert.equal(toyArmMotion(title, undefined, "toy.arm.right", 30, 0), null);
  const old = globalThis.FileReader;
  globalThis.FileReader = class {
    async readAsArrayBuffer(blob) { this.result = await blob.arrayBuffer(); this.onloadend?.(); }
  };
  try {
    const bytes = await exportToyArmAnimation(title, undefined, "toy.arm.left", 50, 2);
    const { scene, animations } = await new GLTFLoader().parseAsync(bytes, "");
    assert.equal(animations.length, 1);
    assert.equal(animations[0].duration, 2);
    assert.equal(animations[0].tracks.length, 1);
    const arm = id => { let result; scene.traverse(node => { if (node.userData.partId === id) result = node; }); return result; };
    const left = arm("toy.arm.left"), right = arm("toy.arm.right");
    const angle = node => Math.round(MathUtils.radToDeg(new Euler().setFromQuaternion(node.quaternion).z));
    assert.equal(angle(left), -20);
    assert.equal(angle(right), 15);
    const mixer = new AnimationMixer(scene);
    mixer.clipAction(animations[0]).play();
    mixer.update(1);
    assert.equal(angle(left), -35);
    assert.equal(angle(right), 15);
  } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
});

test("production motion panel renders independent Turkish timeline and export entry points", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel } = await server.ssrLoadModule("/src/components/ToyArmMotionPanel.tsx");
    const html = renderToStaticMarkup(createElement(Panel, { target: "Oyuncak robot" }));
    assert.match(html, /Zaman çizgisi/);
    assert.match(html, /Sol kol hareketi/);
    assert.match(html, /Sağ kol başlangıç beklemesi/);
    assert.match(html, /Hareketli modeli GLB olarak indir/);
    assert.match(html, /Modelin duruşu değişmez/);
  } finally { await server.close(); }
});

test("two authored GLB channels preserve independent start waits and match the local scrub", async () => {
  const title = "Oyuncak robot · mavi · ölçek %120 · sol kol 20° · sağ kol 15°";
  const channels = { "toy.arm.left": { end: 60, delay: 0 }, "toy.arm.right": { end: 45, delay: 2 } };
  const plan = planToyArmClip(title, undefined, channels, 4);
  assert.deepEqual(plan.map(motion => previewToyArmAngle(motion, 1)), [30, 15]);
  assert.deepEqual(plan.map(motion => previewToyArmAngle(motion, 3)), [50, 30]);
  assert.equal(planToyArmClip(title, undefined, {}, 4), null);
  assert.equal(planToyArmClip(title, undefined, { ...channels, "toy.arm.right": { end: 45, delay: 4 } }, 4), null);
  assert.equal(planToyArmClip(title, undefined, { ...channels, "toy.arm.other": { end: 45, delay: 0 } }, 4), null);
  const old = globalThis.FileReader;
  globalThis.FileReader = class {
    async readAsArrayBuffer(blob) { this.result = await blob.arrayBuffer(); this.onloadend?.(); }
  };
  try {
    const bytes = await exportToyArmClip(title, undefined, channels, 4);
    const { scene, animations } = await new GLTFLoader().parseAsync(bytes, "");
    const [clip] = animations;
    assert.equal(animations.length, 1);
    assert.equal(clip.duration, 4);
    assert.equal(clip.tracks.length, 2);
    assert.equal(clip.tracks.filter(track => track.times.length === 3).length, 1);
    const nodes = plan.map(({ id }) => {
      let result;
      scene.traverse(node => { if (node.userData.partId === id) result = node; });
      return result;
    });
    const angles = () => nodes.map(node => Math.round(MathUtils.radToDeg(new Euler().setFromQuaternion(node.quaternion).z)));
    const mixer = new AnimationMixer(scene);
    const action = mixer.clipAction(clip);
    action.setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    assert.deepEqual(angles(), [-20, 15]);
    mixer.update(1); assert.deepEqual(angles(), [-30, 15]);
    mixer.update(2); assert.deepEqual(angles(), [-50, 30]);
    mixer.update(1); assert.deepEqual(angles(), [-60, 45]);
  } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
});

test("production event handlers require exact interior frame review and reject closed or replaced work", async () => {
  const { readFileSync } = await import("node:fs");
  const { default: ts } = await import("typescript");
  const raw = readFileSync(new URL("../src/components/ToyArmMotionPanel.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(raw, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
  const slots = [];
  let i = 0, rerender, layout, cleanup, planned, modelCalls = 0;
  const react = {
    useRef(initial) { const n = i++; return slots[n] ??= { current: initial }; },
    useState(initial) { const n = i++; if (!(n in slots)) slots[n] = typeof initial === "function" ? initial() : initial;
      return [slots[n], next => {
        const value = typeof next === "function" ? next(slots[n]) : next;
        if (!Object.is(slots[n], value)) { slots[n] = value; rerender = true; }
      }]; },
    useLayoutEffect(effect, [scope]) { if (planned !== scope) layout = () => { cleanup?.(); cleanup = effect(); planned = scope; }; },
  };
  const jsx = (type, props) => ({ type, props });
  const deps = { react, "react/jsx-runtime": { jsx, jsxs: jsx }, "./toyArmMotion": { planToyArmClip, previewToyArmAngle },
    "./toyArmOperation": { TOY_ARM_IDS: ["toy.arm.left", "toy.arm.right"] },
    "./toyArmAnimation": { exportToyArmClip(_target, _state, channels, duration) {
      modelCalls++;
      assert.equal(channels["toy.arm.right"].interior.angle, 52);
      assert.equal(duration, 2);
      return new Promise(() => {}); // Selection/close must not depend on exporter completion.
    } } };
  const mod = { exports: {} };
  new Function("require", "module", "exports", outputText)(path => { assert.ok(deps[path], path); return deps[path]; }, mod, mod.exports);
  function render(target = "Oyuncak robot") {
    let n = 0, node;
    do {
      assert.ok(n++ < 15);
      i = 0; rerender = false; layout = undefined;
      node = mod.exports.default({ target });
      node.props.ref.current ??= { open: true };
    } while (rerender);
    layout?.();
    return node;
  }
  const text = node => Array.isArray(node) ? node.map(text).join("") : node?.props ? text(node.props.children)
    : (typeof node === "string" || typeof node === "number" ? String(node) : "");
  function find(node, predicate) {
    if (Array.isArray(node)) return node.map(child => find(child, predicate)).find(Boolean);
    return node?.props && (predicate(node) ? node : find(node.props.children, predicate));
  }
  const button = (node, label) => find(node, n => n.type === "button" && text(n) === label);
  const title = "Hareketli modeli GLB olarak indir", review = "Anahtar kareleri onayla";
  const tick = () => new Promise(resolve => setImmediate(resolve));
  try {
    let view = render();
    const checkbox = find(view, n => n.type === "label" && text(n).includes("Sağ kol için ara anahtar kare"));
    find(checkbox, n => n.type === "input").props.onChange({ currentTarget: { checked: true } });
    view = render();
    assert.equal(button(view, title).props.disabled, true);
    assert.match(text(view), /0,5 sn: 45°/);
    button(view, title).props.onClick();
    await tick();
    assert.equal(modelCalls, 0);
    button(view, review).props.onClick();
    view = render();
    const oldExport = button(view, title).props.onClick;
    assert.equal(button(view, title).props.disabled, false);
    find(view, n => n.props["aria-label"] === "Sağ kol ara kare açısı").props.onChange({ currentTarget: { valueAsNumber: 52 } });
    view = render();
    oldExport();
    await tick();
    assert.equal(button(view, title).props.disabled, true);
    assert.equal(modelCalls, 0);
    assert.match(text(view), /0,5 sn: 52°/);
    button(view, review).props.onClick();
    view = render();
    const next = button(view, title).props.onClick;
    view.props.ref.current.open = false;
    view.props.onToggle({ currentTarget:{ open:false } });
    next();
    await tick();
    assert.equal(modelCalls, 0);
    view.props.ref.current.open = true;
    view = render();
    button(view, review).props.onClick();
    view = render();
    button(view, title).props.onClick();
    await tick();
    assert.equal(modelCalls, 1);
    render("Başka oyuncak robot");
    view = render("Başka oyuncak robot");
    assert.equal(button(view, title).props.disabled, true);
  } finally { cleanup?.(); }
});
