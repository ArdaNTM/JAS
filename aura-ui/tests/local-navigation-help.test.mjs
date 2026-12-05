import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { HUD_SHORTCUT_LABELS, voiceHudShortcut } from "../src/voice/reviewTranscript.ts";

test("the same exact Turkish commands include local agenda with strict boundaries", () => {
  for (const [id, label] of Object.entries(HUD_SHORTCUT_LABELS)) {
    assert.equal(voiceHudShortcut(label), id);
    assert.equal(voiceHudShortcut("AURA, " + label.toLocaleUpperCase("tr-TR") + "!"), id);
    assert.equal(voiceHudShortcut(label + " ve gönder"), null);
  }
  for (const value of ["Ajandamı gösterme", "Ana ekrana\ndön", "Yetenek merkezini aç\r\nSistem durumunu göster",
    "Ajandamı göster." + " ".repeat(120)]) assert.equal(voiceHudShortcut(value), null);
});

test("production no-device help and voice review render the same Turkish agenda route", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Help } = await server.ssrLoadModule("/src/components/LocalNavigationHelp.tsx");
    const { default: Review } = await server.ssrLoadModule("/src/components/VoiceTranscriptReview.tsx");
    const help = renderToStaticMarkup(createElement(Help));
    for (const label of Object.values(HUD_SHORTCUT_LABELS)) assert.ok(help.includes(label));
    assert.match(help, /Görev \/ 3B[\s\S]*Yerel kısayolu aç/);
    const review = text => renderToStaticMarkup(createElement(Review, {
      pending: { text, source: "microphone" }, blocked: false, chatDraft: "", taskDraft: "",
    }));
    assert.match(review("Ajandamı göster"), /Yerel kısayol: Ajandamı göster/);
    assert.doesNotMatch(review("Ajandamı göster ve dosya aç"), /Yerel kısayol:/);
  } finally { await server.close(); }
});

test("typed task submits the local route before the general pipeline, and voice shares the route", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /sendConversation\(text\);\s*return;\s*}\s*setVoiceTaskDraft\(false\);\s*const navigation = voiceHudShortcut\(text\);\s*if \(navigation\) \{\s*navigateHudShortcut\(navigation\);\s*setCommand\(""\);\s*return;/);
  assert.match(app, /case "agenda":\s*showDrawer\("agenda"\)/);
  assert.match(app, /if \(!voiceReview \|\| blocked\) return;\s*navigateHudShortcut\(shortcut\);\s*setVoiceReview\(null\)/);
  assert.match(app, /localNavigationDraft \? "Yerel kısayolu aç"/);
});
