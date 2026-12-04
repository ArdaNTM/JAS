import test from "node:test";
import assert from "node:assert/strict";
import { createSceneDetectorSession } from "../src/spatial/sceneDetectorSession.ts";

const frame = () => ({closed:0,close() { this.closed++; }});
const hand = {confidence:.95,points:Array(21).fill({x:.5,y:.5})};
function setup(detect) {
  const output = [];
  let allowed = true;
  const session = createSceneDetectorSession({allowed:()=>allowed,detect,publish:hands=>output.push(hands.length)});
  return {session,output,hide:()=>{allowed=false;}};
}
test("explicit scene activation, rate limit and track gap", async () => {
  const {session,output} = setup(async () => [hand]);
  const closed = frame();
  assert.equal(await session.submit(closed,0),false);
  assert.equal(closed.closed,1);
  assert.equal(session.start(),true);
  assert.equal(await session.submit(frame(),0),true);
  assert.equal(await session.submit(frame(),40),false);
  assert.equal(await session.submit(frame(),300),true);
  assert.deepEqual(output,[1,0,1]);
});
test("no in-flight queue; abort suppresses late results and closes frames exactly once", async () => {
  let signal, finish;
  const {session,output} = setup((_frame,_time,value) => {
    signal = value;
    return new Promise(resolve=>{finish=resolve;});
  });
  const first = frame(), second = frame();
  session.start();
  const running = session.submit(first,0);
  assert.equal(await session.submit(second,200),false);
  assert.equal(second.closed,1);
  session.stop();
  assert.equal(signal.aborted,true);
  finish([hand]);
  assert.equal(await running,false);
  assert.equal(first.closed,1);
  assert.equal(session.start(),false);
  assert.deepEqual(output,[]);
});
test("hiding the scene suppresses results and detector failure stops the session", async () => {
  let finish;
  const hidden = setup(() => new Promise(resolve => {finish=resolve;}));
  hidden.session.start();
  const running = hidden.session.submit(frame(),0);
  hidden.hide();
  finish([hand]);
  assert.equal(await running,false);
  assert.deepEqual(hidden.output,[]);
  const failed = setup(async()=>{throw new Error("offline detector unavailable");});
  failed.session.start();
  assert.equal(await failed.session.submit(frame(),0),false);
  assert.deepEqual(failed.output,[0]);
  assert.equal(failed.session.start(),false);
});
