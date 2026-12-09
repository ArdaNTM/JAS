import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const restrictedArgs = new Set(["--disable-web-security", "--disable-site-isolation-trials", "--allow-running-insecure-content", "--single-process"]);
const browser = await chromium.launch({
  executablePath:process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath(),
  args:runtime?.args.filter(arg=>!restrictedArgs.has(arg.split("=")[0])),
});
const evidenceDir = process.env.AURA_EVIDENCE_DIR;
if (evidenceDir) await mkdir(evidenceDir, {recursive:true});

try {
  for (const [width,height,touch] of [[1280,800,false],[390,760,true]]) {
    const page = await browser.newPage({viewport:{width,height},hasTouch:touch,deviceScaleFactor:touch?2:1});
    try {
      const wrong=[];
      await page.emulateMedia({reducedMotion:"reduce",forcedColors:"none",colorScheme:touch?"light":"dark"});
      await page.addInitScript(()=>{
        navigator.mediaDevices.getUserMedia=()=>{throw Error("Unexpected native device request");};
      });
      page.on("pageerror",error=>wrong.push(error.message));
      await page.route("**/*",route=>{
        const request=route.request(), url=new URL(request.url());
        if (url.origin!==origin.origin) {wrong.push(url.origin); return route.abort();}
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (request.method()!=="GET") wrong.push(request.method()+" "+url.pathname);
        if (url.pathname==="/api/health") return route.fulfill({json:{status:"healthy",components:{}}});
        if (url.pathname.endsWith("/contract")) return route.fulfill({json:{contract_version:1}});
        return route.fulfill({status:503,json:{}});
      });
      await page.goto(origin.href,{waitUntil:"domcontentloaded"});
      const core=page.locator('.astral-core[data-presence="idle"]');
      await core.waitFor();
      const button=name=>page.getByRole("button",{name,exact:true});
      const keyboard=async target=>{await target.focus(); await page.keyboard.press("Enter");};
      const activate=touch?target=>target.tap():keyboard;
      const crest=button("AURA kısayolları");
      const studio=page.getByRole("region",{name:"Amblem görünümü",exact:true});
      const appearanceLink=button("Amblem görünümünü değiştir");
      const open=async()=>{
        if (await crest.getAttribute("aria-expanded")==="false") await activate(crest);
        await activate(appearanceLink);
        await studio.waitFor();
      };

      await open();
      const preview=studio.locator(".crest-preview");
      const count=()=>preview.locator(".crest-preview-plate").count();
      const draft=preview.locator('[data-surface-study="draft"]');
      const applied=preview.locator('[data-surface-study="applied"]');
      const sample=studio.getByRole("combobox",{name:"Örnek durum",exact:true});
      assert.equal(await count(),1,"one study while applied and draft agree");
      if (touch) await studio.getByRole("radio",{name:"Gece",exact:true}).check();
      else {
        await studio.getByRole("radio",{name:"Astral",exact:true}).focus();
        await page.keyboard.press("ArrowRight");
      }

      assert.equal(await count(),2,"a different surface presents both complete instruments");
      assert.equal(await core.getAttribute("data-appearance"),"astral","selecting a radio only stages the comparison");
      assert.equal(await applied.locator("figcaption").innerText(),"Kullanılan yüzey\nAstral");
      assert.equal(await draft.locator("figcaption").innerText(),"Seçilen yüzey\nGece");
      const physical=card=>card.evaluate(node=>{
        const dial=node.querySelector(".astral-contrast-dial"), plate=node.querySelector(".crest-preview-plate");
        const rect=plate.getBoundingClientRect();
        const art=node.querySelector(".sovereign-emblem");
        const rail=dial.querySelector('[data-dial-rail="rim"]');
        return {
          x:rect.x, y:rect.y, width:rect.width,
          silhouette:art.dataset.crestShape,presence:plate.dataset.presence,
          ink:getComputedStyle(rail).stroke, glow:getComputedStyle(dial.querySelector(".crest-study-glow")).display,
          metal:getComputedStyle(art.querySelector(':is(linearGradient[id$="-metal"],linearGradient[id$="-horizon-wing"]) stop')).stopColor,
          detail:getComputedStyle(art.querySelector(".crest-material-detail")).display,
          seal:getComputedStyle(art.querySelector(".crest-seal")).strokeWidth,
          outline:Array.from(dial.querySelectorAll("[data-dial-rail]")).map(path=>path.getAttribute("d")||path.getAttribute("r")),
          animation:plate.getAnimations({subtree:true}).length,
        };
      });
      function sameSubject(left,right,shape,state) {
        assert.equal(left.silhouette,shape); assert.equal(right.silhouette,shape);
        assert.equal(left.presence,state); assert.equal(right.presence,state);
        assert.deepEqual(left.outline,right.outline);
        assert.ok(Math.abs(left.width-right.width)<1 && left.width>=90);
        assert.equal(left.animation,0); assert.equal(right.animation,0);
      }

      const day=await physical(applied), night=await physical(draft);
      sameSubject(day,night,"armor","idle");
      assert.notEqual(day.ink,night.ink);
      assert.equal(day.metal,"rgb(244, 255, 255)","applied Astral face must not pick up the Gece staging tokens");
      assert.equal(night.metal,"rgb(255, 242, 206)");
      assert.ok(day.x+day.width<night.x && Math.abs(day.y-night.y)<1,"both instruments occupy the same row");
      if (evidenceDir) await preview.locator(".crest-surface-studies").screenshot({path:join(evidenceDir,`palette-${width}-astral-gece.png`)});

      await activate(button("Biçim"));
      await studio.getByRole("radio",{name:"Ufuk",exact:true}).check();
      await sample.selectOption("awaiting_approval");
      await activate(button("Yüzey"));
      assert.equal(await sample.inputValue(),"awaiting_approval");
      sameSubject(await physical(applied),await physical(draft),"horizon","awaiting_approval");
      assert.equal(await crest.locator(".sovereign-emblem").getAttribute("data-crest-shape"),"armor");
      assert.equal(await core.getAttribute("data-presence"),"idle");

      const forcedNote=preview.getByText(/^Sistem renkleri etkin\./);
      assert.equal(await forcedNote.isVisible(),false);
      await page.emulateMedia({reducedMotion:"reduce",forcedColors:"active",colorScheme:touch?"light":"dark"});
      await forcedNote.waitFor();
      const cdp=await page.context().newCDPSession(page);
      if (touch) {
        await cdp.send("Page.setFontSizes",{fontSizes:{standard:32,fixed:32}});
        await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:2.35});
        await page.waitForFunction(()=>visualViewport.scale>2.3 && getComputedStyle(document.documentElement).fontSize==="32px"
          && document.querySelector(".crest-links").getBoundingClientRect().width<visualViewport.width);
      }
      const forceA=await physical(applied),forceB=await physical(draft);
      sameSubject(forceA,forceB,"horizon","awaiting_approval");
      assert.equal(forceA.ink,forceB.ink,"both specimens follow the same system palette");
      assert.equal(forceA.glow,"none"); assert.equal(forceB.glow,"none");
      assert.equal(forceA.seal,forceB.seal,"forced colors compare one physical shape and readable stroke width");
      if (touch) {
        assert.ok(Math.abs(forceA.x-forceB.x)<1 && forceA.y+forceA.width<forceB.y,"magnified cards reflow into a stack rather than clipping horizontally");
        const overflow=await preview.evaluate(node=>{const panel=node.closest(".crest-links");return panel.scrollWidth-panel.clientWidth;});
        assert.ok(overflow<=2,`unexpected horizontal overflow ${overflow}`);
        if (evidenceDir) await applied.screenshot({path:join(evidenceDir,`palette-${width}-stack-applied.png`)});
      }
      if (evidenceDir) await draft.screenshot({path:join(evidenceDir,`palette-${width}-forced-ufuk.png`)});
      if (!touch) {
        await cdp.send("Page.setFontSizes",{fontSizes:{standard:32,fixed:32}});
        await page.setViewportSize({width:640,height:360});
      }
      const gallery=preview.getByRole("region",{name:"Yüzey örnekleri",exact:true});
      const reading=()=>gallery.evaluate(node=>{
        const panel=node.closest(".crest-links"), rect=panel.getBoundingClientRect(), style=getComputedStyle(panel);
        const top=Math.max(visualViewport.offsetTop,rect.top+(parseFloat(style.scrollPaddingBlockStart)||0));
        const bottom=Math.min(visualViewport.offsetTop+visualViewport.height,rect.bottom-(parseFloat(style.scrollPaddingBlockEnd)||0));
        return {
          focused:document.activeElement===node,
          rings:getComputedStyle(node).outlineStyle,
          scroll:panel.scrollTop,
          viewport:[visualViewport.offsetTop,visualViewport.offsetLeft,window.scrollY,window.scrollX],
          visibleArt:[...node.querySelectorAll(".crest-preview-plate")].map(plate=>{
            const art=plate.getBoundingClientRect();
            return Math.max(0,Math.min(art.bottom,bottom)-Math.max(art.top,top)) / art.height;
          }),
        };
      });
      const description=await gallery.getAttribute("aria-describedby");
      assert.match(await page.locator(`[id="${description}"]`).innerText(),/yukarı ve aşağı oklarla/);
      await sample.focus();
      await page.keyboard.press("Tab");
      const entered=await reading();
      assert.equal(entered.focused,true,"comparison is the next natural keyboard reading stop");
      assert.notEqual(entered.rings,"none");
      assert.ok(entered.visibleArt[0]>=.8,JSON.stringify(entered));
      await page.keyboard.press("Home");
      const from=await reading();
      await page.keyboard.press("ArrowDown");
      const arrow=await reading();
      await page.keyboard.press("PageDown");
      await page.keyboard.press("End");
      const end=await reading();
      assert.ok(end.visibleArt[1]>=.8,JSON.stringify(end));
      if (touch) assert.ok(end.scroll>arrow.scroll && arrow.scroll>from.scroll);
      assert.deepEqual(end.viewport,from.viewport,"only the disclosure's reading lane scrolls");
      if (evidenceDir) await page.screenshot({path:join(evidenceDir,`palette-${width}-keyboard-end.png`)});
      await page.keyboard.press("Home");
      assert.ok((await reading()).visibleArt[0]>=.8);
      await page.keyboard.press("Tab");
      assert.equal(await button("Varsayılanı seç").evaluate(node=>document.activeElement===node),true,
        "reading keys never trap the rest of the workshop");
      await page.keyboard.press("Shift+Tab");
      assert.equal((await reading()).focused,true);
      await page.keyboard.press("Shift+Tab");
      assert.equal(await sample.evaluate(node=>document.activeElement===node),true);
      assert.equal(await sample.inputValue(),"awaiting_approval","reading never changes the chosen state");
      assert.equal(await core.getAttribute("data-appearance"),"astral");
      await page.emulateMedia({reducedMotion:"reduce",forcedColors:"none"});
      if (touch) {
        await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:1});
        await cdp.send("Page.setFontSizes",{fontSizes:{standard:16,fixed:16}});
        await page.waitForFunction(()=>visualViewport.scale===1);
      }

      if (!touch) {
        await cdp.send("Page.setFontSizes",{fontSizes:{standard:16,fixed:16}});
        await page.setViewportSize({width,height});
      }
      await page.keyboard.press("Escape");
      await studio.waitFor({state:"hidden"});
      await open();
      assert.equal(await count(),1,"discarding the workshop does not store a comparison");
      assert.equal(await sample.inputValue(),"idle");
      assert.equal(await gallery.count(),0,"the ordinary single reading does not add a keyboard stop");
      assert.equal(await core.getAttribute("data-appearance"),"astral");

      await studio.getByRole("radio",{name:"Net",exact:true}).check();
      await activate(button("Görünümü uygula"));
      assert.equal(await core.getAttribute("data-appearance"),"clear");
      await open();
      assert.equal(await count(),1);
      assert.equal(await draft.locator("figcaption").innerText(),"Kullanılan yüzey\nNet");
      await studio.getByRole("radio",{name:"Astral",exact:true}).check();
      const net=await physical(applied), astral=await physical(draft);
      assert.equal(net.detail,"none"); assert.equal(astral.detail,"inline",
        "only Net removes material cuts even when the live ancestor is set to Net");
      assert.equal(net.metal,"rgb(239, 252, 255)");
      assert.equal(astral.metal,"rgb(244, 255, 255)");
      assert.equal(await core.getAttribute("data-appearance"),"clear");
      assert.equal(await page.locator("#aura-text-panel").isVisible(),false);
      assert.deepEqual(wrong,[]);
      console.log(`PASS ${width}: simultaneous material comparison from the same subject, actual system colours and noncommittal workflow`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
