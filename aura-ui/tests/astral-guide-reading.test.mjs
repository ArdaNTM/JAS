import test from "node:test";
import assert from "node:assert/strict";
import { astralGuideLineHeight, astralGuideReadingInsets, astralGuideRevealEntry, astralGuideScrollForKey } from "../src/components/astralGuideReading.ts";

test("the enlarged guide heading is not pinned if it would hide the useful reading lane", () => {
  assert.deepEqual(astralGuideReadingInsets(118, 126, 35), { sticky: false, inset: 0 });
  assert.deepEqual(astralGuideReadingInsets(118, 43, 35), { sticky: false, inset: 0 });
  assert.deepEqual(astralGuideReadingInsets(144, 43, 35), { sticky: true, inset: 49 });
  assert.deepEqual(astralGuideReadingInsets(260, 46, 17), { sticky: true, inset: 52 });
  assert.deepEqual(astralGuideReadingInsets(307, 143, 35), { sticky: false, inset: 0 },
    "a line-count floor alone would let a very tall chrome take half the phone");
  assert.deepEqual(astralGuideReadingInsets(220, Number.NaN, 26), { sticky: false, inset: 0 });
  assert.equal(astralGuideLineHeight(Number.NaN), 18);
  assert.equal(astralGuideLineHeight(-1), 18);
});

test("reading keys scroll only the list, with one line of context across pages", () => {
  const panel = { scrollTop: 140, contentHeight: 780, viewportHeight: 144, inset: 44, lineHeight: 24 };
  for (const [key, next] of [["ArrowUp", 116], ["ArrowDown", 164], ["PageUp", 70], ["PageDown", 210],
    ["Home", 0], ["End", 636], ["Escape", null], ["Tab", null], ["Enter", null]]) {
    assert.equal(astralGuideScrollForKey(key, panel), next);
  }
  assert.equal(astralGuideScrollForKey("PageDown", { ...panel, scrollTop: 630 }), 636);
  assert.equal(astralGuideScrollForKey("PageUp", { ...panel, scrollTop: 8 }), 0);
  assert.equal(astralGuideScrollForKey("ArrowDown", { ...panel, viewportHeight: 900 }), 0);
  assert.equal(astralGuideScrollForKey("PageDown", { ...panel, viewportHeight: 45, inset: 40 }), 164,
    "a constrained reading lane never reverses the requested scroll direction");
});

test("first reading focus reveals the actual current label, never scrolls an already visible entry", () => {
  const panel = { scrollTop: 60, contentHeight: 640, viewportHeight: 160, inset: 40, lineHeight: 18 };
  assert.equal(astralGuideRevealEntry(panel, 80, 135, 225), 60);
  assert.equal(astralGuideRevealEntry(panel, 80, 75, 110), 9);
  assert.equal(astralGuideRevealEntry(panel, 80, 260, 425), 194,
    "an oversized explanation starts with its actual heading rather than the end of the card");
  assert.equal(astralGuideRevealEntry(panel, 80, 700, 810), 480);
  assert.equal(astralGuideRevealEntry(panel, 80, 5, 40), 0);
});
