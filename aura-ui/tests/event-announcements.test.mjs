import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { readTaskEventFrame } from "../src/spatial/taskEventProjection.ts";
import { isVoiceQuietHour, taskVoiceNotice } from "../src/voice/eventAnnouncements.ts";
const now = Date.parse("2026-01-03T11:30:00Z");
const wire = { event: "TaskSucceeded", id: "1", source: "agent_executor", task_id: "active",
  data: { task_id: "active" }, timestamp: new Date(now - 1000).toISOString() };
const base = readTaskEventFrame(JSON.stringify(wire), "active");
test("announces only scoped, fresh terminal events without payload details", () => {
  assert.deepEqual(taskVoiceNotice(base, "active", now - 60_000, now), {
    key: "terminal:active", text: "AURA: arka plan görevi tamamlandı.",
  });
  assert.equal(taskVoiceNotice({ ...base, data: { task_id: "other" } }, "active", 0, now), null);
  assert.equal(taskVoiceNotice(base, "other", now - 60_000, now), null);
  assert.equal(taskVoiceNotice(base, "active", now, now), null);
  assert.equal(taskVoiceNotice({ ...base, timestamp: "" }, "active", 0, now), null);
  assert.equal(taskVoiceNotice({ ...base, event: "ToolCalled" }, "active", 0, now), null);
});
test("quiet hours wrap around midnight", () => {
  assert.deepEqual([7, 8, 21, 22, 0].map(isVoiceQuietHour), [true, false, false, true, true]);
});

test("service notices need a fresh exact code and contain no provider data", async () => {
  const { parseOperationalNotice, operationalVoiceNotice } = await import("../src/voice/eventAnnouncements.ts");
  const warning = parseOperationalNotice("service_failed", new Date(now - 1000).toISOString());
  assert.equal(operationalVoiceNotice(warning, now - 60_000, now).text,
    "AURA: bir yerel servis hata bildirdi. Sistem panelini incele.");
  assert.equal(operationalVoiceNotice(warning, now, now), null);
  assert.equal(parseOperationalNotice("private", new Date(now).toISOString()), null);
});

test("research completion notices require a recent post-opt-in timestamp and carry only a fixed phrase", async () => {
  const { researchVoiceNotice } = await import("../src/voice/eventAnnouncements.ts");
  const item = { code: "research_completed", notice_id: "abcd".repeat(8), created_ms: now - 1000, payload: "private" };
  assert.deepEqual(researchVoiceNotice(item, now - 2000, now),
    { key: "research:" + item.notice_id, text: "AURA: araştırma tamamlandı." });
  assert.equal(researchVoiceNotice(item, now, now), null);
  assert.equal(researchVoiceNotice({ ...item, created_ms: now - 16000 }, now - 20000, now), null);
  assert.equal(researchVoiceNotice({ ...item, code: "unknown" }, now - 2000, now), null);
});

test("queued notices wake at the cooldown boundary only before expiration", async () => {
  const { announcementWakeDelay } = await import("../src/voice/eventAnnouncements.ts");
  assert.equal(announcementWakeDelay(125_000, 100_000, 136_000), 5_000);
  assert.equal(announcementWakeDelay(130_000, 100_000, 136_000), 0);
  assert.equal(announcementWakeDelay(125_000, 100_000, 129_000), null);
  assert.equal(announcementWakeDelay(137_000, 100_000, 136_000), null);
});

test("voice notice retries within its deadline and rechecks policy at actual playback start", () => {
  const source = readFileSync(new URL("../src/voice/useEventAnnouncements.ts", import.meta.url), "utf8");
  assert.match(source, /announcementWakeDelay\(now, run.lastStarted, candidate.expires\)/);
  assert.match(source, /return \(\) => window.clearTimeout\(timer\)/);
  assert.match(source, /Date.now\(\) <= candidate.expires/);
  assert.match(source, /run.awaitingApproval\)/);
  assert.match(source, /if \(!valid\(\)\) throw new DOMException/);
});
