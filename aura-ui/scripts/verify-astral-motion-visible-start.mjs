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
    const page = await browser.newPage({viewport:{width,height},hasTouch:touch});
    try {
      const wrong = [];
      await page.emulateMedia({reducedMotion:"no-preference",forcedColors:touch?"active":"none"});
      await page.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected native device request"); };
      });
      page.on("pageerror", error=>wrong.push(error.message));
      await page.route("**/*",route=>{
        const request=route.request(), url=new URL(request.url());
        if (url.origin!==origin.origin) { wrong.push(url.origin); return route.abort(); }
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (request.method()!=="GET") wrong.push(request.method()+" "+url.pathname);
        if (url.pathname==="/api/health") return route.fulfill({json:{status:"healthy",components:{}}});
        if (url.pathname.endsWith("/contract")) return route.fulfill({json:{contract_version:1}});
        return route.fulfill({status:503,json:{}});
      });
      await page.goto(origin.href,{waitUntil:"domcontentloaded"});
      await page.locator('.astral-core[data-presence="idle"]').waitFor();
      const button=name=>page.getByRole("button",{name,exact:true});
      const keyboard=async target=>{await target.focus(); await page.keyboard.press("Enter");};
      const activate=touch?target=>target.tap():keyboard;
      await activate(button("AURA kısayolları"));
      await activate(button("Amblem görünümünü değiştir"));
      await activate(button("Hareket"));
      const sample=page.getByRole("region",{name:"Örnek amblem hareketi",exact:true});
      const frame=sample.locator(".crest-motion-demo-frame");
      const play=sample.getByRole("button",{name:"Örneği oynat",exact:true});
      const stop=sample.getByRole("button",{name:"Örneği durdur",exact:true});
      const announcement=sample.getByRole("status");
      const cdp=await page.context().newCDPSession(page);
      await cdp.send("Page.setFontSizes",{fontSizes:{standard:32,fixed:32}});
      if (touch) await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:2.35});
      await page.waitForFunction(()=>getComputedStyle(document.documentElement).fontSize==="32px"
        && document.querySelector(".crest-links").dataset.workspaceSticky!==undefined);
      if (touch) await page.waitForFunction(()=>visualViewport.scale>2.3);
      await play.scrollIntoViewIfNeeded();
      const placement=()=>frame.evaluate(node=>{
        const panel=node.closest(".crest-links"), rect=node.getBoundingClientRect(), box=panel.getBoundingClientRect();
        const view=visualViewport, style=getComputedStyle(panel);
        const top=Math.max(view.offsetTop,box.top+(parseFloat(style.scrollPaddingBlockStart)||0));
        const bottom=Math.min(view.offsetTop+view.height,box.bottom-(parseFloat(style.scrollPaddingBlockEnd)||0));
        const action=node.parentElement.querySelector("button");
        const key=action?.getBoundingClientRect();
        const x=key?.left + key?.width/2,y=key?.top + key?.height/2;
        return {
          art:Math.max(0,Math.min(rect.bottom,bottom)-Math.max(rect.top,top))/rect.height,
          stopHit:action?.contains(document.elementFromPoint(x,y))||false,
          focused:document.activeElement===action, y:[rect.top,rect.bottom],
          lane:[top,bottom], viewport:[view.offsetLeft,view.offsetTop],
        };
      });
      const before=await placement();
      await frame.evaluate(node=>{
        window.demoVisiblePhases=[];
        const watcher=new MutationObserver(()=>{
          const panel=node.closest(".crest-links"), rect=node.getBoundingClientRect(), box=panel.getBoundingClientRect();
          const clip=visualViewport, style=getComputedStyle(panel);
          const top=Math.max(clip.offsetTop,box.top+(parseFloat(style.scrollPaddingBlockStart)||0));
          const bottom=Math.min(clip.offsetTop+clip.height,box.bottom-(parseFloat(style.scrollPaddingBlockEnd)||0));
          window.demoVisiblePhases.push([node.dataset.presence,Math.max(0,Math.min(rect.bottom,bottom)-Math.max(rect.top,top))/rect.height]);
        });
        watcher.observe(node,{attributeFilter:["data-presence"]});
      });
      await activate(play);
      await stop.waitFor({timeout:3000});
      const after=await placement();
      assert.ok(after.art>=.5 && after.stopHit,JSON.stringify({before,after}));
      assert.equal(after.focused,true,"one mounted button remains usable to stop");
      assert.deepEqual(after.viewport,before.viewport,"reveal is local to the sample disclosure");
      if (touch) {
        const contrast=await stop.evaluate(node=>{
          const {color,backgroundColor}=getComputedStyle(node);
          const light=rgb=>rgb.match(/[0-9.]+/g).slice(0,3).reduce((sum,component,index)=>{
            const channel=Number(component)/255;
            return sum+[.2126,.7152,.0722][index]*(channel<=.04045?channel/12.92:((channel+.055)/1.055)**2.4);
          },0);
          const ink=light(color),fill=light(backgroundColor);
          return (Math.max(ink,fill)+.05)/(Math.min(ink,fill)+.05);
        });
        assert.ok(contrast>=4.5,`visible stop contrast: ${contrast}`);
      }
      if (evidenceDir) await page.screenshot({path:join(evidenceDir,`motion-visible-${width}.png`)});
      await announcement.getByText("Örnek bitti.",{exact:true}).waitFor();
      const phases=await page.evaluate(()=>window.demoVisiblePhases);
      assert.deepEqual(phases.map(([phase])=>phase),["wake","listening","processing","speaking"]);
      assert.ok(phases.every(([,visible])=>visible>=.5),JSON.stringify(phases));

      await activate(play);
      await stop.waitFor({timeout:3000});
      await frame.evaluate(node=>{node.closest(".crest-links").scrollTop=0;});
      await play.waitFor({state:"attached",timeout:2500});
      const held=await frame.getAttribute("data-presence");
      await play.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      assert.equal(await frame.getAttribute("data-presence"),held);
      assert.equal(await stop.count(),0,"scrolling back must not restart a temporarily clipped preview");

      await page.emulateMedia({reducedMotion:"reduce",forcedColors:touch?"active":"none"});
      await page.waitForFunction(()=>document.querySelector(".crest-motion-demo-play").getAttribute("aria-disabled")==="true");
      const next=sample.getByRole("button",{name:"Sonraki",exact:true});
      const previous=sample.getByRole("button",{name:"Önceki",exact:true});
      const manualViewport=(await placement()).viewport;
      const assertStep=async(button,mode)=>{
        await activate(button);
        assert.equal(await frame.getAttribute("data-presence"),mode);
        const evidence=await placement();
        assert.ok(evidence.art>=.5,JSON.stringify(evidence));
        assert.deepEqual(evidence.viewport,manualViewport,"static steps do not pan the page or pinch viewport");
        const action=await button.evaluate(node=>{
          const rect=node.getBoundingClientRect();
          return {width:rect.width,height:rect.height,focused:document.activeElement===node,
            usable:node.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))};
        });
        assert.ok(action.usable && action.focused && action.width>=44 && action.height>=44,JSON.stringify(action));
      };
      await assertStep(next,"wake");
      await assertStep(next,"listening");
      await assertStep(previous,"wake");
      await assertStep(previous,"idle");
      assert.equal(await previous.getAttribute("aria-disabled"),"true");
      const atBoundary=await placement();
      if (touch) await previous.tap({force:true}); else await keyboard(previous);
      assert.deepEqual(await placement(),atBoundary,"unavailable previous is a true no-op, including scroll");
      assert.equal(await stop.count(),0,"manual review does not start the animation");
      if (evidenceDir) await page.screenshot({path:join(evidenceDir,`motion-static-visible-${width}.png`)});
      assert.equal(await page.locator(".astral-core").getAttribute("data-presence"),"idle");
      assert.equal(await page.locator("#aura-text-panel").isVisible(),false);
      assert.deepEqual(wrong,[]);
      console.log(`PASS ${width}: visible stage and focused stop, all phases actually exposed, scroll-away cancels without auto-restart`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
