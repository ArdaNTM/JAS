import test from "node:test";
import assert from "node:assert/strict";
import { playLocalReplay } from "../src/voice/replayPipeline.ts";

function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}
const turn = () => new Promise(resolve => setImmediate(resolve));

test("next local synthesis overlaps scheduled playback by exactly one chunk and preserves playback order", async () => {
  const loads = [deferred(), deferred(), deferred()];
  const audio = [deferred(), deferred(), deferred()];
  const events = [];
  const starts = [];
  const run = playLocalReplay(["ilk", "ikinci", "son"], text => {
    const index = ["ilk", "ikinci", "son"].indexOf(text);
    events.push("istek:" + text);
    return loads[index].promise;
  }, (index, scheduled) => {
    starts[index] = scheduled;
    events.push("çal:" + index);
    return audio[index].promise;
  }, () => true);

  await turn();
  assert.deepEqual(events, ["istek:ilk"]);
  loads[0].resolve(0); await turn();
  assert.deepEqual(events, ["istek:ilk", "çal:0"]);
  starts[0](); starts[0](); await turn();
  assert.deepEqual(events, ["istek:ilk", "çal:0", "istek:ikinci"]);
  loads[1].resolve(1); await turn();
  assert.equal(events.at(-1), "istek:ikinci");
  audio[0].resolve(); await turn();
  assert.equal(events.at(-1), "çal:1");
  starts[1](); await turn();
  assert.equal(events.at(-1), "istek:son");
  audio[1].resolve(); await turn();
  assert.equal(events.at(-1), "istek:son");
  loads[2].resolve(2); await turn();
  starts[2](); audio[2].resolve(); await run;
  assert.deepEqual(events, ["istek:ilk", "çal:0", "istek:ikinci", "çal:1", "istek:son", "çal:2"]);
});

test("cancel fences queued and in-flight work, so neither the next nor a late third buffer plays", async () => {
  for (const queued of [true, false]) {
    const prepared = deferred(), playing = deferred();
    let active = true;
    const fetched = [], played = [];
    let next;
    const run = playLocalReplay(["ilk", "ikinci", "son"], async text => {
      fetched.push(text);
      if (text === "ilk") return text;
      return prepared.promise;
    }, (audio, scheduled) => { played.push(audio); next = scheduled; return playing.promise; }, () => active);
    await turn();
    assert.deepEqual(played, ["ilk"]);
    next();
    if (!queued) await turn();
    active = false;
    playing.resolve();
    prepared.resolve("ikinci");
    await run;
    assert.deepEqual(fetched, queued ? ["ilk"] : ["ilk", "ikinci"]);
    assert.deepEqual(played, ["ilk"]);
  }
});

test("a prefetched failure is handled without cutting off the current buffer or sending more requests", async () => {
  const playing = deferred();
  const fetched = [], played = [];
  const run = playLocalReplay(["ilk", "ikinci", "son"], async text => {
    fetched.push(text);
    if (text === "ikinci") throw Error("Yerel ses yanıt vermedi");
    return text;
  }, (audio, scheduled) => { played.push(audio); scheduled(); return playing.promise; }, () => true);
  let settled = false;
  const failed = assert.rejects(run, /Yerel ses yanıt vermedi/).then(() => { settled = true; });
  await turn();
  assert.equal(settled, false);
  assert.deepEqual(fetched, ["ilk", "ikinci"]);
  playing.resolve(); await failed;
  assert.deepEqual(played, ["ilk"]);
  assert.deepEqual(fetched, ["ilk", "ikinci"]);
});

test("explicit retry after a prefetched failure resumes at the first uncompleted section", async () => {
  const chapters = ["Önceki bölüm", "Orta bölüm", "Son bölüm"];
  const spoken = [];
  let completed = 0, allowSecond = false;
  const synth = async text => {
    if (text === chapters[1] && !allowSecond) throw Error("Yerel sentez hatası");
    return text;
  };
  const play = async (text, started) => { started(); spoken.push(text); };
  await assert.rejects(playLocalReplay(chapters, synth, play, () => true, count => { completed = count; }), /Yerel sentez hatası/);
  assert.equal(completed, 1);
  assert.deepEqual(spoken, [chapters[0]]);
  allowSecond = true;
  await playLocalReplay(chapters.slice(completed), synth, play, () => true);
  assert.deepEqual(spoken, chapters);
});

test("cancel while a chapter is playing does not count it as completed", async () => {
  const finished = deferred();
  let active = true;
  const done = [];
  const job = playLocalReplay(["Bölüm"], async text => text, () => finished.promise, () => active, count => done.push(count));
  await turn();
  active = false;
  finished.resolve();
  await job;
  assert.deepEqual(done, []);
});
