import assert from "node:assert/strict";

const origin=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if (origin.protocol!=="http:"||origin.hostname!=="127.0.0.1") throw Error("Loopback production preview required.");
const { chromium }=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const runtime=process.env.AURA_TEST_CHROMIUM_MODULE?(await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default:null;

for (const [width,height,touch] of [[1280,800,false],[390,760,true]].filter(([width])=>!process.argv[2]||width===Number(process.argv[2]))) {
  const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE||await runtime?.executablePath(),args:runtime?.args,headless:true});
  try {
    const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,hasTouch:touch});
    let online=false;
    const external=[],mutations=[],errors=[];
    await page.emulateMedia({reducedMotion:"reduce"});
    await page.route("**/*",route=>{
      const url=new URL(route.request().url());
      if (url.origin!==origin.origin) { external.push(url.origin); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname.endsWith("/health")) return route.fulfill({status:online?200:503,json:{status:"healthy",components:{}}});
      if (url.pathname.endsWith("/contract")) return route.fulfill({json:{contract_version:1}});
      if (route.request().method()!=="GET") mutations.push(url.pathname);
      return route.fulfill({status:503,json:{}});
    });
    page.on("pageerror",error=>errors.push(error.message));
    await page.addInitScript(()=>{
      window.livePaints=0; window.demoPaints=0; window.liveArcs=[]; window.mediaRequests=0;
      navigator.mediaDevices.getUserMedia=()=>{ window.mediaRequests++; throw Error("Capture must never run."); };
      const clear=CanvasRenderingContext2D.prototype.clearRect;
      const arc=CanvasRenderingContext2D.prototype.arc;
      CanvasRenderingContext2D.prototype.clearRect=function(...args) {
        if (this.canvas.matches(".astral-core > canvas")) { window.livePaints++; window.liveArcs=[]; }
        if (this.canvas.matches(".crest-motion-demo-frame > canvas")) window.demoPaints++;
        return clear.apply(this,args);
      };
      CanvasRenderingContext2D.prototype.arc=function(x,y,r,start,end,...tail) {
        if (this.canvas.matches(".astral-core > canvas")) window.liveArcs.push([r,start,end]);
        return arc.call(this,x,y,r,start,end,...tail);
      };
    });
    await page.goto(origin.href,{waitUntil:"domcontentloaded"});
    const crest=page.getByRole("button",{name:"AURA kısayolları",exact:true});
    const live=crest.locator(".sovereign-emblem");
    const entry=page.getByRole("button",{name:"Amblem görünümünü değiştir",exact:true});
    const workshop=page.getByRole("region",{name:"Amblem görünümü",exact:true});
    const shape=workshop.getByRole("button",{name:"Biçim",exact:true});
    const apply=workshop.getByRole("button",{name:"Görünümü uygula",exact:true});
    const layout=(selector)=>page.locator(selector).evaluate(node=>({
      css:node.getBoundingClientRect().width,pixels:node.width,scale:node.getContext("2d").getTransform().a,
    }));
    const liveCanvas=".astral-core > canvas";
    const demoCanvas=".crest-motion-demo-frame > canvas";
    const active=(locator)=>touch?locator.tap():locator.click();
    async function open() {
      if (await crest.getAttribute("aria-expanded")==="false") await active(crest);
      await active(entry);
    }
    const marks=(emblem)=>emblem.locator(".crest-seal > path").evaluateAll(nodes=>nodes.filter(node=>getComputedStyle(node).display==="inline").map(node=>node.getAttribute("class").split("-").at(-1)));
    assert.equal(await live.getAttribute("data-crest-shape"),"armor");
    await crest.scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>window.livePaints>0&&document.querySelector(".astral-core").dataset.crestVisible==="true");
    const start=await layout(liveCanvas);
    assert.equal(start.pixels,Math.round(start.css));
    const cdp=await page.context().newCDPSession(page);
    const setScale=(deviceScaleFactor)=>cdp.send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor,mobile:false});
    await setScale(2);
    try {
      await page.waitForFunction(({selector,pixels})=>document.querySelector(selector)?.width===pixels,{selector:liveCanvas,pixels:Math.round(start.css*2)},{timeout:4000});
    } catch (error) {
      throw new Error(JSON.stringify({start,next:await layout(liveCanvas), ...await page.evaluate(()=>({
        dpr:window.devicePixelRatio,visibility:document.visibilityState,crest:document.querySelector(".astral-core").dataset.crestVisible,
      }))}),{cause:error});
    }
    const high=await layout(liveCanvas);
    assert.equal(high.css,start.css);
    assert.ok(Math.abs(high.scale-high.pixels/high.css)<1e-6,"Canvas matrix rounding may only differ at float precision");
    const settled=await page.evaluate(()=>window.livePaints);
    await setScale(3);
    await page.waitForTimeout(1250);
    assert.equal(await page.evaluate(()=>window.livePaints),settled,"above-cap DPR and idle do not cause extra paints");
    await open();
    await active(shape);
    await workshop.getByRole("radio",{name:"Ufuk",exact:true}).check();
    const before=workshop.locator('[data-review=applied] .sovereign-emblem');
    const after=workshop.locator('[data-review=draft] .sovereign-emblem');
    assert.equal(await before.getAttribute("data-crest-shape"),"armor");
    assert.equal(await after.getAttribute("data-crest-shape"),"horizon");
    assert.equal(await live.getAttribute("data-crest-shape"),"armor");
    assert.match(await before.locator(".crest-track").getAttribute("d"),/Z$/);
    assert.doesNotMatch(await after.locator(".crest-track").getAttribute("d"),/Z$/);
    await active(workshop.getByRole("button",{name:"Küçük önizleme",exact:true}));
    assert.equal((await after.boundingBox()).width,52);
    for (const [state,mark] of [["idle","rest"],["wake","wake"],["listening","listen"],["processing","work"],["responding","work"],["speaking","speak"],["awaiting_approval","review"],["offline","offline"],["error","offline"]]) {
      await workshop.getByRole("combobox",{name:"Örnek durum"}).selectOption(state);
      assert.deepEqual(await marks(before),[mark]);
      assert.deepEqual(await marks(after),[mark]);
      assert.deepEqual(await marks(live),["offline"]);
    }
    await page.keyboard.press("Escape");
    assert.equal(await entry.evaluate(node=>document.activeElement===node),true);
    await open();
    await active(shape);
    assert.equal(await workshop.getByRole("radio",{name:"Zırh",exact:true}).isChecked(),true);
    await workshop.getByRole("radio",{name:"Ufuk",exact:true}).check();
    await active(apply);
    assert.equal(await live.getAttribute("data-crest-shape"),"horizon");
    online=true;
    await page.waitForFunction(()=>document.querySelector(".astral-core").dataset.presence==="idle");
    assert.deepEqual(await marks(live),["rest"]);
    await page.waitForFunction(()=>window.liveArcs.length>1&&window.liveArcs.filter(([r])=>r===window.liveArcs[0][0]).length===2);
    await open();
    await active(workshop.getByRole("button",{name:"Hareket",exact:true}));
    await page.locator(demoCanvas).scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>window.demoPaints>0);
    const preview=await layout(demoCanvas);
    assert.equal(preview.pixels,Math.round(preview.css*2));
    await setScale(1.25);
    await page.waitForFunction(({selector,pixels})=>document.querySelector(selector)?.width===pixels,{selector:demoCanvas,pixels:Math.round(preview.css*1.25)},{timeout:4000});
    const changed=await page.evaluate(()=>window.demoPaints);
    await page.waitForTimeout(1150);
    assert.equal(await page.evaluate(()=>window.demoPaints),changed,"stationary demo does not continuously repaint");
    await page.reload({waitUntil:"domcontentloaded"});
    assert.equal(await live.getAttribute("data-crest-shape"),"armor");
    assert.equal(await page.evaluate(()=>window.mediaRequests),0);
    assert.deepEqual(external,[]);
    assert.deepEqual(mutations,[]);
    assert.deepEqual(errors,[]);
    console.log(`PASS ${width}×${height}: live ${start.css} CSS px → ${high.pixels} backing, preview ${preview.css} CSS px → ${preview.pixels} backing; all 9 paired seals isolated`);
  } finally { await browser.close(); }
}
