import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "vite";

const red={name:"Kırmızı kumaş",pbrMetallicRoughness:{baseColorFactor:[.6,.02,.01,1],roughnessFactor:.82,metallicFactor:.2}};
const green={name:"Zemin yeşili",pbrMetallicRoughness:{baseColorFactor:[.02,.64,.04,1]}};
const sample=(...values)=>Uint16Array.from(values);
const sides=(...rows)=>new Map(rows);
const source=[red,green];
const triangle=(z=0)=>[-.5,-.4,z, .5,-.4,z, 0,.5,z];
const center=frame=>Array.from(frame.rgba.slice((Math.floor(frame.height/2)*frame.width+Math.floor(frame.width/2))*4,
  (Math.floor(frame.height/2)*frame.width+Math.floor(frame.width/2))*4+4));

test("native receipt surface is a bounded opaque base-color diagnostic",async t=>{
  const vite=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>vite.close());
  const api=await vite.ssrLoadModule("/src/spatial/receiptPortraitSurface.ts");
  const inspect=api.inspectPortraitMaterials;
  const raster=api.rasterPortraitSurface;

  await t.test("reads exact declared factors and default values only for genuinely used material slots",()=>{
    const result=inspect([red,green,{normalTexture:{index:99}}],sides([1,17],[0,9],[api.NO_MATERIAL_INDEX,3]),
      sample(0,0,1,api.NO_MATERIAL_INDEX),false);
    assert.deepEqual(result,{
      state:"ready",sampleIds:sample(0,0,1,api.NO_MATERIAL_INDEX),
      materials:[{id:0,name:red.name,color:[.6,.02,.01],roughness:.82,metallic:.2,triangles:9,sampledTriangles:2},
        {id:1,name:green.name,color:[.02,.64,.04],roughness:1,metallic:1,triangles:17,sampledTriangles:1},
        {id:api.NO_MATERIAL_INDEX,name:"Varsayılan yüzey",color:[1,1,1],roughness:1,metallic:1,triangles:3,sampledTriangles:1}],
    });
    const unsafeName=inspect([{name:"../raw/local asset"}],sides([0,5]),sample(0),false);
    assert.equal(unsafeName.materials[0].name,"Malzeme 1");
    assert.equal(api.materialSwatch([0,.5,1]),"rgb(0, 188, 255)");
  });

  await t.test("unsupported alpha, texture, vertex colors and GLTF material extensions never produce an approximation",()=>{
    const withOne=(material,vertex=false)=>inspect([material],sides([0,1]),sample(0),vertex);
    for(const entry of [{alphaMode:"BLEND"},{alphaMode:"MASK",alphaCutoff:.2},
      {pbrMetallicRoughness:{baseColorFactor:[1,1,1,.4]}}]){
      assert.deepEqual(withOne(entry),{state:"unsupported",reason:"saydamlik"});
    }
    for(const entry of [{normalTexture:{index:0}},{occlusionTexture:{index:0}},{emissiveTexture:{index:1}},
      {pbrMetallicRoughness:{baseColorTexture:{index:0}}},
      {pbrMetallicRoughness:{metallicRoughnessTexture:{index:0}}}]){
      assert.deepEqual(withOne(entry),{state:"unsupported",reason:"doku"});
    }
    for(const entry of [
      {extensions:{KHR_materials_unlit:{}}},{pbrMetallicRoughness:{extensions:{}}},
      {emissiveFactor:[.1,0,0]},{pbrMetallicRoughness:{baseColorFactor:[2,0,0,1]}},
      {pbrMetallicRoughness:{roughnessFactor:-1}},{pbrMetallicRoughness:{metallicFactor:NaN}},
      {pbrMetallicRoughness:{baseColorFactor:[1,1,1]}},{doubleSided:"yes"},
      {unknownProperty:{}},{}].slice(0,-1)){
      assert.deepEqual(withOne(entry),{state:"unsupported",reason:"malzeme"});
    }
    assert.deepEqual(withOne({},true),{state:"unsupported",reason:"renk-niteligi"});
    assert.deepEqual(inspect(source,sides([50,1]),sample(50),false),{state:"unsupported",reason:"malzeme"});
    assert.deepEqual(inspect(source,sides([0,2]),sample(1),false),{state:"unsupported",reason:"malzeme"});
    assert.deepEqual(inspect(source,sides([0,1]),sample(0,0),false),{state:"unsupported",reason:"malzeme"});
  });

  await t.test("uses actual depth, not order, and highlighting preserves geometry",()=>{
    const surface=inspect(source,sides([0,1],[1,1]),sample(0,1),false);
    const nearRed=Float32Array.from([...triangle(.25),...triangle(-.25)]);
    const frame=raster(nearRed,surface,0,1,100,92,null);
    assert.ok(frame.drawnPixels>100);
    const [r,g,b,a]=center(frame);
    assert.ok(r>2*g&&r>2*b);
    assert.equal(a,255);
    const reversed=inspect(source,sides([0,1],[1,1]),sample(1,0),false);
    const farGreenFirst=Float32Array.from([...triangle(-.25),...triangle(.25)]);
    assert.deepEqual(raster(farGreenFirst,reversed,0,1,100,92,null).rgba,frame.rgba);
    const dim=raster(nearRed,surface,0,1,100,92,1);
    assert.equal(dim.drawnPixels,frame.drawnPixels);
    assert.notDeepEqual(center(dim),center(frame));
    const orbit=raster(nearRed,surface,31,1,100,92,null);
    assert.notDeepEqual(orbit.rgba,frame.rgba);
    assert.deepEqual(raster(nearRed,surface,0,1,100,92,null).rgba,frame.rgba);
  });

  await t.test("vertex factors blend in linear color and alter spatial distribution without losing coverage",()=>{
    const same=Float32Array.from(triangle());
    const cornerColors=Float32Array.from([1,0,0, 0,1,0, 0,0,1]);
    const white={pbrMetallicRoughness:{baseColorFactor:[1,1,1,1]}};
    const plain=inspect([white],sides([0,1]),sample(0),false);
    const layered=inspect([white],sides([0,1]),sample(0),false,cornerColors);
    const staticFrame=raster(same,plain,0,1,96,96,null);
    const frame=raster(same,layered,0,1,96,96,null);
    assert.equal(frame.drawnPixels,staticFrame.drawnPixels);
    assert.notDeepEqual(frame.rgba,staticFrame.rgba);
    const at=(x,y)=>[...frame.rgba.slice((y*96+x)*4,(y*96+x)*4+3)];
    const left=at(21,70),right=at(75,70),top=at(48,17);
    assert.ok(left[0]>left[1]&&left[0]>left[2]);
    assert.ok(right[1]>right[0]&&right[1]>right[2]);
    assert.ok(top[2]>top[0]&&top[2]>top[1]);
    assert.deepEqual(inspect([white],sides([0,1]),sample(0),false,new Float32Array(2)),
      {state:"unsupported",reason:"renk-niteligi"});
  });

  await t.test("hard finite pixel and resolution bounds, no partial image after budget",()=>{
    const surface=inspect([red],sides([0,200]),new Uint16Array(200),false);
    const repeated=Float32Array.from(Array.from({length:200},()=>triangle()).flat());
    const saturated=raster(repeated,surface,0,1.7,1400,800,null);
    assert.deepEqual(saturated,{width:api.SURFACE_DIMENSION_MAX,height:api.SURFACE_DIMENSION_MAX,reason:"budget"});
    const lower=raster(repeated,surface,0,.7,50,45,null);
    assert.ok(lower.drawnPixels>30);
    assert.equal(lower.rgba.length,50*45*4);
    assert.deepEqual(raster(new Float32Array(2),surface,0,1,40,40,null),{width:40,height:40,reason:"budget"});
    let checks=0;
    const stopped=raster(repeated,surface,0,.7,50,45,null,()=>++checks===3);
    assert.deepEqual(stopped,{width:50,height:45,reason:"budget"});
    assert.equal(checks,3,"cooperative deadline discards an already started frame");
  });
});
