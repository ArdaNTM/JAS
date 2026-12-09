import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const restricted = new Set(["--disable-web-security", "--disable-site-isolation-trials", "--allow-running-insecure-content", "--single-process"]);
const browser = await chromium.launch({
  executablePath: process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath(),
  args: runtime?.args.filter(arg => !restricted.has(arg.split("=")[0])),
});
const stock = process.argv.includes("--baseline-only");
const evidence = process.env.AURA_EVIDENCE_DIR;
if (evidence) await mkdir(evidence, { recursive:true });

try {
  for (const [width, height] of [[1280, 340], [390, 320]]) {
    const page = await browser.newPage({ viewport:{ width,height }, hasTouch:width < 500 });
    const violations = [];
    try {
      page.setDefaultTimeout(7500);
      await page.emulateMedia({ reducedMotion:"reduce", forcedColors:width < 500 ? "active" : "none", colorScheme:"dark" });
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
        if (url.pathname.endsWith("/contract")) return route.fulfill({ json:{ contract_version:1 } });
        return route.fulfill({ status:503,json:{} });
      });
      await page.goto(origin.href, { waitUntil:"domcontentloaded" });
      await page.locator('.astral-core[data-presence="idle"]').waitFor();
      const cdp = await page.context().newCDPSession(page);
      const button = name => page.getByRole("button", { name,exact:true });
      const tools = button("Ayarlar ve araçlar");
      const menu = page.getByRole("group", { name:"AURA ayarları ve araçları",exact:true });
      const entry = menu.getByRole("button", { name:"Sesli sohbet",exact:true });
      const writer = page.locator("#aura-text-panel");
      await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor:3.75 });
      await page.waitForFunction(() => Math.abs(visualViewport.scale - 3.75) < .02);
      await tools.focus();
      await tools.evaluate(node => node.scrollIntoView({block:"start",inline:"center",behavior:"instant"}));
      await page.keyboard.press("Enter");
      await menu.waitFor();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const placement = () => menu.evaluate(node => {
        const pane = node.getBoundingClientRect(), view = visualViewport;
        const stop = document.querySelector(".astral-capture-stop");
        const hot = stop?.getBoundingClientRect();
        const overStop = hot && pane.bottom > hot.top && pane.top < hot.bottom && pane.right > hot.left && pane.left < hot.right;
        return { pane:[pane.top,pane.bottom,pane.left,pane.right], frame:[view.offsetTop,view.offsetTop+view.height,view.offsetLeft,view.offsetLeft+view.width],
          clipped:pane.top < view.offsetTop-1 || pane.bottom > view.offsetTop+view.height+1,
          overStop:Boolean(overStop), height:pane.height };
      });
      const initial = await placement();
      if (evidence) await page.screenshot({path:join(evidence,`utility-${stock ? "stock" : "fixed"}-${width}.png`)});
      if (stock) {
        assert.equal(initial.clipped,true,`native initial disclosure: ${JSON.stringify(initial)}`);
        console.log(`STOCK ${width}: settings menu clipped at 3.75×, ${JSON.stringify(initial)}`);
        continue;
      }
      assert.equal(initial.clipped,false,`native initial disclosure: ${JSON.stringify(initial)}`);
      assert.ok(initial.height >= 48);
      assert.equal(initial.overStop,false);
      assert.equal(await menu.getAttribute("data-utility-placement"),"overlay");
      const compactClose = menu.getByRole("button",{name:"Araçları kapat",exact:true});
      await compactClose.focus();
      await page.keyboard.press("Enter");
      await menu.waitFor({state:"hidden"});
      assert.equal(await tools.evaluate(node=>document.activeElement===node),true);
      await page.keyboard.press("Enter");
      await menu.waitFor();
      const entryHit = () => entry.evaluate(node => {
        const view=visualViewport, pane=node.closest(".astral-utility-links").getBoundingClientRect(), rect=node.getBoundingClientRect();
        const x=(rect.left+rect.right)/2, y=(rect.top+rect.bottom)/2;
        return x>Math.max(view.offsetLeft,pane.left) && x<Math.min(view.offsetLeft+view.width,pane.right)
          && y>Math.max(view.offsetTop,pane.top) && y<Math.min(view.offsetTop+view.height,pane.bottom)
          && node.contains(document.elementFromPoint(x,y));
      });
      assert.equal(await entryHit(),true,"first action is immediately visible even without keyboard scrolling");
      await page.keyboard.press("Tab");
      assert.equal(await entry.evaluate(node => document.activeElement === node),true);
      assert.equal(await entryHit(),true,"keyboard reaches an actually visible voice entry");
      await page.keyboard.press("Enter");
      await page.getByRole("dialog").waitFor();
      assert.equal(await page.locator(".astral-capture-stop").count(),0,"opening settings requests no microphone");
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({state:"detached"});
      assert.equal(await tools.evaluate(node=>document.activeElement===node),true);
      assert.equal(await writer.isVisible(),false);
      assert.deepEqual(violations,[]);
      console.log(`PASS ${width}: magnified utility within native viewport; real focus, voice dialog and return; no devices`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
