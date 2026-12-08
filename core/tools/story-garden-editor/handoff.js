/* Local exact-byte approval handoff and bounded, non-executing artifact checks. */
(function(root,factory){
  if(typeof module==="object"&&module.exports) module.exports=factory(require("./plan.js"));
  else root.GardenHandoff=factory(root.GardenPlan);
})(globalThis,function(plan){
  "use strict";
  const decoder=new TextDecoder("utf-8",{fatal:true});
  const encoder=new TextEncoder();
  const SHA=/^[a-f0-9]{64}(?![\s\S])/;
  const ID=/^[a-z][a-z0-9-]{0,31}(?![\s\S])/;
  const LIMITS={manifest:262144,glb:8*1024*1024,png:4*1024*1024};
  const ERRORS={
    digest:"SHA-256 özeti alınamadı. Bu sayfayı yerel dosya olarak destekleyen bir tarayıcı aç.",
    manifest:"Üretim manifesti bu öykü ve bahçe taslağıyla eşleşmiyor.",
    artifact:"Dosyanın boyutu veya izi manifestle eşleşmiyor.",
    malformed:"Dosya beklenen AURA biçiminde değil.",
  };
  async function digest(bytes) {
    if(!globalThis.crypto?.subtle) throw new Error(ERRORS.digest);
    const raw=await globalThis.crypto.subtle.digest("SHA-256",bytes);
    return [...new Uint8Array(raw)].map(x=>x.toString(16).padStart(2,"0")).join("");
  }
  async function snapshot(storySha,state,ids){
    if(!SHA.test(storySha)) throw new Error("Önce yerel öykü dosyasını aç.");
    const text=plan.validateExport(state,ids);
    const model=JSON.parse(text);
    const gardenSha=await digest(encoder.encode(text));
    return {storySha,gardenSha,text,model};
  }
  function command(review) {
    // All interpolated values have bounded exact syntaxes; names/paths from
    // input files never enter the command. This is only text, not execution.
    if(!SHA.test(review.storySha)||!SHA.test(review.gardenSha)||!ID.test(review.model.mekan))
      throw new Error(ERRORS.malformed);
    return [
      "python core/scripts/story_narrative_review.py uret --plan plan.json",
      `--onay ${review.storySha} --cikti kendi-bahcem --ayrintili-mekan`,
      `--bahce-plani bahce-${review.model.mekan}.json --bahce-onayi ${review.gardenSha}`,
      "--sahne-isigi gunduz",
    ].join(" ");
  }
  function record(data,name,max) {
    if(!data||data.file!==name||!SHA.test(data.sha256)||!Number.isSafeInteger(data.bytes)||data.bytes<1||data.bytes>max)
      throw new Error(ERRORS.malformed);
    return {file:data.file,sha256:data.sha256,bytes:data.bytes};
  }
  function samePlan(a,b) {
    if(plan.validate(b,[a.mekan]).length||a.sulama_yolu!==b.sulama_yolu||a.bitkiler.length!==b.bitkiler.length)
      return false;
    return a.bitkiler.every((row,i)=>Object.entries(row).every(([key,v])=>v===b.bitkiler[i][key]));
  }
  function manifest(text,review){
    const data=plan.parseJson(text,LIMITS.manifest);
    if(data?.brief_sha256!==review.storySha||!Array.isArray(data.locations)||data.locations.length>3)
      throw new Error(ERRORS.manifest);
    const candidates=data.locations.filter(room=>room?.id===review.model.mekan);
    const room=candidates[0];
    const recorded=room?.local_garden_plan;
    if(candidates.length!==1||room.kind!=="roof"||recorded?.sha256!==review.gardenSha||
       !samePlan(review.model,recorded.plan)) throw new Error(ERRORS.manifest);
    const name="mekan-"+room.id;
    const glb=record(room.files?.glb,name+".glb",LIMITS.glb);
    const shots={};
    if(room.local_scene_review?.shots) {
      for(const view of ["genel","ayrinti"]){
        shots[view]=record(room.local_scene_review.shots[view],name+"-"+view+".png",LIMITS.png);
      }
    }
    return {glb,shots};
  }
  async function exact(buffer,expected) {
    if(buffer.byteLength!==expected.bytes||await digest(buffer)!==expected.sha256) throw new Error(ERRORS.artifact);
  }
  async function glb(buffer,asset,review){
    await exact(buffer,asset);
    if(buffer.byteLength<20) throw new Error(ERRORS.malformed);
    const view=new DataView(buffer);
    const jsonBytes=view.getUint32(12,true);
    if(view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2||
        view.getUint32(8,true)!==buffer.byteLength||view.getUint32(16,true)!==0x4e4f534a||
        jsonBytes<2||jsonBytes>1024*1024||20+jsonBytes>buffer.byteLength) throw new Error(ERRORS.malformed);
    const doc=plan.parseJson(decoder.decode(new Uint8Array(buffer,20,jsonBytes)),1024*1024);
    if(!Array.isArray(doc?.nodes)||doc.nodes.length>10000||!Array.isArray(doc.meshes)) throw new Error(ERRORS.malformed);
    const expected=new Map(review.model.bitkiler.map(row=>[row.id,row]));
    const counts=new Map();
    for(const node of doc.nodes) {
      const extras=node?.extras;
      if(extras?.aura_plant_id===undefined)continue;
      const row=expected.get(extras.aura_plant_id);
      const part=extras.aura_organic_part;
      if(!row||row.tur!==extras.aura_garden_species||row.yatak!==extras.aura_garden_bed||
         !["leaf","branch","petal"].includes(part)||!Number.isInteger(node.mesh)||node.mesh<0||
         node.mesh>=doc.meshes.length||!doc.meshes[node.mesh]?.primitives?.length) throw new Error(ERRORS.malformed);
      const key=row.id+":"+part;
      if(counts.has(key))throw new Error(ERRORS.malformed);
      counts.set(key,true);
    }
    if(counts.size!==3*expected.size)throw new Error("GLB içindeki bitki parçaları incelenen planla eşleşmiyor.");
    const irrigation=doc.nodes.some(n=>typeof n?.name==="string"&&n.name.startsWith("Sulama hattı"));
    if(irrigation!==review.model.sulama_yolu)throw new Error("GLB içindeki sulama hattı incelenen planla eşleşmiyor.");
    return {plants:expected.size,parts:counts.size};
  }
  async function png(buffer,asset){
    await exact(buffer,asset);
    if(buffer.byteLength<33)throw new Error(ERRORS.malformed);
    const view=new DataView(buffer);
    if(view.getUint32(0)!==0x89504e47||view.getUint32(4)!==0x0d0a1a0a||
       view.getUint32(8)!==13||view.getUint32(12)!==0x49484452||
       view.getUint32(16)!==720||view.getUint32(20)!==480)throw new Error(ERRORS.malformed);
  }
  return {LIMITS,digest,snapshot,command,manifest,glb,png};
});
