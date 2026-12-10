import assert from "node:assert/strict";
const origin=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if(origin.protocol!=="http:"||origin.hostname!=="127.0.0.1")throw Error("Use a loopback production preview.");
const {chromium}=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE,args:["--no-sandbox","--disable-background-networking"]});
const stock=process.argv.includes("--baseline-only");
try{
  for(const [width,height,touch] of [[390,760,true],[568,320,false],[1280,800,false]]){
    const page=await browser.newPage({viewport:{width,height},hasTouch:touch});
    try{
      const unexpected=[];
      page.setDefaultTimeout(9000);
      page.on("pageerror",error=>unexpected.push(error.message));
      await page.emulateMedia({reducedMotion:"reduce",forcedColors:touch?"active":"none"});
      await page.addInitScript(()=>{
        for(const method of ["getUserMedia","getDisplayMedia"])
          navigator.mediaDevices[method]=()=>{throw Error("Unexpected native device request");};
      });
      await page.route("**/*",route=>{
        const request=route.request(),url=new URL(request.url());
        if(url.origin!==origin.origin||request.method()!=="GET"){
          unexpected.push(request.method()+" "+url.pathname);return route.abort();
        }
        if(!url.pathname.startsWith("/api/"))return route.continue();
        if(url.pathname==="/api/health")return route.fulfill({json:{status:"healthy",components:{}}});
        if(url.pathname.endsWith("/contract"))return route.fulfill({json:{contract_version:1}});
        return route.fulfill({status:503,json:{}});
      });
      await page.goto(origin.href,{waitUntil:"domcontentloaded"});
      await page.locator('.astral-core[data-presence="idle"]').waitFor();
      const button=name=>page.getByRole("button",{name,exact:true});
      const crest=button("AURA kısayolları"), latch=page.locator(".astral-composer-toggle");
      const writer=page.locator("#aura-text-panel");
      const hint=page.locator(".crest-activation-hint");
      const caption=crest.getByText("Kısayollar",{exact:true});
      const geometry=()=>crest.evaluate(node=>{
        const art=node.querySelector(".sovereign-emblem").getBoundingClientRect();
        const plate=node.closest(".astral-core").getBoundingClientRect();
        const caption=node.querySelector(".crest-touch-caption").getBoundingClientRect();
        const status=node.closest(".astral-nucleus").querySelector(".crest-label").getBoundingClientRect();
        const latch=document.querySelector(".astral-composer-toggle").getBoundingClientRect();
        const hit=document.elementFromPoint(caption.x+caption.width/2,caption.y+caption.height/2);
        const separated=(a,b)=>a.right+2<b.left||b.right+2<a.left||a.bottom+2<b.top||b.bottom+2<a.top;
        return { captionWidth:caption.width, controlsSeparate:separated(caption,status)&&separated(caption,latch)&&separated(status,latch),
          latch:[latch.x,latch.y,latch.width,latch.height],
          artCenter:[art.x+art.width/2-plate.x-plate.width/2,art.y+art.height/2-plate.y-plate.height/2],hit:node.contains(hit) };
      });
      assert.equal(await crest.count(),1,"one real button; label is not a second action");
      assert.equal(await crest.evaluate(el=>document.activeElement===el),false);
      assert.equal(await crest.getAttribute("aria-expanded"),"false");
      assert.equal(await hint.isVisible(),false,"no popup is needed before first interaction");
      assert.equal(await writer.isVisible(),false);
      assert.equal(await caption.isVisible(),!stock||touch,"first-view shortcut affordance");
      const before=await geometry();
      assert.ok(before.artCenter.every(n=>Math.abs(n)<2),"the actual metal face stays centered in the instrument");
      if(!stock||touch){
        assert.ok(before.captionWidth>35&&before.hit&&before.controlsSeparate,JSON.stringify(before));
        if(touch)await caption.tap(); else await caption.click();
      }else await crest.click();
      assert.equal(await crest.getAttribute("aria-expanded"),"true");
      assert.equal(await hint.isVisible(),false);
      assert.equal(await writer.isVisible(),false);
      assert.equal(await button("Ses ayarlarını aç").isVisible(),true);
      assert.deepEqual((await geometry()).latch,before.latch,"independent writing target does not move");
      await page.keyboard.press("Escape");
      assert.equal(await crest.getAttribute("aria-expanded"),"false");
      assert.equal(await crest.evaluate(el=>document.activeElement===el),true);
      await page.emulateMedia({reducedMotion:"reduce",forcedColors:"active"});
      assert.equal(await caption.isVisible(),!stock||touch);
      if(!stock||touch){
        const contrast=await caption.evaluate(el=>{
          const {color,backgroundColor}=getComputedStyle(el);
          const light=s=>s.match(/[0-9.]+/g).slice(0,3).reduce((sum,c,i)=>{
            const x=Number(c)/255;
            return sum+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
          },0);
          const fg=light(color),bg=light(backgroundColor);
          return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05);
        });
        assert.ok(contrast>=4.5,"system palette text retains readable contrast");
      }
      assert.equal(await latch.isVisible(),true);
      assert.deepEqual(unexpected,[]);
      console.log(`${stock?"STOCK":"PASS"} ${width}×${height}: ${stock&&!touch?"idle hides the shortcut caption":"first-view shortcut caption is readable and opens only the shortcut menu"}, one centered emblem, quiet writer, no device/write.`);
    }finally{await page.close();}
  }
}finally{await browser.close();}
