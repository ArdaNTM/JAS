// Run against the built app. Supply Playwright/Chromium from a test workspace, not application dependencies.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Use a loopback production preview.");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const browser = await chromium.launch({
  executablePath: process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath(), args: runtime?.args.filter(arg => !["--disable-web-security","--disable-site-isolation-trials","--allow-running-insecure-content","--single-process"].includes(arg.split("=")[0])), headless: true,
});
const width = process.argv[2] === "568" ? 568 : process.argv[2] === "390" ? 390 : 1280;
const height = width === 568 ? 320 : width === 390 ? 760 : 800;
try {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: true });
  const errors = [], requests = [], pcmFrames = [];
  let startReply = "ready", finishPendingStart;
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
  await page.route("**/api/**", route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    requests.push(req.method() + " " + path);
    if (path === "/api/health") return route.fulfill({ json: { status: "healthy", components: {} } });
    if (path.endsWith("/contract")) return route.fulfill({ json: { contract_version: 1 } });
    if (path === "/api/speech/health") return route.fulfill({ json: {
      local_conversation_available: true, full_duplex_available: true,
      sherpa_onnx: { enabled: true, available: true, reason: "ready", asr_language: "tr-TR", wake_phrase: "Hey AURA" },
      tts_readiness: { provider: null, registered: false, turkish_config_validated: false },
    } });
    if (path === "/api/speech/sessions/pcm") {
      const frame = req.postDataJSON();
      pcmFrames.push(frame);
      assert.equal(Buffer.from(frame.pcm_base64, "base64").length, 6400);
      assert.equal(Buffer.from(frame.pcm_base64, "base64").some(byte => byte !== 0), false);
      const accepted = pcmFrames.length === 2;
      return route.fulfill({ json: { wake_detected: accepted, transcript: "", complete: frame.end,
        listening: accepted || pcmFrames.length === 3 } });
    }
    if (path === "/api/speech/sessions" && req.method() === "POST") {
      if (startReply === "fail") return route.fulfill({ status: 503, json: {} });
      if (startReply === "hold") return new Promise(resolve => {
        finishPendingStart = () => resolve(route.fulfill({ json: {} }));
      });
    }
    if (path.startsWith("/api/speech/sessions")) return route.fulfill({ json: {} });
    return route.fulfill({ status: 503, json: {} });
  });
  await page.addInitScript(() => {
    class SyntheticEvents {
      constructor() { queueMicrotask(() => this.onopen?.(new Event("open"))); }
      close() {}
    }
    window.EventSource = SyntheticEvents;
    window.syntheticCaptureCount = 0;
    window.crestPaints = 0;
    window.crestSegments = 0;
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    const line = CanvasRenderingContext2D.prototype.lineTo;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (this.canvas.matches(".astral-core canvas")) { window.crestPaints++; window.crestSegments = 0; }
      return clear.apply(this, args);
    };
    CanvasRenderingContext2D.prototype.lineTo = function (...args) {
      if (this.canvas.matches(".astral-core canvas")) window.crestSegments++;
      return line.apply(this, args);
    };
    window.emitCrestBand = source => {
      const bands = Array(64).fill(0);
      bands[13] = .8; // Exercise an odd FFT bin, not only the first of each pair.
      window.dispatchEvent(new CustomEvent("aura:audio-spectrum", { detail: { source, bands } }));
    };
    window.syntheticReleaseCount = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      // No hardware capture: create a silent in-memory MediaStreamTrack.
      window.syntheticCaptureCount++;
      const context = new AudioContext();
      const destination = context.createMediaStreamDestination();
      const track = destination.stream.getAudioTracks()[0];
      const stop = track.stop.bind(track);
      track.stop = () => { window.syntheticReleaseCount++; stop(); void context.close(); };
      return destination.stream;
    };
    window.AudioWorkletNode = function(context) {
      const gain = context.createGain();
      const port = { onmessage: null, close() { this.onmessage = null; } };
      gain.port = port;
      window.emitSyntheticFrame = end => port.onmessage?.({ data: { frames: new ArrayBuffer(6400), end } });
      return gain;
    };
  });

  await page.goto(origin.href, { waitUntil: "domcontentloaded" });
  const crest = page.locator(".astral-core"), label = crest.locator(".crest-label");
  const face = crest.locator(".crest-toggle > .sovereign-emblem");
  const liveAperture = () => face.locator("[data-aperture]").evaluateAll(nodes =>
    nodes.filter(node=>getComputedStyle(node).display!=="none").map(node=>{
      const line=node.querySelector(".crest-aperture-line");
      const css=getComputedStyle(line);
      return [node.dataset.aperture,css.animationName,css.animationIterationCount];
    }));

  const header = page.locator(".astral-activity-badge");
  const footer = page.locator("[data-voice-session-status]");
  const stopFromHome = page.getByRole("button", { name: "Mikrofonu kapat", exact: true });
  await page.locator('[data-presence="idle"]').waitFor();
  assert.equal(await stopFromHome.count(), 0);
  await page.getByRole("button", { name: "Ayarlar ve araçlar", exact: true }).tap();
  await page.getByRole("button", { name: "Sesli sohbet", exact: true }).tap();
  const voice = page.getByRole("dialog");
  await voice.getByRole("button", { name: "Yerel ses hazırlığını kontrol et" }).tap();
  const consent = voice.getByRole("checkbox", { name: /yerel Türkçe ses tanımayı onaylıyorum/ });
  await consent.waitFor();
  const start = voice.getByRole("button", { name: "SES METNİNİ İNCELEME MODUNDA BAŞLAT" });
  assert.equal(await start.isDisabled(), true);
  assert.equal(await page.evaluate(() => window.syntheticCaptureCount), 0);
  await consent.check();
  assert.equal(await page.evaluate(() => window.syntheticCaptureCount), 0);
  await start.tap();
  await voice.getByRole("button", { name: "Mikrofonu kapat", exact: true }).waitFor();
  await voice.getByRole("button", { name: "Kapat", exact: true }).tap();
  await crest.scrollIntoViewIfNeeded();
  assert.equal(await page.evaluate(() => window.syntheticCaptureCount), 1);
  assert.match(await label.innerText(), /Uyandırma sözü bekleniyor/);
  assert.equal(await crest.getAttribute("data-presence"), "wake");
  const accessibility = await page.context().newCDPSession(page);
  async function wakeNotices() {
    const tree = await accessibility.send("Accessibility.getFullAXTree");
    const byId = new Map(tree.nodes.map(node=>[node.nodeId,node]));
    const staticText = node => !node ? "" : node.role?.value==="StaticText" ? node.name?.value||""
      : (node.childIds||[]).map(id=>staticText(byId.get(id))).join(" ");
    return tree.nodes.filter(node=>node.role?.value==="status"
      && node.properties?.some(prop=>prop.name==="live"&&prop.value.value==="polite")
      && staticText(node).includes("Uyandırma sözü bekleniyor")).length;
  }
  assert.equal(await wakeNotices(),1,"matching visual labels must not both announce wake standby");
  const tools=page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true});
  await tools.tap();
  await page.getByRole("button",{name:"Yetenek merkezi",exact:true}).tap();
  await page.getByRole("heading",{name:"YETENEK VE ARAÇ MERKEZİ"}).waitFor();
  assert.equal(await crest.count(),0);
  assert.equal(await header.getAttribute("aria-live"),"polite","the header owns the notice when the crest is absent");
  assert.equal(await wakeNotices(),1);
  await tools.tap();
  await page.getByRole("button",{name:"Ana ekran",exact:true}).tap();
  await crest.locator(".crest-label").waitFor();
  assert.equal(await wakeNotices(),1);
  assert.equal(await page.evaluate(()=>window.syntheticCaptureCount),1,"changing only the view never reacquires capture");
  await accessibility.detach();
  assert.equal(await header.isVisible(), false, "quiet home does not duplicate crest wake status");
  assert.equal(await footer.isVisible(), false, "quiet wake does not show a second label by the writer latch");
  assert.equal(await stopFromHome.isVisible(), true);
  assert.equal(await label.locator("svg").getAttribute("data-signal-mark"), "wake");
  assert.equal(await page.locator("#aura-text-panel").isVisible(), false);
  assert.equal(await crest.locator(".crest-crystal").evaluate(el => getComputedStyle(el).animationName), "none");
  assert.deepEqual(await liveAperture(),[["wake","none","1"]],"wake standby shows a quiet optical mark, not a live meter");
  if (width === 568) {
    const cdp = await page.context().newCDPSession(page);
    const stopFits = () => page.evaluate(() => {
      const viewport = window.visualViewport;
      const rect = document.querySelector(".astral-capture-stop")?.getBoundingClientRect();
      return rect && rect.left >= viewport.offsetLeft && rect.right <= viewport.offsetLeft + viewport.width
        && rect.top >= viewport.offsetTop && rect.bottom <= viewport.offsetTop + viewport.height;
    });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('.astral-capture-anchor[data-floating="false"]').waitFor();
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1.5 });
    await page.locator('.astral-capture-anchor[data-floating="true"]').waitFor();
    assert.equal(await stopFits(), true, "pinch alone must also dock a newly clipped header stop");
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    await page.locator('.astral-capture-anchor[data-floating="false"]').waitFor();
    // Scroll enough that the privacy button is pinned but the crest can still be touched.
    const trigger = page.getByRole("button", { name: "AURA kısayolları" });
    await trigger.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - 55));
    await page.locator('.astral-capture-anchor[data-floating="true"]').waitFor();
    await trigger.tap();
    await page.getByRole("button", { name: "Amblem durumlarını göster" }).tap();
    const back = page.getByRole("button", { name: "Kısayollara dön" });
    const [dismissal, privacy] = await Promise.all([back.boundingBox(), stopFromHome.boundingBox()]);
    assert.ok(dismissal.y >= privacy.y + privacy.height || dismissal.x + dismissal.width <= privacy.x,
      "microphone stop obstructs the guide dismissal: " + JSON.stringify({ dismissal, privacy }));
    for (const control of [back, stopFromHome]) assert.equal(await control.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }), true);
    console.log("Guide and privacy control remain reachable at 568×320; Back y=" + Math.round(dismissal.y));
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1.5 });
    await page.waitForFunction(() => {
      const viewport = window.visualViewport;
      const menu = document.querySelector(".crest-links").getBoundingClientRect();
      return viewport.scale > 1 && menu.left >= viewport.offsetLeft
        && menu.right <= viewport.offsetLeft + viewport.width;
    });
    const zoomLayout = await page.evaluate(() => {
      const viewport = window.visualViewport;
      const menu = document.querySelector(".crest-links").getBoundingClientRect();
      const privacy = document.querySelector(".astral-capture-stop").getBoundingClientRect();
      return { viewport: { left: viewport.offsetLeft, width: viewport.width },
        menu: { left: menu.left, right: menu.right }, privacy: { left: privacy.left, right: privacy.right } };
    });
    assert.equal(await stopFits(), true);
    const [zoomBack, zoomPrivacy] = await Promise.all([back.boundingBox(), stopFromHome.boundingBox()]);
    assert.ok(zoomBack.y >= zoomPrivacy.y + zoomPrivacy.height, "zoomed guide continues to clear privacy control");
    const edge = zoomLayout.viewport.left + zoomLayout.viewport.width;
    assert.ok(zoomLayout.menu.right <= edge && zoomLayout.privacy.right <= edge,
      "pinch zoom clips guide or safety stop: " + JSON.stringify(zoomLayout));
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    await back.tap();
    await page.getByRole("button", { name: "Kısayolları kapat" }).tap();
  }

  await Promise.all([page.waitForResponse(response => response.url().endsWith("/pcm")),
    page.evaluate(() => window.emitSyntheticFrame(false))]);
  assert.equal(await crest.getAttribute("data-presence"), "wake");
  await page.evaluate(() => window.emitSyntheticFrame(false));
  await page.locator('[data-presence="listening"]').waitFor();
  assert.equal(await header.isVisible(), false);
  assert.equal(await footer.isVisible(), false);
  assert.equal(await label.locator(".crest-status-primary").innerText(), "Dinliyor");
  assert.equal(await label.locator("svg").getAttribute("data-signal-mark"), "listen");
  assert.deepEqual(await liveAperture(),[["listening","crest-aperture-entry","1"]],
    "confirmed listening is the only active aperture and its material entry is finite");
  assert.equal(await face.locator(".crest-crystal").evaluate(node=>getComputedStyle(node).animationName),"none",
    "silent reception never loops an idle fake pulse");
  await page.waitForTimeout(90);
  const silenceStart = await page.evaluate(() => window.crestPaints);
  await page.waitForTimeout(240);
  const silentPaints = await page.evaluate(() => window.crestPaints) - silenceStart;
  assert.equal(silentPaints, 0, "consented silent listening should not keep painting the dial; actual " + silentPaints);
  await page.evaluate(() => window.emitCrestBand("playback"));
  await page.waitForTimeout(45);
  assert.equal(await page.evaluate(() => window.crestPaints), silenceStart, "unrelated playback cannot animate capture");
  const steadySegments = await page.evaluate(() => window.crestSegments);
  await page.evaluate(() => window.emitCrestBand("microphone"));
  await page.waitForFunction(count => window.crestSegments > count, steadySegments);
  await Promise.all([page.waitForResponse(response => response.url().endsWith("/pcm")),
    page.evaluate(() => window.emitSyntheticFrame(false))]);
  const activePaints = await page.evaluate(() => window.crestPaints);
  await page.waitForFunction(({ frames, segments }) => window.crestPaints > frames && window.crestSegments === segments,
    { frames:activePaints, segments:steadySegments });
  assert.equal(await page.evaluate(() => window.crestSegments), steadySegments);
  const retiredPaints = await page.evaluate(() => window.crestPaints);
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.crestPaints), retiredPaints, "expired waveform must not keep canvas active");
  console.log("Silent listening: " + silentPaints + " crest repaints in 240 ms; one microphone band drawn and retired");
  await page.evaluate(() => window.emitSyntheticFrame(true));
  await page.locator('[data-presence="wake"]').waitFor();
  assert.equal(await page.locator("#aura-text-panel").isVisible(), false);

  assert.equal(await voice.isVisible(), false);
  await page.getByRole("button", { name: "Yazı panelini aç", exact: true }).tap();
  const writer = page.locator("#aura-text-panel");
  await writer.getByRole("button", { name: "Görev / 3B", exact: true }).tap();
  const taskDraft = writer.getByRole("textbox", { name: "AURA görev taslağı" });
  await taskDraft.fill("Yerel 3B deneme taslağı");
  await taskDraft.evaluate(el => el.setSelectionRange(5, 11));
  await stopFromHome.evaluate(el => { el.focus({ preventScroll: true }); window.originalStop = el; });
  // Keep the draft in view so it remains a valid focus target even in short landscape.
  await taskDraft.evaluate(el => {
    window.scrollBy(0, el.getBoundingClientRect().top - window.innerHeight * .42);
  });
  await page.waitForFunction(() => window.scrollY > 100);
  await page.locator('.astral-capture-anchor[data-floating="true"]').waitFor();
  assert.equal(await stopFromHome.count(), 1);
  assert.equal(await stopFromHome.evaluate(el => window.originalStop === el && document.activeElement === el), true);
  const control = await stopFromHome.boundingBox();
  const submit = await writer.getByRole("button", { name: "Görevi gönder", exact: true }).boundingBox();
  assert.ok(submit && (control.y + control.height <= submit.y || submit.y + submit.height <= control.y
    || control.x + control.width <= submit.x || submit.x + submit.width <= control.x),
    "live stop should not cover the main task submission control");
  assert.ok(control && control.y >= 0 && control.y + control.height <= height,
    "live stop remains visible when the page is scrolled past the header (actual y=" + control?.y + ")");
  await Promise.all([
    page.waitForRequest(req => req.method() === "DELETE" && req.url().includes("/api/speech/sessions/")),
    page.keyboard.press("Enter"),
  ]);
  await page.locator('[data-presence="idle"]').waitFor();
  assert.equal(await stopFromHome.count(), 0);
  assert.equal(await page.evaluate(() => window.syntheticReleaseCount), 1);
  assert.equal(await taskDraft.inputValue(), "Yerel 3B deneme taslağı");
  const restored = await taskDraft.evaluate(el => ({ focused:document.activeElement === el,
    selection:[el.selectionStart,el.selectionEnd], active:document.activeElement?.tagName }));
  assert.equal(restored.focused, true, "stopping from the open draft dropped focus to " + restored.active);
  assert.deepEqual(restored.selection, [5,11]);
  assert.equal(pcmFrames.length, 4);
  assert.ok(requests.some(req => req.startsWith("DELETE /api/speech/sessions/")));
  const openReviewSettings = async () => {
    await page.getByRole("button", { name: "Ayarlar ve araçlar", exact: true }).tap();
    await page.getByRole("button", { name: "Sesli sohbet", exact: true }).tap();
    await voice.getByRole("button", { name: "Yerel ses hazırlığını kontrol et" }).tap();
    await consent.check();
  };
  await openReviewSettings();
  startReply = "hold";
  await start.tap();
  await voice.getByRole("button", { name: "Başlatmayı iptal et", exact: true }).waitFor();
  await voice.getByRole("button", { name: "Kapat", exact: true }).tap();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const pendingDock = page.locator('.astral-capture-anchor[data-floating="true"]');
  await pendingDock.getByRole("button", { name: "Başlatmayı iptal et", exact: true }).tap();
  await pendingDock.waitFor({ state: "detached" });
  assert.equal(typeof finishPendingStart, "function");
  await finishPendingStart();
  assert.equal(await page.evaluate(() => window.syntheticCaptureCount), 1);

  await openReviewSettings();
  startReply = "hold";
  await start.tap();
  const documents = voice.getByRole("tab",{name:"Belgeler",exact:true});
  await documents.tap();
  const pendingInDrawer = voice.getByRole("button",{name:"Başlatmayı iptal et",exact:true});
  await pendingInDrawer.waitFor();
  assert.equal(await page.locator(".astral-capture-stop").count(),1);
  await pendingInDrawer.focus();
  await page.keyboard.press("Enter");
  await pendingInDrawer.waitFor({state:"detached"});
  await finishPendingStart();
  assert.equal(await documents.evaluate(node=>document.activeElement===node),true);
  assert.equal(await page.evaluate(()=>window.syntheticCaptureCount),1);
  await voice.getByRole("button",{name:"Kapat",exact:true}).tap();

  await openReviewSettings();
  startReply = "fail";
  await Promise.all([page.waitForResponse(response => response.status() === 503 && response.url().endsWith("/api/speech/sessions")), start.tap()]);
  await start.waitFor();
  await voice.getByRole("button", { name: "Kapat", exact: true }).tap();
  assert.equal(await page.locator(".astral-capture-stop").count(), 0);
  assert.equal(await page.evaluate(() => window.syntheticCaptureCount), 1);
  startReply = "ready";
  await openReviewSettings();
  await start.tap();
  await voice.getByRole("button", { name: "Mikrofonu kapat", exact: true }).waitFor();
  await voice.getByRole("button", { name: "Kapat", exact: true }).tap();
  await taskDraft.focus();
  await stopFromHome.evaluate(el => el.click()); // Untrusted stop must not claim ownership of focus.
  await stopFromHome.waitFor({ state:"detached" });
  assert.equal(await taskDraft.evaluate(el => document.activeElement === el), true);
  assert.equal(await page.evaluate(() => window.syntheticReleaseCount), 2);
  await openReviewSettings();
  await start.tap();
  await voice.getByRole("button",{name:"Mikrofonu kapat",exact:true}).waitFor();
  await documents.tap();
  const activeInDrawer = voice.getByRole("button",{name:"Mikrofonu kapat",exact:true});
  assert.equal(await page.locator(".astral-capture-stop").count(),1);
  await activeInDrawer.focus();
  await page.keyboard.press("Enter");
  await activeInDrawer.waitFor({state:"detached"});
  assert.equal(await documents.evaluate(node=>document.activeElement===node),true);
  assert.equal(await page.evaluate(()=>window.syntheticReleaseCount),3);
  assert.ok(!requests.some(req => req.includes("/assistant/respond") || req.includes("/tasks/plan")));
  assert.deepEqual(errors, []);
  console.log(`PASS acoustic wake boundary at ${width}px`);
} finally { await browser.close(); }
