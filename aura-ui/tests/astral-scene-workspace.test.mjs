import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = file => readFileSync(new URL(file, import.meta.url), "utf8");

test("3B workspace actions stay next to the heading and keep editor drafts intact", () => {
  const app = read("../src/App.tsx");
  const actions = app.match(/role="group" aria-label="Çalışma alanı işlemleri">([\s\S]+?)<\/div>/)?.[1];
  assert.ok(actions);
  assert.match(actions, /disabled=\{blocked\} onClick=\{openComposer\}>\s*Yazı alanına git/);
  assert.match(actions, /onClick=\{closeWorkspace\}>3B çalışma alanını kapat/);
  const close = app.match(/function closeWorkspace\(\) \{([\s\S]*?)\n  \}/)?.[1];
  assert.ok(close);
  assert.match(close, /workspaceFocusRequest.current = "return"[\s\S]*setHologramTarget\(""\)/);
  assert.doesNotMatch(close, /openComposer|setComposerOpen|setComposerMode|setChatDraft|setCommand/);
  assert.match(app, /composerOpen \? writer : composerToggleRef\.current/);
  assert.match(app, /ref=\{workspaceActionsRef\} tabIndex=\{-1\}/);
  assert.doesNotMatch(actions, /setChatDraft|setCommand|requestSubmit|setComposerMode/);
  assert.match(app, /astral-workspace-actions"[\s\S]+?3B çalışma alanını kapat<\/button>[\s\S]+?<DynamicHologram3D ref=\{hologramControls\}/);
  assert.match(app, /<details className="astral-utilities">\s*<summary[^>]*>Diğer paneller<\/summary>[\s\S]+?Görüntü stüdyosu[\s\S]+?Belgeler[\s\S]+?Arayüz kurtarma[\s\S]+?Arka planı sabitle[\s\S]+?<\/details>/);
});

test("model precedes the camera and opt-in measurements in the visual and keyboard order", () => {
  const scene = read("../src/components/DynamicHologram3D.tsx");
  const css = read("../src/astral-hud.css");
  assert.match(scene, /role="group" aria-label="3B görünüm kontrolleri"[\s\S]*className="astral-hologram-viewport"[\s\S]*showCameraControls && <aside[\s\S]*className="astral-card astral-scene-performance"/);
  assert.match(scene, /astral-scene-performance" onToggle=[\s\S]*!event.currentTarget.open && discardDrawSample\(\)/);
  assert.match(css, /\.astral-stage-projection \.astral-hologram-viewport \{ height:clamp\(340px,56dvh,680px\); \}/);
  assert.match(css, /@media \(max-width:1070px\) \{ \.astral-scene-layout-with-camera \{ grid-template-columns:minmax\(0,1fr\); \} \}/);
  assert.doesNotMatch(css, /\.astral-scene-camera \{ grid-row:1/);
  assert.match(css, /prefers-reduced-motion:reduce[\s\S]*animation:none!important; transition:none!important/);
});
