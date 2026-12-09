import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createServer } from "vite";

const fixture = new URL("../../core/tests/fixtures/son-seferin-isigi.json", import.meta.url);
const bytes = value => new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value)).buffer;
const sha = array => createHash("sha256").update(new Uint8Array(array)).digest("hex");
const live = () => new AbortController().signal;

function smallAsset() {
  const cyclic = (name, node = 1) => ({
    name, channels: [{ target: { node, path: "rotation" }, sampler: 0 }],
    samplers: [{ input: 0, output: 1 }],
  });
  return {
    asset: { version: "2.0" },
    buffers: [{ byteLength: 4 }],
    nodes: [
      { extras: { aura_role: "character-rig", aura_story_id: "jale", aura_location_id: "avlu" }, children: [1, 2] },
      { name: "kemik" },
      { mesh: 0, skin: 0 },
    ],
    accessors: [{ type: "SCALAR", count: 2 }, { type: "VEC4", count: 2 }, { type: "VEC3", count: 3 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 2, JOINTS_0: 1, WEIGHTS_0: 1 } }] }],
    skins: [{ joints: [1] }],
    animations: [cyclic("Adım"), cyclic("Bekleme"), cyclic("Selamlama")],
  };
}

function glb(payload) {
  const data = Buffer.from(JSON.stringify(payload), "utf8");
  const aligned = Math.ceil(data.length / 4) * 4;
  const output = Buffer.alloc(20 + aligned + 8 + 4, 32);
  output.writeUInt32LE(0x46546c67, 0);
  output.writeUInt32LE(2, 4);
  output.writeUInt32LE(output.length, 8);
  output.writeUInt32LE(aligned, 12);
  output.writeUInt32LE(0x4e4f534a, 16);
  data.copy(output, 20);
  output.writeUInt32LE(4, 20 + aligned);
  output.writeUInt32LE(0x004e4942, 24 + aligned);
  return new Uint8Array(output).buffer;
}

test("quest player audit links the exact original story and GLB; only real bound limb clips count", async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/spatial/questPlayerAsset.ts");
  const story = new Uint8Array(await readFile(fixture)).buffer;
  const rawModel = glb(smallAsset());
  const manifest = model => ({
    mode: "parametric-game-blockout", organic_generation: false, external_upload: false, brief_sha256: sha(story),
    local_quest_route: { plan: { surum: 2, oyuncu: "jale" } },
    characters: [{ id: "duru", location: "avlu" }, { id: "jale", location: "avlu",
      files: { glb: { file: "karakter-jale.glb", bytes: model.byteLength, sha256: sha(model) } } }],
  });
  const selectedFile = (asset, extra = {}) => ({ name: "karakter-jale.glb", size: asset.byteLength,
    arrayBuffer: async () => asset, ...extra });
  const proof = await api.readQuestPlayerProof(bytes(manifest(rawModel)), story, "jale", live());
  assert.equal(proof.sourceHash, sha(story));
  assert.deepEqual(proof.asset.binding, { type: "character", id: "jale", location: "avlu" });
  assert.deepEqual(await api.inspectQuestPlayerModel(proof, selectedFile(rawModel), live()), {
    name: "karakter-jale.glb", modelHash: sha(rawModel), joints: 1, skinnedNodes: 1,
    clips: [{ label: "Adım", channels: 1 }, { label: "Bekleme", channels: 1 }],
  });
  for (const patch of [{ external_upload: true }, { organic_generation: true }, { mode: "external" }]) {
    await assert.rejects(api.readQuestPlayerProof(bytes({ ...manifest(rawModel), ...patch }), story, "jale", live()), /Yerel öykü/);
  }
  const doc = manifest(rawModel);
  const replacedStory = bytes(new TextDecoder().decode(story) + " ");
  await assert.rejects(api.readQuestPlayerProof(bytes(doc), replacedStory, "jale", live()), /öykü dosyasının iziyle/);
  await assert.rejects(api.readQuestPlayerProof(bytes(doc), story, "not-a-player", live()), /öyküde bulunamadı/);
  await assert.rejects(api.readQuestPlayerProof(bytes({ ...doc, characters: [doc.characters[1], doc.characters[1]] }), story, "jale", live()), /tek bir bağlı kaydı/);
  await assert.rejects(api.readQuestPlayerProof(bytes({ ...doc, characters: [{ ...doc.characters[1], location: "cati" }] }), story, "jale", live()), /tek bir bağlı kaydı/);
  const wrongName = { ...doc.characters[1].files.glb, file: "other.glb" };
  await assert.rejects(api.readQuestPlayerProof(bytes({ ...doc, characters: [{ ...doc.characters[1], files: { glb: wrongName } }] }), story, "jale", live()), /GLB kaydı/);
  const duplicate = JSON.stringify(doc).replace('"mode":', '"mode":"bad","\\u006dode":');
  await assert.rejects(api.readQuestPlayerProof(bytes(duplicate), story, "jale", live()), /yinelenen/);
  await assert.rejects(api.inspectQuestPlayerModel(proof, selectedFile(rawModel, { name: "karakter-duru.glb" }), live()), /karakter-jale.glb/);
  await assert.rejects(api.inspectQuestPlayerModel(proof, selectedFile(rawModel, { size: 31 }), live()), /boyutu/);
  const tampered = rawModel.slice(0);
  new DataView(tampered).setUint8(tampered.byteLength - 1, 42);
  await assert.rejects(api.inspectQuestPlayerModel(proof, selectedFile(tampered), live()), /dosyasının izi/);
  for (const [change, pattern] of [
    [model => { model.nodes[0].extras.aura_story_id = "duru"; }, /öykü bağlantısı/],
    [model => { model.buffers[0].uri = "https://example.invalid/blocked.bin"; }, /öykü bağlantısı/],
    [model => { model.nodes[2].mesh = 2; }, /bağlı iskelet/],
    [model => { delete model.meshes[0].primitives[0].attributes.WEIGHTS_0; }, /bağlı iskelet/],
    [model => { model.animations[1].name = "Yok"; }, /tek bir “Bekleme”/],
    [model => { model.animations[1].channels[0].target.node = 0; }, /iskeletini sürmüyor/],
    [model => { model.animations[1].samplers[0].output = 23; }, /iskeletini sürmüyor/],
  ]) {
    const changed = smallAsset();
    change(changed);
    const actual = glb(changed);
    const attested = await api.readQuestPlayerProof(bytes(manifest(actual)), story, "jale", live());
    await assert.rejects(api.inspectQuestPlayerModel(attested, selectedFile(actual), live()), pattern);
  }
  const cut = new AbortController();
  await assert.rejects(api.inspectQuestPlayerModel(proof, selectedFile(rawModel, {
    arrayBuffer: async () => { cut.abort(); return rawModel; },
  }), cut.signal), { name: "AbortError" });
});

test("package manifest needs the reviewed V3 conversation as well as a matching declared route hash", async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/spatial/questPlayerAsset.ts");
  const routeApi = await server.ssrLoadModule("/src/spatial/storyQuestRoute.ts");
  const story = new Uint8Array(await readFile(fixture)).buffer;
  const plan = {
    surum: 3, ad: "İlk kapı", oyuncu: "jale", adimlar: [
      { mekan: "avlu", hedef: "Duru’ya uğra.", ipucu: "Mavi halkayı bul.", karakter: "duru",
        sohbet: { soru: "Hangisi eksik?", secenekler: ["Kırmızı", "Mavi"], dogru: 1, yanit: "İşaret burada." } },
      { mekan: "atolye", hedef: "Notu teslim et.", ipucu: "Zarfı kapat.", karakter: null, sohbet: null },
    ],
  };
  const receipt = await routeApi.makeQuestReceipt(plan, story);
  const localModel = glb(smallAsset());
  const meta = {
    mode: "parametric-game-blockout", organic_generation: false, external_upload: false, brief_sha256: sha(story),
    characters: [{ id: "jale", location: "avlu", files: {
      glb: { file: "karakter-jale.glb", bytes: localModel.byteLength, sha256: sha(localModel) },
    } }],
  };
  const add = (record = { sha256: receipt.routeHash, plan }) => bytes({ ...meta, local_quest_route: record });
  const a = await api.readQuestPlayerProof(add(), story, "jale", live(), receipt);
  assert.equal(a.matchedRoute, receipt.routeHash);
  assert.equal((await api.readQuestPlayerProof(add(), story, "jale", live())).matchedRoute, undefined);
  const pattern = /konuşması ve rota iziyle eşleşmiyor/;
  await assert.rejects(api.readQuestPlayerProof(bytes(meta), story, "jale", live(), receipt), pattern);
  await assert.rejects(api.readQuestPlayerProof(add(null), story, "jale", live(), receipt), pattern);
  await assert.rejects(api.readQuestPlayerProof(add({ plan, sha256: receipt.routeHash, extra: true }), story, "jale", live(), receipt), pattern);
  await assert.rejects(api.readQuestPlayerProof(add({ plan, sha256: "0".repeat(64) }), story, "jale", live(), receipt), pattern);
  const first = plan.adimlar[0];
  const edit = { ...plan, adimlar: [{ ...first, sohbet: { ...first.sohbet, dogru: 0 } }, plan.adimlar[1]] };
  await assert.rejects(api.readQuestPlayerProof(add({ plan: edit, sha256: receipt.routeHash }), story, "jale", live(), receipt), pattern);
  await assert.rejects(api.readQuestPlayerProof(add({ plan: { ...plan, oyuncu: "duru" }, sha256: receipt.routeHash }), story, "jale", live(), receipt), pattern);
  const previous = { ...plan, surum: 2, adimlar: plan.adimlar.map(({ sohbet, ...step }) => step) };
  await assert.rejects(api.readQuestPlayerProof(add({ plan: previous, sha256: receipt.routeHash }), story, "jale", live(), receipt), pattern);
  await assert.rejects(api.readQuestPlayerProof(add(), story, "jale", live(), { ...receipt, storyHash: "a".repeat(64) }), pattern);
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(api.readQuestPlayerProof(add(), story, "jale", abort.signal, receipt), /abort/i);
});

test("the last approved actor in a 25-person source stays selectable and must belong to the same native package", async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/spatial/questPlayerAsset.ts");
  const source = JSON.parse(await readFile(fixture, "utf8"));
  for (let i = 11; i <= 25; i++) {
    const id = `inceleme-${i}`;
    source.characters.push({ ...source.characters[i % 10], id, name: `Öykü kişisi ${i}`, goal: `Fener ${i} için yardım ister.` });
  }
  const raw = bytes(source);
  const binding = source.characters.at(-1);
  const selected = smallAsset();
  Object.assign(selected.nodes[0].extras, { aura_story_id: binding.id, aura_location_id: binding.location });
  const asset = glb(selected);
  const filename = `karakter-${binding.id}.glb`;
  const manifest = {
    mode: "parametric-game-blockout", organic_generation: false, external_upload: false,
    brief_sha256: sha(raw), local_cast_profile: "roster-25-v1",
    characters: source.characters.map(person => ({
      id: person.id, location: person.location,
      files: { glb: { file: `karakter-${person.id}.glb`, bytes: asset.byteLength, sha256: sha(asset) } },
    })),
  };
  const proof = await api.readQuestPlayerProof(bytes(manifest), raw, binding.id, live());
  assert.equal(proof.asset.name, filename);
  assert.equal(proof.home, binding.location);
  assert.equal((await api.inspectQuestPlayerModel(proof, { name: filename, size: asset.byteLength, arrayBuffer: async () => asset }, live())).joints, 1);
  const { local_cast_profile, ...missing } = manifest;
  await assert.rejects(api.readQuestPlayerProof(bytes(missing), raw, binding.id, live()), /Geniş kadro/);
  const replaced = [...manifest.characters.slice(0, -1), { ...manifest.characters.at(-1), location: "yanlis" }];
  await assert.rejects(api.readQuestPlayerProof(bytes({ ...manifest, characters: replaced }), raw, binding.id, live()), /tek bir bağlı kaydı/);
  await assert.rejects(api.readQuestPlayerProof(bytes({ ...manifest, characters: manifest.characters.slice(0, -1) }), raw, binding.id, live()), /tek bir bağlı kaydı/);
});
