import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readTaskEventFrame } from "../src/spatial/taskEventProjection.ts";

const frame = { id: "local-event", event: "PlanStepCompleted", source: "agent_executor",
  timestamp: "2026-12-05T14:00:00+00:00", task_id: "selected",
  data: { task_id: "selected", state: "failed", step_id: "raw-step-id", attempts: 2, result: "raw-value" } };

test("browser scope matches exact Core projection and discards all unused data", () => {
  const valid = readTaskEventFrame(JSON.stringify(frame), "selected");
  assert.deepEqual(valid, { id: "local-event", event: "PlanStepCompleted", timestamp: frame.timestamp, task_id: "selected",
    data: { task_id: "selected", state: "failed" } });
  for (const candidate of [
    { ...frame, event: "PermissionGranted" }, { ...frame, task_id: "other" },
    { ...frame, source: "other" }, { ...frame, data: { task_id: "other" } },
    { ...frame, data: undefined, payload: frame.data }, { ...frame, timestamp: "" },
  ]) assert.equal(readTaskEventFrame(JSON.stringify(candidate), "selected"), null);
  assert.equal(readTaskEventFrame("null", "selected"), null);
  assert.equal(readTaskEventFrame(" ".repeat(4097), "selected"), null);
});

test("HUD timeline shows only the current task's vetted Turkish state, not misleading approval counts", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" },
  });
  try {
    const { TaskEventTimeline } = await server.ssrLoadModule("/src/components/TaskEventTimeline.tsx");
    const scoped = readTaskEventFrame(JSON.stringify(frame), "selected");
    const current = renderToStaticMarkup(React.createElement(TaskEventTimeline,
      { taskId: "selected", events: [scoped], connected: true, reconnecting: false }));
    assert.match(current, /Plan adımı sonuçlandı · Başarısız/);
    assert.doesNotMatch(current, /raw|PlanStep|PermissionGranted/);
    const changed = renderToStaticMarkup(React.createElement(TaskEventTimeline,
      { taskId: "next", events: [scoped], connected: false, reconnecting: true }));
    assert.match(changed, /yeniden kuruluyor/);
    assert.doesNotMatch(changed, /Plan adımı/);
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    assert.match(app, /<TaskEventTimeline taskId=\{taskId\} events=\{events\}/);
    assert.doesNotMatch(app, /araştırma olayı · .*yetki olayı/);
  } finally { await server.close(); }
});
