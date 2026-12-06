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
