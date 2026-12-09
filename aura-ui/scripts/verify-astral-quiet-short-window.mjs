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

try {
  const cases = [
    { width:390, height:300, forced:false, compact:true, failedContract:false },
    { width:568, height:320, forced:true, compact:true, failedContract:true },
    { width:390, height:760, forced:false, compact:false, failedContract:false },
    { width:1280, height:800, forced:false, compact:false, failedContract:false },
  ];
  for (const { width,height,forced,compact,failedContract } of cases) {
    const page = await browser.newPage({ viewport:{ width,height }, hasTouch:width < 600 });
    const violations = [];
    try {
      page.setDefaultTimeout(7500);
      await page.emulateMedia({ reducedMotion:"reduce", forcedColors:forced?"active":"none" });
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
      const before=await geometry(latch);
      const beforeCrest=await geometry(crest);
      if (process.argv.includes("--baseline-only") && compact) {
        assert.equal(before.inside,false,JSON.stringify(before));
        console.log(`STOCK ${width}×${height}: writing latch clipped, y=${before.top}–${before.bottom}`);
        continue;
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
      console.log(`PASS ${width}×${height}: separate first-view crest and writing latch; native activation, focus and unsent link draft preserved`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
