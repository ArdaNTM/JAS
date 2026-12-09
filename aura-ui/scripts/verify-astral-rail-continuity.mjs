import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const executablePath = process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath();
const disallowed = new Set(["--disable-web-security","--disable-site-isolation-trials","--allow-running-insecure-content","--single-process"]);
const browserArgs = runtime?.args.filter(arg => !disallowed.has(arg.split("=")[0]));
const evidence = process.env.AURA_EVIDENCE_DIR;
const number="[+-]?(?:[0-9]*\\.)?[0-9]+";
const arcPath = new RegExp(`M(${number}) (${number})A(${number}) (${number}) 0 ([01]) 1 (${number}) (${number})`,"g");
const names=["rim","rail","interior","shoulders"];
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<.04,`${actual} must match ${expected}`);
const compare=(native,rails)=>{
  let offset=0;
  assert.deepEqual(rails.map(rail=>rail.name),names);
  for (const rail of rails) {
    if (rail.circle) {
      const row=native[offset++];
      close(rail.circle[0],80); close(rail.circle[1],80); close(rail.circle[2],row.radius);
      close(row.end-row.start,Math.PI*2);
      continue;
    }
    const segments=[...rail.path.matchAll(arcPath)].map(match=>match.slice(1).map(Number));
    assert.ok(segments.length>0,rail.name);
    for (const [x0,y0,rx,ry,large,x1,y1] of segments) {
      const row=native[offset++];
      close(rx,row.radius); close(ry,row.radius);
      close(x0,80+Math.cos(row.start)*row.radius); close(y0,80+Math.sin(row.start)*row.radius);
      close(x1,80+Math.cos(row.end)*row.radius); close(y1,80+Math.sin(row.end)*row.radius);
      assert.equal(large,Number(row.end-row.start>Math.PI));
    }
  }
  assert.equal(offset,rails[0].circle ? 5 : 8,"both shapes retain their native arc rhythm");
};

for (const [width,height,touch] of [[1280,800,false],[390,760,true]]) {
  const browser = await chromium.launch({ executablePath,args:browserArgs });
  try {
    const page=await browser.newPage({ viewport:{ width,height },hasTouch:touch,deviceScaleFactor:touch?2:1 });
    await page.emulateMedia({ reducedMotion:"reduce",forcedColors:"none" });
    const violations=[];
    page.on("pageerror",error=>violations.push(error.message));
    await page.addInitScript(()=>{
      navigator.mediaDevices.getUserMedia=()=>{ throw Error("Unexpected native device request"); };
      const clear=CanvasRenderingContext2D.prototype.clearRect;
      const arc=CanvasRenderingContext2D.prototype.arc;
      const match=context=>context.canvas.matches(".astral-core > canvas");
      window.nativeDial={ arcs:[],paints:0 };
      CanvasRenderingContext2D.prototype.clearRect=function(...args) {
        if (match(this)) { window.nativeDial.arcs=[]; window.nativeDial.paints++; }
        return clear.apply(this,args);
      };
      CanvasRenderingContext2D.prototype.arc=function(x,y,radius,start,end,...tail) {
        if (match(this)) window.nativeDial.arcs.push({
          radius:radius / this.canvas.getBoundingClientRect().width * 160,start,end,
        });
        return arc.call(this,x,y,radius,start,end,...tail);
      };
    });
    await page.route("**/*",route=>{
      const request=route.request(), url=new URL(request.url());
      if (url.origin!==origin.origin) { violations.push(url.origin); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname==="/api/health") return route.fulfill({ json:{ status:"healthy",components:{} } });
      if (url.pathname.endsWith("/contract")) return route.fulfill({ json:{ contract_version:1 } });
      if (request.method()!=="GET") violations.push(request.method()+" "+url.pathname);
      return route.fulfill({ status:503,json:{} });
    });
    await page.goto(origin.href,{ waitUntil:"domcontentloaded" });
    const button=name=>page.getByRole("button",{ name,exact:true });
    const activate=target=>touch?target.tap():target.click();
    const core=page.locator('.astral-core[data-presence="idle"]');
    const crest=button("AURA kısayolları");
    const writer=page.locator("#aura-text-panel");
    const canvas=core.locator(":scope > canvas");
    const vector=core.locator(":scope > .astral-contrast-dial");
    const rails=()=>vector.locator("[data-dial-rail]").evaluateAll(nodes=>nodes.map(node=>({
      name:node.dataset.dialRail,
      circle:node.tagName==="circle" ? ["cx","cy","r"].map(key=>Number(node.getAttribute(key))) : null,
      path:node.getAttribute("d"),
    })));
    const witness=()=>page.evaluate(()=>window.nativeDial);
    const save=async name=>{
      if (!evidence) return;
      await mkdir(evidence,{ recursive:true });
      await page.screenshot({path:join(evidence,width+"-"+name+".png")});
    };
    function bitmap() {
      return canvas.evaluate(node=>node.getContext("2d").getImageData(node.width>>1,node.height>>1,1,1).data[3]);
    }
    await page.locator('.astral-core[data-crest-canvas-ready="true"]').waitFor();
    for (const [shape,length] of [["armor",7],["horizon",10]]) {
      if (shape==="horizon") {
        await activate(crest);
        await activate(button("Amblem görünümünü değiştir"));
        const panel=page.getByRole("region",{ name:"Amblem görünümü",exact:true });
        await activate(panel.getByRole("button",{ name:"Biçim",exact:true }));
        await panel.getByRole("radio",{ name:"Ufuk",exact:true }).check();
        await activate(panel.getByRole("button",{ name:"Görünümü uygula",exact:true }));
        await page.keyboard.press("Escape");
      }
      await page.waitForFunction(count=>window.nativeDial.arcs.length===count,length);
      assert.equal(await crest.locator(".sovereign-emblem").getAttribute("data-crest-shape"),shape);
      assert.ok(await bitmap()>0);
      const old=await witness();
      const bounds=await crest.boundingBox();
      await save(shape+"-live");
      await page.emulateMedia({ reducedMotion:"reduce",forcedColors:"active",colorScheme:"light" });
      await vector.waitFor();
      compare(old.arcs,await rails());
      assert.equal(await vector.getAttribute("aria-hidden"),"true");
      assert.equal(await vector.locator("[data-contrast-signal]").getAttribute("data-contrast-signal"),"idle");
      assert.equal(await vector.locator(".astral-contrast-cardinals").evaluate(node=>getComputedStyle(node).stroke),"rgb(0, 0, 0)");
      assert.equal(await canvas.evaluate(node=>getComputedStyle(node).visibility),"hidden");
      assert.deepEqual(await crest.boundingBox(),bounds,"renderer switch cannot move the real crest control");
      const forced=await witness();
      await save(shape+"-forced");
      assert.equal((await witness()).paints,forced.paints);
      await page.emulateMedia({ reducedMotion:"reduce",forcedColors:"none" });
      await vector.waitFor({state:"hidden"});

      await canvas.evaluate(node=>node.dispatchEvent(new Event("contextlost")));
      await vector.waitFor();
      compare(old.arcs,await rails());
      assert.equal(await vector.evaluate(node=>getComputedStyle(node).stroke),"rgb(118, 146, 155)");
      assert.equal(await core.locator(".crest-status-primary").innerText(),"Hazır");
      assert.equal(await writer.isVisible(),false);
      await save(shape+"-local-vector");
      await canvas.evaluate(node=>node.dispatchEvent(new Event("contextrestored")));
      await vector.waitFor({state:"hidden"});
      assert.ok(await bitmap()>0);
    }
    assert.deepEqual(violations,[]);
    console.log(`PASS ${width}×${height}: live and fallback share radii/sweeps on Zırh/Ufuk, fixed visibility and truthful state across restore`);
  } finally { await browser.close(); }
}
