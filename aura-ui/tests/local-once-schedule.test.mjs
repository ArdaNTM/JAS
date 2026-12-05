import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { previewScheduleDraft } from "../src/automation/localScheduleDraft.ts";
const one = {job:"daily-summary", frequency:"once", zone:"Europe/Berlin", time:"02:30", date:"2026-03-29"};

test("single-date preview handles skipped clocks, exact local day and rejects overflowed dates", () => {
  const now = Date.parse("2026-03-28T17:00:00Z");
  const gap = previewScheduleDraft(one, now);
  assert.deepEqual(gap.dates, []);
  assert.deepEqual(gap.skippedLocal, ["2026-03-29 02:30"]);
  assert.deepEqual(previewScheduleDraft({...one,time:"03:30"}, now).dates.map(d => d.atUtc), ["2026-03-29T01:30:00.000Z"]);
  assert.throws(() => previewScheduleDraft({...one, date:"2026-03-32"}, now));
  assert.throws(() => previewScheduleDraft({...one, date:"2026-04-31"}, now));
  assert.throws(() => previewScheduleDraft({...one, date:"2026-05-04"}, now));
  assert.throws(() => previewScheduleDraft({...one, date:"2026-03-28"}, now), /gelecekte/);
});

test("actual scheduling panel exposes single-date option, still no runner before explicit preview/start", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType:"custom", esbuild:{ jsx:"automatic" },
  });
  try {
    const { default: Panel } = await server.ssrLoadModule("/src/components/ScheduleDraftPreview.tsx");
    const html = renderToStaticMarkup(React.createElement(Panel, { reminder: {next:null, error:"", start:() => assert.fail(), stop:() => assert.fail()} }));
    assert.match(html, /<option value="once">Bir kez<\/option>/);
    assert.doesNotMatch(html, /Bu oturumda hatırlat/);
    const source = readFileSync(new URL("../src/components/ScheduleDraftPreview.tsx", import.meta.url), "utf8");
    assert.match(source, /frequency === "once" && <label[^>]*>Hatırlatma tarihi[\s\S]*?type="date"/);
    assert.match(source, /result.dates.length > 0 && !reminder.next[\s\S]*?onClick=\{\(\) => reminder.start\(\{ job, frequency, zone, time, weekday, date \}\)\}/);
  } finally { await server.close(); }
});
