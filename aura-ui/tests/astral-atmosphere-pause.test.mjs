import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

test("ambient pause is session-only and limited to decorative background elements", () => {
  const app = read("App.tsx"), atmosphere = read("components/AstralAtmosphere.tsx"), css = read("astral-hud.css");
  assert.match(app, /\[ambientPaused, setAmbientPaused\] = useState\(false\)/);
  assert.match(app, /<AstralAtmosphere paused=\{ambientPaused\} \/>/);
  assert.match(app, /aria-pressed=\{ambientPaused\}[\s\S]*?setAmbientPaused\(value => !value\)/);
  assert.match(atmosphere, /data-paused=\{paused\} aria-hidden/);
  assert.match(css, /astral-atmosphere\[data-paused="true"\][^\{]+\{\s*animation-play-state: paused;/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
});
