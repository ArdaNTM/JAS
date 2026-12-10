import assert from "node:assert/strict";
const url=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if(url.protocol!=="http:"||url.hostname!=="127.0.0.1")throw Error("Use a loopback production preview.");
const {chromium}=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE,args:["--no-sandbox","--disable-background-networking"]});
const baseline=process.argv.includes("--baseline-only");
const deniedBundle=process.argv.includes("--asset-failure");
const isReviewAsset=(pathname)=>/[/]assets[/]AstralAppearanceReview-.*[.](js|css)$/.test(pathname);
try{
  for(const [width,height,touch] of [[390,760,true],[568,320,false],[1280,800,false]]){
    const page=await browser.newPage({viewport:{width,height},hasTouch:touch});
    let connected=false;
    const denied=[];
    try{
      await page.addInitScript(()=>{
        window.testSideEffects=[];
        for(const method of ["getUserMedia","getDisplayMedia"])
          navigator.mediaDevices[method]=()=>{window.testSideEffects.push(method);throw Error(method);};
        const original=Storage.prototype.setItem;
        Storage.prototype.setItem=function(key,value){
          if(/crest|appearance|astral/.test(key))window.testSideEffects.push(key);
          return original.call(this,key,value);
        };
      });
      page.on("pageerror",error=>denied.push(error.message));
      await page.route("**/*",route=>{
        const request=route.request(),target=new URL(request.url());
        if(target.origin!==url.origin||request.method()!=="GET"){
          denied.push(request.method()+" "+target.pathname);return route.abort();
        }
        if(deniedBundle&&isReviewAsset(target.pathname)&&target.pathname.endsWith(".js"))return route.fulfill({status:503,body:""});
        if(target.pathname==="/api/health")return route.fulfill({status:connected?200:503,json:{status:"healthy",components:{}}});
        if(target.pathname.endsWith("/contract"))return route.fulfill({json:{contract_version:1}});
        if(target.pathname.startsWith("/api/"))return route.fulfill({status:503,json:{}});
        return route.continue();
      });
      const reviewAssets=new Set();
      page.on("request",request=>{
        const path=new URL(request.url()).pathname;
        if(isReviewAsset(path))reviewAssets.add(path);
      });
      await page.goto(url.href,{waitUntil:"domcontentloaded"});
      await page.locator('.astral-core[data-presence="offline"]').waitFor();
      const button=name=>page.getByRole("button",{name,exact:true});
      const activate=item=>touch?item.tap():item.press("Enter");
      const crest=button("AURA kısayolları"),apply=button("Görünümü uygula");
      const open=async()=>{
        if(await crest.getAttribute("aria-expanded")==="false")await activate(crest);
        await activate(button("Amblem görünümünü değiştir"));
      };
      await open();
      await page.getByRole("radio",{name:"Gece",exact:true}).check();
      await activate(button("Biçim"));
      await page.getByRole("radio",{name:"Ufuk",exact:true}).check();
      await activate(button("Hareket"));
      await page.getByRole("radio",{name:"Odak",exact:true}).check();
      assert.equal(reviewAssets.size,0,"quiet home and the three editors don't fetch optional review JS or CSS");
      await activate(button("Son kontrol"));
      const review=page.getByRole("region",{name:"Son kontrol",exact:true});
      const select=review.getByRole("combobox",{name:"Örnek durum",exact:true});
      const guide=review.getByRole("region",{name:"Durum işaretleri",exact:true});
      if(deniedBundle){
        const failure=page.getByRole("alert").filter({hasText:"Son kontrol açılamadı."});
        await failure.waitFor();
        assert.equal(await review.isVisible(),false);
        assert.equal([...reviewAssets].filter(path=>path.endsWith(".js")).length,1);
        assert.equal(await page.locator(".astral-core").getAttribute("data-appearance"),"astral");
        assert.equal(await page.locator("#aura-text-panel").isVisible(),false);
        await activate(button("Hareket"));
        assert.equal(await page.getByRole("radio",{name:"Odak",exact:true}).isChecked(),true);
        await activate(button("Biçim"));
        assert.equal(await page.getByRole("radio",{name:"Ufuk",exact:true}).isChecked(),true);
        await activate(button("Yüzey"));
        assert.equal(await page.getByRole("radio",{name:"Gece",exact:true}).isChecked(),true);
        await activate(apply);
        assert.equal(await page.locator(".astral-core").getAttribute("data-appearance"),"oled");
        assert.deepEqual(await page.evaluate(()=>window.testSideEffects),[]);
        assert.deepEqual(denied,[]);
        console.log(`RECOVERY ${width}×${height}: a rejected optional chunk does not discard the staged profile, open chat, activate a device, or prevent original Apply.`);
        continue;
      }
      if(baseline){
        await select.selectOption("wake");
        assert.equal(await review.locator('[data-contrast-signal=wake]').count(),2);
        assert.equal(await guide.count(),0);
        assert.equal(await review.getByText(/Mikrofon bu oturum için açık/).count(),0);
        assert.equal(await select.locator("optgroup").count(),0);
        console.log(`STOCK ${width}×${height}: shapes render, but no grouped signal review, wake meaning, or explicit inspection.`);
        continue;
      }

      await guide.waitFor();
      assert.deepEqual([...reviewAssets].map(path=>path.split(".").at(-1)).sort(),["css","js"]);
      const stage=review.locator('[data-profile-review=staged]');
      const current=review.locator('[data-profile-review=current]');
      const checkMarks=count=>guide.getByText(`${count} / 14 örnek işaretlendi`,{exact:true}).waitFor();
      const previous=button("Önceki işaret"),next=button("Sonraki işaret"),follow=button("Gerçek durumu izle");
      assert.deepEqual(await select.locator("optgroup").evaluateAll(groups=>groups.map(group=>group.label)),
        ["Bağlantı","Ses girişi","Yanıt ve onay"]);
      await checkMarks(0);
      await select.selectOption("arming");
      await activate(next);
      assert.equal(await select.inputValue(),"wake");
      await guide.getByRole("status").filter({hasText:"Seçilen örnek: Uyandırma sözü bekleniyor"}).waitFor();
      assert.equal(await next.evaluate(el=>document.activeElement===el),true);
      await guide.getByText(/Mikrofon bu oturum için açık/).waitFor();
      await activate(previous);
      assert.equal(await select.inputValue(),"arming");
      await select.selectOption("error");
      assert.equal(await next.getAttribute("aria-disabled"),"true");
      await next.press("Enter");
      assert.equal(await select.inputValue(),"error");
      await select.selectOption("checking");
      assert.equal(await previous.getAttribute("aria-disabled"),"true");
      await select.selectOption("wake");
      const mark=button("Uyandırma sözü bekleniyor örneği incelendi");
      await activate(mark);
      assert.equal(await mark.getAttribute("aria-pressed"),"true");
      await checkMarks(1);
      const summary=guide.locator("summary");
      await activate(summary);
      await guide.getByText(/Kalan: Mikrofon hazırlanıyor, Dinliyor/).waitFor();
      await activate(button("Biçim"));
      await activate(button("Son kontrol"));
      await checkMarks(1);
      assert.equal(await select.inputValue(),"wake");

      // Only a single pair is in the DOM, even when navigating all possible
      // signals; render proof tracks the actual SVG paths, not just labels.
      const options=await select.locator("option").evaluateAll(items=>items.map(item=>item.value));
      const paths=new Set();
      const start=Date.now();
      for(const value of options){
        await select.selectOption(value);
        await stage.locator(`[data-contrast-signal=${value}]`).waitFor();
        const stagePath=await stage.locator(`[data-contrast-signal=${value}]`).getAttribute("d");
        assert.equal(await current.locator(`[data-contrast-signal=${value}]`).getAttribute("d"),stagePath);
        assert.equal(await review.locator("[data-profile-review]").count(),2);
        paths.add(stagePath);
      }
      assert.equal(paths.size,14);
      const passTime=Date.now()-start;
      await select.selectOption("wake");
      const pair=review.getByRole("region",{name:"Kullanılan ve taslak görünüm",exact:true});
      const zoomed=review.getByRole("region",{name:"Büyük amblem örneği",exact:true});
      const compare=review.getByRole("radio",{name:"Yan yana / peş peşe",exact:true});
      const bigCurrent=review.getByRole("radio",{name:"Kullanılanı büyüt",exact:true});
      const bigDraft=review.getByRole("radio",{name:"Taslağı büyüt",exact:true});
      const specimenSize=item=>item.locator(".crest-review-plate").evaluate(node=>node.getBoundingClientRect().height);
      const pairedHeight=await specimenSize(stage);
      await compare.focus();
      await page.keyboard.press("ArrowRight");
      await zoomed.getByRole("figure",{name:"Kullanılan görünüm",exact:true}).waitFor();
      assert.equal(await bigCurrent.isChecked(),true);
      assert.equal(await stage.count(),0);
      await page.keyboard.press("ArrowRight");
      assert.equal(await bigDraft.isChecked(),true);
      assert.equal(await current.count(),0);
      assert.equal(await zoomed.locator("[data-contrast-signal=wake]").count(),1);
      assert.ok(await specimenSize(stage)>pairedHeight,JSON.stringify({height:await specimenSize(stage),pairedHeight}));
      await page.keyboard.press("Tab");
      assert.equal(await button("Hareket kareleri").evaluate(el=>document.activeElement===el),true);
      await page.keyboard.press("Tab");
      assert.equal(await zoomed.evaluate(el=>document.activeElement===el),true);
      await page.keyboard.press("End");
      await page.keyboard.press("Home");
      await page.keyboard.press("Tab");
      assert.equal(await mark.evaluate(el=>document.activeElement===el),true,"marking follows real specimen in keyboard reading order");
      // Navigation across the workshop restores the selected presentation, not
      // the original profile or a hidden chat pane.
      await activate(button("Yüzey"));
      await activate(button("Son kontrol"));
      assert.equal(await bigDraft.isChecked(),true);
      await compare.check();
      await pair.waitFor();
      assert.equal(await pair.getByRole("figure").count(),2);
      await select.selectOption("wake");
      await activate(follow);
      const live=guide.locator('[data-source="live"]');
      await live.getByText("Çekirdek çevrimdışı",{exact:true}).waitFor();
      assert.equal(await guide.getByRole("status").count(),0,"actual status is announced by the cockpit, not twice");
      assert.equal(await mark.count(),0,"actual status cannot be marked as a simulated example");
      connected=true;
      await live.getByText("Hazır",{exact:true}).waitFor();
      assert.equal(reviewAssets.size,2,"live or sample changes do not refetch the review module");
      assert.equal(await follow.evaluate(el=>document.activeElement===el),true);
      await activate(follow);
      assert.equal(await select.inputValue(),"wake");
      await checkMarks(1);

      // Real Chromium media emulation changes the policy observed by matchMedia.
      // Marks from the normal color/motion setting cannot certify this setting.
      await page.emulateMedia({reducedMotion:"reduce",forcedColors:"active"});
      await review.getByText(/^Sistem renkleri yüzey/).waitFor();
      await checkMarks(0);
      assert.deepEqual(await stage.locator("dd").allTextContents(),["Odak","Sabit"]);
      const css=await guide.evaluate(el=>{
        const me=el.querySelector(".crest-signal-guide-preview");
        const panel=el.closest(".crest-links");
        const {backgroundColor,color}=getComputedStyle(me);
        return {backgroundColor,color,overflow:panel.scrollWidth-panel.clientWidth};
      });
      assert.notEqual(css.color,css.backgroundColor);
      assert.ok(css.overflow<=2,JSON.stringify(css));
      await bigDraft.check();
      if(width!==1280){
        const cdp=await page.context().newCDPSession(page);
        await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:2.35});
        await cdp.send("Page.setFontSizes",{fontSizes:{standard:32,fixed:32}});
        await page.waitForFunction(()=>visualViewport.scale>2.3&&getComputedStyle(document.documentElement).fontSize==="32px");
        await zoomed.focus();
        await page.keyboard.press("End");
        await page.keyboard.press("Home");
        const layout=await zoomed.evaluate(el=>{
          const panel=el.closest(".crest-links"), plate=el.querySelector(".crest-review-plate");
          return {over:panel.scrollWidth-panel.clientWidth,height:plate.getBoundingClientRect().height,limit:visualViewport.height};
        });
        assert.ok(layout.over<=2&&layout.height<layout.limit,JSON.stringify(layout));
        await cdp.send("Page.setFontSizes",{fontSizes:{standard:16,fixed:16}});
        await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:1});
      }
      await compare.check();
      await select.selectOption("speaking");
      await activate(button("Konuşuyor örneği incelendi"));
      await checkMarks(1);
      await page.emulateMedia({reducedMotion:"no-preference",forcedColors:"none"});
      await review.getByText(/^Sistem renkleri yüzey/).waitFor({state:"detached"});
      await checkMarks(1);
      assert.equal(await button("Konuşuyor örneği incelendi").getAttribute("aria-pressed"),"false");
      await select.selectOption("wake");
      assert.equal(await mark.getAttribute("aria-pressed"),"true");

      await activate(button("Biçim"));
      await page.getByRole("radio",{name:"Zırh",exact:true}).check();
      await page.getByRole("radio",{name:"Ufuk",exact:true}).check();
      await activate(button("Son kontrol"));
      await checkMarks(0);
      assert.equal(await apply.getAttribute("aria-disabled"),"false","review marks are not a new gate");
      assert.equal(await page.locator(".astral-core").getAttribute("data-appearance"),"astral");
      await activate(apply);
      await review.waitFor({state:"hidden"});
      assert.equal(await page.locator(".astral-core").getAttribute("data-appearance"),"oled");
      assert.equal(await page.locator("#aura-text-panel").isVisible(),false);
      assert.deepEqual(await page.evaluate(()=>window.testSideEffects),[]);
      assert.deepEqual(denied,[]);
      console.log(`PASS ${width}×${height}: 14 distinct paths / two mounted specimens; keyed inspection, live read-only, real media, one-pane reflow and original Apply. Browser loop ${passTime} ms (automation overhead included).`);
    }finally{await page.close();}
  }
}finally{await browser.close();}
