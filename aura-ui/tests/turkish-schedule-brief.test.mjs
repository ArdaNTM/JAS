import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseTurkishScheduleBrief } from "../src/automation/turkishScheduleBrief.ts";
import { previewScheduleDraft } from "../src/automation/localScheduleDraft.ts";
const at = value => Date.parse(value);

test("Turkish date uses selected civil day at midnight, not UTC or 24-hour addition", () => {
  const spoken = "YARIN SAAT 09:00’DA GÜNLÜK ÖZETİ HATIRLAT.";
  const now = at("2026-03-28T23:10:00Z");
  const berlin = parseTurkishScheduleBrief(spoken, "Europe/Berlin", now);
  const utc = parseTurkishScheduleBrief(spoken, "UTC", now);
  assert.deepEqual(berlin, { kind:"ready", draft:{ job:"daily-summary", frequency:"once", time:"09:00", zone:"Europe/Berlin", date:"2026-03-30" } });
  assert.equal(utc.draft.date, "2026-03-29");
  assert.equal(previewScheduleDraft(berlin.draft, now).dates[0].atUtc, "2026-03-30T07:00:00.000Z");
  const gap = parseTurkishScheduleBrief("Yarın 02:30'da günlük özeti hatırlat", "Europe/Berlin", at("2026-03-28T20:00:00Z"));
  assert.deepEqual(previewScheduleDraft(gap.draft, at("2026-03-28T20:00:00Z")).skippedLocal, ["2026-03-29 02:30"]);
});

test("boundary returns no draft for vague/unsupported language, timezone or malformed clock", () => {
  const now = at("2026-12-05T12:00:00Z");
  assert.equal(parseTurkishScheduleBrief("Bugün saat 13:15’te günlük özeti hatırlat", "", now).kind, "choose-zone");
  assert.equal(parseTurkishScheduleBrief("Bugün saat 13:15’te günlük özeti hatırlat", "UTC", Infinity).kind, "invalid-clock");
  for (const bad of ["Yarın öğleden sonra hatırlat", "Yarın 24:00'da günlük özeti hatırlat", "her sabah 18:00'da günlük özeti hatırlat",
    "bugün 17:30’da disk alanını kontrol etmeyi hatırlat ve kur", "her gün 09:00’da\ngünlük özeti hatırlat", " ".repeat(121)]) {
    assert.equal(parseTurkishScheduleBrief(bad,"UTC",now).kind,"unsupported");
  }
  assert.deepEqual(parseTurkishScheduleBrief("Hafta içi 08:45’te disk alanını kontrol etmeyi hatırlat!", "Europe/Istanbul", now).draft,
    {job:"disk-reminder", frequency:"weekdays", zone:"Europe/Istanbul", time:"08:45"});
  assert.equal(parseTurkishScheduleBrief("Her sabah 09:00’da günlük özeti hatırlat", "UTC", now).draft.frequency, "daily");
});

test("actual scheduling panel renders edit and preview separately, with no start action before preview", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile:false,
    server:{middlewareMode:true,ws:false}, appType:"custom", esbuild:{jsx:"automatic"},
  });
  try {
    const { default: Panel } = await server.ssrLoadModule("/src/components/ScheduleDraftPreview.tsx");
    const html = renderToStaticMarkup(React.createElement(Panel, { reminder:{next:null,error:"",start:() => assert.fail()} }));
    assert.match(html, /Türkçe hatırlatma cümlesi[\s\S]+Alanları cümleden doldur[\s\S]+Tarihleri önizle/);
    assert.doesNotMatch(html, /Bu oturumda hatırlat/);
    const source = readFileSync(new URL("../src/components/ScheduleDraftPreview.tsx", import.meta.url), "utf8");
    const fill = source.slice(source.indexOf("function fillBrief"), source.indexOf("function show()"));
    assert.match(fill, /reset\(\);[\s\S]+setJob\(draft.job\)[\s\S]+setDate/);
    assert.doesNotMatch(fill, /reminder\.start|previewScheduleDraft|setResult/);
  } finally { await server.close(); }
});
