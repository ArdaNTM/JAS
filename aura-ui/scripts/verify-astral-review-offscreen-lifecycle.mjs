import assert from "node:assert/strict";
const url=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if(url.protocol!=="http:"||url.hostname!=="127.0.0.1")throw Error("Use a loopback production preview.");
const {chromium}=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE,args:["--no-sandbox","--disable-background-networking"]});
const stock=process.argv.includes("--baseline-only");
const withoutIntersection=process.argv.includes("--without-intersection");
try{
  for(const [width,height,touch] of [[390,760,true],[568,320,false],[1280,800,false]]){
    const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:2,hasTouch:touch});
    const forbidden=[];
    try{
      page.setDefaultTimeout(7500);
      await page.emulateMedia({reducedMotion:"no-preference",forcedColors:"none"});
      await page.addInitScript(withoutIntersection=>{
        if(withoutIntersection)window.IntersectionObserver=undefined;
        window.sampleCounter={paint:0,capture:0,backingWatchers:0,geometryWatchers:0};
        const originals={clear:CanvasRenderingContext2D.prototype.clearRect,ro:ResizeObserver,mo:MutationObserver};
        CanvasRenderingContext2D.prototype.clearRect=function(...args){
          if(this.canvas.dataset.reviewMotion)window.sampleCounter.paint++;
          return originals.clear.apply(this,args);
        };
        function countOwnedObservers(Original,key){
          return class extends Original{
            #owned=false;
            observe(target,...options){
              if(target instanceof HTMLCanvasElement&&target.dataset.reviewMotion&&!this.#owned){
                this.#owned=true;
                window.sampleCounter[key]++;
              }
              return super.observe(target,...options);
            }
            disconnect(){
              if(this.#owned){window.sampleCounter[key]--;this.#owned=false;}
              return super.disconnect();
            }
          };
        }
        window.ResizeObserver=countOwnedObservers(originals.ro,"geometryWatchers");
        window.MutationObserver=countOwnedObservers(originals.mo,"backingWatchers");
        for(const method of ["getUserMedia","getDisplayMedia"])
          navigator.mediaDevices[method]=()=>{window.sampleCounter.capture++;throw Error(method);};
      },withoutIntersection);
      page.on("pageerror",error=>forbidden.push(error.message));
      await page.route("**/*",route=>{
        const request=route.request(),target=new URL(request.url());
        if(target.origin!==url.origin||request.method()!=="GET"){
          forbidden.push(request.method()+" "+target.pathname);return route.abort();
        }
        if(target.pathname==="/api/health")return route.fulfill({json:{status:"healthy",components:{}}});
        if(target.pathname.endsWith("/contract"))return route.fulfill({json:{contract_version:1}});
        if(target.pathname.startsWith("/api/"))return route.fulfill({status:503,json:{}});
        return route.continue();
      });
      await page.goto(url.href,{waitUntil:"domcontentloaded"});
      await page.locator('.astral-core[data-presence="idle"]').waitFor();
      const button=name=>page.getByRole("button",{name,exact:true});
      const activate=item=>touch?item.tap():item.press("Enter");
      const crest=button("AURA kısayolları");
      await activate(crest);
      await activate(button("Amblem görünümünü değiştir"));
      await activate(button("Son kontrol"));
      const review=page.getByRole("region",{name:"Son kontrol",exact:true});
      await review.getByRole("combobox",{name:"Örnek durum",exact:true}).selectOption("processing");
      await activate(button("Hareket kareleri"));
      await review.getByRole("radio",{name:"Kullanılanı büyüt",exact:true}).check();
      const canvas=review.locator('canvas[data-review-motion=current]');
      const svg=review.locator('[data-profile-review=current] .astral-contrast-dial');
      const plate=review.locator('[data-profile-review=current] .crest-review-plate');
      const quiet=review.getByRole("slider",{name:"Karşılaştırma anı",exact:true});
      const play=button("Kısa karşılaştırmayı oynat");
      const stop=button("Karşılaştırmayı durdur");
      const awaitPaint=()=>review.locator('[data-review-motion-ready=true]').waitFor();
      async function settle(){
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      }
      const show=()=>plate.evaluate(node=>node.scrollIntoView({block:"center",inline:"nearest"}));
      async function hide(){
        await canvas.evaluate(node=>{node.closest(".crest-links").scrollTop=0;});
        await settle();
        const offscreen=await plate.evaluate(node=>{
          const rect=node.getBoundingClientRect(),scroll=node.closest(".crest-links").getBoundingClientRect();
          return rect.top>=scroll.bottom||rect.bottom<=scroll.top;
        });
        assert.equal(offscreen,true,"the native scrollport must really clip the entire sample");
      }
      const snapshot=()=>canvas.evaluate(node=>({
        pixels:node.width*node.height, ready:node.parentElement.dataset.reviewMotionReady||"false",
        result:window.sampleCounter,
      }));
      async function hash(){
        await settle();
        return canvas.evaluate(async node=>{
          const bitmap=new TextEncoder().encode(node.toDataURL());
          return [...new Uint8Array(await crypto.subtle.digest("SHA-256",bitmap))].map(x=>x.toString(16).padStart(2,"0")).join("");
        });
      }
      await activate(button("Odak durduğunda"));
      await show();
      await awaitPaint();
      const content=await hash();
      const resident=await snapshot();
      assert.equal(resident.ready,"true");
      assert.ok(resident.pixels>=10000);
      assert.equal(resident.result.geometryWatchers,1);
      assert.equal(resident.result.backingWatchers,1);
      await hide();
      const clipped=await snapshot();
      if(stock){
        assert.equal(clipped.pixels,resident.pixels);
        assert.equal(clipped.ready,"true");
        assert.equal(clipped.result.geometryWatchers,1);
        assert.equal(clipped.result.backingWatchers,1);
        assert.equal(await quiet.inputValue(),"640");
        console.log(`STOCK ${width}×${height}: offscreen preview retains ${clipped.pixels*4} minimum RGBA bytes and two canvas observers.`);
        continue;
      }
      assert.equal(clipped.pixels,0);
      assert.equal(clipped.result.geometryWatchers,0);
      assert.equal(clipped.result.backingWatchers,0);
      assert.equal(clipped.ready,"false");
      assert.equal(await svg.evaluate(node=>getComputedStyle(node).visibility),"visible");
      await page.waitForTimeout(120);
      assert.equal((await snapshot()).result.paint,clipped.result.paint,"no redraw while physically clipped");
      assert.equal(await quiet.inputValue(),"640");

      // Restoration must be the same fixed image, not time elapsed while
      // hidden. Also hold focus in the user's most recent frame control.
      const fixed=button("Odak durduğunda");
      await fixed.evaluate(node=>node.focus({preventScroll:true}));
      await show();
      await awaitPaint();
      assert.equal(await hash(),content,"return to viewport restores the exact frame pixels");
      assert.equal(await fixed.evaluate(el=>document.activeElement===el),true);
      assert.equal(await quiet.inputValue(),"640");
      assert.equal(await stop.getAttribute("aria-disabled"),"true");
      for(let cycle=0;cycle<2;cycle++){
        await hide();
        assert.equal((await snapshot()).pixels,0);
        await show();
        await awaitPaint();
        const returned=await snapshot();
        assert.equal(returned.result.geometryWatchers,1);
        assert.equal(returned.result.backingWatchers,1);
      }

      await activate(play);
      const status=review.locator(".crest-review-clock-status");
      await status.getByText("Karşılaştırma oynuyor.",{exact:true}).waitFor();
      await page.waitForTimeout(140);
      await hide();
      await status.getByText(/^Örnekler sığmadığı/).waitFor();
      const pausedTime=Number(await quiet.inputValue()),hidden=await snapshot();
      assert.ok(pausedTime>0&&pausedTime<1600,pausedTime);
      assert.equal(hidden.pixels,0);
      assert.equal(hidden.result.backingWatchers,0);
      await page.waitForTimeout(150);
      assert.equal((await snapshot()).result.paint,hidden.result.paint,"clock cannot survive clipped teardown");
      await show();
      await awaitPaint();
      const returned=await snapshot();
      assert.equal(await quiet.inputValue(),String(pausedTime));
      assert.equal(await stop.getAttribute("aria-disabled"),"true");
      assert.equal(returned.result.paint,hidden.result.paint+1,"visibility restores a single fixed frame");
      await page.waitForTimeout(120);
      assert.equal((await snapshot()).result.paint,returned.result.paint,"restoration did not restart playback");
      assert.equal(await page.locator("#aura-text-panel").isVisible(),false);
      assert.equal((await snapshot()).result.capture,0);
      assert.deepEqual(forbidden,[]);
      console.log(`PASS ${width}×${height}${withoutIntersection?" (scroll fallback)":""}: ${resident.pixels*4}→0 RGBA bytes, 2→0 canvas observers, same manual PNG and scope, and resumed visibility draws only once without playing.`);
    }finally{await page.close();}
  }
}finally{await browser.close();}
