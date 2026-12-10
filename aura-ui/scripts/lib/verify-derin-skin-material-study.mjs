/** Compare real fixed Derin material channels through the same actual AURA renderer. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";

const hash=data=>createHash("sha256").update(data).digest("hex");
export const SKIN_STUDY_SHA="de34edb5b08198d08a13a3bc7e70078030cfc56618f779e4837524105bf23ccc";
export const SKIN_REFERENCE_SHA="f3684b516cf5b6858c010ac33497713bd8fb2eaad06aa45d9c561600c8cd72c2";

async function capture(canvas){
  await canvas.scrollIntoViewIfNeeded();
  await canvas.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  return canvas.evaluate(el=>el.toDataURL("image/png").split(",")[1]);
}

async function collectMetrics(page,frames){
  return page.evaluate(async data=>{
    async function read(input){
      const bytes=Uint8Array.from(atob(input),a=>a.charCodeAt(0));
      const b=await createImageBitmap(new Blob([bytes],{type:"image/png"}));
      try{
        const ct=new OffscreenCanvas(b.width,b.height).getContext("2d",{willReadFrequently:true});
        ct.drawImage(b,0,0);
        return {size:[b.width,b.height],pixels:ct.getImageData(0,0,b.width,b.height).data};
      }finally{b.close();}
    }
    const original=await read(data.onceki);
    const results={};
    for(const mode of ["renk","puruz","birlikte"]){
      const mapped=await read(data[mode]);
      if(original.size.some((value,axis)=>value!==mapped.size[axis]))throw Error("Eş cilt kadrajı boyutu değişti.");
      let count=0,maxDelta=0,background=0;
      for(let i=0;i<original.pixels.length;i+=4){
        const src=original.pixels,dst=mapped.pixels;
        const delta=Math.max(Math.abs(src[i]-dst[i]),Math.abs(src[i+1]-dst[i+1]),Math.abs(src[i+2]-dst[i+2]));
        if(delta===0)continue;
        count++;maxDelta=Math.max(maxDelta,delta);
        if(src[i]===src[0]&&src[i+1]===src[1]&&src[i+2]===src[2])background++;
      }
      results[mode]={count,maxDelta,background,total:original.pixels.length/4};
    }
    return results;
  },frames);
}

export async function verifyDerinSkinStudy(page,panel,reference,wide){
  assert.equal(hash(reference),SKIN_REFERENCE_SHA,"only the exact previous two skin atlases");
  const live=panel.getByRole("region",{name:"Derin’in etkileşimli incelemesi",exact:true});
  const opening=live.getByRole("button",{name:"Derin’i 3B olarak incele",exact:true});
  const close=live.getByRole("button",{name:"3B incelemeyi kapat",exact:true});
  const canvas=live.getByRole("img",{name:"Derin’in yerel, etkileşimli 3B görünümü",exact:true});
  const scope=live.getByRole("region",{name:"Derin’in cilt malzemesi denemesi",exact:true});
  const pick=scope.getByLabel("Önceki çizimi düzeltilmiş Derin’in GLB’si",{exact:true});
  const verify=scope.getByRole("button",{name:"Önceki cildin iki dokusunu doğrula",exact:true});
  const forget=scope.getByRole("button",{name:"Önceki cildi kaldır",exact:true});
  const modes=scope.getByRole("group",{name:"Cildin karşılaştırılan bileşeni",exact:true});
  const jaw=live.getByRole("slider",{name:/Çene açıklığı/});
  const orbit=live.getByRole("slider",{name:/Bakış açısı/});
  const reads=()=>page.evaluate(()=>window.__character.reads.filter(value=>value==="karakter.glb").length);
  const local=value=>({name:"karakter.glb",buffer:value,mimeType:"model/gltf-binary"});
  const before=await reads();
  const bitmaps=()=>page.evaluate(()=>({...window.__skinBitmaps}));
  assert.equal(await scope.count(),0);
  await opening.press("Enter");
  await scope.waitFor({timeout:25_000});
  assert.equal(await reads(),before+1);
  await orbit.press("End");
  await jaw.press("End");
  const defaultFrame=await capture(canvas);
  const bitmapBaseline=await bitmaps();
  const forged=Buffer.from(reference);forged[forged.length-1]^=1;
  await pick.setInputFiles(local(forged));
  assert.equal(await reads(),before+1,"choosing a file is not loading its maps");
  await verify.press("Enter");
  await scope.getByRole("alert").getByText(/tam GLB’si gerekli/u).waitFor();
  assert.equal(await modes.count(),0);
  assert.equal(await capture(canvas),defaultFrame);
  assert.deepEqual(await bitmaps(),bitmapBaseline,"altered reference bytes never reach a texture decoder");

  await pick.setInputFiles(local(reference));
  await page.evaluate(()=>{window.__character.delayed="karakter.glb";window.__character.resume=null;});
  await verify.press("Enter");
  await page.waitForFunction(()=>window.__character.resume!==null);
  await forget.press("Enter");
  assert.equal(await pick.evaluate(node=>document.activeElement===node),true);
  await page.evaluate(()=>window.__character.resume());
  assert.equal(await modes.count(),0,"cancelled reference may not take over a later review");

  await pick.setInputFiles(local(reference));
  await verify.press("Enter");
  await modes.waitFor({timeout:25_000});
  assert.deepEqual(await bitmaps(),{made:bitmapBaseline.made+2,closed:bitmapBaseline.closed});
  const frames={};
  const items=[
    ["onceki","Önceki malzeme"],["renk","Yalnız renk"],["puruz","Yalnız pürüz"],["birlikte","Renk ve pürüz"],
  ];
  for(const [kind,label] of items){
    const button=modes.getByRole("button",{name:label,exact:true});
    await button.press("Enter");
    await scope.getByRole("status").getByText("Görünen: "+label+".",{exact:false}).waitFor();
    assert.equal(await button.getAttribute("aria-pressed"),"true");
    assert.equal(await button.evaluate(el=>el===document.activeElement),true);
    assert.equal(await canvas.count(),1,"same WebGL context, not a second transformed screenshot");
    assert.equal(await jaw.inputValue(),"48");
    assert.equal(await orbit.inputValue(),"42");
    frames[kind]=await capture(canvas);
  }
  assert.equal(frames.birlikte,defaultFrame,"the studied material restores every original pixel");
  assert.equal(new Set(Object.values(frames)).size,4,"all four modes are distinguishable in actual pixels");
  const metrics=await collectMetrics(page,frames);
  for(const [channel,entry] of Object.entries(metrics)){
    assert.ok(entry.count>10&&entry.count<entry.total*.45&&entry.maxDelta>0,
      "skin change is visible without moving the subject: "+channel+JSON.stringify(entry));
    assert.ok(entry.background<4,"texture change must not affect the surrounding scene");
  }
  await modes.getByRole("button",{name:"Önceki malzeme",exact:true}).press("Enter");
  await forget.press("Enter");
  assert.equal(await canvas.count(),1);
  assert.deepEqual(await bitmaps(),{made:bitmapBaseline.made+2,closed:bitmapBaseline.closed+2});
  assert.equal(await capture(canvas),defaultFrame,"retiring the reference restores the new material exactly");
  await close.press("Enter");
  await opening.waitFor();
  assert.equal(await scope.count(),0);
  console.log(`PASS ${wide?1280:390}: actual same-pose four-mode Derin skin material isolation ${JSON.stringify(metrics)}`);
}
