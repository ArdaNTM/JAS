import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createServer} from "vite";

const name="karakter-jale.glb";
const limits={small:32,max:48_000_000};
const scope={actor:"jale",room:"istasyon"};
const points=[-1,0,0, 0,2,1, 1,0,-1];
function scene(){
  return {
    asset:{version:"2.0"},scenes:[{nodes:[0,2]}], scene:0,
    nodes:[
      {children:[1],extras:{aura_role:"character-rig",aura_story_id:"jale",aura_location_id:"istasyon"}},
      {translation:[0,1,0]},
      {mesh:0,skin:0,translation:[2,0,0]},
    ],
    meshes:[{primitives:[{attributes:{POSITION:0},indices:1,targets:[{}]}]}], skins:[{joints:[1]}],
    buffers:[{byteLength:44}],
    bufferViews:[{buffer:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:8}],
    accessors:[
      {bufferView:0,componentType:5126,type:"VEC3",count:3},
      {bufferView:1,componentType:5123,type:"SCALAR",count:3},
    ],
  };
}
function bytes(values=points,indices=[0,1,2],edit=()=>{}){
  const doc=scene();
  edit(doc);
  const bin=Buffer.alloc(44);
  for(const [index,value] of values.entries())bin.writeFloatLE(value,index*4);
  for(const [index,value] of indices.entries())bin.writeUInt16LE(value,36+index*2);
  const text=Buffer.from(JSON.stringify(doc));
  const pad=Buffer.concat([text,Buffer.alloc((4-text.length%4)%4,32)]);
  const packet=Buffer.alloc(12+8+pad.length+8+bin.length);
  packet.write("glTF");packet.writeUInt32LE(2,4);packet.writeUInt32LE(packet.length,8);
  packet.writeUInt32LE(pad.length,12);packet.write("JSON",16);
  pad.copy(packet,20);
  packet.writeUInt32LE(bin.length,20+pad.length);packet.write("BIN\0",24+pad.length);
  bin.copy(packet,28+pad.length);
  return packet;
}
function pin(buffer){
  return createHash("sha256").update(buffer).digest("hex");
}
function proof(contents){
  return {manifest:"a".repeat(64),preview:"b".repeat(64),files:new Map([[name,pin(contents)]])};
}
function memoryFile(contents,filename=name){
  return new File([contents],filename,{type:"model/gltf-binary"});
}
const active=()=>new AbortController().signal;
test("one-actor technical mesh opens only the separately selected copy governed by the exact production receipt",async t=>{
  const vite=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>vite.close());
  const api=await vite.ssrLoadModule("/src/spatial/receiptNativePortraitGlb.ts");
  const inspect=api.inspectReceiptNativePortraitGlb;
  const good=bytes();
  await t.test("actual float and index bytes produce an asymmetric turnable triangle, not a generic preview",async()=>{
    const result=await inspect(memoryFile(good),scope,proof(good),active());
    assert.equal(result.assetSha,pin(good));
    assert.equal(result.manifest,proof(good).manifest);
    assert.deepEqual([...result.points],[-.5,-.5,0, 0,.5,.5, .5,-.5,-.5]);
    assert.deepEqual([result.width,result.height,result.depth],[2,2,2]);
    assert.deepEqual([result.vertices,result.triangles,result.joints,result.expressionTargetCount],[3,1,1,1]);
    const front=api.portraitMeshProjector(api.portraitMeshView(0,1),250)([.5,-.5,-.5]);
    const side=api.portraitMeshProjector(api.portraitMeshView(-90,1),250)([.5,-.5,-.5]);
    assert.notDeepEqual(side,front);
    assert.deepEqual(api.portraitMeshView(200,.2),{yaw:90,zoom:.7});
    assert.deepEqual(api.portraitMeshView(-75,5),{yaw:-75,zoom:1.7});
    assert.deepEqual(api.portraitMeshView(NaN,Infinity),{yaw:0,zoom:1});
  });
  await t.test("filename and bounds are checked before reading; equal filename is not sufficient",async()=>{
    for(const [filename,size] of [["KARAKTER-JALE.GLB",good.length],
      ["mekan-istasyon.glb",good.length],["karakter-jale.glb ",good.length],[name,limits.small-1],
      [name,limits.max+1],[name,1.5]]){
      await assert.rejects(inspect({name:filename,size,arrayBuffer:()=>assert.fail("invalid local file was opened")},
        scope,proof(good),active()),/makbuzdaki dosya değil/u);
    }
    await assert.rejects(inspect(memoryFile(bytes([-1,0,0, 0,2,1, 2,0,-1])),scope,proof(good),active()),
      /makbuzdaki dosya değil/u);
  });
  await t.test("a valid GLB vertex color accessor contributes exact sampled corner factors",async()=>{
    // Synthetic base triangle uses the same finite float VEC3 layout for both
    // positions and dummy colors, allowing a direct native-byte assertion.
    const corners=[.1,.1,.1, .2,.7,.5, .9,.1,.2];
    const shape=bytes(corners,[0,1,2],d=>{
      d.meshes[0].primitives[0].attributes.COLOR_0=0;
      d.meshes[0].primitives[0].material=0;
      d.materials=[{name:"Yerel · yüzey",pbrMetallicRoughness:{baseColorFactor:[.6,.5,.4,1]}}];
    });
    const output=await inspect(memoryFile(shape),scope,proof(shape),active());
    assert.equal(output.surface.state,"ready");
    assert.deepEqual(output.surface.materials[0].color,[.6,.5,.4]);
    assert.deepEqual([...output.surface.cornerColors],[...Float32Array.from(corners)]);
  });
  await t.test("a file may keep its verified wireframe while material inspection fails closed",async()=>{
    const forms=[
      ["doku",d=>{
        d.materials=[{pbrMetallicRoughness:{baseColorTexture:{index:0}}}];
        d.meshes[0].primitives[0].material=0;
      }],
      ["renk-niteligi",d=>{d.meshes[0].primitives[0].attributes.COLOR_0=0;}],
      ["malzeme",d=>{d.meshes[0].primitives[0].material=161;}],
    ];
    for(const [reason,edit] of forms){
      const shape=bytes(points,[0,1,2],edit);
      const result=await inspect(memoryFile(shape),scope,proof(shape),active());
      assert.equal(result.triangles,1);
      assert.deepEqual(result.surface,{state:"unsupported",reason});
    }
  });
  await t.test("real abort fences asynchronous read even after the bytes are made available",async()=>{
    const controller=new AbortController();
    let done;
    const pending=inspect({name,size:good.length,arrayBuffer:()=>new Promise(resolve=>{done=resolve;})},
      scope,proof(good),controller.signal);
    controller.abort();
    done(Uint8Array.from(good).buffer);
    await assert.rejects(pending,{name:"AbortError"});
  });
  await t.test("even a matching hash does not waive exact actor/room, single rig, no external resources, graph and read caps",async()=>{
    const no=(edit,values=points,indices=[0,1,2])=>{
      const asset=bytes(values,indices,edit);
      return assert.rejects(inspect(memoryFile(asset),scope,proof(asset),active()),
        /tek seçili karakter için|gömülü verili geçerli/u);
    };
    await no(d=>{d.nodes[0].extras.aura_story_id="ipek";});
    await no(d=>{d.nodes[0].extras.aura_location_id="park";});
    await no(d=>{d.nodes[1].extras=d.nodes[0].extras;});
    await no(d=>{d.nodes[1].children=[0];});
    await no(d=>{d.scenes[0].nodes.push(1);});
    await no(d=>{d.nodes[2].skin=1;});
    await no(d=>{d.skins[0].joints=[1,1];});
    await no(d=>{d.skins[0].joints=[2];});
    await no(d=>{d.buffers[0].uri="file:///not-selected.glb";});
    await no(d=>{d.extensionsRequired=["KHR_draco_mesh_compression"];});
    await no(d=>{d.meshes[0].primitives[0].mode=1;});
    await no(d=>{d.accessors[0].count=600001;});
    await no(d=>{d.accessors[0].byteOffset=2;});
    await no(d=>{d.accessors[0].sparse={count:1};});
    await no(d=>{d.accessors[0].componentType=5123;});
    await no(()=>{},points,[0,1,99]);
    await no(()=>{},[NaN,0,0, 0,2,1, 1,0,-1]);
    await no(()=>{},[-1,0,0, 1,0,0, 2,0,0]);
  });
});
