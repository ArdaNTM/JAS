import test from "node:test";
import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { compareEvolutionArchive, createEvolutionArchiveReview, EVOLUTION_ARCHIVE_MAX_BYTES } from "../src/components/evolutionArchiveMatch.ts";

test("exact local file bytes match the known archive digest; one changed byte does not", async () => {
  const original = Buffer.from("UEsDBBQAAAAAAAAAIQC/plJqDQAAAA0AAAAHAAAATk9ULnR4dFllcmVsIGRlbmVtZS5QSwECFAMUAAAAAAAAACEAv6ZSag0AAAANAAAABwAAAAAAAAAAAAAAgAEAAAAATk9ULnR4dFBLBQYAAAAAAQABADUAAAAyAAAAAAA=", "base64");
  const digest = createHash("sha256").update(original).digest("hex");
  const file = new File([original], "yerel.zip");
  assert.equal(await compareEvolutionArchive(file, digest, webcrypto.subtle), "match");
  const changed = Buffer.from(original);
  changed[35] ^= 1;
  assert.equal(await compareEvolutionArchive(new File([changed], "yerel.zip"),
    digest, webcrypto.subtle), "mismatch");
  assert.equal(await compareEvolutionArchive(file, "bad", webcrypto.subtle), "unavailable");
  assert.equal(await compareEvolutionArchive({ size: 2, arrayBuffer: () => file.arrayBuffer() }, digest), "unavailable");
  assert.equal(await compareEvolutionArchive({ size: EVOLUTION_ARCHIVE_MAX_BYTES + 1,
    arrayBuffer: () => assert.fail("over-limit bytes requested") }, digest), "size");
});

test("clear and dispose suppress earlier asynchronous results and the next check works", async () => {
  const queue = [], states = [];
  const review = createEvolutionArchiveReview("known", result => states.push(result),
    () => new Promise(resolve => queue.push(resolve)));
  const file = new File(["example"], "yerel.zip");
  const first = review.check(file);
  review.clear();
  const second = review.check(file);
  queue[1]("match");
  queue[0]("mismatch");
  await Promise.all([first, second]);
  assert.deepEqual(states, ["busy", null, "busy", "match"]);
  const third = review.check(file);
  review.dispose();
  queue[2]("mismatch");
  await third;
  assert.deepEqual(states, ["busy", null, "busy", "match", "busy"]);
});
