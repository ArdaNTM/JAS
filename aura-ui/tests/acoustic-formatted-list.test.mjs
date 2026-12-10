import test from "node:test";
import assert from "node:assert/strict";
import {
  completedAcousticSpeech, finishVoiceAtLimit as limits, firstStreamSpeech, normalizeSpeechText,
} from "../src/voice/replySpeechSelection.mjs";

const first = "Önce kâğıdı katla.";
const tail = "İkinci kenarı hizala.";
const select = value => firstStreamSpeech(value, true, true);
const shapes = [["-", "-"], ["+", "+"], ["1.", "2."], ["1)", "2)"]];

for (const [marker, next] of shapes) {
  test("exact Turkish first sentence from a witnessed " + marker + " list", () => {
    for (const delimiter of ["\n", "\r\n"]) {
      for (const emphasized of [false, true]) {
        const renderedTail = emphasized ? "**" + tail + "**" : tail;
        const row = "\r\n  " + marker + " **" + first + "**\t" + delimiter;
        const premature = row + "  " + next + " " + (emphasized ? "**" : "");
        assert.equal(select(premature), null);
        const boundary = premature + tail[0];
        assert.deepEqual(select(boundary), { text: first, consumed: row.length });
        const complete = row + "  " + next + " " + renderedTail;
        assert.deepEqual(completedAcousticSpeech(complete), [first, tail]);
        assert.equal(normalizeSpeechText(complete.slice(row.length)), tail);
        assert.equal(firstStreamSpeech(complete, true), null, "ordinary typed selection does not use this proof");
      }
    }
  });
}

test("unbalanced emphasis, a quote, code or ambiguous list peer stays uncommitted", () => {
  for (const value of [
    "- **" + first + "*\r\n- İ", "- **" + first + "**\r- İ", "- **" + first + "**\n+ İ",
    "- **" + first + "**\n - İ", "    - **" + first + "**\n    - İ", "- **" + first + "**\n- ***İ",
    "1. **" + first + "**\n3. İ", "1. **" + first + "**\n2) İ", "1. **" + first + "**\n2.5 İ",
    "8) **" + first + "**\n9) İ", '1. **"Önce kâğıdı katla."**\n2. İ',
    "1. **Önce \u0060kâğıdı\u0060 katla.**\n2. İ", "1. **Önce buraya https://example.invalid İlave.**\n2. İ",
    "1. **" + first + " Sonra bak.**\n2. İ", "1. **Dr.**\n2. İ", "1. **Önce ölçüyü al**\n2. İ",
  ]) assert.equal(select(value), null, value);
});

test("plain list and ordered telephone or decimal sentences retain their prior guards", () => {
  assert.deepEqual(select("- İlk metin hazır. "), { text: "İlk metin hazır.", consumed: 19 });
  assert.equal(select("Ölçü 1.25"), null);
  assert.equal(select("Sıra 12. "), null);
  assert.deepEqual(completedAcousticSpeech("1. " + first), [first]);
});

test("acoustic yes or no may be emphatic without waiting for its separate explanation", () => {
  for (const raw of ["Evet!", "Hayır!", "EVET!", "HAYIR!"]) {
    assert.equal(firstStreamSpeech(raw, true, true), null, "must have a witnessed speech boundary");
    assert.equal(firstStreamSpeech(raw + " ", true, false), null, "legacy first-sentence behavior is unchanged");
    assert.equal(firstStreamSpeech(raw + " ", false, true), null, "acoustic permission alone is insufficient");
    assert.deepEqual(firstStreamSpeech(raw + " ", true, true), { text: raw, consumed: raw.length + 1 });
    assert.deepEqual(completedAcousticSpeech(raw + " " + tail), [raw, tail]);
  }
  for (const raw of ["Evet?", "Evet!!", "Evet!?", "Evet…", "- Evet!", "**Evet!**", "1. Evet!", "Evet!çekincem"]) {
    assert.equal(firstStreamSpeech(raw + " ", true, true), null, raw);
  }
  const raw = "Hayır! Devamı yarım kalmış";
  assert.deepEqual(limits(raw, 0, true), { completePrefix: "Hayır!", segments: ["Hayır!"] });
  assert.deepEqual(limits(raw), { completePrefix: "", segments: [] });
});
