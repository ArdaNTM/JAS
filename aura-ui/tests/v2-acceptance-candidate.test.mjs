import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appendReviewedText, stageVoiceReview } from "../src/voice/reviewTranscript.ts";
import { createSingleTranscriptJob } from "../src/voice/singleTranscriptJob.ts";
import { changeToyRobot, parseToyRobotDesign, toyRobotTitle } from "../src/components/toyRobotDesign.ts";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";

test("corrected synthetic voice draft and typed Turkish build the same local scene on submit", () => {
  const spoken = stageVoiceReview(null, "Bir mavi oyuncak robut tasarla", "microphone");
  assert.ok(spoken);
  const reviewed = spoken.text.replace("robut", "robot");
  const typed = "Bir mavi oyuncak robot tasarla";
  const draft = appendReviewedText("", reviewed);
  assert.equal(draft, typed);
  const describe = text => {
    const history = changeToyRobot(null, parseToyRobotDesign(text));
    const mesh = makeCreativeScene("toy-robot-v1", toyRobotTitle(history.current));
    return { design: history.current, color: mesh.getObjectByName("Gövde").children[0].material.color.getHex() };
  };
  assert.deepEqual(describe(draft), describe(typed));
  const jobs = createSingleTranscriptJob();
  const stopped = jobs.start();
  jobs.cancel();
  assert.equal(stopped.current(), false);
  assert.equal(stopped.signal.aborted, true);
});

test("HUD keeps voice stop, scene controls and drawer entry on the same candidate", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /onClick=\{voice.cancelTranscription\}/);
  assert.match(app, /onClick=\{\(\) => adjustOpenLampShade\(10\)\}/);
  assert.match(app, /setHologramModelId\("toy-robot-v1"\)/);
  assert.match(app, /<SystemDrawer open=\{drawer\}/);
});
