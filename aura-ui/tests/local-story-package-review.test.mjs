import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { inspectStoryAssets, readStoryPackage, STORY_PICK_LIMIT } from "../src/spatial/localStoryPackage.ts";

const digest = value => createHash("sha256").update(value).digest("hex");
const blend = Buffer.from("BLENDER-v403-tested-fixture");
function glbFor(stem, wrong = false) {
  const links = { deniz:"sahne", eren:"atolye", sahne:"deniz", atolye:"eren" };
  const id = stem.split("-")[1];
  const model = { asset:{version:"2.0"}, buffers:[{byteLength:4}], nodes:[] };
  if (stem.startsWith("karakter-")) {
    model.nodes.push({extras:{aura_role:"character-rig",aura_story_id:wrong ? "can" : id,aura_location_id:links[id]}});
    model.skins = [{joints:[0]}];
    model.animations = [{channels:[{}]}];
  } else {
    model.nodes.push({extras:{aura_location_id:id}}, {extras:{aura_character_id:wrong ? "can" : links[id]}});
  }
  const body = Buffer.from(JSON.stringify(model));
  const size = Math.ceil(body.length / 4) * 4;
  const bytes = Buffer.alloc(20 + size + 8 + 4);
  bytes.write("glTF"); bytes.writeUInt32LE(2, 4); bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(size, 12); bytes.writeUInt32LE(0x4e4f534a, 16);
  bytes.fill(32, 20, 20 + size); body.copy(bytes, 20);
  bytes.writeUInt32LE(4, 20 + size); bytes.writeUInt32LE(0x004e4942, 24 + size);
  return bytes;
}
const filesOf = stem => Object.fromEntries([["glb", glbFor(stem)], ["blend", blend]].map(([ext, data]) => [
  ext, { file: `${stem}.${ext}`, bytes: data.length, sha256: digest(data) },
]));
function manifest() {
  return {
    title: "Ay Işığı", premise: "İki kurgusal tasarımcı eski bir tiyatroyu yeniden açar.",
    brief_sha256: "2".repeat(64), mode: "parametric-game-blockout", organic_generation: false, external_upload: false,
    characters: [
      { id:"deniz", name:"Deniz Ak", role:"Sahne tasarımcısı", goal:"Sahneyi ölçer.", location:"sahne", files:filesOf("karakter-deniz") },
      { id:"eren", name:"Eren Dal", role:"Atölye görevlisi", goal:"Kumaşları hazırlar.", location:"atolye", files:filesOf("karakter-eren") },
    ],
    locations: [
      { id:"sahne", label:"Ahşap sahne", kind:"entry", hook:"İlk prova", cast_ids:["deniz"], files:filesOf("mekan-sahne") },
      { id:"atolye", label:"Dikiş atölyesi", kind:"workshop", hook:"Kostüm hazırlığı", cast_ids:["eren"], files:filesOf("mekan-atolye") },
    ],
  };
}
const parse = x => readStoryPackage(new TextEncoder().encode(JSON.stringify(x)).buffer);
const pick = (file, data = file.kind === "glb" ? glbFor(file.name.slice(0,-4)) : blend) => new File([data], file.name);

test("manifest binds every character, location and format without generating or authorizing assets", () => {
  const x = parse(manifest());
  assert.equal(x.assets.length, 8);
  assert.deepEqual(x.locations.map(place => place.cast), [["deniz"], ["eren"]]);
  assert.deepEqual(x.characters.map(c => [c.id, c.location]), [["deniz","sahne"],["eren","atolye"]]);
  assert.equal(x.briefHash, "2".repeat(64));
});

test("broken identity, unbounded fields, traversal, extra actions, and cast replacements are rejected", () => {
  for (const change of [
    x => x.characters[0].files.glb.file = "../karakter-deniz.glb",
    x => x.characters[0].files.glb.file = "https://example.invalid/a.glb",
    x => x.characters[0].files.glb.sha256 = "wrong",
    x => x.characters[0].files.glb.bytes = 99999999,
    x => x.locations[0].cast_ids = ["eren"],
    x => x.locations[0].cast_ids = ["deniz","deniz"],
    x => x.characters[0].location = "yok",
    x => x.characters[1].id = "deniz",
    x => x.characters[0].name = "Deniz\u202e",
    x => x.characters[0].execute = true,
    x => x.external_upload = true,
    x => x.organic_generation = true,
  ]) {
    const x = manifest();
    change(x);
    assert.throws(() => parse(x), /geçersiz/);
  }
  assert.throws(() => readStoryPackage(new Uint8Array(50000).buffer), /geçersiz/);
  assert.throws(() => readStoryPackage(Uint8Array.from([0xff, 0xff]).buffer), /geçersiz/);
});

test("explicit selected files are checked serially with stable ordering and all local matches", async () => {
  const x = parse(manifest());
  const progress = [];
  const fileList = x.assets.map(a => pick(a)).reverse();
  const results = await inspectStoryAssets(x, fileList, new AbortController().signal,
    (result,index) => progress.push([result.asset.name,index]));
  assert.deepEqual(progress, x.assets.map((a,i) => [a.name,i+1]));
  assert.equal(results.filter(a => a.state.kind === "verified").length, 8);
});

test("missing and duplicate names and incompatible bytes never receive verification", async () => {
  const x = parse(manifest());
  const [a,b,c,d,e,f,g] = x.assets;
  const changed = glbFor("karakter-deniz"); changed[changed.length-1] = 88;
  const selected = [pick(a), pick(a), pick(b,changed), pick(c,blend.subarray(0,20)),
    pick(d,Buffer.alloc(d.bytes)), pick(f), pick(g), new File(["irrelevant"], "else.glb")];
  const results = await inspectStoryAssets(x, selected, new AbortController().signal);
  assert.deepEqual(results.map(r => r.state.kind), ["ambiguous","digest","size","format","missing","verified","verified","missing"]);
  assert.ok(e.name.startsWith("mekan-"));
});

test("even a matching hash cannot hide the wrong GLB character or spawn identity", async () => {
  const authored = manifest();
  const wrongCharacter = glbFor("karakter-deniz", true);
  const wrongSpawn = glbFor("mekan-sahne", true);
  Object.assign(authored.characters[0].files.glb, { bytes:wrongCharacter.length, sha256:digest(wrongCharacter) });
  Object.assign(authored.locations[0].files.glb, { bytes:wrongSpawn.length, sha256:digest(wrongSpawn) });
  const pack = parse(authored);
  const observed = await inspectStoryAssets(pack,
    [new File([wrongCharacter], "karakter-deniz.glb"), new File([wrongSpawn], "mekan-sahne.glb")],
    new AbortController().signal);
  assert.equal(observed[1].state.kind, "binding");
  assert.equal(observed[5].state.kind, "binding");
});

test("aborting hides partial conclusions, does not touch the next file or trust a stale read", async () => {
  const x = parse(manifest());
  const ctl = new AbortController();
  const first = pick(x.assets[0]);
  const second = pick(x.assets[1]);
  second.arrayBuffer = async () => { assert.fail("Should not inspect another file"); };
  const exposed = [];
  await assert.rejects(inspectStoryAssets(x, [first,second], ctl.signal, item => {
    exposed.push(item.state.kind);
    ctl.abort();
  }), /abort/i);
  assert.deepEqual(exposed, ["verified"]);
  await assert.rejects(inspectStoryAssets(x,
    Array.from({length:STORY_PICK_LIMIT + 1}, () => first), new AbortController().signal), /En fazla/);
});
