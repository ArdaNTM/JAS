import assert from "node:assert/strict";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const executablePath = process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath();
const permissive = new Set(["--disable-web-security","--disable-site-isolation-trials","--allow-running-insecure-content","--single-process"]);
const browserArgs = runtime?.args.filter(arg => !permissive.has(arg.split("=")[0]));


for (const [width, height, absence, touch] of [[1280, 800, "throw", false], [390, 760, "null", true]]) {
  const browser = await chromium.launch({ executablePath, args: browserArgs });
  try {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch });
    const violations = [];
    await page.emulateMedia({ reducedMotion:"no-preference", forcedColors:"none" });
    page.on("pageerror", error => violations.push(error.message));
    await page.addInitScript(mode => {
      const fixture = { mode, acquisition:0, paints:0, hidden:false, started:[], states:[] };
      window.demoRaster = fixture;
      const hidden = Object.getOwnPropertyDescriptor(Document.prototype, "hidden").get;
      Object.defineProperty(document, "hidden", { get() { return fixture.hidden || hidden.call(this); } });
      navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected native device request"); };
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (...args) {
        if (args[0] === "2d" && this.matches(".crest-motion-demo-frame > canvas")) {
          fixture.acquisition++;
          if (fixture.mode === "throw") throw Error("test-only unavailable preview Canvas2D");
          if (fixture.mode === "null") return null;
        }
        return get.apply(this, args);
      };
      const clear = CanvasRenderingContext2D.prototype.clearRect;
      CanvasRenderingContext2D.prototype.clearRect = function (...args) {
        if (this.canvas.matches(".crest-motion-demo-frame > canvas")) {
          fixture.paints++;
          const host = this.canvas.parentElement;
          fixture.started.push([
            host.dataset.demoCanvasReady,
            getComputedStyle(this.canvas).visibility,
            getComputedStyle(host.querySelector(".astral-contrast-dial")).display,
          ]);
        }
        return clear.apply(this, args);
      };
    }, absence);
    await page.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin.origin) { violations.push(url.origin); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname === "/api/health") return route.fulfill({ json:{ status:"healthy", components:{} } });
      if (url.pathname.endsWith("/contract")) return route.fulfill({ json:{ contract_version:1 } });
      if (request.method() !== "GET") violations.push(request.method() + " " + url.pathname);
      return route.fulfill({ status:503, json:{} });
    });
    await page.goto(origin.href, { waitUntil:"domcontentloaded" });
    const core = page.locator('.astral-core[data-crest-canvas-ready="true"]');
    await core.waitFor();
    const click = locator => touch ? locator.tap() : locator.click();
    await click(page.getByRole("button", { name:"AURA kısayolları", exact:true }));
    await click(page.getByRole("button", { name:"Amblem görünümünü değiştir", exact:true }));
    await click(page.getByRole("button", { name:"Hareket", exact:true }));
    const preview = page.getByRole("region", { name:"Örnek amblem hareketi", exact:true });
    const frame = preview.locator(".crest-motion-demo-frame");
    const canvas = frame.locator("canvas");
    const vector = frame.locator(".astral-contrast-dial");
    const mode = vector.locator("[data-contrast-signal]");
    const liveFace = core.locator(".crest-toggle > .sovereign-emblem");
    const exampleFace = frame.locator(".sovereign-emblem");
    const seal = target => target.locator(".crest-seal > path").evaluateAll(paths =>
      paths.filter(path => getComputedStyle(path).display !== "none").map(path => path.getAttribute("class")));
    const aperture = target => target.locator("[data-aperture]").evaluateAll(nodes =>
      nodes.filter(node=>getComputedStyle(node).display!=="none").map(node=>node.dataset.aperture));
    async function exampleSeal(mark) {
      assert.deepEqual(await seal(exampleFace),["crest-seal-" + mark]);
      const voiceGate = { wake:"wake",listen:"listening",speak:"speaking" }[mark];
      assert.deepEqual(await aperture(exampleFace),voiceGate ? [voiceGate] : []);
      assert.deepEqual(await aperture(liveFace),[],"the preview never opens an inactive live aperture");
      assert.deepEqual(await seal(liveFace),["crest-seal-rest"],"example state never leaks into the live emblem");
      assert.equal(await exampleFace.getAttribute("aria-hidden"),"true");
      assert.equal(await exampleFace.locator(".crest-track").evaluate(node => getComputedStyle(node).animationName),"none");
    }
    const next = preview.getByRole("button", { name:"Sonraki", exact:true });
    const play = preview.getByRole("button", { name:"Örneği oynat", exact:true });
    const playing = preview.getByRole("button", { name:"Örneği durdur", exact:true });
    const fixture = () => page.evaluate(() => window.demoRaster);
    await vector.waitFor();
    assert.equal(await core.getAttribute("data-presence"), "idle", "failed preview does not replace live crest");
    assert.equal(await frame.getAttribute("data-demo-canvas-ready"), "false");
    assert.equal(await canvas.evaluate(node => getComputedStyle(node).visibility), "hidden");
    assert.equal(await mode.getAttribute("data-contrast-signal"), "idle");
    await exampleSeal("rest");
    assert.deepEqual(violations, [], "unavailable sample must not crash the application");
    await click(next);
    assert.equal(await mode.getAttribute("data-contrast-signal"), "wake", "manual design review works on SVG");
    await exampleSeal("wake");
    if (process.env.AURA_CREST_SCREENSHOT_DIR) {
      await page.screenshot({path: process.env.AURA_CREST_SCREENSHOT_DIR + `/crest-${width}-demo-no-canvas.png`});
    }

    await frame.evaluate(node => node.scrollIntoView({ block:"nearest" }));
    const before = await fixture();
    await frame.evaluate(node => {
      window.demoRaster.states = [node.dataset.presence];
      window.demoRaster.apertures = {};
      window.demoRaster.delayOnce = window.innerWidth > 900;
      new MutationObserver(() => {
        const fixture = window.demoRaster;
        fixture.states.push(node.dataset.presence);
        if (node.dataset.presence==="listening" || node.dataset.presence==="speaking") {
          const line=node.querySelector('[data-aperture="' + node.dataset.presence + '"] .crest-aperture-line');
          const animation=getComputedStyle(line);
          fixture.apertures[node.dataset.presence]=[animation.animationName,animation.animationDuration,animation.animationIterationCount];
        }
        if (fixture.delayOnce && node.dataset.presence === "wake") {
          fixture.delayOnce = false;
          // Real event-loop stall crossing both the wake and listening
          // intervals of the old absolute preview clock. No native device.
          const until = performance.now() + 1_740;
          while (performance.now() < until) { /* deliberate test-only long task */ }
          fixture.stalled = true;
        }
        if (!fixture.pauseOnWake || node.dataset.presence !== "wake") return;
        fixture.pauseOnWake = false;
        fixture.frozenMode = node.dataset.presence;
        fixture.mode = "real";
        fixture.hidden = true;
        document.dispatchEvent(new Event("visibilitychange"));
      }).observe(node, { attributes:true, attributeFilter:["data-presence"] });
    });
    await click(play);
    await playing.waitFor();
    await preview.getByText("Örnek bitti.", { exact:true }).waitFor({ timeout: 9000 });
    const after = await fixture();
    if (width > 900) assert.equal(after.stalled, true);
    assert.deepEqual([...new Set(after.states)], ["wake", "idle", "listening", "processing", "speaking"]);
    for (const stage of ["listening","speaking"]) {
      assert.deepEqual(after.apertures[stage],["crest-aperture-entry","0.24s","1"]);
    }
    assert.equal(after.acquisition, before.acquisition, "finite vector sequence does not retry each frame");
    assert.equal(after.paints, 0);
    assert.equal(await core.getAttribute("data-presence"), "idle");
    assert.equal(await mode.getAttribute("data-contrast-signal"), "speaking");
    await exampleSeal("speak");
    const speakingLine = exampleFace.locator('[data-aperture="speaking"] .crest-aperture-line');
    assert.equal(await speakingLine.evaluate(el=>getComputedStyle(el).animationName),"none",
      "completed preview holds one real vector pose instead of looping");
    if (process.env.AURA_CREST_SCREENSHOT_DIR) {
      await page.screenshot({path: process.env.AURA_CREST_SCREENSHOT_DIR + `/crest-${width}-voice-aperture-hold.png`});
    }

    // Hide during a second explicitly started playback, not after its end.
    await page.evaluate(() => { window.demoRaster.pauseOnWake = true; });
    await click(play);
    await page.waitForFunction(() => window.demoRaster.hidden);
    await playing.waitFor({ state:"hidden" });
    const hidden = await fixture();
    assert.equal(hidden.frozenMode, "wake");
    // Controlled lifecycle events; the recovery itself must use genuine browser pixels.
    await canvas.evaluate(node => node.dispatchEvent(new Event("contextrestored")));
    await page.waitForTimeout(140);
    assert.equal((await fixture()).acquisition, hidden.acquisition, "hidden page must not reacquire its preview");
    await page.evaluate(() => {
      window.demoRaster.hidden = false;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.locator('.crest-motion-demo-frame[data-demo-canvas-ready="true"]').waitFor();
    assert.equal(await vector.isVisible(), false);
    assert.deepEqual((await fixture()).started[0], ["false", "hidden", "block"],
      "restored pixels are drawn behind the vector first");
    assert.ok(await canvas.evaluate(node => node.getContext("2d").getImageData(node.width / 2, node.height / 2, 1, 1).data[3]) > 0);
    assert.equal(await frame.getAttribute("data-presence"), hidden.frozenMode, "visibility return restores the held frame, not playback");
    await page.waitForTimeout(140);
    assert.equal(await frame.getAttribute("data-presence"), hidden.frozenMode);
    assert.equal(await playing.isVisible(), false);

    // A held preview must also recover a batch of backing writes whose
    // final dimensions match (still not a restart or an extra timer).
    const beforeReset = await fixture();
    assert.equal(await canvas.evaluate(node => {
      const expected = node.height;
      node.height = 0;
      node.height = expected;
      return node.getContext("2d").getImageData(node.width >> 1, node.height >> 1, 1, 1).data[3];
    }), 0);
    await page.waitForFunction(prior => window.demoRaster.paints > prior, beforeReset.paints, { timeout: 1500 });
    await page.locator('.crest-motion-demo-frame[data-demo-canvas-ready="true"]').waitFor();
    const recovered = await fixture();
    assert.equal(recovered.paints, beforeReset.paints + 1);
    assert.deepEqual(recovered.started[beforeReset.paints], ["false", "hidden", "block"],
      "even a synchronous rebuild is gated until its pixels complete");
    assert.ok(await canvas.evaluate(node => node.getContext("2d").getImageData(node.width >> 1, node.height >> 1, 1, 1).data[3]) > 0);
    assert.equal(await frame.getAttribute("data-presence"), hidden.frozenMode);
    assert.equal(await playing.isVisible(), false);
    const settledReset = await fixture();
    await page.waitForTimeout(140);
    assert.deepEqual(await fixture(), settledReset, "own recovery writes neither loop nor advance held samples");

    await page.emulateMedia({ forcedColors:"active", colorScheme:"light", reducedMotion:"reduce" });
    await vector.waitFor();
    assert.equal(await canvas.evaluate(node => getComputedStyle(node).visibility), "hidden");
    // CSS fallback and the React matchMedia subscriber commit independently.
    // Wait for the accessibility state the user will actually operate.
    await play.and(page.locator('[aria-disabled="true"]')).waitFor();
    await exampleSeal(hidden.frozenMode);
    const staticGate=exampleFace.locator('[data-aperture="wake"] .crest-aperture-line');
    assert.equal(await staticGate.evaluate(line=>getComputedStyle(line).animationName),"none");
    assert.equal(await staticGate.evaluate(line=>getComputedStyle(line).stroke),"rgb(0, 0, 0)");
    assert.equal(await page.locator("#aura-text-panel").isVisible(), false);
    assert.deepEqual(violations, []);
    console.log(`PASS ${width}×${height}: live page survives ${absence} preview, finite SVG steps, hidden restore and same-size batch recover actual pixels`);
  } finally { await browser.close(); }
}
