import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { createLocalMotionTimeline } from "../src/spatial/localMotionTimeline.ts";
import { decorativeTurntableFrame } from "../src/spatial/decorativeTurntable.ts";

test("local timeline does not auto-play and ignores regressing, canceled and obsolete frames", () => {
  const frames = new Map(); let counter = 0;
  let updated = null;
  const timeline = createLocalMotionTimeline({ now: () => 10,
    request(fn) { frames.set(++counter, fn); return counter; }, cancel(id) { frames.delete(id); },
  }, 1000, value => { updated = value; });
  assert.equal(frames.size, 0);
  assert.equal(timeline.play(), true);
  assert.equal(timeline.play(), false);
  const frame = timestamp => { const [id, fn] = [...frames][0]; frames.delete(id); fn(timestamp); };
  frame(210); frame(100);
  assert.deepEqual(updated, { positionMs: 200, playing: true });
  const late = [...frames.values()][0];
  assert.equal(timeline.seek(500), true);
  late(750);
  assert.deepEqual(updated, { positionMs: 500, playing: false });
  assert.equal(timeline.seek(1001), false);
  assert.equal(timeline.seek(0.5), false);
  timeline.play();
  const dropped = [...frames.values()][0];
  timeline.dispose();
  dropped(1000);
  assert.deepEqual(timeline.snapshot(), { positionMs: 500, playing: false });
  assert.equal(timeline.play(), false);
  assert.equal(timeline.seek(0), false);
});

test("production pose projects actual moving local vertices through a fixed view; controls are Turkish", async () => {
  assert.equal(decorativeTurntableFrame(-1), null);
  const zero = decorativeTurntableFrame(0);
  const middle = decorativeTurntableFrame(500);
  assert.equal(middle.yawDegrees, 90);
  assert.equal(zero.parts[0].totalTriangles, middle.parts[0].totalTriangles);
  assert.deepEqual(zero.parts[0].points[0], middle.parts[0].points[0]); // Center/pivot stays fixed.
  assert.notDeepEqual(zero.parts[0].points[1], middle.parts[0].points[1]);
  const normal = ([a, b, c]) => {
    const [x,y,z] = b.map((n,i) => n-a[i]), [xx,yy,zz] = c.map((n,i) => n-a[i]);
    return [y*zz-z*yy,z*xx-x*zz,x*yy-y*xx];
  };
  assert.ok(normal(middle.parts[0].points.slice(0, 3))[1] > 0);
  assert.ok(normal(middle.parts[0].points.slice(3, 6))[1] < 0);
  assert.ok(normal(zero.parts[0].points.slice(6, 9))[0] > 0);
  assert.notEqual(zero.wireframes[1], middle.wireframes[1]);
  const [{ createElement }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel, TurntablePose, TurntableControls } =
      await server.ssrLoadModule("/src/components/LocalDecorativeTurntable.tsx");
    const initial = renderToStaticMarkup(createElement(Panel));
    assert.match(initial, /Dekoratif döner tabla: hareket önizlemesi/);
    assert.doesNotMatch(initial, /<svg|<video/);
    const snapshot = { positionMs: 500, playing: false };
    const pose = renderToStaticMarkup(createElement(TurntablePose, { snapshot }));
    assert.match(pose, /0,5 sn · Dönüş: 90°/);
    assert.ok(pose.includes(middle.wireframes[1]));
    const handlers = { snapshot, enabled: false, play: assert.fail, pause: assert.fail, seek: assert.fail };
    const controls = renderToStaticMarkup(createElement(TurntableControls, handlers));
    assert.match(controls, /<fieldset disabled="">/);
    assert.match(controls, /aria-valuetext="0,5 saniye"/);
    assert.match(controls, /Orta kareye git/);
    const wired = readFileSync(new URL("../src/components/LocalDecorativeTurntable.tsx", import.meta.url), "utf8");
    assert.match(wired, /if \(document.hidden\) controller.pause\(\)/);
    assert.match(wired, /if \(!enabled\) timeline.current\?\.pause\(\)/);
  } finally { await server.close(); }
});
