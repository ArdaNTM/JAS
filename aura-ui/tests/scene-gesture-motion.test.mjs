import test from "node:test";
import assert from "node:assert/strict";
import { createSceneGestureMotion } from "../src/spatial/sceneGestureMotion.ts";
import { createAstralFrameScheduler } from "../src/components/astralFrameScheduler.ts";
import { readFileSync } from "node:fs";
import { createLiveSceneGrab } from "../src/spatial/liveSceneHand.ts";

const move = { selection: null, yaw: .12, pitch: -.06, lost: false };
test("one observed delta is distributed over display frames and never overshoots", () => {
  const events = [];
  const motion = createSceneGestureMotion(change => events.push(change));
  motion.observe(move, 100);
  assert.equal(motion.advance(98), true);
  for (const ms of [116, 132, 148, 164, 180, 196]) motion.advance(ms);
  assert.equal(events.length, 5);
  assert.ok(events.every(e => e.yaw > 0 && e.yaw < move.yaw));
  assert.ok(Math.abs(events.reduce((s, e) => s + e.yaw, 0) - move.yaw) < 1e-10);
  assert.ok(Math.abs(events.reduce((s, e) => s + e.pitch, 0) - move.pitch) < 1e-10);
});
test("reset or stalled display never replays buffered movement", () => {
  const events = [];
  const motion = createSceneGestureMotion(change => events.push(change));
  motion.observe(move, 100);
  motion.advance(300);
  motion.observe(move, 320);
  motion.reset();
  assert.equal(motion.advance(330), false);
  assert.deepEqual(events, []);
});
test("cursor has passive and grabbed states, then disappears on ambiguous tracking", () => {
  const events = [], cursors = [];
  const control = createLiveSceneGrab(change => events.push(change), cursor => cursors.push(cursor));
  const hand = (x, opening) => ({ confidence: .95, thumb: { x, y: .5 }, index: { x: x + opening, y: .5 } });
  control.consume([hand(.4, .11)]);
  assert.equal(cursors.at(-1).grabbed, false);
  for (let i = 0; i < 3; i++) control.consume([hand(.4, .03)]);
  assert.equal(cursors.at(-1).grabbed, true);
  assert.equal(events.length, 1);
  control.consume([hand(.4, .03), hand(.7, .03)]);
  assert.equal(cursors.at(-1), null);
  control.consume([hand(.7, .03)]);
  assert.equal(cursors.at(-1).grabbed, false);
  assert.equal(events.length, 1);
});
test("stationary pinch jitter cannot rotate the scene but the cursor stays live", () => {
  const events = [], cursors = [];
  const control = createLiveSceneGrab(change => events.push(change), cursor => cursors.push(cursor));
  const trace = [[0, 0], [0, 0], [0, 0], [.0014, -.0017], [-.0016, .0011], [.0021, .0012], [0, 0]];
  for (const [dx, dy] of trace) control.consume([pinched(.5 + dx, .5 + dy)]);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].selection, { x: .5, y: .5 });
  assert.equal(cursors.length, trace.length);
  assert.notDeepEqual(cursors[3], cursors[4]);
});

test("slow movement tracks within one noise radius and never crosses a lost grab", () => {
  const events = [];
  const control = createLiveSceneGrab(change => events.push(change));
  for (let i = 0; i < 3; i++) control.consume([pinched(.5)]);
  for (const dx of [.001, .002, .004]) control.consume([pinched(.5 + dx)]);
  assert.equal(events.length, 2);
  assert.ok(Math.abs(events[1].yaw - .003) < 1e-8);
  assert.equal(control.consume([pinched(.505)]), "action");
  assert.ok(Math.abs(events[2].yaw - .003) < 1e-8);
  assert.equal(control.consume([pinched(.505)]), "holding");
  assert.equal(control.consume([]), "searching");
  for (let i = 0; i < 3; i++) control.consume([pinched(.7)]);
  assert.equal(events.length, 4);
  assert.equal(events[3].yaw, 0);
  assert.equal(control.consume([pinched(.74)]), "action");
  assert.ok(Math.abs(events[4].yaw - .111) < 1e-8);
});

function pinched(x, y = .5) {
  return { confidence: .96, thumb: { x: x - .015, y }, index: { x: x + .015, y } };
}

test("accepted samples are consumed before draw from one scene-frame queue; release stops the remaining tail", () => {
  const frames = new Map(), drawn = [], emitted = [];
  let serial = 0, hidden = false, rotation = 0;
  const motion = createSceneGestureMotion(change => {
    emitted.push(change);
    rotation += change.yaw;
  });
  const scene = createAstralFrameScheduler({
    request: draw => { frames.set(++serial, draw); return serial; },
    cancel: token => { frames.delete(token); },
    hidden: () => hidden, staticFrame: () => !motion.pending(),
  }, now => { motion.advance(now); drawn.push(rotation); });
  function tick(now) {
    const [token, draw] = [...frames.entries()][0];
    frames.delete(token);
    draw(now);
  }
  motion.observe({ ...move, selection: { x: .5, y: .5 } }, 0);
  assert.equal(rotation, 0, "selection may not apply a rotation before rendering");
  assert.equal(motion.pending(), false);
  emitted.length = 0;
  motion.observe(move, 0);
  scene.invalidate();
  assert.equal(rotation, 0);
  assert.equal(frames.size, 1);
  tick(16);
  assert.ok(drawn[0] > 0 && drawn[0] < move.yaw);
  motion.observe(move, 55);
  assert.equal(emitted.length, 1, "inference does not apply remainder between rendered frames");
  scene.invalidate();
  assert.equal(frames.size, 1);
  tick(64);
  assert.ok(drawn[1] > drawn[0]);
  motion.reset();
  tick(80);
  assert.equal(drawn[2], drawn[1]);
  assert.equal(frames.size, 0);
  motion.observe(move, 100);
  scene.invalidate();
  hidden = true; motion.reset(); scene.visibilityChanged();
  assert.equal(frames.size, 0);
  hidden = false; scene.visibilityChanged(); tick(200);
  assert.equal(drawn[3], drawn[2]);
});

test("production rotation uses the scene queue and invalidates on loss/visibility rather than camera rAF", () => {
  const camera = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
  const scene = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(camera, /requestAnimationFrame|createSceneGestureMotion/);
  assert.match(camera, /if \(!cursor\?\.grabbed\) resetCallback\.current\?\.\(\)/);
  assert.match(scene, /onGestureReset=\{\(\) => \{ resetLiveHand\.current\(\); \}\}/);
  assert.match(scene, /handMotion\.advance\(performance\.now\(\)\);[\s\S]*renderer\.render\(/);
  assert.match(scene, /if \(document\.hidden\) \{[^}]*handMotion\.reset\(\)/);
});

test("one delayed draw does not catch up an entire observed turn at once", () => {
  const events = [];
  const motion = createSceneGestureMotion(change => events.push(change));
  motion.observe(move, 100);
  assert.equal(motion.advance(180), true);
  assert.equal(events.length, 1);
  assert.ok(Math.abs(Math.hypot(events[0].yaw, events[0].pitch) - .06) < 1e-10);
  assert.ok(Math.abs(events[0].yaw / events[0].pitch - move.yaw / move.pitch) < 1e-10);
  motion.advance(196);
  assert.equal(motion.advance(212), false);
  assert.equal(events.length, 3);
  assert.ok(events.every(e => Math.hypot(e.yaw, e.pitch) <= .06 + 1e-10));
  assert.ok(Math.abs(events.reduce((sum, e) => sum + e.yaw, 0) - move.yaw) < 1e-10);
  assert.ok(Math.abs(events.reduce((sum, e) => sum + e.pitch, 0) - move.pitch) < 1e-10);
});

test("one-clock draw continues a fresh bounded tail and discards it immediately after loss or stale time", () => {
  let pending = null, serial = 0, visible = 0;
  const motion = createSceneGestureMotion(change => { visible += Math.hypot(change.yaw, change.pitch); });
  const scene = createAstralFrameScheduler({
    request: draw => { pending = draw; return ++serial; },
    cancel: () => { pending = null; },
    hidden: () => false, staticFrame: () => !motion.pending(),
  }, now => motion.advance(now));
  const drawAt = now => { const callback = pending; pending = null; callback(now); };

  assert.equal(motion.observe({ ...move, yaw: .26, pitch: .26 }, 0), true);
  scene.invalidate();
  drawAt(90);
  assert.ok(Math.abs(visible - .06) < 1e-10);
  assert.equal(typeof pending, "function");
  const beforeExpiry = visible;
  drawAt(160); // max age; never apply leftover in a late burst.
  assert.equal(visible, beforeExpiry);
  assert.equal(pending, null);

  motion.observe(move, 180);
  scene.invalidate();
  drawAt(260);
  const partlyVisible = visible;
  motion.observe({ ...move, lost: true }, 261);
  drawAt(270);
  assert.equal(visible, partlyVisible);
  assert.equal(pending, null);
});

test("held near-threshold jitter does not generate full rotation steps through detection and drawing", async () => {
  const { createOfflineSceneHandSession } = await import("../src/spatial/offlineSceneHandSession.ts");
  let time = 0, x = .5, opening = .03, visible = 0, selections = 0, queuedFrame = null;
  const motion = createSceneGestureMotion(change => {
    if (change.selection) selections++;
    visible += Math.abs(change.yaw);
  });
  const scene = createAstralFrameScheduler({
    request: draw => { queuedFrame = draw; return time; },
    cancel: () => { queuedFrame = null; },
    hidden: () => false, staticFrame: () => !motion.pending(),
  }, now => motion.advance(now));
  const grab = createLiveSceneGrab(change => {
    if (motion.observe(change, time)) scene.invalidate();
  }, cursor => { if (!cursor?.grabbed) motion.reset(); });
  const detector = createOfflineSceneHandSession({
    allowed: () => true, clock: () => time,
    detect: async () => {
      const points = Array.from({ length: 21 }, () => [x, .5]);
      points[4] = [x - opening / 2, .5]; points[8] = [x + opening / 2, .5];
      return { schema: "aura.offline-hand-observations.v1", hands: [{ confidence: .96, points }] };
    },
    publish: hands => grab.consume(hands),
  });
  const sample = async (now, center, gap = .03) => {
    time = now; x = center; opening = gap;
    assert.equal(await detector.submit({ close() {} }, now), true);
  };
  const drain = now => {
    for (const delay of [16, 32, 48, 64, 80]) {
      const draw = queuedFrame; queuedFrame = null;
      draw?.(now + delay);
    }
  };
  assert.equal(detector.start(), true);
  for (const t of [0, 100, 200]) await sample(t, .5);
  for (const [t, center] of [[300, .5032], [390, .4968], [512, .5032], [607, .4968]]) {
    await sample(t, center);
    drain(t);
  }
  assert.equal(selections, 1);
  assert.ok(Math.abs(visible - .0042) < 1e-8, `total visible angular travel: ${visible}`);
  const before = visible;
  await sample(710, .53);
  drain(710);
  assert.ok(visible - before > .08, "deliberate continuous drag still rotates the scene");
  await sample(820, .55);
  const beforeRelease = visible;
  await sample(910, .55, .12);
  drain(910);
  assert.equal(visible, beforeRelease, "pinch release drops the undrawn tail");
});

test("fine held motion visibly settles within three normal draws without predicting camera movement", async () => {
  const { createOfflineSceneHandSession } = await import("../src/spatial/offlineSceneHandSession.ts");
  let time = 0, x = .5, y = .5, open = .03, yaw = 0, pitch = 0, selections = 0;
  let queued = null, serial = 0;
  const steps = [];
  const motion = createSceneGestureMotion(change => {
    if (change.selection) { selections++; return; }
    steps.push(Math.hypot(change.yaw, change.pitch));
    yaw += change.yaw;
    pitch += change.pitch;
  });
  const scene = createAstralFrameScheduler({
    request: draw => { queued = draw; return ++serial; },
    cancel: () => { queued = null; }, hidden: () => false,
    staticFrame: () => !motion.pending(),
  }, now => motion.advance(now));
  const grab = createLiveSceneGrab(change => {
    if (motion.observe(change, time)) scene.invalidate();
  }, cursor => { if (!cursor?.grabbed) motion.reset(); });
  const detector = createOfflineSceneHandSession({
    allowed: () => true, clock: () => time, cadence: "adaptive-local",
    detect: async () => {
      const points = Array.from({ length: 21 }, () => [x, y]);
      points[4] = [x - open / 2, y]; points[8] = [x + open / 2, y];
      return { schema: "aura.offline-hand-observations.v1", hands: [{ confidence: .96, points }] };
    },
    publish: hands => grab.consume(hands),
  });
  let closed = 0;
  const sample = async (now, centerX, centerY, opening = .03) => {
    time = now; x = centerX; y = centerY; open = opening;
    assert.equal(await detector.submit({ close() { closed++; } }, now), true);
  };
  const tick = time => { const draw = queued; queued = null; draw?.(time); };
  assert.equal(detector.start(), true);
  for (const t of [0, 55, 110]) await sample(t, .5, .5);
  assert.equal(selections, 1);
  await sample(165, .512, .505);
  const target = (.013 - .003) * 3; // same .003 radial grab radius as production
  assert.equal(Math.hypot(yaw, pitch), 0, "inference alone cannot move rendered pose");
  tick(181);
  const first = Math.hypot(yaw, pitch);
  assert.ok(Math.abs(first - .012) < 1e-10, `fine first frame settled ${first} rad`);
  tick(197);
  const second = Math.hypot(yaw, pitch);
  assert.ok(Math.abs(second - .024) < 1e-10, `fine second frame settled ${second} rad`);
  tick(213);
  assert.ok(Math.abs(Math.hypot(yaw, pitch) - target) < 1e-10);
  assert.equal(queued, null, "three normal draws exhausted the bounds, not a lingering queue");
  assert.ok(steps.every(step => step > 0 && step <= .06));
  assert.ok(Math.abs(yaw / pitch - .012 / .005) < 1e-10, "the angular vector retains its observed direction");

  await sample(220, .524, .51);
  tick(236);
  const beforeRelease = [yaw, pitch];
  await sample(275, .524, .51, .12);
  tick(276);
  assert.deepEqual([yaw, pitch], beforeRelease, "pinch release cancels the undrawn tail");
  assert.equal(queued, null);
  assert.equal(closed, 6);
});

test("zero and out-of-order deltas cannot retime the already accepted display motion", () => {
  function frames(extra) {
    const seen = [];
    const motion = createSceneGestureMotion(change => seen.push([change.yaw, change.pitch]));
    motion.observe(move, 100);
    motion.observe(move, 110);
    extra(motion);
    for (const now of [116, 132, 148, 164, 180, 196, 212, 228]) motion.advance(now);
    return seen;
  }
  const reference = frames(() => {});
  assert.deepEqual(frames(motion => {
    motion.observe({ ...move, yaw: 0, pitch: 0 }, 170);
    motion.observe(move, 105);
    motion.advance(108);
  }), reference);
});

test("continuous real detector samples cannot keep undrawn rotation alive through a display stall", async () => {
  const { createOfflineSceneHandSession } = await import("../src/spatial/offlineSceneHandSession.ts");
  let time = 0, center = .5, nextDraw = null, serial = 0, selected = 0;
  const visible = [], discarded = [];
  const motion = createSceneGestureMotion(action => {
    if (action.selection) selected++;
    else visible.push(action.yaw);
  }, (reason, at) => discarded.push([reason, at]));
  const scene = createAstralFrameScheduler({
    request: draw => { nextDraw = draw; return ++serial; },
    cancel: () => { nextDraw = null; },
    hidden: () => false, staticFrame: () => !motion.pending(),
  }, now => motion.advance(now));
  const grab = createLiveSceneGrab(action => {
    if (motion.observe(action, time)) scene.invalidate();
  }, cursor => { if (!cursor?.grabbed) motion.reset(); });
  const detector = createOfflineSceneHandSession({
    allowed: () => true, cadence: "adaptive-local", clock: () => time,
    detect: async () => {
      const points = Array.from({ length: 21 }, () => [center, .5]);
      points[4] = [center - .015, .5]; points[8] = [center + .015, .5];
      return { schema: "aura.offline-hand-observations.v1", hands: [{ confidence: .96, points }] };
    },
    publish: hands => grab.consume(hands),
  });
  assert.equal(detector.start(), true);
  let framesClosed = 0;
  for (const [at, x] of [[0, .5], [55, .5], [110, .5], [165, .53], [220, .56], [275, .59], [330, .62]]) {
    time = at; center = x;
    assert.equal(await detector.submit({ close() { framesClosed++; } }, at), true);
  }
  assert.equal(selected, 1);
  assert.equal(framesClosed, 7);
  assert.equal(serial, 1, "inference never starts a second pending display callback");
  assert.deepEqual(visible, []);
  assert.deepEqual(discarded.filter(([reason]) => reason === "expired"), [["expired", 330]]);
  for (const now of [346, 362, 378, 394, 410]) {
    const draw = nextDraw; nextDraw = null; draw?.(now);
  }
  assert.ok(visible.every(yaw => yaw > 0 && yaw <= .06));
  assert.ok(Math.abs(visible.reduce((sum, yaw) => sum + yaw, 0) - .09) < 1e-10);
  assert.equal(nextDraw, null);
});

test("a draw that resumes after the independent deadline applies no stale blended turn", () => {
  const visible = [];
  const motion = createSceneGestureMotion(change => visible.push(change));
  motion.observe(move, 0);
  motion.observe(move, 55);
  motion.observe(move, 110);
  assert.equal(motion.advance(145), false); // Latest observation alone would still look fresh.
  assert.deepEqual(visible, []);
  assert.equal(motion.observe(move, 165), true);
  assert.equal(motion.advance(181), true);
  assert.ok(visible[0].yaw > 0 && visible[0].yaw <= .06);
});

test("same camera sweep keeps its range at 10 and 18 Hz while drawing bounded continuous steps", async () => {
  const { createOfflineSceneHandSession } = await import("../src/spatial/offlineSceneHandSession.ts");
  async function replay(interval, sensitivity, mirror = false) {
    let time = 0, x = .22, isVisible = true, queued = null, serial = 0, applied = 0;
    const steps = [];
    const motion = createSceneGestureMotion(action => {
      if (action.selection) return;
      applied += action.yaw;
      steps.push({ at: time, angle: Math.hypot(action.yaw, action.pitch) });
    });
    const scene = createAstralFrameScheduler({
      request: draw => { queued = draw; return ++serial; },
      cancel: () => { queued = null; },
      hidden: () => false, staticFrame: () => !motion.pending(),
    }, now => motion.advance(now));
    const grab = createLiveSceneGrab(action => {
      if (motion.observe(action, time)) scene.invalidate();
    }, cursor => { if (!cursor?.grabbed) motion.reset(); }, mirror, sensitivity);
    const detector = createOfflineSceneHandSession({
      allowed: () => true, cadence: "adaptive-local", clock: () => time,
      detect: async () => {
        const points = Array.from({ length: 21 }, () => [x, .5]);
        points[4] = [x - .015, .5]; points[8] = [x + .015, .5];
        return { schema: "aura.offline-hand-observations.v1", hands: isVisible ? [{ confidence: .96, points }] : [] };
      },
      publish: hands => grab.consume(hands),
    });
    let nextDraw = 16;
    const drawThrough = limit => {
      for (; nextDraw < limit; nextDraw += 16) {
        time = nextDraw;
        const callback = queued;
        queued = null;
        callback?.(time);
      }
    };
    const sample = async (now, center) => {
      drawThrough(now);
      time = now; x = center;
      assert.equal(await detector.submit({ close() {} }, now), true);
    };
    assert.equal(detector.start(), true);
    for (const t of [0, 55, 110]) await sample(t, .22);
    // Same 56%-of-camera-width swipe over 1.1 seconds, different accepted cadence.
    for (let t = interval; t <= 1100; t += interval) await sample(110 + t, .22 + .56 * t / 1100);
    drawThrough(1360);
    const sweep = applied;
    assert.ok(steps.every(({ angle }) => angle > 0 && angle <= .06 + 1e-10));
    assert.ok(steps.every(({ at }, i) => i === 0 || at - steps[i - 1].at <= interval + 16));
    await sample(1375, .92);
    drawThrough(1430);
    assert.equal(motion.pending(), true, "there is real, undrawn movement to discard");
    isVisible = false;
    await sample(1430, .92);
    const afterLoss = applied;
    drawThrough(1650);
    assert.equal(applied, afterLoss);
    assert.equal(motion.pending(), false);
    return sweep;
  }

  const standard10 = await replay(100, "standard");
  const standard18 = await replay(55, "standard");
  const wide10 = await replay(100, "wide");
  const wide18 = await replay(55, "wide");
  assert.ok(Math.abs(standard10 - (.56 - .003) * 3) < 1e-8, `10 Hz standard: ${standard10}`);
  assert.ok(Math.abs(standard10 - standard18) < 1e-8);
  assert.ok(Math.abs(wide10 - (.56 - .003) * 4.5) < 1e-8, `10 Hz wide: ${wide10}`);
  assert.ok(Math.abs(wide10 - wide18) < 1e-8);
  assert.ok(Math.abs((await replay(100, "wide", true)) + wide10) < 1e-8);
});
