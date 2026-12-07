import test from "node:test";
import assert from "node:assert/strict";
import { createOfflineSceneHandSession, parseOfflineSceneHands } from "../src/spatial/offlineSceneHandSession.ts";

const hand = (confidence = .92) => ({ confidence, points: Array.from({length: 21}, (_, i) => [i / 25, .6]) });
const message = (...hands) => ({ schema: "aura.offline-hand-observations.v1", hands });
const frame = () => ({closed:0, close() {this.closed++;}});

test("only complete, bounded and high-confidence model observations are accepted", () => {
  assert.equal(parseOfflineSceneHands(message(hand(),hand())).length,2);
  assert.deepEqual(parseOfflineSceneHands(message(hand(.79))),[]);
  assert.deepEqual(parseOfflineSceneHands(message(hand(), hand(), hand())),[]);
  assert.deepEqual(parseOfflineSceneHands({...message(hand()), image:"raw pixels"}),[]);
  const broken = hand();
  broken.points[0] = [NaN,.2];
  assert.deepEqual(parseOfflineSceneHands(message(broken)),[]);
  assert.deepEqual(parseOfflineSceneHands(message({ ...hand(), identity:"ignored-person" })),[]);
});

test("inference is inactive until requested, returns only scene points and resets on model loss", async () => {
  let payload = message(hand());
  const output = [];
  const session = createOfflineSceneHandSession({ allowed: () => true, clock: () => 10,
    detect: async () => payload, publish: hands => output.push(hands) });
  assert.equal(await session.submit(frame(),0),false);
  assert.equal(session.start(),true);
  assert.equal(await session.submit(frame(),0),true);
  assert.deepEqual(output[0],[{ confidence:.92,thumb:{x:.16,y:.6},index:{x:.32,y:.6} }]);
  payload = message();
  assert.equal(await session.submit(frame(),90),true);
  assert.deepEqual(output[1],[]);
});

test("slow inference is discarded and scene tracking is reset before a fresh result", async () => {
  let t = 0, delay = 251;
  const output = [];
  const session = createOfflineSceneHandSession({ allowed: () => true, clock: () => t,
    detect: async () => { t += delay; return message(hand()); }, publish: hands => output.push(hands.length) });
  session.start();
  const first = frame();
  assert.equal(await session.submit(first,0),false);
  assert.equal(first.closed,1);
  delay = 1;
  assert.equal(await session.submit(frame(),90),true);
  assert.deepEqual(output,[0,1]);
});

test("pixel preparation and inference share a freshness budget, and a fresh pinch reacquires after the dropped frame", async () => {
  const { createLiveSceneGrab } = await import("../src/spatial/liveSceneHand.ts");
  const { createSceneGestureMotion } = await import("../src/spatial/sceneGestureMotion.ts");
  const { createAstralFrameScheduler } = await import("../src/components/astralFrameScheduler.ts");
  const { readFileSync } = await import("node:fs");
  let time = 0, delay = 8, x = .5, inferred = 0, dropped = 0, queued, angle = 0, picks = 0;
  const motion = createSceneGestureMotion(change => {
    if (change.selection) picks++;
    else angle += change.yaw;
  });
  const scene = createAstralFrameScheduler({
    request: draw => { queued = draw; return 1; }, cancel: () => { queued = null; },
    hidden: () => false, staticFrame: () => !motion.pending(),
  }, now => motion.advance(now));
  const grab = createLiveSceneGrab(change => {
    if (motion.observe(change, time)) scene.invalidate();
  }, cursor => { if (!cursor?.grabbed) motion.reset(); });
  const session = createOfflineSceneHandSession({
    allowed: () => true, clock: () => time, cadence: "adaptive-local",
    detect: async () => {
      inferred++;
      time += delay;
      const snapshot = hand();
      snapshot.points[4] = [x - .015, .5];
      snapshot.points[8] = [x + .015, .5];
      return message(snapshot);
    },
    onSlowFrame: () => dropped++,
    publish: (hands, reason) => reason === "sample" ? grab.consume(hands) : grab.reset(),
  });
  const submit = async (sampledAt, prepare, observedX, expected = true) => {
    const work = frame();
    time = sampledAt + prepare; x = observedX;
    assert.equal(await session.submit(work, Math.round(sampledAt), sampledAt), expected);
    assert.equal(work.closed, 1);
  };
  const drawAt = now => { const draw = queued; queued = null; draw?.(now); };
  assert.equal(session.start(), true);
  for (const t of [0, 60, 120]) await submit(t, 12, .5);
  assert.equal(picks, 1);
  await submit(180, 12, .54);
  drawAt(216);
  const oldPose = angle;
  assert.ok(oldPose > 0);
  delay = 125;
  await submit(240, 126, .8, false);
  assert.equal(dropped, 1);
  drawAt(492);
  assert.equal(angle, oldPose, "old camera sample and undrawn remainder cannot move scene");
  const before = inferred;
  await submit(520, 251, .82, false);
  assert.equal(inferred, before, "already stale pixels avoid spending worker inference");
  assert.equal(dropped, 2);
  delay = 8;
  for (const t of [800, 860, 920]) await submit(t, 12, .8);
  assert.equal(picks, 2);
  assert.equal(angle, oldPose, "reacquired anchor never bridges the old pose gap");
  await submit(980, 12, .83);
  drawAt(1016);
  assert.ok(angle > oldPose, "fresh deliberate movement still rotates");
  const source = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
  assert.match(source, /const sampledAt = performance.now\(\);[\s\S]*sampler.sample\(video\)[\s\S]*detector.submit\(frame, Math.round\(sampledAt\), sampledAt\)/);
});

test("camera timeline reset and resolution change fence the real grab and queued draw", async () => {
  const { createSceneMediaContinuity } = await import("../src/spatial/sceneMediaContinuity.ts");
  const { createLiveSceneGrab } = await import("../src/spatial/liveSceneHand.ts");
  const { createSceneGestureMotion } = await import("../src/spatial/sceneGestureMotion.ts");
  const { createAstralFrameScheduler } = await import("../src/components/astralFrameScheduler.ts");
  const { readFileSync } = await import("node:fs");
  const media = createSceneMediaContinuity();
  let time = 0, angle = 0, queued, selections = 0, center = .5, inferred = 0;
  const motion = createSceneGestureMotion(change => {
    if (change.selection) selections++;
    else angle += change.yaw;
  });
  const scene = createAstralFrameScheduler({
    request: draw => { queued = draw; return 1; }, cancel: () => { queued = null; },
    hidden: () => false, staticFrame: () => !motion.pending(),
  }, now => motion.advance(now));
  const grab = createLiveSceneGrab(change => {
    if (motion.observe(change, time)) scene.invalidate();
  }, cursor => { if (!cursor?.grabbed) motion.reset(); });
  const session = createOfflineSceneHandSession({
    allowed: () => true, clock: () => time, cadence: "adaptive-local",
    detect: async () => {
      inferred++;
      const snapshot = hand();
      snapshot.points[4] = [center - .015, .5];
      snapshot.points[8] = [center + .015, .5];
      return message(snapshot);
    },
    publish: hands => grab.consume(hands),
  });
  assert.equal(session.start(), true);
  let lastFrameTime = -1;
  async function sample(at, mediaTime, x, width = 640) {
    time = at; center = x;
    const duplicate = mediaTime === lastFrameTime;
    const outcome = media.observe({ currentTime: mediaTime, videoWidth: width, videoHeight: 480 });
    if (outcome !== "continuous") grab.reset();
    if (outcome === "invalid") { lastFrameTime = -1; return; }
    if (duplicate) return;
    lastFrameTime = mediaTime;
    const capture = frame();
    assert.equal(await session.submit(capture, at, at), true);
    assert.equal(capture.closed, 1);
  }
  const drawAt = now => { const fire = queued; queued = null; fire?.(now); };
  for (const [at, mediaTime] of [[0, 1], [60, 1.06], [120, 1.12]]) await sample(at, mediaTime, .5);
  assert.equal(selections, 1);
  await sample(180, 1.18, .54);
  drawAt(196);
  const firstPose = angle;
  assert.ok(firstPose > 0);
  await sample(240, .02, .83);
  drawAt(256);
  assert.equal(angle, firstPose, "restart drops both stale tail and the cross-coordinate jump");
  await sample(300, .08, .83);
  await sample(360, .14, .83);
  assert.equal(selections, 2);
  await sample(420, .2, .79);
  drawAt(436);
  const secondPose = angle;
  assert.ok(secondPose < firstPose, "fresh reacquired hand moves normally");
  const before = inferred;
  await sample(480, .2, .1, 960);
  drawAt(496);
  assert.equal(angle, secondPose, "same-time resolution renegotiation resets without repainting stale tail");
  assert.equal(inferred, before, "duplicate and invalid frames never call inference");
  await sample(540, NaN, .1, 0);
  assert.equal(inferred, before);
  for (const [at, mediaTime] of [[600, .38], [660, .44], [720, .5]]) await sample(at, mediaTime, .3, 960);
  assert.equal(selections, 3);
  assert.equal(angle, secondPose);
  await sample(780, .56, .34, 960);
  drawAt(796);
  assert.ok(angle > secondPose);
  const component = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
  assert.match(component, /continuity = media.observe\(video\);[\s\S]*interruptTracking\("source"\);[\s\S]*continuity === "invalid"[\s\S]*sampler.sample\(video\)/);
});
