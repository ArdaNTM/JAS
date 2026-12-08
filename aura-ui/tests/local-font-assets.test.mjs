import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const read = path => readFileSync(new URL(path, import.meta.url));
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const assets = JSON.parse(read("../public/third-party/fonts/sources.json").toString("utf8"));
const css = read("../src/assets/fonts/offline-fonts.css").toString("utf8");

test("local stylesheet preserves family weights and cannot request remote fonts", () => {
  const clean = read("../src/jarvis-clean.css").toString("utf8");
  assert.match(clean, /@import "\.\/assets\/fonts\/offline-fonts\.css";/);
  assert.doesNotMatch(clean + css, /https?:|@font-face[^}]*local\(/i);
  assert.match(css, /'DM Sans';[\s\S]*?font-weight: 400 700/);
  assert.match(css, /'Space Grotesk';[\s\S]*?font-weight: 500 700/);
  assert.equal(assets.files.length, 5);
});

test("each bundled WOFF2 matches pinned provenance and ships with a complete OFL notice", () => {
  for (const [family, notice] of Object.entries(assets.licenses)) {
    const bytes = read("../public/third-party/fonts/" + notice.file);
    assert.equal(notice.spdx, "OFL-1.1");
    assert.equal(sha256(bytes), notice.sha256);
    assert.match(bytes.toString("utf8"), /Copyright[\s\S]+SIL OPEN FONT LICENSE Version 1.1[\s\S]+TERMINATION[\s\S]+DISCLAIMER/);
    const subsets = assets.files.filter(face => face.family === family).map(face => face.subset);
    assert.ok(subsets.includes("latin") && subsets.includes("latin-ext"));
  }
  for (const face of assets.files) {
    const bytes = read("../src/assets/fonts/" + face.file);
    assert.equal(bytes.subarray(0, 4).toString("ascii"), "wOF2");
    assert.equal(bytes.byteLength, face.bytes);
    assert.equal(sha256(bytes), face.sha256);
    assert.match(face.source, /^https:\/\/fonts\.gstatic\.com\//);
    assert.ok(css.includes('url("./' + face.file + '")'));
  }
});
