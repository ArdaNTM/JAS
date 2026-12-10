import assert from "node:assert/strict";
const url=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if(url.protocol!=="http:"||url.hostname!=="127.0.0.1")throw Error("Use a loopback production preview.");
const {chromium}=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE,args:["--no-sandbox","--disable-background-networking"]});
const baseline=process.argv.includes("--baseline-only");
try {
  for(const [width,height,touch] of [[390,760,true],[568,320,false],[1280,800,false]]){
    const page=await browser.newPage({viewport:{width,height},hasTouch:touch});
    const unexpected=[],writes=[];
    let releaseReply=null;
    try{
      page.setDefaultTimeout(7500);
      await page.emulateMedia({reducedMotion:"no-preference",forcedColors:"none"});
      await page.addInitScript(()=>{
        window.noCapture=[];
        window.previewPaints=[];
        window.previewCanvasFail=false;
        for(const method of ["getUserMedia","getDisplayMedia"])
          navigator.mediaDevices[method]=()=>{window.noCapture.push(method);throw Error(method);};
        const original=HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext=function(...args){
          if(this.dataset.reviewMotion&&window.previewCanvasFail)return null;
          return original.apply(this,args);
        };
        const clear=CanvasRenderingContext2D.prototype.clearRect;
        CanvasRenderingContext2D.prototype.clearRect=function(...args){
          if(this.canvas.dataset.reviewMotion)window.previewPaints.push({side:this.canvas.dataset.reviewMotion,time:performance.now()});
          return clear.apply(this,args);
        };
        const write=Storage.prototype.setItem;
        Storage.prototype.setItem=function(key,value){
          if(/crest|appearance|astral/.test(key))window.noCapture.push(key);
          return write.call(this,key,value);
        };
      });
      page.on("pageerror",error=>unexpected.push(error.message));
      await page.route("**/*",route=>{
        const request=route.request(),target=new URL(request.url());
        if(target.origin!==url.origin){unexpected.push(request.method()+" "+target.hostname);return route.abort();}
        if(!target.pathname.startsWith("/api/"))return route.continue();
        if(target.pathname==="/api/assistant/respond/stream"&&request.method()==="POST"){
          writes.push("typed fixture");
          return new Promise(resolve=>{
            releaseReply=()=>resolve(route.fulfill({contentType:"application/x-ndjson",body:'{"delta":"Yerel deneme tamamlandı."}\n{"done":true}\n'}));
          });
        }
        if(request.method()!=="GET"){unexpected.push(request.method()+" "+target.pathname);return route.abort();}
        if(target.pathname==="/api/health")return route.fulfill({json:{status:"healthy",components:{}}});
        if(target.pathname.endsWith("/contract"))return route.fulfill({json:{contract_version:1}});
        return route.fulfill({status:503,json:{}});
      });
      await page.goto(url.href,{waitUntil:"domcontentloaded"});
      await page.locator('.astral-core[data-presence="idle"]').waitFor();
      const button=name=>page.getByRole("button",{name,exact:true});
      const activate=item=>touch?item.tap():item.press("Enter");
      const crest=button("AURA kısayolları"),apply=button("Görünümü uygula");
      const writer=page.locator("#aura-text-panel");
      await activate(crest);
      await activate(button("Amblem görünümünü değiştir"));
      await page.getByRole("radio",{name:"Gece",exact:true}).check();
      await activate(button("Biçim"));
      await page.getByRole("radio",{name:"Ufuk",exact:true}).check();
      await activate(button("Hareket"));
      await page.getByRole("radio",{name:"Odak",exact:true}).check();
      await activate(button("Son kontrol"));
      const review=page.getByRole("region",{name:"Son kontrol",exact:true});
      const toggle=button("Hareket kareleri"),sample=review.getByRole("combobox",{name:"Örnek durum",exact:true});
      const current=review.locator('[data-profile-review=current]');
      const staged=review.locator('[data-profile-review=staged]');
      const controls=review.getByRole("region",{name:"Aynı anda hareketi karşılaştır",exact:true});
      const core=page.locator(".astral-core");
      const crestState=()=>core.evaluate(node=>[node.dataset.appearance,node.dataset.crestMotion,node.dataset.presence]);
      await sample.selectOption("processing");
      if(baseline){
        for(const side of [current,staged]){
          assert.equal(await side.locator('[data-contrast-signal=processing]').count(),1);
          assert.equal(await side.locator("canvas").count(),0);
        }
        assert.equal(await toggle.count(),0);
        assert.equal(await review.getByRole("slider").count(),0);
        assert.deepEqual(await crestState(),["astral","flow","idle"]);
        console.log(`STOCK ${width}×${height}: Flow and Focus show static processing paths but cannot be evaluated at the same time position.`);
        continue;
      }

      await toggle.waitFor();
      assert.equal(await toggle.getAttribute("aria-pressed"),"false");
      assert.equal(await review.locator("canvas").count(),0);
      assert.deepEqual(await page.evaluate(()=>window.previewPaints),[]);
      await activate(toggle);
      const slider=review.getByRole("slider",{name:"Karşılaştırma anı",exact:true});
      const play=button("Kısa karşılaştırmayı oynat");
      const stop=button("Karşılaştırmayı durdur");
      const ready=side=>side.locator('[data-review-motion-ready=true]').waitFor();
      const canvas=side=>side.locator("canvas[data-review-motion]");
      const pixelSample=side=>canvas(side).evaluate(async node=>{
        // Scroll is deliberately asynchronous. Read PNG only after the actual
        // next scroll/redraw opportunity, not the previously displayed frame.
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const pixels=new TextEncoder().encode(node.toDataURL());
        return [...new Uint8Array(await crypto.subtle.digest("SHA-256",pixels))].map(byte=>byte.toString(16).padStart(2,"0")).join("");
      });
      const status=text=>controls.getByRole("status").filter({hasText:text}).waitFor();
      const seek=async(name,value)=>{
        await activate(button(name));
        assert.equal(await slider.inputValue(),String(value));
      };
      const chooseLayout=async(name)=>review.getByRole("radio",{name,exact:true}).check();
      const scrollToFigure=side=>side.locator(".crest-review-plate").evaluate(node=>node.scrollIntoView({block:"center",inline:"nearest"}));
      const keepStageVisible=()=>review.locator('[data-review-motion]').first().evaluate(node=>{
        const pane=node.closest(".crest-links"), rect=node.getBoundingClientRect(), panel=pane.getBoundingClientRect();
        pane.scrollTop+=rect.top-panel.top-42;
      });

      for(const [slot,radio] of [[current,"Kullanılanı büyüt"],[staged,"Taslağı büyüt"]]){
        await chooseLayout(radio);
        assert.equal(await review.locator("canvas[data-review-motion]").count(),1);
        await seek("Geçiş sırasında",320);
        await scrollToFigure(slot);
        await ready(slot);
        const mid=await pixelSample(slot);
        await seek("Odak durduğunda",640);
        await scrollToFigure(slot);
        await ready(slot);
        const atStop=await pixelSample(slot);
        assert.notEqual(atStop,mid,`${radio} pixels must change from 320ms to 640ms`);
        await seek("Daha sonra",1600);
        await scrollToFigure(slot);
        await ready(slot);
        const later=await pixelSample(slot);
        if(slot===current)assert.notEqual(later,atStop,"Flow continues after 640ms");
        else assert.equal(later,atStop,"Focus is visually still after 640ms");
        assert.deepEqual(await controls.locator("dd").allTextContents(),["Akış sürüyor","Geçiş tamamlandı"]);
      }
      assert.deepEqual(await crestState(),["astral","flow","idle"]);
      assert.equal(await writer.isVisible(),false);
      assert.equal(await apply.getAttribute("aria-disabled"),"false");
      await chooseLayout(width===1280?"Yan yana / peş peşe":"Kullanılanı büyüt");
      assert.equal(await slider.inputValue(),"1600","layout changes preserve the comparison time");
      await seek("Başlangıç",0);
      await keepStageVisible();
      await activate(play);
      await status("Karşılaştırma oynuyor.");
      await page.waitForTimeout(140);
      await stop.evaluate(node=>node.focus({preventScroll:true}));
      await page.keyboard.press("Enter");
      await status("Seçili kare korunuyor.");
      const manualTime=Number(await slider.inputValue());
      assert.ok(manualTime>0&&manualTime<1600,manualTime);

      await keepStageVisible();
      await page.evaluate(()=>{window.previewPaints=[];});
      await play.evaluate(node=>node.focus({preventScroll:true}));
      await keepStageVisible();
      await page.keyboard.press("Enter");
      await status("Karşılaştırma bitti.");
      assert.equal(await slider.inputValue(),"1600");
      const paintCount=await page.evaluate(()=>window.previewPaints.reduce((out,paint)=>{
        out[paint.side]=(out[paint.side]||0)+1;return out;
      },{}));
      assert.ok(paintCount.current>=15&&paintCount.current<=51,JSON.stringify(paintCount));
      if(width===1280)assert.ok(paintCount.staged>=6&&paintCount.staged<paintCount.current,JSON.stringify(paintCount));
      const afterComplete=await page.evaluate(()=>window.previewPaints.length);
      await page.waitForTimeout(180);
      assert.equal(await page.evaluate(()=>window.previewPaints.length),afterComplete,"no loop survives the bounded playback");

      await keepStageVisible();
      await play.evaluate(node=>node.focus({preventScroll:true}));
      await keepStageVisible();
      await page.keyboard.press("Enter");
      await status("Karşılaştırma oynuyor.");
      await review.locator("canvas").first().evaluate(el=>el.closest(".crest-links").scrollTop=0);
      await status("Örnekler sığmadığı için oynatma durdu.");
      const afterClip=await page.evaluate(()=>window.previewPaints.length);
      await page.waitForTimeout(180);
      assert.equal(await page.evaluate(()=>window.previewPaints.length),afterClip);
      await scrollToFigure(current);
      assert.notEqual(await stop.getAttribute("aria-disabled"),"false","return to view does not restart");

      await keepStageVisible();
      await play.evaluate(node=>node.focus({preventScroll:true}));
      await keepStageVisible();
      await page.keyboard.press("Enter");
      await status("Karşılaştırma oynuyor.");
      await page.emulateMedia({reducedMotion:"reduce",forcedColors:"none"});
      await review.locator('.crest-review-motion button[aria-disabled=true]').first().waitFor();
      await review.locator("canvas").first().waitFor({state:"detached"});
      assert.equal(await toggle.getAttribute("aria-disabled"),"true");
      assert.equal(await review.locator("canvas").count(),0);
      assert.equal(await current.locator(".astral-contrast-dial").evaluate(el=>getComputedStyle(el).visibility),"visible");
      await page.emulateMedia({reducedMotion:"no-preference",forcedColors:"active"});
      await review.locator('.crest-review-motion button[aria-disabled=true]').first().waitFor();
      await review.locator("canvas").first().waitFor({state:"detached"});
      assert.equal(await toggle.getAttribute("aria-disabled"),"true");
      assert.equal(await review.locator("canvas").count(),0);
      await page.emulateMedia({reducedMotion:"no-preference",forcedColors:"none"});
      await review.locator('.crest-review-motion button[aria-disabled=false]').first().waitFor();
      assert.equal(await toggle.getAttribute("aria-pressed"),"false");
      assert.equal(await review.locator("canvas").count(),0);
      await activate(toggle);
      await keepStageVisible();
      await activate(play);
      await status("Karşılaştırma oynuyor.");
      await page.emulateMedia({reducedMotion:"no-preference",forcedColors:"active"});
      await review.locator("canvas").first().waitFor({state:"detached"});
      assert.equal(await toggle.evaluate(el=>document.activeElement===el),true);
      assert.equal(await toggle.getAttribute("aria-disabled"),"true");
      assert.equal(await current.locator(".astral-contrast-dial").evaluate(el=>getComputedStyle(el).visibility),"visible");

      await page.emulateMedia({reducedMotion:"no-preference",forcedColors:"none"});
      await review.locator('.crest-review-motion button[aria-disabled=false]').first().waitFor();
      await page.evaluate(()=>{window.previewCanvasFail=true;});
      await activate(toggle);
      await keepStageVisible();
      await activate(play);
      await status("Çizim hazırlanamadı");
      assert.equal(await current.locator(".astral-contrast-dial").evaluate(el=>getComputedStyle(el).visibility),"visible");
      await page.evaluate(()=>{window.previewCanvasFail=false;});
      await activate(toggle);
      assert.equal(await review.locator("canvas").count(),0);
      if(width===568){
        const cdp=await page.context().newCDPSession(page);
        await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:2.35});
        await cdp.send("Page.setFontSizes",{fontSizes:{standard:32,fixed:32}});
        await page.waitForFunction(()=>visualViewport.scale>2.3&&getComputedStyle(document.documentElement).fontSize==="32px");
        await chooseLayout("Yan yana / peş peşe");
        assert.equal(await toggle.getAttribute("aria-disabled"),"false");
        await activate(toggle);
        await activate(play);
        await status("Örnekler sığmadığı için oynatma durdu.");
        const narrow=await review.evaluate(node=>{
          const panel=node.closest(".crest-links"), rect=panel.getBoundingClientRect();
          return {width:rect.width,visible:visualViewport.width,overflow:panel.scrollWidth-panel.clientWidth};
        });
        assert.ok(narrow.width<narrow.visible&&narrow.overflow<=2,JSON.stringify(narrow));
        await seek("Odak durduğunda",640);
        await activate(toggle);
        await cdp.send("Page.setFontSizes",{fontSizes:{standard:16,fixed:16}});
        await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:1});
      }
      assert.deepEqual(await crestState(),["astral","flow","idle"]);
      assert.deepEqual(writes,[]);
      if(width===1280){
        // A genuine application request is held by a local route fixture.
        // Clicking the review must neither complete it nor send another.
        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");
        if(await button("Ayarlar ve araçlar").isVisible()){
          await activate(button("Ayarlar ve araçlar"));
          await activate(button("Sesli sohbet"));
          const dialog=page.getByRole("dialog");
          const response=dialog.getByRole("button",{name:"Yanıt sesi",exact:true});
          if(await response.getAttribute("aria-pressed")==="true")await activate(response);
          await activate(dialog.getByRole("button",{name:"Kapat",exact:true}));
        }
        await activate(button("Yazı panelini aç"));
        await writer.getByRole("textbox",{name:"AURA sohbet mesajı",exact:true}).fill("Yalnız bu test isteği.");
        await activate(button("Sohbeti gönder"));
        await page.locator('.astral-core[data-presence="processing"]').waitFor();
        await activate(button("Yazıyı gizle"));
        await activate(crest);
        await activate(button("Amblem görünümünü değiştir"));
        await activate(button("Hareket"));
        await page.getByRole("radio",{name:"Odak",exact:true}).check();
        await activate(button("Son kontrol"));
        await activate(button("Gerçek durumu izle"));
        await review.locator('[data-source="live"]').getByText("İşliyor",{exact:true}).waitFor();
        assert.equal(await sample.count(),0);
        await activate(toggle);
        await chooseLayout("Kullanılanı büyüt");
        await seek("Geçiş sırasında",320);
        await scrollToFigure(current);
        await ready(current);
        assert.equal(await current.getAttribute("data-presence"),"processing");
        assert.deepEqual(await crestState(),["astral","flow","processing"]);
        await slider.focus();
        const release=releaseReply;
        releaseReply=null;
        assert.ok(release);
        await release();
        await page.locator('.astral-core[data-presence="idle"]').waitFor();
        await review.locator('[data-source="live"]').getByText("Hazır",{exact:true}).waitFor();
        await review.locator("canvas").first().waitFor({state:"detached"});
        assert.equal(await toggle.evaluate(el=>document.activeElement===el),true);
        assert.equal(await writer.isVisible(),false);
        assert.deepEqual(writes,["typed fixture"]);
        console.log("FOLLOW 1280×800: actual pending typed app state rendered in the comparison; reply completion cancels preview and restores focus without opening chat.");
      }
      assert.deepEqual(unexpected,[]);
      assert.deepEqual(await page.evaluate(()=>window.noCapture),[]);
      console.log(`PASS ${width}×${height}: real 320/640/1600ms pixels; manual/complete/clipped/OS stop; bounded visible draw count ${JSON.stringify(paintCount)}; no write, device, or applied change.`);
    }finally{
      if(releaseReply)await releaseReply();
      await page.close();
    }
  }
}finally{await browser.close();}
