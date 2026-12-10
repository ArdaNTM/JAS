import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "vite";

const server=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
const api=await server.ssrLoadModule("/src/spatial/inspectedDerinPreview.ts");
test.after(()=>server.close());

const asset=api.DERIN_PREVIEW_ASSET;
function receipt(){
  return {actor:asset.actor,storySha:asset.story,sha:asset.receipt,
    glb:{name:"karakter.glb",size:asset.size,hash:asset.glb}};
}
const proof=()=>({manifest:asset.receipt});
const signal=()=>new AbortController().signal;
const file=(f)=>({name:"karakter.glb",size:asset.size,arrayBuffer:f});

test("only the exact approved story, actor, receipt and opaque export enter interactive review",()=>{
  assert.equal(api.eligibleDerinPreview(receipt(),proof()),"cilt");
  for(const [target,key,value] of [
    ["r","actor","baska"],["r","storySha","1".repeat(64)],["r","sha","1".repeat(64)],
    ["p","manifest","1".repeat(64)],["g","hash","1".repeat(64)],
    ["g","name","başka.glb"],["g","size",asset.size+4],
  ]){
    const r=receipt(),p=proof();
    (target==="r"?r:target==="p"?p:r.glb)[key]=value;
    assert.equal(api.eligibleDerinPreview(r,p),null,target+":"+key);
  }
  assert.equal(api.eligibleDerinPreview({...receipt(),sha:asset.receipt.toUpperCase()},proof()),null);
});

test("an independently resealed older transparent export remains static-only",async()=>{
  const r=receipt();
  r.glb={...r.glb,hash:"d5ef9a3f16a4955348fc1b8e2cd1deea82f55bc5cda5181a1c34fd0166efd87d"};
  r.sha="3".repeat(64);
  let reads=0;
  await assert.rejects(api.readDerinPreview(file(async()=>{reads++;return new ArrayBuffer(1);}),r,{manifest:r.sha},signal()),
    /doğrulanmış tek Derin/u);
  assert.equal(reads,0);
});

test("an invalid selected name or length is rejected before getting bytes",async()=>{
  const noRead=()=>assert.fail("file must not be read");
  for(const patch of [{name:"başka.glb"},{size:asset.size-1}]){
    await assert.rejects(api.readDerinPreview({...file(noRead),...patch},receipt(),proof(),signal()),
      /doğrulanmış tek Derin/u);
  }
});

test("wrong exact-size data and data shortened after selection are rejected",async()=>{
  for(const count of [1,asset.size]){
    let reads=0;
    await assert.rejects(api.readDerinPreview(file(async()=>{
      reads++; return new ArrayBuffer(count);
    }),receipt(),proof(),signal()),/doğrulanmış tek Derin/u);
    assert.equal(reads,1);
  }
});

test("an interrupted retry cannot make its different read active",async()=>{
  const ctrl=new AbortController();
  const ticket=Promise.withResolvers();
  let calls=0;
  const delayed=api.readDerinPreview(file(()=>{calls++;return ticket.promise;}),receipt(),proof(),ctrl.signal);
  ctrl.abort();
  ticket.resolve(new ArrayBuffer(asset.size));
  await assert.rejects(delayed,{name:"AbortError"});
  assert.equal(calls,1);
  await assert.rejects(api.readDerinPreview(file(()=>assert.fail("pre-aborted read")),receipt(),proof(),ctrl.signal),{name:"AbortError"});
});

const origin="http://127.0.0.1:5182", uuid="c5568bd1-cbfd-4a2d-b294-4b79896a7eef";
test("the parser can use an embedded local object image but cannot request separately hosted files",()=>{
  const local="blob:"+origin+"/"+uuid;
  assert.equal(api.permitEmbeddedDerinImage(local,origin),local);
  for(const wrong of [
    origin+"/"+uuid,"./"+uuid,"karakter.glb","file:///tmp/"+uuid,
    "https://invalid.example/"+uuid,"blob:https://invalid.example/"+uuid,
    "blob:null/"+uuid,"data:image/png;base64,",
    local+"#x",local+"?x","blob:"+origin+"/filename.png",
  ])assert.throws(()=>api.permitEmbeddedDerinImage(wrong,origin),/ayrı kaynak/u,wrong);
});

test("motion stays within the local jaw envelope and face orbit",()=>{
  assert.deepEqual(api.NEUTRAL_DERIN_VIEW,{rotation:0,jaw:0,frame:"yuz"});
  assert.deepEqual(api.derinView(-143,-8,"unknown"),{rotation:-42,jaw:0,frame:"yuz"});
  assert.deepEqual(api.derinView(95,99,"govde"),{rotation:42,jaw:48,frame:"govde"});
  assert.deepEqual(api.derinView(Infinity,NaN,null),api.NEUTRAL_DERIN_VIEW);
  assert.deepEqual(api.derinView(24.6,20.2,"govde"),{rotation:25,jaw:20,frame:"govde"});
});

test("canvas scales to the drawer, not an unbounded high-DPI framebuffer",()=>{
  assert.deepEqual(api.previewCanvasDimensions(-1,NaN,Infinity),{w:1,h:1,scale:1});
  assert.deepEqual(api.previewCanvasDimensions(390.3,423.3,4),{w:390,h:423,scale:1.5});
  const large=api.previewCanvasDimensions(50_000,20_000,4);
  assert.equal(large.w,1120);assert.equal(large.h,1120);
  assert.ok(large.w*large.h*large.scale**2<=844_800.0001);
});

test("orbit waits for horizontal intent and does not jump on short or vertical drags",()=>{
  assert.equal(api.dragDerinOrbit(0,0,50,390),null);
  assert.equal(api.dragDerinOrbit(0,5,0,390),null);
  assert.equal(api.dragDerinOrbit(0,15,20,390),null);
  assert.equal(api.dragDerinOrbit(2,39,0,390),12);
  assert.equal(api.dragDerinOrbit(-34,-900,5,390),-42);
  assert.equal(api.dragDerinOrbit(0,NaN,1,390),null);
  assert.equal(api.dragDerinOrbit(0,19,1,0),null);
  assert.equal(api.dragDerinOrbit(0,18,0,100),10);
});

test("full camera fits all rotated bounding corners at both narrow and wide aspect",()=>{
  const points=[[-.34,-.88,.15],[.21,.84,.12],[.44,-.68,-.23],[-.50,.74,.08]];
  for(const aspect of [.39,.63,1.58]){
    const distance=api.derinFullFrameDistance(points,aspect);
    const tangent=Math.tan(26*Math.PI/360);
    for(const [x,y,z] of points){
      assert.ok(Math.abs(x)/(distance-z)/tangent/aspect<.89);
      assert.ok(Math.abs(y)/(distance-z)/tangent<.89);
    }
  }
  assert.ok(api.derinFullFrameDistance(points,.39)>api.derinFullFrameDistance(points,1.58));
  assert.throws(()=>api.derinFullFrameDistance([[NaN,0,0]],1),/kadrajı ölçülemedi/);
});

test("clothing correction requires its separate intact tuple and retained actor scope",async()=>{
  const fixed=api.DERIN_CLOTHING_PREVIEW_ASSET;
  const r={...receipt(),sha:fixed.receipt,glb:{name:"karakter.glb",size:fixed.size,hash:fixed.glb}};
  const p={manifest:fixed.receipt};
  assert.equal(api.eligibleDerinPreview(r,p),"giysi");
  assert.equal(api.eligibleDerinPreview({...r,glb:receipt().glb},p),null);
  assert.equal(api.eligibleDerinPreview({...r,sha:asset.receipt},proof()),null);
  assert.equal(api.eligibleDerinPreview({...r,storySha:"6".repeat(64)},p),null);
  let reads=0;
  await assert.rejects(api.readDerinPreview({...file(async()=>{reads++;return new ArrayBuffer(1);}),size:asset.size},
    r,p,signal()),/doğrulanmış tek Derin/u);
  assert.equal(reads,0);
  await assert.rejects(api.readDerinPreview({...file(async()=>{reads++;return new ArrayBuffer(fixed.size);}),size:fixed.size},
    r,p,signal()),/doğrulanmış tek Derin/u);
  assert.equal(reads,1);
});
