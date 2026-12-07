import assert from "node:assert/strict";
import { changeToyRobot } from "../src/components/toyRobotDesign.ts";
import { stageVoiceReview } from "../src/voice/reviewTranscript.ts";
import { sceneFileSubmitFixture } from "./unsupported-scene-file-evidence.mjs";

const initial = () => {
  const robot = changeToyRobot(null, { kind: "new", color: "sarı" });
  return changeToyRobot(robot, { kind: "set-shoulder-angle", partId: "toy.arm.left", angleDegrees: 20 });
};
export function checkToyArmAmbiguity() {
  const history = initial();
  const original = JSON.stringify(history);
  const plain = sceneFileSubmitFixture(history);
  plain.submit("Onu uzat.");
  const answer = plain.read();
  assert.match(answer.status, /Sol kolu mu, sağ kolu mu kastettin\? Ne kadar değişmesini istiyorsun\?/u);
  assert.match(answer.status, /henüz düzenlenemiyor; model değişmedi\./u);
  assert.equal(answer.command, "");
  assert.equal(plain.robot().history, history);
  assert.deepEqual(answer.forwarded, []);
  const reviewed = sceneFileSubmitFixture(history);
  assert.equal(reviewed.review(stageVoiceReview(null, "Onu uzak", "microphone"), "Onu uzat."), true);
  assert.equal(reviewed.read().status, "");
  reviewed.submit();
  assert.deepEqual(reviewed.read(), answer);
  assert.equal(reviewed.robot().history, history);

  // A previous angle-selection prompt cannot apply an unrelated length request.
  plain.submit("Kolu otuz derece kaldır.");
  assert.equal(plain.robot().pending.question.angleDegrees, 30);
  plain.submit("Aura, bunu biraz kısalt.");
  assert.equal(plain.robot().pending, null);
  assert.equal(plain.robot().armQuestion, null);
  plain.submit("Sağ kolu seç.");
  assert.match(plain.read().status, /Etkin kol seçimi yok/u);
  assert.equal(plain.robot().history, history);
  assert.equal(JSON.stringify(history), original);
  assert.deepEqual(plain.read().forwarded, []);
  plain.submit("Sağ kolu uzat.");
  assert.equal(plain.read().status, "Bu taslakta kol uzunluğu henüz düzenlenemiyor; model değişmedi.");
  plain.scope({ drawer: true });
  plain.submit("Onu uzat.");
  assert.match(plain.read().status, /önce 3B sahneye dön/u);
  assert.deepEqual(plain.read().forwarded, []);

  // The pronoun alone must not hijack a different workspace or the chat channel.
  const otherModel = sceneFileSubmitFixture(history);
  otherModel.scope({ hologramModelId: "lamp-v1" });
  otherModel.submit("Onu uzat.");
  assert.deepEqual(otherModel.read().forwarded, ["Onu uzat."]);
  const chat = sceneFileSubmitFixture(history);
  chat.submitChat("Onu uzat.");
  assert.deepEqual(chat.read().chat, ["Onu uzat."]);
  assert.deepEqual(chat.read().forwarded, []);
  return {
    askedForPartAndAmount: true, armLengthSupported: false, armAngles: [20, 0],
    historyUnchanged: true, staleArmChoiceRejected: true, correctedReviewMatches: true,
    scopedToToyTask: true, forwardedToCore: answer.forwarded.length,
  };
}
