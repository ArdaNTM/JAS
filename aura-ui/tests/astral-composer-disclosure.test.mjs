import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");

test("the HUD and the crest share a closed-by-default text panel", () => {
  assert.match(app, /\[composerOpen, setComposerOpen\] = useState\(false\)/);
  assert.match(app, /aria-expanded=\{composerOpen\} aria-controls="aura-text-panel"/);
  assert.match(app, /id="aura-text-panel"[^\n]*hidden=\{!composerOpen\}/);
  assert.match(app, /onFocusComposer=\{openComposer\}/);
  assert.match(app, /event\.key !== "Escape" \|\| event\.nativeEvent\.isComposing/);
});

test("capture controls stay outside the disclosure and jobs still use explicit submit", () => {
  assert.match(app, /<\/section>\s+<div className="astral-chips" role="group" aria-label="Yerel mikrofon denetimleri"\s+hidden=\{!composerOpen && !micCapturing && !continuousMicBusy\}>[\s\S]*?<OneWayRecordControl/);
  const functions = app.slice(app.indexOf("  function openComposer()"), app.indexOf("  }, [composerOpen]);"));
  assert.doesNotMatch(functions, /setChatDraft|setCommand|handleSubmit|getUserMedia|\.start\(/);
});
