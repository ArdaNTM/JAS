import test from "node:test";
import assert from "node:assert/strict";
import { makeLampFinishPair } from "../benchmarks/lamp-finish-pair.mjs";

test("the two actual lamp GLBs for ES-026 differ in surface properties only", async () => {
  const { matte, metal, changed } = await makeLampFinishPair();
  assert.ok(matte.byteLength > 1024 && metal.byteLength > 1024);
  assert.deepEqual(changed, ["lamba-abajur", "lamba-govde", "lamba-taban"]
    .map(id => ({ id, matte: [.82, 0], metal: [.26, .83] })));
});
