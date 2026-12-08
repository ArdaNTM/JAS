import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");

test("the HUD and the crest share a closed-by-default text panel", () => {
  assert.match(app, /\[composerOpen, setComposerOpen\] = useState\(false\)/);
  assert.match(app, /aria-expanded=\{composerOpen\} aria-controls="aura-text-panel"/);
  assert.match(app, /id="aura-text-panel"[^\n]*hidden=\{!composerOpen\}/);
  assert.match(app, /onFocusComposer=\{openComposerFrom\}/);
  assert.match(app, /event\.key !== "Escape" \|\| event\.nativeEvent\.isComposing/);
});

test("capture controls stay outside the disclosure and jobs still use explicit submit", () => {
  assert.match(app, /<\/section>\s+\{composerOpen && !capture && <div className="astral-chips" role="group" aria-label="Yerel mikrofon başlatma seçenekleri">[\s\S]*?<OneWayRecordControl/);
  const start = app.indexOf("  function openComposer()");
  const end = app.indexOf("  function prepareTaskDraft(", start);
  assert.ok(start >= 0 && end > start);
  const functions = app.slice(start, end);
  assert.doesNotMatch(functions, /setChatDraft|setCommand|handleSubmit|getUserMedia|\.start\(/);
});

test("home puts local draft imports behind task mode; active scene controls stay outside", () => {
  const panelStart = app.indexOf('id="aura-text-panel"');
  const panelEnd = app.indexOf('aria-label="Yerel mikrofon başlatma seçenekleri"', panelStart);
  const panel = app.slice(panelStart, panelEnd);
  assert.match(panel, /!hologramTarget && <section className="astral-local-projects"/);
  assert.match(panel, /aria-label="Yerel 3B taslakları" hidden=\{composerMode !== "task"\}/);
  assert.match(panel, /<LocalToyRobotProject history=\{null\}.*onOpen=\{openToyRobotProject\}/);
  assert.match(panel, /<LocalLampProject history=\{null\}.*onApply=\{openLampProject\}/);
  const footer = app.slice(app.indexOf('<footer className="astral-bottom">'), panelStart);
  assert.match(footer, /hologramTarget && hologramModelId === "toy-robot-v1" && toyRobotHistory/);
  assert.match(footer, /hologramTarget && hologramModelId === "lamp-v1" && lampHistory/);
  assert.doesNotMatch(footer, /<Local(?:ToyRobot|Lamp)Project history=\{null\}/);
});

test("the disappearing crest action passes its persistent return-focus target for voice settings", () => {
  const crest = readFileSync(new URL("../src/components/AstralCore.tsx", import.meta.url), "utf8");
  assert.match(crest, /setSurface\("closed"\);\s+onOpenVoice\(toggle.current\)/);
  assert.match(app, /onOpenVoice=\{opener => showDrawer\("voice", opener\)\}/);
  const restore = app.match(/if \(drawer\) return;\n    const opener = drawerReturnFocus.current;([\s\S]*?)\}, \[drawer\]/)?.[1];
  assert.ok(restore);
  assert.match(restore, /restoreAstralDisclosureFocus\(opener\)/);
  assert.doesNotMatch(restore, /openComposer|setComposerMode|\.start\(/);
});
