/** Browser acceptance for the real pinned opaque output, not a mock WebGL renderer. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";

const title = "Derin’in etkileşimli incelemesi";
const sceneTitle = "Derin’in yerel, etkileşimli 3B görünümü";
import {SKIN_STUDY_SHA} from "./verify-derin-skin-material-study.mjs";
const originals = new Set([
  SKIN_STUDY_SHA,
  "e9caf34b7294d3da7a7be23a7d1a83a82f3d9d818496c2b7670d087f526a664d",
  "f3684b516cf5b6858c010ac33497713bd8fb2eaad06aa45d9c561600c8cd72c2",
]);
const hash = data => createHash("sha256").update(data).digest("hex");

const clothGLB="f3684b516cf5b6858c010ac33497713bd8fb2eaad06aa45d9c561600c8cd72c2";
export function isCorrectedClothingGlb(raw){return hash(raw)===clothGLB;}

export async function collectClothingCheckpoint(panel) {
  const part=panel.getByRole("region",{name:title,exact:true});
  const toggle=part.getByRole("button",{name:"Derin’i 3B olarak incele",exact:true});
  const leave=part.getByRole("button",{name:"3B incelemeyi kapat",exact:true});
  const canvas=part.getByRole("img",{name:sceneTitle,exact:true});
  const angle=part.getByRole("slider",{name:/Bakış açısı/});
  await toggle.press("Enter");
  await angle.waitFor({timeout:25_000});
  const face=await stablePaint(canvas);
  await part.getByRole("button",{name:"Tüm karakter",exact:true}).press("Enter");
  const front=await stablePaint(canvas);
  await angle.press("End");
  const quarter=await stablePaint(canvas);
  await leave.press("Enter");
  await toggle.waitFor();
  return {face,front,quarter};
}

export async function compareClothingPaint(page, baseline, corrected, width) {
  const toData=frames=>Object.fromEntries(Object.entries(frames).map(([k,bytes])=>[k,bytes.toString("base64")]));
  const compared=await page.evaluate(async ({base,after})=>{
    async function pixels(value){
      const blob=new Blob([Uint8Array.from(atob(value),char=>char.charCodeAt(0))],{type:"image/png"});
      const image=await createImageBitmap(blob);
      try {
        const c=new OffscreenCanvas(image.width,image.height);
        const ctx=c.getContext("2d",{willReadFrequently:true});
        ctx.drawImage(image,0,0);
        return {width:c.width,height:c.height,px:ctx.getImageData(0,0,c.width,c.height).data};
      }finally{image.close();}
    }
    const results={};
    for(const key of ["face","front","quarter"]){
      const a=await pixels(base[key]),b=await pixels(after[key]);
      if(a.width!==b.width||a.height!==b.height)throw Error("Karşılaştırılan kadraj boyutları farklı.");
      const changed={overall:0,above:0,head:0,lower:0,total:a.width*a.height};
      for(let y=0;y<a.height;y++)for(let x=0;x<a.width;x++){
        const i=(y*a.width+x)*4;
        if(Math.max(...[0,1,2].map(j=>Math.abs(a.px[i+j]-b.px[i+j])))<12)continue;
        changed.overall++;
        if(y<a.height*.24)changed.above++;
        if(y<a.height*.80)changed.head++;
        if(y>=a.height*.74)changed.lower++;
      }
      results[key]=changed;
    }
    return results;
  },{base:toData(baseline),after:toData(corrected)});
  assert.ok(compared.face.head<=Math.ceil(.00015*compared.face.total),
    "isolated edge pixels only in the face region: "+JSON.stringify(compared.face));
  assert.ok(compared.face.overall<=.001*compared.face.total,
    "only a minimal lower clothing edge may differ in the portrait: "+JSON.stringify(compared.face));
  for(const name of ["front","quarter"]){
    const row=compared[name];
    assert.ok(row.above<=Math.ceil(.00015*row.total),
      "upper view above clothing remains pixel-consistent: "+JSON.stringify(row));
    assert.ok(row.lower>=1&&row.overall>row.lower,"both lower and upper clothing draw changes are present: "+JSON.stringify(row));
    assert.ok(row.overall<row.total*.04,"a framing or lighting change would cause a broad raster change");
  }
  console.log(`PASS ${width}: pinned old/new clothing Browser renderer; front/quarter/face stats ${JSON.stringify(compared)}`);
}

async function stablePaint(canvas) {
  await canvas.scrollIntoViewIfNeeded();
  await canvas.evaluate(() => new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  return Buffer.from(await canvas.evaluate(node=>node.toDataURL("image/png").split(",")[1]),"base64");
}

export async function verifyDerinPreview(page,panel,proof,glb,wide,canReplace,restore) {
  const part=panel.getByRole("region",{name:title,exact:true});
  if (!originals.has(hash(glb))) {
    assert.equal(await part.count(),0,"other reviewed assets retain the read-only stills");
    return;
  }
  const open=part.getByRole("button",{name:"Derin’i 3B olarak incele",exact:true});
  const close=part.getByRole("button",{name:"3B incelemeyi kapat",exact:true});
  const canvas=part.getByRole("img",{name:sceneTitle,exact:true});
  const jaw=part.getByRole("slider",{name:/Çene açıklığı/});
  const angle=part.getByRole("slider",{name:/Bakış açısı/});
  const all=part.getByRole("button",{name:"Tüm karakter",exact:true});
  const face=part.getByRole("button",{name:"Yüz",exact:true});
  const neutral=part.getByRole("button",{name:"Nötr görünüme dön",exact:true});
  const stat=()=>page.evaluate(()=>window.__character.reads.filter(x=>x==="karakter.glb").length);
  assert.equal(await canvas.count(),0);
  assert.ok(await proof.isVisible(),"stills are still available");
  if (wide) await open.press("Enter"); else await open.tap();
  await jaw.waitFor({timeout:25_000});
  assert.equal(await close.evaluate(el=>document.activeElement===el),true);
  assert.equal(await face.getAttribute("aria-pressed"),"true");
  assert.ok(await part.evaluate(el=>el.scrollWidth<=el.clientWidth+2));
  const baseline=await stablePaint(canvas);
  // A cleared framebuffer here is typically an unusually small PNG.
  assert.ok(baseline.length>=7_000,"actual textured face, not an empty renderer");
  await jaw.press("End");
  assert.equal(await jaw.inputValue(),"48");
  const mouth=await stablePaint(canvas);
  assert.notEqual(hash(mouth),hash(baseline),"jaw action changes actual pixel output");
  await angle.press("End");
  assert.equal(await angle.inputValue(),"42");
  const turned=await stablePaint(canvas);
  assert.notEqual(hash(turned),hash(mouth),"the selected face actually rotates");
  await all.press("Enter");
  assert.equal(await all.getAttribute("aria-pressed"),"true");
  assert.notEqual(hash(await stablePaint(canvas)),hash(turned),"whole-body view actually reframes the mesh");
  const verticalRange=await canvas.evaluate(async node=>{
    const blob=await new Promise(resolve=>node.toBlob(resolve,"image/png"));
    const still=await createImageBitmap(blob);
    try {
      const probe=new OffscreenCanvas(node.width,node.height).getContext("2d",{willReadFrequently:true});
      probe.drawImage(still,0,0);
      const rgba=probe.getImageData(0,0,node.width,node.height).data;
      const bg=Array.from(rgba.subarray(0,3));
      let low=node.height,high=0,count=0;
      for(let y=0;y<node.height;y++)for(let x=0;x<node.width;x++){
        const at=(y*node.width+x)*4;
        if(!bg.some((v,i)=>Math.abs(v-rgba[at+i])>=12))continue;
        low=Math.min(y,low);high=Math.max(high,y);count++;
      }
      return {top:low/node.height,bottom:high/node.height,count};
    }finally{still.close();}
  });
  assert.ok(verticalRange.top>=.04 && verticalRange.bottom<=.96 && verticalRange.count>250,
    "full body is inside the vertical crop, not a rescaled clipped torso: "+JSON.stringify(verticalRange));
  await neutral.press("Enter");
  assert.equal(await jaw.inputValue(),"0");
  assert.equal(await angle.inputValue(),"0");
  assert.equal(await face.getAttribute("aria-pressed"),"true");
  assert.equal(hash(await stablePaint(canvas)),hash(baseline),"the neutral render is restored exactly");
  if(wide){
    const box=await canvas.boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x+box.width*.50,box.y+box.height*.40);
    await page.mouse.down();
    await page.mouse.move(box.x+box.width*.51,box.y+box.height*.57,{steps:5});
    await page.mouse.up();
    assert.equal(await angle.inputValue(),"0","vertical motion is not an orbit command");
    await page.mouse.move(box.x+box.width*.38,box.y+box.height*.43);
    await page.mouse.down();
    await page.mouse.move(box.x+box.width*.62,box.y+box.height*.43,{steps:5});
    await page.mouse.up();
    assert.ok(Number(await angle.inputValue())>=16);
    assert.notEqual(hash(await stablePaint(canvas)),hash(baseline));
    await neutral.press("Enter");
  }

  await jaw.press("Escape");
  await open.waitFor();
  await page.waitForFunction(()=>document.activeElement?.textContent?.trim()==="Derin’i 3B olarak incele");
  assert.equal(await canvas.count(),0);
  const old=await stat();
  await page.evaluate(()=>{window.__character.delayed="karakter.glb";window.__character.resume=null;});
  await open.press("Enter");
  await page.waitForFunction(()=>window.__character.resume!==null);
  assert.equal(await stat(),old+1);
  assert.equal(await canvas.count(),0,"no renderer mounts before SHA digest");
  await close.press("Enter");
  await page.evaluate(()=>window.__character.resume());
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await canvas.count(),0,"closed load cannot reappear");

  await open.press("Enter");
  await jaw.waitFor({timeout:25_000});
  await canvas.evaluate(node=>node.dispatchEvent(new Event("webglcontextlost",{cancelable:true})));
  await part.getByRole("alert").getByText(/Aşağıdaki yerel görüntülerle/u).waitFor();
  assert.equal(await canvas.count(),0);
  assert.ok(await proof.isVisible());
  await close.press("Enter");

  // A replacement invalidates the previously validated scope. Re-check the
  // same selection explicitly before inspecting stills again.
  await open.press("Enter");
  await jaw.waitFor({timeout:25_000});
  await canReplace();
  assert.equal(await part.count(),0);
  await restore();
  await proof.waitFor();
  assert.equal(await canvas.count(),0,"a revalidated selection does not auto-open anything");
  console.log(`PASS ${wide?1280:390}: explicitly selected opaque Derin, actual jaw/view pixels, hardware-context fallback and stale load discarded.`);
}
