import test from "node:test";
import assert from "node:assert/strict";
import { readLocalDocumentBatch } from "../src/documents/readLocalDocument.ts";
import { buildRankedIndex, searchRankedIndex } from "../src/documents/localRankedRetrieval.ts";

test("explicit batch indexes real text in selection order, skipping invalid and blank files", async () => {
  let id = 0;
  const files = [
    new File(["Berlin ulaşım"], "gezi.md"),
    new File(["Berlin"], "unreviewed.exe"),
    new File(["   "], "boş.txt"),
    new File(["şehir,yanıt\nBerlin,Tren"], "rota.csv"),
  ];
  const batch = await readLocalDocumentBatch(files, [], () => ++id, new AbortController().signal);
  assert.equal(batch.added, 2);
  assert.deepEqual(batch.skipped.map(item => item.position), [2, 3]);
  const hits = searchRankedIndex(buildRankedIndex(batch.sources), "Berlin");
  assert.deepEqual(hits.map(hit => [hit.name, hit.citation]), [["gezi.md", "Satır 1"], ["rota.csv", "Satır 2"]]);
});

test("rejects excess selection before reading and keeps prior sources when canceled mid-batch", async () => {
  const guard = { name: "test.txt", size: 2, arrayBuffer() { assert.fail("must not read excess selection"); } };
  const existing = Object.freeze([]);
  const controller = new AbortController();
  let id = 0;
  await assert.rejects(readLocalDocumentBatch(Array(5).fill(guard), existing, () => ++id, controller.signal), /en fazla 4/i);
  assert.equal(id, 0);
  const stale = { name: "stale.txt", size: 2, async arrayBuffer() { controller.abort(); return new ArrayBuffer(2); } };
  await assert.rejects(readLocalDocumentBatch([new File(["fresh"], "fresh.txt"), stale, guard],
    existing, () => ++id, controller.signal), { name: "AbortError" });
  assert.equal(id, 2);
  assert.deepEqual(existing, []);
});

test("batch keeps valid later files when cumulative extracted text would exceed budget", async () => {
  const large = "x".repeat(256 * 1024);
  const files = [new File([large], "a.txt"), new File([large.slice(1024)], "b.txt"),
    new File(["z".repeat(1025)], "c.txt"), new File(["Berlin"], "d.txt")];
  const result = await readLocalDocumentBatch(files, [], (() => { let id = 0; return () => ++id; })(), new AbortController().signal);
  assert.deepEqual(result.sources.map(x => x.preview.name), ["a.txt", "b.txt", "d.txt"]);
  assert.deepEqual(result.skipped.map(x => x.position), [3]);
});
