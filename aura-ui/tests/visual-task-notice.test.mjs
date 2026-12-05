import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { visualTaskNotice, visualTaskNoticeText } from "../src/spatial/visualTaskNotice.ts";

const frame = (event, task_id) => ({ id: "event", event, payload: { task_id, secret: "not for HUD" } });
test("HUD task notice ignores absent, stale and unknown events, never returns raw text", () => {
  const events = [null, frame("TaskSucceeded", "A"), frame("TaskFailed", "B"), frame("ApprovalResolved", "A")];
  assert.equal(visualTaskNotice("A", false, events), "succeeded");
  assert.equal(visualTaskNotice("B", false, events), "failed");
  assert.equal(visualTaskNotice("C", false, events), null);
  assert.equal(visualTaskNotice(null, true, events), null);
  assert.equal(visualTaskNotice("A", true, events), "approval");
  assert.doesNotMatch(Object.values(visualTaskNoticeText).join(" "), /secret|not for HUD/);
  assert.equal(visualTaskNotice("A", false, [frame("TaskSucceeded", "A"), ...Array(24).fill({})]), null);
});
test("visual HUD controls opt in separately from existing audio, without actions", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /visualTaskNotices, setVisualTaskNotices\] = useState\(false\)/);
  assert.match(app, /visualTaskNotices\s*\? visualTaskNotice\(taskId, visibleSessionState === "awaiting_approval", events\)/);
  assert.match(app, /checked=\{visualTaskNotices\}\s*onChange=\{event => setVisualTaskNotices\(event.currentTarget.checked\)\}/);
});
