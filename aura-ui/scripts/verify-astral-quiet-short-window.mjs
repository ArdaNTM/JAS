import assert from "node:assert/strict";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const restricted = new Set(["--disable-web-security", "--disable-site-isolation-trials", "--allow-running-insecure-content", "--single-process"]);
const browser = await chromium.launch({
  executablePath: process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath(),
  args: runtime?.args.filter(arg => !restricted.has(arg.split("=")[0])) ?? ["--no-sandbox", "--disable-dev-shm-usage", "--mute-audio"],
});

const tapPaint = process.argv.includes("--compact-tap-paint") || process.argv.includes("--baseline-compact-tap-paint");
const baselinePaint = process.argv.includes("--baseline-compact-tap-paint");
const systemScheme = process.env.AURA_TEST_FORCED_SCHEME === "dark" ? "dark" : "light";
const crownMode = tapPaint || process.argv.includes("--compact-crown") || process.argv.includes("--baseline-compact-crown");
const baselineCrown = process.argv.includes("--baseline-compact-crown");
const compactError = process.argv.includes("--compact-error") || process.argv.includes("--baseline-compact-error");
const baselineError = process.argv.includes("--baseline-compact-error");
const enlarged = compactError || crownMode || process.argv.includes("--large-label") || process.argv.includes("--baseline-large-label");
const baselineLabel = process.argv.includes("--baseline-large-label");
try {
  const cases = [
    { width:390, height:300, forced:false, compact:true, failedContract:false },
    { width:568, height:320, forced:true, compact:true, failedContract:true },
    { width:390, height:760, forced:false, compact:false, failedContract:false },
    { width:1280, height:800, forced:false, compact:false, failedContract:false },
  ];
  if (enlarged) cases.splice(1,0,{ width:390, height:300, forced:true, compact:true, failedContract:false });
  if (compactError) cases.splice(2,0,{ width:390, height:300, forced:true, compact:true, failedContract:true });
  if (crownMode) cases.splice(0,cases.length,...[320,390,430].flatMap(width=>[false,true].map(failedContract=>({
    width,height:280,forced:true,compact:true,failedContract,
  }))));
  for (const { width,height,forced,compact,failedContract } of cases) {
    const page = await browser.newPage({ viewport:{ width,height }, hasTouch:width < 600 });
    const violations = [];
    try {
      page.setDefaultTimeout(7500);
      await page.emulateMedia({ reducedMotion:"reduce", forcedColors:forced?"active":"none", ...(tapPaint?{colorScheme:systemScheme}:{}) });
      await page.addInitScript(() => {
        for (const name of ["getUserMedia", "getDisplayMedia"]) {
          navigator.mediaDevices[name] = () => { throw Error("Unexpected native device request"); };
        }
      });
      page.on("pageerror", error => violations.push(error.message));
      await page.route("**/*", route => {
        const { method, url } = { method:route.request().method(), url:new URL(route.request().url()) };
        if (url.origin !== origin.origin) { violations.push(url.origin); return route.abort(); }
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (method !== "GET") { violations.push(method + " " + url.pathname); return route.abort(); }
        if (url.pathname === "/api/health") return route.fulfill({ json:{ status:"healthy",components:{} } });
        if (url.pathname.endsWith("/contract")) return failedContract ? route.fulfill({ status:503,json:{} }) : route.fulfill({ json:{ contract_version:1 } });
        if (url.pathname === "/api/events/stream") return failedContract
          ? route.fulfill({ status:503,json:{} }) : route.fulfill({ json:{} });
        return route.fulfill({ status:503,json:{} });
      });
      if (enlarged) {
        const cdp=await page.context().newCDPSession(page);
        await cdp.send("Page.setFontSizes",{fontSizes:{standard:32,fixed:32}});
      }
      await page.goto(origin.href, { waitUntil:"domcontentloaded" });
      const mode=page.locator(failedContract?'.astral-core[data-presence="error"]':'.astral-core[data-presence="idle"]');
      await mode.waitFor();
      const button = name => page.getByRole("button", { name,exact:true });
      const latch=page.locator(".astral-composer-toggle");
      const crest=button("AURA kısayolları");
      const panel=page.locator("#aura-text-panel");
      const writer=panel.getByRole("textbox",{name:"AURA sohbet mesajı",exact:true});
      const focus = item => item.evaluate(node=>document.activeElement===node);
      const geometry = item => item.evaluate(node=>{
        const rect=node.getBoundingClientRect(), viewport=visualViewport;
        const x=viewport.offsetLeft,y=viewport.offsetTop,r=x+viewport.width,b=y+viewport.height;
        const hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
        return { top:rect.top,bottom:rect.bottom,height:rect.height,hit:node.contains(hit),inside:rect.left>=x&&rect.right<=r&&rect.top>=y&&rect.bottom<=b };
      });
      assert.equal(await panel.isVisible(),false);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const before=await geometry(latch);
      const beforeCrest=await geometry(crest);
      if (crownMode) {
        const crown=await crest.evaluate(node=>{
          const face=node.querySelector(".sovereign-emblem").getBoundingClientRect();
          const mast=document.querySelector(".astral-top").getBoundingClientRect();
          const y=face.top+4;
          const points=[.5,.65,.79].map(ratio=>({x:face.left+face.width*ratio,y}));
          const hits=points.map(({x,y})=>node.contains(document.elementFromPoint(x,y)));
          return {top:face.top,mast:mast.bottom,hits,point:points[2]};
        });
        if (baselineCrown) {
          assert.ok(crown.hits.includes(false),JSON.stringify(crown));
          console.log(`STOCK ${width}×${height}: crest y=${crown.top} collides with mast through y=${crown.mast}`);
          continue;
        }
        assert.ok(crown.top>=crown.mast+2&&crown.hits.every(Boolean),JSON.stringify(crown));
        const paintBounds=tapPaint?await crest.boundingBox():null;
        await page.touchscreen.tap(crown.point.x,crown.point.y);
        if (paintBounds) {
          // A painted compositor highlight is not part of elementFromPoint.
          // Sample the frame after the real touch, before another action can
          // clear it, without uploading or modifying the captured pixels.
          const png=await page.screenshot({ scale:"css" });
          const contrastingRatio=await page.evaluate(async({data,box})=>{
            const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
            const bitmap=await createImageBitmap(new Blob([bytes],{type:"image/png"}));
            const canvas=new OffscreenCanvas(bitmap.width,bitmap.height);
            const context=canvas.getContext("2d");
            context.drawImage(bitmap,0,0);
            bitmap.close();
            const area=context.getImageData(Math.ceil(box.x)+8,Math.ceil(box.y)+8,
              Math.floor(box.width)-16,Math.floor(box.height)-16).data;
            let dark=0,light=0;
            for(let i=0;i<area.length;i+=4) {
              if (Math.max(area[i],area[i+1],area[i+2])<=32) dark++;
              else if (Math.min(area[i],area[i+1],area[i+2])>=220) light++;
            }
            return Math.min(dark,light)/(area.length/4);
          },{data:png.toString("base64"),box:paintBounds});
          if(baselinePaint){
            assert.ok(contrastingRatio<.01,`uniform tap paint: ${contrastingRatio}`);
            console.log(`STOCK ${width}×${height} ${systemScheme}: solid touch rectangle erases contrasting ink`);
            continue;
          }
          assert.ok(contrastingRatio>.025 && contrastingRatio<.25,`shortcut text lost contrast: ${contrastingRatio}`);
          console.log(`PASS ${width}×${height} ${systemScheme}: first forced-color touch paint stays readable (${Math.round(contrastingRatio*100)}% contrasting pixels)`);
        }
        await button("Yazı alanına git").waitFor();
        await crest.focus();
        await page.keyboard.press("Tab");
        assert.ok(await focus(button("Yazı alanına git")),"keyboard enters the actual crest shortcuts");
        await page.keyboard.press("Escape");
        await button("Yazı alanına git").waitFor({state:"hidden"});
        assert.ok(await focus(crest),"Escape returns to the crest");
        assert.equal(await panel.isVisible(),false,"crest navigation never opens chat on its own");
      }
      if (process.argv.includes("--baseline-only") && compact) {
        assert.equal(before.inside,false,JSON.stringify(before));
        console.log(`STOCK ${width}×${height}: writing latch clipped, y=${before.top}–${before.bottom}`);
        continue;
      }
      if (compactError && width===390 && height===300 && failedContract) {
        const mastNote=page.locator(".astral-brand > .astral-activity-badge");
        if (baselineError) {
          assert.equal(await mastNote.isVisible(),true);
          assert.equal(before.inside,false);
          assert.equal(before.hit,false);
          console.log(`STOCK 390×300: redundant mast error leaves latch y=${before.top}–${before.bottom} outside view`);
          continue;
        }
        assert.equal(await mastNote.isVisible(),false,"compact mast does not repeat the crest's generic error");
        assert.match(await page.locator(".astral-bottom").innerText(),/İstek tamamlanamadı/);
        assert.equal(await page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true}).isVisible(),true);
      }
      if (enlarged) {
        const badge=mode.locator(".crest-label");
        const bounds=await geometry(badge);
        const mast=await geometry(page.locator(".astral-top"));
        assert.ok(await badge.locator(".crest-status-primary").evaluate(node=>parseFloat(getComputedStyle(node).fontSize)>=25),
          "native font scale really enlarged the status text");
        if (baselineLabel && width===390 && height===300) {
          assert.ok(bounds.top<before.bottom&&bounds.bottom>before.top,"stock badge overlaps the tray latch");
          console.log(`STOCK ${width}×${height}${forced?" forced":""}: actual 200% badge y=${bounds.top}–${bounds.bottom} overlaps tray y=${before.top}–${before.bottom}`);
          continue;
        }
        assert.ok(bounds.inside&&bounds.bottom<=before.top-2,`true state must be readable above the tray: ${JSON.stringify({ bounds,before })}`);
        assert.ok(beforeCrest.top>=mast.bottom+2,`the active crest target must clear the mast: ${JSON.stringify({ beforeCrest,mast })}`);
        assert.match(await badge.ariaSnapshot(),failedContract?/status:.*Hata/:/status:.*Hazır/);
      }
      assert.equal(before.inside,true,JSON.stringify(before));
      assert.equal(before.hit,true);
      assert.ok(before.height>=44);
      assert.ok(beforeCrest.inside&&beforeCrest.hit&&beforeCrest.bottom<=before.top,
        `the real crest stays visible and separate: ${JSON.stringify(beforeCrest)}`);
      if (failedContract) {
        const notice=page.locator("[data-voice-session-status]");
        assert.match((await notice.textContent()).trim(),/hata/i);
        assert.equal(await notice.isVisible(),true,"real error stays in the document and readable");
        assert.ok((await geometry(notice)).top>=before.bottom,"a passive notice does not displace the latch");
      }
      // Use one genuine touch hit when relevant; the browser may not auto-scroll
      // before it, as it would when Playwright clicks a located element.
      if(width<600) await page.touchscreen.tap(width/2,(before.top+before.bottom)/2);
      else { await latch.focus(); await page.keyboard.press("Enter"); }
      await writer.waitFor();
      assert.equal(await focus(writer),true);
      const draft="https://example.invalid/proje?yalniz=taslak";
      await writer.fill(draft);
      await writer.evaluate(node=>node.setSelectionRange(8,19));
      await page.keyboard.press("Escape");
      await panel.waitFor({state:"hidden"});
      assert.equal(await focus(latch),true);
      assert.equal((await geometry(latch)).inside,true);
      await page.keyboard.press("Enter");
      assert.equal(await writer.inputValue(),draft);
      assert.deepEqual(await writer.evaluate(node=>[node.selectionStart,node.selectionEnd]),[8,19]);
      assert.equal(await page.locator(".astral-capture-stop").count(),0);
      assert.deepEqual(violations,[]);
      console.log(`PASS ${width}×${height}${forced?" forced":""}${enlarged?" text 200%":""}: separate first-view crest and writing latch; native activation, focus and unsent link draft preserved`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
