import assert from "node:assert/strict";
import test from "node:test";
import { isVoiceQuietHour, taskVoiceNotice } from "../src/voice/eventAnnouncements.ts";
const now = Date.parse("2026-01-03T11:30:00Z");
const base = { event: "TaskSucceeded", id: "1", payload: { task_id: "active", text: "private" }, timestamp: new Date(now - 1000).toISOString() };
test("announces only scoped, fresh terminal events without payload details", () => {
  assert.deepEqual(taskVoiceNotice(base, "active", now - 60_000, now), {
    key: "terminal:active", text: "AURA: arka plan görevi tamamlandı.",
  });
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
