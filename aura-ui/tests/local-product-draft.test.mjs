import test from "node:test";
import assert from "node:assert/strict";
import { localProductDraft, photoPalette } from "../src/image/localProductDraft.ts";

test("palette ranks opaque photo colors deterministically and ignores transparent pixels", () => {
  const pixels = new Uint8ClampedArray([
    255, 0, 0, 255, 240, 2, 0, 255, 0, 255, 0, 40, 0, 0, 255, 255, 10, 120, 0, 255,
  ]);
  assert.deepEqual(photoPalette(pixels), ["#f80100", "#0000ff", "#0a7800"]);
  assert.deepEqual(photoPalette(new Uint8ClampedArray([255, 0, 0, 0])), []);
  assert.deepEqual(photoPalette(new Uint8ClampedArray(1281 * 1280 * 4)), []);
});

test("listing preview is bounded user text without inferred facts or a missing title", () => {
  assert.equal(localProductDraft({ title: " ", details: "Metin", condition: "" }), "");
  assert.equal(localProductDraft({ title: " Kupa ", details: "Seramik\n450 ml", condition: "" }), "Kupa\n\nSeramik 450 ml");
  assert.equal(localProductDraft({ title: "a".repeat(120), details: "", condition: "Kullanılmış" }),
    "a".repeat(100) + "\n\nDurum: Kullanılmış");
});
