import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createAstralFrameScheduler } from "../src/components/astralFrameScheduler.ts";
import { applyCapturedSceneTurn, createSceneInputOwnership } from "../src/spatial/sceneInputOwnership.ts";
import { createSceneGestureMotion } from "../src/spatial/sceneGestureMotion.ts";
import { createHologramDrawSample } from "../src/components/hologramDrawSample.ts";

test("actual demand callbacks, not elapsed animation ticks, are counted during a fixed window", () => {
  let now = 100, pending, seq = 0, hidden = false;
  const sample = createHologramDrawSample(now, () => now);
  const frames = createAstralFrameScheduler({
    request: callback => { pending = callback; return ++seq; },
    cancel: () => { pending = null; },
    hidden: () => hidden, staticFrame: () => true,
  }, () => sample.draw(() => { now += 3; }));
  assert.equal(sample.finish(10099), null);
  frames.invalidate(); frames.invalidate();
  const run = () => { const callback = pending; pending = null; callback(now); };
  run();
  assert.equal(pending, null); // No continuous queue during static scene idle.
  now = 5000; frames.invalidate(); run();
  hidden = true; frames.visibilityChanged(); frames.invalidate();
  assert.equal(pending, null);
  assert.deepEqual(sample.finish(10100), { durationMs: 10000, frames: 2, durationSamples: 2, p95Ms: 3, gestureToDraw: { count: 0, p95Ms: null }, undrawnHand: { expired: 0, reset: 0 }, mouseToDraw: { count: 0, p95Ms: null } });
  assert.equal(sample.finish(20000), null);
});

test("zero draws are a valid count but never zero-duration measurements; ring is bounded", () => {
  let clock = 0;
  let sample = createHologramDrawSample(clock, () => clock);
  assert.deepEqual(sample.finish(10000), { durationMs: 10000, frames: 0, durationSamples: 0, p95Ms: null, gestureToDraw: { count: 0, p95Ms: null }, undrawnHand: { expired: 0, reset: 0 }, mouseToDraw: { count: 0, p95Ms: null } });
  sample = createHologramDrawSample(0, () => clock);
  for (let i = 0; i < 700; i++) sample.draw(() => { clock += i < 100 ? 40 : 2; });
  clock = 9999; sample.draw(() => { clock += 2; }); // Draw started in-window; duration crossed end.
  clock = 10010; sample.draw(() => { clock += 10; }); // Not counted.
  assert.deepEqual(sample.finish(10020), { durationMs: 10000, frames: 701, durationSamples: 600, p95Ms: 2, gestureToDraw: { count: 0, p95Ms: null }, undrawnHand: { expired: 0, reset: 0 }, mouseToDraw: { count: 0, p95Ms: null } });
});

test("production sampling is opt-in and canceled on state/lifecycle change", () => {
  const panel = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.match(panel, /onClick=\{startDrawSample\}>10 saniye ölç/);
  assert.match(panel, /drawSample\.current\?\.observer;\s*if \(measurement\) measurement\.draw\(\(\) => animate\(now\)\);\s*else animate\(now\)/);
  assert.match(panel, /width === lastWidth && height === lastHeight && density === appliedDensity\) return;\s*if \(discardDrawSample\(\)\)/);
  assert.match(panel, /document\.hidden && discardDrawSample\(\)/);
  assert.match(panel, /frames\.dispose\(\);\s*discardDrawSample\(\)/);
});

test("actual Turkish summary distinguishes no durations and drawing work", async () => {
  const { createServer } = await import("vite");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: View } = await server.ssrLoadModule("/src/components/HologramDrawSampleView.tsx");
    const render = (frames, durationSamples, p95Ms) => renderToStaticMarkup(createElement(View, {
      report: { frames, durationSamples, p95Ms, durationMs: 10000, gestureToDraw: { count: frames ? 3 : 0, p95Ms: frames ? 19 : null },
        undrawnHand: { expired: frames ? 4 : 0, reset: frames ? 1 : 0 }, mouseToDraw: { count: frames ? 2 : 0, p95Ms: frames ? 8 : null } },
    }));
    assert.match(render(0, 0, null), /10 saniyede çizilen kare<\/dt><dd>0<\/dd>/);
    assert.match(render(0, 0, null), /Ölçülemedi/);
    assert.match(render(12, 12, 4.5), /4,5 ms/);
    assert.match(render(0, 0, null), /Geçerli el çizimi yok/);
    assert.match(render(12, 12, 4.5), /El dönüşü kabulünden ilk çizim çağrısına[\s\S]*19 ms/);
    assert.match(render(0, 0, null), /Geçerli fare çizimi yok/);
    assert.match(render(12, 12, 4.5), /Fare dönüşü kabulünden ilk çizim çağrısına[\s\S]*8 ms/);
    assert.match(render(12, 12, 4.5), /İlk çizimden önce süresi dolan el dönüşü grupları<\/dt><dd>4<\/dd>/);
    assert.match(render(12, 12, 4.5), /İlk çizimden önce sıfırlanan el dönüşü grupları<\/dt><dd>1<\/dd>/);
    assert.doesNotMatch(render(12, 12, 4.5), /FPS|GPU|latency/i);
  } finally { await server.close(); }
});

test("hand-to-draw counts one group from oldest accepted motion and ignores unpainted or canceled motion", () => {
  const sample = createHologramDrawSample(100, () => 100);
  sample.acceptHand(101);
  sample.acceptHand(105);
  sample.drawHand(120); // 19 ms, not 15.
  sample.drawHand(121); // draw without a fresh accepted input.
  sample.acceptHand(200);
  sample.discardHand();
  sample.drawHand(240);
  sample.acceptHand(300);
  sample.drawHand(312);
  sample.acceptHand(10099);
  sample.drawHand(10100); // out of the window.
  assert.deepEqual(sample.finish(10100).gestureToDraw, { count: 2, p95Ms: 19 });
  const scene = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.match(scene, /handMotion\.advance\(performance\.now\(\)\);\s*const handMoved/);
  assert.match(scene, /renderer\.render\(scene, camera\);\s*if \(handMoved && handMeasurement\) handMeasurement\.drawHand/);
  assert.match(scene, /createSceneGestureMotion\(rotateHand, \(reason, at\) => drawSample\.current\?\.observer\.discardHand\(reason, at\)\)/);
});

test("expired interpolation cannot lend its old input timestamp to a new gesture", () => {
  const sample = createHologramDrawSample(0, () => 0);
  const rotate = { yaw: 0.13, pitch: 0, selection: null, lost: false };
  const motion = createSceneGestureMotion(() => {}, (reason, at) => sample.discardHand(reason, at));
  motion.observe(rotate, 10); sample.acceptHand(10);
  motion.observe(rotate, 200); sample.acceptHand(200);
  motion.advance(216); sample.drawHand(216);
  const report = sample.finish(10000);
  assert.deepEqual(report.gestureToDraw, { count: 1, p95Ms: 16 });
  assert.deepEqual(report.undrawnHand, { expired: 1, reset: 0 });
});

test("captured mouse rotation and live hand interpolation make independent sample groups", () => {
  let now = 0, pending;
  const sample = createHologramDrawSample(0, () => now);
  const rotate = { yaw: 0.13, pitch: 0, selection: null, lost: false };
  const scene = {x: 0, y: 0};
  const gestures = createSceneGestureMotion(({yaw, pitch}) => { scene.y += yaw; scene.x += pitch; }, () => sample.discardHand());
  const pointer = createSceneInputOwnership();
  const frames = createAstralFrameScheduler({
    request: callback => { pending = callback; return 1; }, cancel: () => { pending = null; },
    hidden: () => false, staticFrame: () => true,
  }, () => sample.draw(() => {
    const oldYaw = scene.y;
    gestures.advance(now);
    now += 2; // render call returns
    if (scene.y !== oldYaw) sample.drawHand(now);
    sample.drawMouse(now);
  }));
  function move(clientX, time, type = "mouse", id = 1) {
    now = time;
    const delta = pointer.move({ pointerId: id, clientX, clientY: 0 });
    if (!delta) return;
    if (applyCapturedSceneTurn(scene, delta) && type === "mouse") sample.acceptMouse(now);
    frames.invalidate();
  }
  function draw(time) { now = time; const callback = pending; pending = null; callback(now); }
  const start = () => assert.equal(pointer.begin({ isPrimary: true, button: 0, pointerId: 1, clientX: 0, clientY: 0 }, () => {}), true);
  start();
  move(8, 1, "mouse", 7);
  move(0, 2);
  move(4, 10); move(9, 15);
  assert.equal(pointer.acceptsHand(), false);
  draw(18);
  pointer.end({ pointerId: 1, clientX: 9, clientY: 0 }, false);
  now = 30;
  assert.equal(gestures.observe(rotate, now), true); sample.acceptHand(now); frames.invalidate();
  draw(50);
  gestures.reset();
  start();
  move(8, 60, "touch"); draw(65);
  move(9, 70);
  pointer.cancel(); sample.discardMouse(); draw(75);
  const result = sample.finish(10_000);
  assert.deepEqual(result.mouseToDraw, { count: 1, p95Ms: 10 });
  assert.deepEqual(result.gestureToDraw, { count: 1, p95Ms: 22 });
  const integration = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.match(integration, /input.move\(event\)[\s\S]*?applyCapturedSceneTurn\(model.rotation, delta\)[\s\S]*?event.pointerType === "mouse" && moved/);
  assert.match(integration, /renderer.render\(scene, camera\);[\s\S]*?handMeasurement\?\.drawMouse\(performance.now\(\)\)/);
});

test("late actual draw, reset and valid hand draw are measured separately with no double count", () => {
  let now = 0, queued, angle = 0;
  const sample = createHologramDrawSample(now, () => now);
  const rotate = { yaw: .13, pitch: 0, selection: null, lost: false };
  const motion = createSceneGestureMotion(change => { angle += change.yaw; },
    (reason, at) => sample.discardHand(reason, at));
  const scheduler = createAstralFrameScheduler({
    request: draw => { queued = draw; return 1; }, cancel: () => { queued = null; },
    hidden: () => false, staticFrame: () => !motion.pending(),
  }, () => sample.draw(() => {
    const before = angle;
    motion.advance(now);
    now += 1;
    if (angle !== before) sample.drawHand(now);
    else if (!motion.pending()) sample.discardHand();
  }));
  function hand(at) {
    now = at;
    assert.ok(motion.observe(rotate, now));
    sample.acceptHand(now);
    scheduler.invalidate();
  }
  function draw(at) { now = at; const run = queued; queued = null; run(now); }
  hand(5); hand(10); draw(170);
  assert.equal(angle, 0, "expired interpolation makes no visible change");
  hand(180); now = 190; motion.reset(); motion.reset(); draw(200);
  hand(250); draw(265);
  assert.ok(angle > 0);
  now = 280; motion.reset(); // this group already contributed to p95
  hand(9998); draw(10000); // draw outside window is not a recorded failure
  const report = sample.finish(10002);
  assert.deepEqual(report.gestureToDraw, { count: 1, p95Ms: 16 });
  assert.deepEqual(report.undrawnHand, { expired: 1, reset: 1 });
  assert.deepEqual(report.mouseToDraw, { count: 0, p95Ms: null });
});
