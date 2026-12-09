import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const origin=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if (origin.protocol!=="http:"||origin.hostname!=="127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium }=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const runtime=process.env.AURA_TEST_CHROMIUM_MODULE?(await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default:null;
const disallowed=new Set(["--disable-web-security","--disable-site-isolation-trials","--allow-running-insecure-content","--single-process"]);
const browser=await chromium.launch({
  executablePath:process.env.AURA_BROWSER_EXECUTABLE||await runtime?.executablePath(),
  args:runtime?.args.filter(arg=>!disallowed.has(arg.split("=")[0])),
});
const evidence=process.env.AURA_EVIDENCE_DIR,baseline=process.argv.includes("--baseline-only");
if (evidence) await mkdir(evidence,{recursive:true});

function rgb(color) {
  return color.match(/[0-9.]+/g).map(Number);
}
function contrast(ink,fill) {
  const relative=components=>components.slice(0,3).reduce((sum,c,i)=>{
    const value=c/255;
    return sum+[.2126,.7152,.0722][i]*(value<=.04045?value/12.92:((value+.055)/1.055)**2.4);
  },0);
  const a=relative(rgb(ink)),b=relative(rgb(fill));
  return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
}

try {
  for (const [width,height,touch] of [[1280,800,false],[390,760,true]]) {
    const page=await browser.newPage({viewport:{width,height},hasTouch:touch});
    try {
      const wrong=[];
      await page.emulateMedia({reducedMotion:"reduce",forcedColors:"active",colorScheme:touch?"light":"dark"});
      await page.addInitScript(()=>{navigator.mediaDevices.getUserMedia=()=>{throw Error("Unexpected native device request");};});
      page.on("pageerror",error=>wrong.push(error.message));
      await page.route("**/*",route=>{
        const request=route.request(),url=new URL(request.url());
        if (url.origin!==origin.origin) {wrong.push(url.origin);return route.abort();}
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (request.method()!=="GET") wrong.push(request.method()+" "+url.pathname);
        if (url.pathname==="/api/health") return route.fulfill({json:{status:"healthy",components:{}}});
        if (url.pathname.endsWith("/contract")) return route.fulfill({json:{contract_version:1}});
        return route.fulfill({status:503,json:{}});
      });
      await page.goto(origin.href,{waitUntil:"domcontentloaded"});
      await page.locator('.astral-core[data-presence="idle"]').waitFor();
      const latch=page.locator(".astral-composer-toggle");
      const writer=page.locator("#aura-text-panel");
      const input=writer.getByRole("textbox",{name:"AURA sohbet mesajı",exact:true});
      const keyboard=async target=>{await target.focus();await page.keyboard.press("Enter");};
      const activate=touch?target=>target.tap():keyboard;
      const paint=()=>latch.evaluate(node=>{
        const css=getComputedStyle(node), art=getComputedStyle(node.querySelector("svg"));
        return {ink:css.color,fill:css.backgroundColor,image:css.backgroundImage,stroke:art.stroke,outline:css.outlineColor,
          focus:document.activeElement===node,indicator:node.querySelector("svg").getClientRects().length};
      });
      function legible(style) {
        assert.equal(rgb(style.fill)[3]??1,1,"native high contrast gets an opaque system button surface");
        assert.equal(style.image,"none");
        assert.ok(contrast(style.ink,style.fill)>=4.5,JSON.stringify(style));
        assert.ok(contrast(style.stroke,style.fill)>=4.5,JSON.stringify(style));
        assert.equal(style.indicator,1);
      }
      assert.equal(await writer.isVisible(),false);
      assert.equal(await latch.getAttribute("aria-expanded"),"false");
      const idle=await paint();
      if (baseline) assert.equal(rgb(idle.fill)[3],0,"baseline had no dependable button surface");
      else legible(idle);

      await activate(latch);
      await input.waitFor();
      const open=await paint();
      if (!baseline) legible(open);
      await input.fill("Gönderilmemiş Türkçe taslak");
      const close=page.getByRole("button",{name:"Yazı panelini gizle",exact:true});
      await activate(close);
      await writer.waitFor({state:"hidden"});
      const returned=await paint();
      assert.equal(returned.focus,true);
      if (!baseline) legible(returned);
      if (evidence) await page.screenshot({path:join(evidence,`writer-ink-${baseline?"stock":"fixed"}-${width}.png`)});

      if (touch) {
        const cdp=await page.context().newCDPSession(page);
        await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:2.35});
        await latch.evaluate(node=>node.scrollIntoView({block:"center",inline:"center",behavior:"instant"}));
        await page.waitForFunction(()=>visualViewport.scale>2.3);
        if (!baseline) legible(await paint());
        await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:1});
      }
      await keyboard(latch);
      await input.waitFor();
      assert.equal(await input.inputValue(),"Gönderilmemiş Türkçe taslak");
      await page.keyboard.press("Escape");
      await writer.waitFor({state:"hidden"});
      assert.equal((await paint()).focus,true);
      await page.emulateMedia({reducedMotion:"reduce",forcedColors:"none",colorScheme:"dark"});
      assert.match((await paint()).image,/linear-gradient/,"normal appearance remains unchanged");
      assert.deepEqual(wrong,[]);
      console.log(`${baseline?"STOCK":"PASS"} ${width}: forced latch fill ${returned.fill}, triangle and text with keyboard/touch focus return`);
    } finally {await page.close();}
  }
} finally {await browser.close();}
