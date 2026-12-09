import assert from "node:assert/strict";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const permissiveFlags = new Set([
  "--disable-web-security", "--disable-site-isolation-trials", "--allow-running-insecure-content", "--single-process",
]);
const browser = await chromium.launch({
  executablePath:process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath(),
  args:runtime?.args.filter(arg => !permissiveFlags.has(arg.split("=")[0])),
});
try {
  const page = await browser.newPage({ viewport:{ width:320,height:460 },hasTouch:true });
  await page.emulateMedia({ reducedMotion:"reduce",forcedColors:"active",colorScheme:"dark" });
  const errors = [];
  let online = true;
  page.on("pageerror",error => errors.push(error.message));
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected native device request"); };
  });
  await page.route("**/*",route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin.origin) { errors.push(url.origin); return route.abort(); }
    if (!url.pathname.startsWith("/api/")) return route.continue();
    if (url.pathname === "/api/health") {
      return route.fulfill({ status:online ? 200 : 503,json:{ status:"healthy",components:{} } });
    }
    if (url.pathname.endsWith("/contract")) return route.fulfill({ json:{ contract_version:1 } });
    if (request.method() !== "GET") errors.push(request.method() + " " + url.pathname);
    return route.fulfill({ status:503,json:{} });
  });
  await page.goto(origin.href,{ waitUntil:"domcontentloaded" });
  const cdp = await page.context().newCDPSession(page);
  const writer = page.locator("#aura-text-panel");
  const latch = page.getByRole("button",{ name:"Yazı panelini aç",exact:true });
  const draft = writer.getByRole("textbox",{ name:"AURA sohbet mesajı",exact:true });
  const status = page.locator(".crest-label");
  await status.getByText("Hazır",{ exact:true }).waitFor();
  const geometry = () => latch.evaluate(node => {
    const btn = node.getBoundingClientRect();
    const label = document.querySelector(".crest-label").getBoundingClientRect();
    const v = visualViewport, x = btn.x+btn.width/2, y = btn.y+btn.height/2;
    return {
      latch:[btn.x,btn.y,btn.width,btn.height],
      badge:[label.x,label.y,label.width,label.height],
      viewport:[v.offsetLeft,v.offsetTop,v.width,v.height],
      gap:btn.top-label.bottom, focus:node===document.activeElement,
      target:node.contains(document.elementFromPoint(x,y)),
      centerVisible:x>=v.offsetLeft && x<=v.offsetLeft+v.width && y>=v.offsetTop && y<=v.offsetTop+v.height,
      scroll:[window.scrollX,window.scrollY,document.documentElement.scrollWidth],
    };
  });
  const initial = await geometry();
  assert.ok(initial.latch[3]>=44 && initial.latch[1]+initial.latch[3]<=460);
  assert.ok(initial.gap>=8);
  assert.equal(await writer.isVisible(),false);
  await cdp.send("Page.setFontSizes",{ fontSizes:{ standard:32,fixed:32 } });
  assert.equal(await status.locator(".crest-status-primary").evaluate(node => getComputedStyle(node).fontSize),"26px");
  await latch.focus();
  await page.keyboard.press("Enter");
  await draft.fill("https://example.invalid/sahne");
  await cdp.send("Emulation.setPageScaleFactor",{ pageScaleFactor:2.35 });
  await page.waitForFunction(() => visualViewport.scale>2.3);
  await page.keyboard.press("Escape");
  await latch.waitFor();
  await page.waitForFunction(() => {
    const r=document.activeElement.getBoundingClientRect(), v=visualViewport;
    const badge = document.querySelector(".crest-label").getBoundingClientRect();
    return document.activeElement.matches(".astral-composer-toggle") && (r.top+r.height/2)>v.offsetTop
      && r.top-badge.bottom >= 8;
  });
  const closed = await geometry();
  assert.equal(closed.centerVisible,true);
  assert.equal(closed.target,true);
  assert.ok(closed.gap>=8);

  online=false;
  await status.getByText("Çekirdek çevrimdışı",{ exact:true }).waitFor({ timeout:7500 });
  await page.waitForFunction(() => {
    const latch=document.querySelector(".astral-composer-toggle"), label=document.querySelector(".crest-label");
    return latch.getBoundingClientRect().top-label.getBoundingClientRect().bottom>=8;
  },null,{ timeout:1500 });
  const disconnected = await geometry();
  assert.ok(disconnected.badge[3]>closed.badge[3]+20,"real native large Turkish label wraps");
  assert.ok(disconnected.gap>=8);
  assert.deepEqual(disconnected.latch,closed.latch,"health events must not move the tiny writing latch");
  assert.deepEqual(disconnected.viewport,closed.viewport,"no involuntary panning");
  assert.deepEqual(disconnected.scroll,closed.scroll,"no new horizontal overflow or page scroll");
  assert.equal(disconnected.focus,true);
  assert.equal(disconnected.target,true);
  assert.equal(await writer.isVisible(),false);
  await page.keyboard.press("Enter");
  assert.equal(await draft.inputValue(),"https://example.invalid/sahne");
  await page.keyboard.press("Escape");
  await cdp.send("Emulation.setPageScaleFactor",{ pageScaleFactor:1 });
  await latch.tap();
  assert.equal(await draft.inputValue(),"https://example.invalid/sahne");
  await page.keyboard.press("Escape");
  await latch.waitFor();
  const unzoomed=await geometry();
  assert.ok(unzoomed.gap>=8);
  assert.ok(unzoomed.latch[1]+unzoomed.latch[3]<=460);
  assert.equal(await writer.isVisible(),false);
  assert.deepEqual(errors,[]);
  console.log("PASS 320×460: 200% native text and 2.35× pinch, live offline badge clears writer latch, draft and keyboard/touch preserved");
} finally { await browser.close(); }
