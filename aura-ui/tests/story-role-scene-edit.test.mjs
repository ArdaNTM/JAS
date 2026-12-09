import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "vite";

const encode = value => new TextEncoder().encode(JSON.stringify(value) + "\n").buffer;
const sha = value => createHash("sha256").update(new Uint8Array(value)).digest("hex");

async function fixture(t, count) {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/spatial/storyRoleAdoption.ts");
  const sourceSha = "a".repeat(64), premise = "İki kayıt arasındaki farkı bulurlar.";
  const roles = Array.from({ length: count }, (_, i) => ({
    kimlik: "rol-" + (i + 1), rol: "Ekip " + (i + 1), amac: "Amaç " + (i + 1), gerekce: "Gerekçe " + (i + 1),
  }));
  const reference = await api.prepareRoleReference(encode({
    surum: 1, kaynak_sha256: sourceSha, onerilen_sayi: count, gerekce: "İncelenen dayanak.", roller: roles,
  }), sourceSha, premise, count);
  const title = "Kayıt farkları";
  const locations = [
    { id: "atolye", label: "Bakım atölyesi", kind: "workshop", hook: "Durmuş haneyi incelerler." },
    { id: "giris", label: "Giriş kapısı", kind: "entry", hook: "Kayıt defteri burada açılır." },
  ];
  const characters = roles.map(({kimlik,rol,amac},i)=>({
    id: kimlik, role: rol, goal: amac, name: "Kişi " + (i+1), location: i===count-1?"giris":"atolye",
    height: 1.65, shoulders: .22, arms: .32, palette: "mavi", prop: "tabletlite",
  }));
  const source = count>25 ? {surum:1,title,premise,locations,characters} : {title,premise,locations,characters};
  const prior = await api.inspectRoleStory(encode(source),reference);
  return {api:{...api,module:path=>server.ssrLoadModule(path)},prior,reference,source};
}

test("single and project cast edits preserve order, identity and the independent source hashes",async t=>{
  for (const count of [3,30]) {
    const {api,prior,reference,source}=await fixture(t,count);
    const changed=api.beginRoleCastSceneEdit(prior);
    changed.actors["rol-1"]={name:"Nisan Gecegözcüsü",location:"giris"};
    changed.rooms.giris={label:"Saat çatısı",kind:"roof",hook:"Saatin sesini dinlerler."};
    const output=await api.inspectRoleCastSceneEdit(prior,reference,changed);
    const expected=structuredClone(source);
    Object.assign(expected.characters[0],{name:"Nisan Gecegözcüsü",location:"giris"});
    Object.assign(expected.locations[1],changed.rooms.giris);
    assert.deepEqual(JSON.parse(new TextDecoder().decode(output.bytes)),expected);
    assert.equal(output.sha,sha(output.bytes));
    assert.notEqual(output.sha,prior.sha);
    assert.equal(output.roleSha,reference.roleSha);
    assert.equal(output.characters.length,count);
    assert.equal(output.characters.at(-1).id,`rol-${count}`);
  }
});

test("reject empty rooms, fabricated ids, stale original hashes, no-op and duplicate display names",async t=>{
  const {api,prior,reference}=await fixture(t,4);
  const edit=()=>api.beginRoleCastSceneEdit(prior);
  await assert.rejects(api.inspectRoleCastSceneEdit(prior,reference,edit()),/bir karakteri veya mekânı değiştir/u);
  const fabricated=edit();
  fabricated.actors["rol-5"]={name:"Olmayan",location:"atolye"};
  await assert.rejects(api.inspectRoleCastSceneEdit(prior,reference,fabricated),/eklenemez ve çıkarılamaz/u);
  const foreign=edit();
  foreign.actors["rol-1"]={name:"Yeni kişi",location:"yok"};
  await assert.rejects(api.inspectRoleCastSceneEdit(prior,reference,foreign),/bulunmayan bir mekâna/u);
  const noOne=edit();
  noOne.actors["rol-4"]={...noOne.actors["rol-4"],location:"atolye"};
  await assert.rejects(api.inspectRoleCastSceneEdit(prior,reference,noOne),/hiçbir karakterin bulunmadığı/u);
  const alias=edit();
  alias.actors["rol-1"]={...alias.actors["rol-1"],name:"KİŞİ 2"};
  await assert.rejects(api.inspectRoleCastSceneEdit(prior,reference,alias),/birbirinden farklı|yinelenen karakter adı/u);
  await assert.rejects(api.inspectRoleCastSceneEdit({...prior,sha:"f".repeat(64)},reference,edit()),/kaynağı değişti/u);
});

test("exact-parent local revision saves only changes, including incomplete names, then reopens without authority",async t=>{
  const {api,prior,reference}=await fixture(t,30);
  const local=await api.module("/src/spatial/storyRoleSceneRevision.ts");
  const baseline=api.beginRoleCastSceneEdit(prior);
  assert.throws(()=>local.writeRoleSceneRevision(prior,baseline),/bir değişiklik yap/u);
  const edit=structuredClone(baseline);
  edit.actors["rol-1"]={name:"",location:"giris"};
  edit.actors["rol-30"]={name:"Yeni kişi",location:"giris"};
  edit.rooms.giris={label:"Yeni çatı",kind:"roof",hook:"Yeni sahne olayı."};
  const file=local.writeRoleSceneRevision(prior,edit);
  const reopened=local.readRoleSceneRevision(file,prior);
  assert.deepEqual(reopened,edit);
  const data=JSON.parse(new TextDecoder().decode(file));
  assert.deepEqual(data.karakterler.map(k=>k.kimlik),["rol-1","rol-30"]);
  assert.deepEqual(data.mekanlar.map(k=>k.kimlik),["giris"]);
  assert.notDeepEqual(file,prior.bytes);
  await assert.rejects(api.inspectRoleCastSceneEdit(prior,reference,reopened),/görünür karakter/u);
  reopened.actors["rol-1"]={...reopened.actors["rol-1"],name:"Birinci oyuncu"};
  assert.equal((await api.inspectRoleCastSceneEdit(prior,reference,reopened)).characters.length,30);
  for(const key of ["kaynak_kadro_sha256","rol_sha256"]) {
    assert.throws(()=>local.readRoleSceneRevision(encode({...data,[key]:"f".repeat(64)}),prior),/eşleşmiyor/u);
  }
  assert.throws(()=>local.readRoleSceneRevision(encode({...data,onay:true}),prior),/beklenmeyen/u);
  assert.throws(()=>local.readRoleSceneRevision(encode({...data,karakterler:[data.karakterler[0],data.karakterler[0]]}),prior),/yinelenen/u);
  assert.throws(()=>local.readRoleSceneRevision(encode({...data,karakterler:[{...data.karakterler[0],rol:"Yeni görev"}]}),prior),/beklenmeyen/u);
  assert.throws(()=>local.readRoleSceneRevision(encode({...data,karakterler:[{...data.karakterler[0],mekan:"baska-mekan"}]}),prior),/başka bir mekâna/u);
  assert.throws(()=>local.readRoleSceneRevision(encode({...data,mekanlar:[{...data.mekanlar[0],duzen:"yok"}]}),prior),/geçersiz düzen/u);
  assert.throws(()=>local.readRoleSceneRevision(encode({...data,mekanlar:[{...data.mekanlar[0],olay:"a\u202eb"}]}),prior),/görünmeyen/u);
  assert.throws(()=>local.readRoleSceneRevision(new ArrayBuffer(local.ROLE_SCENE_REVISION_BYTES+1),prior),/sınır/u);
});

test("impact distinguishes re-staging, geometry and narrative while keeping all rooms observable",async t=>{
  const {api,prior}=await fixture(t,4);
  const {roleSceneImpact}=await api.module("/src/spatial/storyRoleSceneImpact.ts");
  const edit=api.beginRoleCastSceneEdit(prior);
  assert.equal(roleSceneImpact(prior,edit).affected,0);
  edit.actors["rol-1"]={name:"Yeni oyuncu",location:"giris"};
  edit.rooms.atolye={...edit.rooms.atolye,hook:"Yeni olay yalnız öyküyü etkiler."};
  edit.rooms.giris={...edit.rooms.giris,kind:"roof"};
  const impact=roleSceneImpact(prior,edit);
  const [outside,inside]=impact.rooms;
  assert.equal(impact.affected,2);
  assert.equal(impact.geometry,1);
  assert.deepEqual(impact.relocation,[{id:"rol-1",before:"atolye",after:"giris"}]);
  assert.deepEqual([outside.beforeCount,outside.afterCount,inside.beforeCount,inside.afterCount],[3,2,1,2]);
  assert.equal(outside.geometry,false);
  assert.equal(outside.story,true);
  assert.equal(outside.placement,true);
  assert.equal(inside.geometry,true);
  assert.equal(inside.story,false);
  assert.deepEqual(inside.renames,[{id:"rol-1",before:"Kişi 1",after:"Yeni oyuncu"}]);
});

test("selected actor restoration never changes another field, actor, or room",async t=>{
  const {api,prior,reference}=await fixture(t,30);
  const local=await api.module("/src/spatial/storyRoleSceneRestore.ts");
  const baseline=api.beginRoleCastSceneEdit(prior);
  const edit=structuredClone(baseline);
  edit.actors["rol-1"]={name:"Taşınan",location:"giris"};
  edit.actors["rol-30"]={name:"Son kişi",location:"giris"};
  edit.rooms.giris={label:"Yeni çatı",kind:"roof",hook:"Yeni sahne olayı."};
  const moved=await api.inspectRoleCastSceneEdit(prior,reference,edit);
  const returned=local.restoreRoleSceneField(prior,edit,{scope:"actor",id:"rol-1",field:"location"});
  assert.equal(returned.actors["rol-1"].location,baseline.actors["rol-1"].location);
  assert.equal(returned.actors["rol-1"].name,"Taşınan");
  assert.equal(returned.actors["rol-30"],edit.actors["rol-30"]);
  assert.equal(returned.rooms,edit.rooms);
  assert.equal(edit.actors["rol-1"].location,"giris");
  assert.equal(local.restoreRoleSceneField(prior,returned,{scope:"actor",id:"rol-1",field:"location"}),returned);
  const withName=local.restoreRoleSceneField(prior,returned,{scope:"actor",id:"rol-1",field:"name"});
  assert.deepEqual(withName.actors["rol-1"],baseline.actors["rol-1"]);
  const newReview=await api.inspectRoleCastSceneEdit(prior,reference,returned);
  assert.notEqual(newReview.sha,moved.sha);
  assert.equal(newReview.roleSha,moved.roleSha);
  assert.throws(()=>local.restoreRoleSceneField(prior,edit,{scope:"actor",id:"rol-999",field:"name"}),/kadroya ait değil/u);
  assert.throws(()=>local.restoreRoleSceneField(prior,edit,{scope:"actor",id:"rol-1",field:"role"}),/kadroya ait değil/u);
});

test("selected room restoration reverts no cast anchors or other room fields and cannot create a new room",async t=>{
  const {api,prior,reference}=await fixture(t,4);
  const local=await api.module("/src/spatial/storyRoleSceneRestore.ts");
  const baseline=api.beginRoleCastSceneEdit(prior);
  const edit=structuredClone(baseline);
  edit.actors["rol-1"]={name:"Taşınan",location:"giris"};
  edit.rooms.giris={label:"Yeni çatı",kind:"roof",hook:"Yeni sahne olayı."};
  const created=await api.inspectRoleCastSceneEdit(prior,reference,edit);
  const originalLayout=local.restoreRoleSceneField(prior,edit,{scope:"room",id:"giris",field:"kind"});
  assert.equal(originalLayout.rooms.giris.kind,"entry");
  assert.equal(originalLayout.rooms.giris.hook,"Yeni sahne olayı.");
  assert.equal(originalLayout.rooms.giris.label,"Yeni çatı");
  assert.equal(originalLayout.actors,edit.actors);
  assert.equal(originalLayout.rooms.atolye,edit.rooms.atolye);
  const restoredHook=local.restoreRoleSceneField(prior,originalLayout,{scope:"room",id:"giris",field:"hook"});
  assert.equal(restoredHook.rooms.giris.hook,baseline.rooms.giris.hook);
  const restoredRoom=local.restoreRoleSceneField(prior,restoredHook,{scope:"room",id:"giris",field:"label"});
  assert.deepEqual(restoredRoom.rooms.giris,baseline.rooms.giris);
  const reduced=await api.inspectRoleCastSceneEdit(prior,reference,restoredRoom);
  assert.equal(reduced.characters[0].location,"giris");
  assert.equal(reduced.characters[0].name,"Taşınan");
  assert.notEqual(created.sha,reduced.sha);
  assert.throws(()=>local.restoreRoleSceneField(prior,edit,{scope:"room",id:"giris",field:"id"}),/kadroya ait değil/u);
  assert.throws(()=>local.restoreRoleSceneField(prior,edit,{scope:"room",id:"baska",field:"kind"}),/kadroya ait değil/u);
});

test("returning a sole occupant identifies the exact newly empty room before applying the revision",async t=>{
  const {api,prior,reference}=await fixture(t,3);
  const local=await api.module("/src/spatial/storyRoleSceneRestore.ts");
  const edit=api.beginRoleCastSceneEdit(prior);
  assert.equal(local.previewRolePlacementRestore(prior,edit,"rol-2"),null);
  edit.actors["rol-1"]={...edit.actors["rol-1"],location:"giris"};
  edit.actors["rol-3"]={...edit.actors["rol-3"],location:"atolye"};
  const impact=local.previewRolePlacementRestore(prior,edit,"rol-1");
  assert.deepEqual(impact,{from:"giris",to:"atolye",fromCount:1,toCount:2,emptyAfter:true});
  await api.inspectRoleCastSceneEdit(prior,reference,edit);
  const reverted=local.restoreRoleSceneField(prior,edit,{scope:"actor",id:"rol-1",field:"location"});
  assert.equal(reverted.actors["rol-3"].location,"atolye");
  await assert.rejects(api.inspectRoleCastSceneEdit(prior,reference,reverted),/hiçbir karakterin bulunmadığı/u);
});
