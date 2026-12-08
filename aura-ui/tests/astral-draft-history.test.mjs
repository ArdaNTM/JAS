import test from "node:test";
import assert from "node:assert/strict";
import { AstralDraftHistory, historyInputType, historyKey } from "../src/components/astralDraftHistory.ts";

const snap = (value, start = value.length, end = start, direction = "none") => ({
  value, selection: { start, end, direction },
});

test("typed clusters group while native paste and selected replacement are isolated", () => {
  const h = new AstralDraftHistory("");
  h.record(snap(""), snap("a"), "insertText", 100);
  h.record(snap("a"), snap("ab"), "insertText", 120);
  h.record(snap("ab"), snap("abc"), "insertText", 200);
  const selected = snap("abc", 1, 3, "backward");
  h.record(selected, snap("aİzmir"), "insertFromPaste", 230);
  assert.deepEqual(h.step("undo", "aİzmir"), selected);
  assert.deepEqual(h.step("undo", "abc"), snap(""));
  assert.deepEqual(h.step("redo", ""), snap("abc"));
  assert.deepEqual(h.step("redo", "abc"), snap("aİzmir"));
});

test("typing pauses and caret moves split clusters; explicit edit invalidates redo", () => {
  const h = new AstralDraftHistory("x");
  h.record(snap("x"), snap("xa"), "insertText", 100);
  h.record(snap("xa"), snap("xab"), "insertText", 900);
  h.pauseGrouping();
  h.record(snap("xab"), snap("xabc"), "insertText", 910);
  h.record(snap("xabc", 1), snap("xQabc", 2), "insertText", 920);
  assert.deepEqual(h.step("undo", "xQabc"), snap("xabc", 1));
  assert.deepEqual(h.step("undo", "xabc"), snap("xab"));
  assert.deepEqual(h.step("undo", "xab"), snap("xa"));
  h.record(snap("xa"), snap("xa!"), "insertText", 950);
  assert.equal(h.step("redo", "xa!"), null);
  assert.deepEqual(h.step("undo", "xa!"), snap("xa"));
});

test("deletion and one composition are reversible; external replacements drop previous text", () => {
  const h = new AstralDraftHistory("İstanbul");
  h.record(snap("İstanbul"), snap("İstanbu"), "deleteContentBackward", 10);
  h.record(snap("İstanbu"), snap("İstanb"), "deleteContentBackward", 25);
  h.record(snap("İstanb"), snap("İstanbül"), "composition", 40);
  assert.deepEqual(h.step("undo", "İstanbül"), snap("İstanb"));
  assert.deepEqual(h.step("undo", "İstanb"), snap("İstanbul"));
  assert.equal(h.step("redo", "başka taslak"), null);
  assert.deepEqual(h.available, { undo: false, redo: false });
  assert.equal(h.current, "başka taslak");
});

test("history is bounded by transaction count and copied UTF-16 code units", () => {
  const h = new AstralDraftHistory("");
  let value = "";
  for (let i = 0; i < 80; i++) {
    const next = value + "ş";
    h.record(snap(value), snap(next), "insertFromPaste", i);
    value = next;
  }
  let steps = 0, prior;
  while ((prior = h.step("undo", value))) { value = prior.value; steps++; }
  assert.equal(steps, 32);
  assert.equal(value.length, 48);

  h.reset("");
  value = "";
  for (let i = 0; i < 20; i++) {
    const next = i.toString().padStart(2, "0") + "ı".repeat(15998);
    h.record(snap(value), snap(next), "insertFromPaste", i);
    value = next;
  }
  steps = 0;
  while ((prior = h.step("undo", value))) { value = prior.value; steps++; }
  assert.equal(steps, 4);
  assert.match(value, /^15/);
});

test("Windows and macOS history keys do not consume composition or unrelated modifiers", () => {
  const key = (overrides = {}) => ({ key: "z", keyCode: 0, isComposing: false, ctrlKey: true,
    altKey: false, metaKey: false, shiftKey: false, ...overrides });
  assert.equal(historyKey(key()), "undo");
  assert.equal(historyKey(key({ shiftKey: true, key: "Z" })), "redo");
  assert.equal(historyKey(key({ key: "y" })), "redo");
  assert.equal(historyKey(key({ ctrlKey: false, metaKey: true })), "undo");
  for (const unsupported of [{ keyCode: 229 }, { isComposing: true }, { altKey: true },
    { metaKey: true }, { ctrlKey: false }, { key: "Enter" }, { key: "y", shiftKey: true }]) {
    assert.equal(historyKey(key(unsupported)), null);
  }
  assert.equal(historyInputType("historyUndo"), "undo");
  assert.equal(historyInputType("historyRedo"), "redo");
  assert.equal(historyInputType("insertCompositionText"), null);
});
