import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const restrictedArgs = new Set(["--disable-web-security", "--disable-site-isolation-trials", "--allow-running-insecure-content", "--single-process"]);
const browser = await chromium.launch({
  executablePath: process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath(),
  args: runtime?.args.filter(arg => !restrictedArgs.has(arg.split("=")[0])),
});
const evidence = process.env.AURA_EVIDENCE_DIR;
if (evidence) await mkdir(evidence, {recursive:true});

try {
  for (const [width, height, touch] of [[1280, 800, false], [390, 760, true]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch });
    try {
      const wrong = [];
      await page.emulateMedia({ reducedMotion: "reduce", forcedColors: touch ? "active" : "none", colorScheme: touch ? "light" : "dark" });
      await page.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected native device request"); };
      });
      page.on("pageerror", error => wrong.push(error.message));
      await page.route("**/*", route => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin !== origin.origin) { wrong.push(url.origin); return route.abort(); }
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (request.method() !== "GET") wrong.push(request.method() + " " + url.pathname);
        if (url.pathname === "/api/health") return route.fulfill({ json:{ status:"healthy", components:{} } });
        if (url.pathname.endsWith("/contract")) return route.fulfill({ json:{ contract_version:1 } });
        return route.fulfill({ status:503, json:{} });
      });
      await page.goto(origin.href, { waitUntil:"domcontentloaded" });
      const cdp = await page.context().newCDPSession(page);
      const button = name => page.getByRole("button", { name, exact:true });
      const crest = button("AURA kısayolları");
      const keyboard = async control => { await control.focus(); await page.keyboard.press("Enter"); };
      const activate = touch ? target => target.tap() : keyboard;
      const panel = page.getByRole("region", { name:"Amblem görünümü", exact:true });
      const original = page.locator(".astral-core > .astral-nucleus .crest-toggle > .sovereign-emblem");
      await activate(crest);
      await activate(button("Amblem görünümünü değiştir"));
      await panel.waitFor();
      const sizing = selector => panel.locator(selector).first().evaluate(node => parseFloat(getComputedStyle(node).fontSize));
      const surfaceType = [".crest-appearance-heading h2", ".crest-appearance-help", ".crest-profile-option strong", ".crest-profile-option small", ".crest-profile-applied", ".crest-preview-description > span", ".crest-workshop-sample select"];
      const measure = kinds => Promise.all(kinds.map(sizing));
      const initialSurface = await measure(surfaceType);
      await activate(button("Hareket"));
      const motionType = [".crest-motion-demo-details p", ".crest-motion-demo-play", ".crest-motion-demo-announcement", ".crest-session-motion summary"];
      const initialMotion = await measure(motionType);
      await activate(button("Biçim"));
      const shapeType = [".crest-design-review h3", ".crest-design-review p", ".crest-workshop-sample select", ".crest-review-pair figcaption span"];
      const initialShape = await measure(shapeType);

      await cdp.send("Page.setFontSizes", { fontSizes:{ standard:32, fixed:32 } });
      if (touch) await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor:2.35 });
      await page.waitForFunction(() => parseFloat(getComputedStyle(document.documentElement).fontSize) === 32);
      const results = { shape:[initialShape,await measure(shapeType)] };

      async function expectReadableScroller() {
        const actual = await panel.evaluate(el => {
          const disclosure = el.closest(".crest-links"), rect = disclosure.getBoundingClientRect(), view = visualViewport;
          return {
            width:disclosure.clientWidth, scrollWidth:disclosure.scrollWidth,
            top:rect.top, bottom:rect.bottom, start:view.offsetTop, stop:view.offsetTop + view.height,
          };
        });
        assert.ok(actual.scrollWidth <= actual.width + 2, JSON.stringify(actual));
        assert.ok(actual.top >= actual.start - 2 && actual.bottom <= actual.stop + 2, JSON.stringify(actual));
      }

      // Each live view remains the same while switching tabs and editing the separate draft.
      const priorShape = await original.getAttribute("data-crest-shape");
      const option = panel.getByRole("radio", { name:"Ufuk", exact:true });
      await option.check();
      assert.equal(await option.isChecked(), true);
      assert.equal(await original.getAttribute("data-crest-shape"), priorShape);
      await expectReadableScroller();
      if (evidence) await page.screenshot({path:join(evidence,`workshop-shape-${width}.png`)});

      // Switch modes using the same scoped keyboard controls at magnification.
      await keyboard(button("Hareket"));
      results.motion = [initialMotion,await measure(motionType)];
      await expectReadableScroller();
      const stage = panel.getByRole("region", { name:"Örnek amblem hareketi", exact:true });
      const prev = stage.getByRole("button", { name:"Önceki", exact:true });
      const next = stage.getByRole("button", { name:"Sonraki", exact:true });
      const play = stage.getByRole("button", { name:"Örneği oynat", exact:true });
      assert.equal(await play.getAttribute("aria-disabled"), "true");
      await keyboard(next);
      assert.equal(await prev.getAttribute("aria-disabled"), "false");
      await keyboard(prev);
      assert.equal(await prev.getAttribute("aria-disabled"), "true");
      if (evidence) await page.screenshot({path:join(evidence,`workshop-motion-${width}.png`)});

      await keyboard(button("Yüzey"));
      results.surface = [initialSurface,await measure(surfaceType)];
      console.log(width, JSON.stringify(results));
      for (const [base, large] of Object.values(results)) {
        assert.deepEqual(large, base.map(value => value*2), "workshop content must respond to the browser’s native text preference");
      }
      await expectReadableScroller();
      await keyboard(button("Biçim"));
      assert.equal(await option.isChecked(), true, "reflow and tab switches preserve the staged selection");
      assert.equal(await original.getAttribute("data-crest-shape"), priorShape);
      if (touch) {
        async function fixedFocus(control) {
          await control.focus();
          await page.setViewportSize({width:390,height:280});
          await page.waitForFunction(() => document.querySelector(".crest-links").dataset.workspaceSticky === "false");
          return control.evaluate(el => {
            const panel = el.closest(".crest-links");
            const box = el.getBoundingClientRect(), outer = panel.getBoundingClientRect();
            const top = Math.max(visualViewport.offsetTop, outer.top);
            const bottom = Math.min(visualViewport.offsetTop + visualViewport.height, outer.bottom);
            const x = box.x + box.width / 2, y = box.top + box.height / 2;
            return { focused:document.activeElement === el, hit:el.contains(document.elementFromPoint(x,y)),
              top:box.top, bottom:box.bottom, viewport:[top,bottom], scroll:panel.scrollTop };
          });
        }
        await cdp.send("Emulation.setPageScaleFactor", {pageScaleFactor:1});
        await page.setViewportSize({width:960,height:980});
        await page.waitForFunction(() => document.querySelector(".crest-links").dataset.workspaceSticky === "true");
        const apply = button("Görünümü uygula");
        const inspection = await fixedFocus(apply);
        console.log("SHORT WORKSHOP FOOTER:", JSON.stringify(inspection));
        assert.equal(inspection.focused, true);
        assert.equal(inspection.hit, true, "focused apply button stays visible when its footer stops being sticky");
        assert.ok(inspection.top >= inspection.viewport[0] - 2 && inspection.bottom <= inspection.viewport[1] + 2);
        assert.equal(await option.isChecked(), true);
        assert.equal(await original.getAttribute("data-crest-shape"), priorShape);
        await page.keyboard.press("Enter");
        await panel.waitFor({state:"hidden"});
        assert.notEqual(await original.getAttribute("data-crest-shape"), priorShape,
          "the still-focused action remains operable from the keyboard");
        assert.equal(await button("Amblem görünümünü değiştir").evaluate(el => el === document.activeElement), true);
        console.log("PASS 390×280: focused Apply stays visible and operable after the sticky footer becomes static.");
      }
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      assert.equal(await crest.evaluate(el => document.activeElement === el), true);
      assert.equal(await page.locator("#aura-text-panel").isVisible(), false);
      assert.deepEqual(wrong, []);
      console.log(`PASS ${width}: workshop text doubles and layout/controls stay functional`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
