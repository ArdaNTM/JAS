import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildLocalReplyDraft } from "../src/mail/localReplyPreview.ts";

test("real-message reply draft has no addressing or delivery semantics", () => {
  const draft = buildLocalReplyDraft(" Re: Toplantı\n\u202E ", "acknowledge");
  assert.deepEqual(Object.keys(draft), ["subject", "body"]);
  assert.equal(draft.subject, "Re: Toplantı");
  assert.match(draft.body, /Mesajınızı aldım/);
  assert.throws(() => buildLocalReplyDraft("Konu", "always-send"));
});

test("only a click reviews the selected file and changing selection aborts", () => {
  const ui = readFileSync(new URL("../src/components/LocalMailReview.tsx", import.meta.url), "utf8");
  const api = readFileSync(new URL("../src/api/client.ts", import.meta.url), "utf8");
  assert.match(ui, /onClick=\{\(\) => void reviewFile\(\)\}/);
  assert.match(ui, /await reviewSelectedEmailFile\(picked,/);
  assert.match(ui, /request.current\?\.abort\(\)/);
  assert.match(api, /request\("\/api\/mail\/selected-file-review", \{\s*method: "POST", cache: "no-store", redirect: "error", signal, body: file,/);
  assert.doesNotMatch(ui, /dangerouslySetInnerHTML|mailto:|localStorage|\.clipboard|<a[ >]/);
});
