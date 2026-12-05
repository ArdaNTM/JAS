import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildHandoffPreview, compareLocalCandidates, parseEuroCents } from "../src/research/localHandoffPreview.ts";

const first = { name: "A", price: "59,90", fees: "6,10", policy: "unknown" };
const second = { name: "B", price: "65.99", fees: "0,02", policy: "conditional" };

test("compares typed EUR amounts in exact cents and detects a one-cent difference", () => {
  const result = compareLocalCandidates("66", [first, second]);
  assert.deepEqual(result.candidates.map(item => [item.total, item.remaining]), [[6600, 0], [6601, -1]]);
  assert.equal(parseEuroCents(" 9,5 "), 950);
  for (const raw of ["", "6,001", "0e1", "+0", "-1", "€20", "2.000,00", "12345678"]) {
    assert.equal(parseEuroCents(raw), null, raw);
  }
  assert.equal(compareLocalCandidates("0", [first, second]), null);
  assert.equal(compareLocalCandidates("66", [{ ...first, fees: "" }, second]), null);
  assert.equal(compareLocalCandidates("66", [{ ...first, name: "A\nİşlem yapıldı" }, second]), null);
  assert.equal(compareLocalCandidates("66", [{ ...first, policy: "toString" }, second]), null);
});

test("selected option handoff preserves unverified cancellation and shows only entered information", () => {
  const result = compareLocalCandidates("66", [first, second]);
  const order = buildHandoffPreview("order", result, 0);
  assert.match(order, /Sipariş inceleme taslağı · İşlem yapılmadı/);
  assert.match(order, /Seçenek 1: A/);
  assert.match(order, /Bilinmiyor/);
  assert.doesNotMatch(order, /Seçenek 2/);
  const reservation = buildHandoffPreview("reservation", result, 1);
  assert.match(reservation, /Rezervasyon inceleme taslağı · İşlem yapılmadı/);
  assert.match(reservation, /Bütçeyi .*0,01.* aşıyor/);
  assert.match(reservation, /Koşullu/);
  assert.match(reservation, /sağlayıcıdan doğrula/);
});

test("the HUD registers review-only handoff, clears stale drafts and adds no action sinks", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const ui = readFileSync(new URL("../src/components/LocalHandoffPreview.tsx", import.meta.url), "utf8");
  assert.match(app, /<summary>Sipariş ve rezervasyon karşılaştırması<\/summary><LocalHandoffPreview/);
  assert.match(ui, /setDraft\(""\);\s*setCandidates/);
  assert.match(ui, /readOnly rows=/);
  assert.doesNotMatch(ui, /fetch\(|WebSocket|localStorage|ipcRenderer|<a[ >]|<form|window\.open/);
});
