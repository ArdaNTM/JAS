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
if (evidence) await mkdir(evidence, { recursive: true });

try {
  for (const [width, height] of [[1280, 800], [390, 760]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 500 });
    const violations = [];
    let startedSession, retiredSession, interrupted = 0;
    const model = [];
    try {
      page.setDefaultTimeout(12000);
      await page.emulateMedia({ reducedMotion: "reduce", forcedColors: width < 500 ? "active" : "none", colorScheme: "dark" });
      await page.addInitScript(() => {
        const transports = new Set();
        class LocalEvents {
          constructor() {
            transports.add(this);
            queueMicrotask(() => this.onopen?.(new Event("open")));
          }
          close() { transports.delete(this); }
        }
        window.EventSource = LocalEvents;
        window.setSyntheticVoiceLink = connected => {
          for (const source of transports) {
            if (connected) source.onopen?.(new Event("open"));
            else source.onerror?.(new Event("error"));
          }
        };
        window.syntheticMic = { opened: 0, closed: 0, track: null };
        navigator.mediaDevices.getDisplayMedia = () => { throw Error("Unexpected native display request"); };
        navigator.mediaDevices.getUserMedia = async () => {
          const context = new AudioContext();
          const stream = context.createMediaStreamDestination().stream;
          const track = stream.getAudioTracks()[0], stop = track.stop.bind(track);
          window.syntheticMic.opened++;
          window.syntheticMic.track = track;
          track.stop = () => {
            if (track.readyState === "live") window.syntheticMic.closed++;
            stop();
            void context.close();
          };
          return stream;
        };
        const connect = AudioNode.prototype.connect;
        AudioNode.prototype.connect = function (destination, ...options) {
          if (destination instanceof AudioDestinationNode) throw Error("Unexpected physical audio output");
          return connect.call(this, destination, ...options);
        };
      });
      page.on("pageerror", error => violations.push(error.message));
      page.on("dialog", dialog => {
        if (dialog.type() !== "confirm" || !dialog.message().includes("Mikrofon bu oturumda açık kalır")) {
          violations.push(dialog.message());
          void dialog.dismiss();
        } else void dialog.accept();
      });
      await page.route("**/*", route => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin !== origin.origin) { violations.push(url.origin); return route.abort(); }
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (url.pathname === "/api/health") return route.fulfill({ json: { status: "healthy", components: {} } });
        if (url.pathname.endsWith("/contract")) return route.fulfill({ json: { contract_version: 1 } });
        if (url.pathname === "/api/speech/health") return route.fulfill({ json: {
          local_conversation_available: true, full_duplex_available: true,
          sherpa_onnx: { enabled: false, available: false, reason: "disabled" },
          tts_readiness: { provider: null, registered: false, turkish_config_validated: false },
        } });
        if (url.pathname === "/api/speech/sessions" && request.method() === "POST") {
          const body = request.postDataJSON();
          assert.equal(body.confirmed, true);
          startedSession = body.session_id;
          return route.fulfill({ json: { session_id: startedSession, state: "listening" } });
        }
        if (url.pathname === "/api/assistant/respond/stream" && request.method() === "POST") {
          return new Promise(resolve => model.push(async () => {
            try { await route.fulfill({ contentType:"application/x-ndjson", body:'{"delta":"Kısa yerel yanıt."}\n{"done":true}\n' }); }
            catch { /* The activated cut can cancel this exact local mock request. */ }
            finally { resolve(); }
          }));
        }
        if (url.pathname === "/api/speech/sessions/interrupt" && request.method() === "POST") {
          interrupted++;
          const body = request.postDataJSON();
          assert.equal(body.session_id, startedSession);
          assert.equal(body.confirmed, true);
          return route.fulfill({ json: { state: "listening" } });
        }
        if (url.pathname === "/api/speech/sessions/" + startedSession && request.method() === "DELETE") {
          retiredSession = startedSession;
          return route.fulfill({ json: { session_id: retiredSession, state: "idle" } });
        }
        if (request.method() !== "GET") violations.push(request.method() + " " + url.pathname);
        return route.fulfill({ status: 503, json: {} });
      });
      await page.goto(origin.href, { waitUntil: "domcontentloaded" });
      const cdp = await page.context().newCDPSession(page);
      const button = name => page.getByRole("button", { name, exact: true });
      const activate = async target => {
        if (width < 500) return target.tap();
        await target.focus();
        await page.keyboard.press("Enter");
      };
      const mode = value => page.locator('.astral-core[data-presence="' + value + '"]').waitFor();
      const quiet = page.locator("#aura-text-panel");
      const crest = page.locator(".astral-core");
      const capture = page.locator(".astral-capture-anchor");
      const drawer = page.getByRole("dialog");
      const openTools = () => activate(button("Ayarlar ve araçlar"));
      const toolsChoice = name => activate(page.getByRole("group", { name: "AURA ayarları ve araçları", exact: true }).getByRole("button", { name, exact: true }));
      const openVoice = async () => { await openTools(); await toolsChoice("Sesli sohbet"); await drawer.waitFor(); };
      const closeVoice = async () => { await activate(drawer.getByRole("button", { name: "Kapat", exact: true })); await drawer.waitFor({ state:"detached" }); };
      const counts = () => page.evaluate(() => [window.syntheticMic.opened, window.syntheticMic.closed, window.syntheticMic.track?.readyState ?? null]);
      const cut = button("Kes ve dinle");
      const stop = capture.getByRole("button", { name: "Mikrofonu kapat", exact: true });
      const tools = button("Ayarlar ve araçlar");
      const focus = control => control.evaluate(node => document.activeElement === node);
      const zoom = async value => {
        await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: value });
        await page.waitForFunction(scale => Math.abs(visualViewport.scale - scale) < .02, value);
      };
      const usableFocus = control => control.evaluate(node => {
        const view = visualViewport, box = node.getBoundingClientRect();
        const x = box.left + box.width / 2, y = box.top + box.height / 2;
        return document.activeElement === node
          && x > view.offsetLeft && x < view.offsetLeft + view.width
          && y > view.offsetTop && y < view.offsetTop + view.height
          && node.contains(document.elementFromPoint(x, y));
      });
      const bodyFocus = () => page.evaluate(() => document.activeElement === document.body);
      async function start() {
        await openVoice();
        await activate(drawer.getByRole("button", { name: "Karşılıklı sohbet başlat", exact: true }));
        await drawer.getByRole("button", { name: "Mikrofonu kapat", exact: true }).waitFor();
        await closeVoice();
        await mode("listening");
      }
      async function request(text) {
        const sent = page.waitForRequest(item => new URL(item.url()).pathname === "/api/assistant/respond/stream");
        await activate(button("Yazı panelini aç"));
        await quiet.getByRole("textbox", { name: "AURA sohbet mesajı", exact: true }).fill(text);
        await activate(quiet.getByRole("button", { name: "Sohbeti gönder", exact: true }));
        await sent;
        await activate(button("Yazı panelini gizle"));
        await cut.waitFor();
        assert.equal(await quiet.isVisible(), false);
      }
      async function frame() {
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      }
      function awaiting(index) {
        assert.equal(typeof model[index], "function", "the fixture received the actual model request");
        return model[index];
      }
      try {
        await mode("idle");
        assert.deepEqual(await counts(), [0, 0, null]);
        assert.equal(await cut.count(), 0);
        await start();
        assert.deepEqual(await counts(), [1, 0, "live"]);
        await request("Birinci deneme yanıtını beklet.");
        if (width < 500) await zoom(2.35);
        await cut.focus();
        const sourceWasFocused = await focus(cut);
        assert.equal(sourceWasFocused, true);
        await page.keyboard.press("Enter");
        await cut.waitFor({ state: "detached" });
        await awaiting(0)();
        await frame();
        await mode("listening");
        assert.equal(await quiet.isVisible(), false);
        assert.deepEqual(await counts(), [1, 0, "live"], "interrupting a reply leaves the original track active");
        if (evidence) await page.screenshot({ path: join(evidence, `voice-cut-${stock ? "stock" : "fixed"}-${width}.png`) });
        if (stock) {
          assert.equal(await bodyFocus(), true, "removal of the focused cut loses focus to document");
          console.log(`STOCK ${width}: trusted cut stops the reply but leaves focus on body with the microphone still open`);
          continue;
        }
        assert.equal(await usableFocus(stop), true, "the current microphone control remains visible and focused after interruption");
        assert.equal(interrupted, 1, "one explicit button activation requests one interruption");
        await page.keyboard.press("Tab");
        assert.equal(await focus(tools), true, "Tab goes forward from the retained microphone control");
        if (width < 500) await zoom(1);

        // Natural completion is a separate path. Mute only for this fixture
        // so the test cannot create output while allowing a real text reply.
        await openVoice();
        const mute = drawer.getByRole("button", { name: "Yanıt sesi", exact: true });
        await activate(mute);
        assert.equal(await mute.getAttribute("aria-pressed"), "false");
        await closeVoice();
        await request("İkinci deneme kendiliğinden tamamlansın.");
        await tools.focus();
        await awaiting(1)();
        await cut.waitFor({ state: "detached" });
        await mode("listening");
        await frame();
        assert.equal(await focus(tools), true, "a natural reply cannot steal a user's unrelated focus");
        assert.notEqual(await focus(stop), true);
        assert.deepEqual(await counts(), [1, 0, "live"]);
        assert.equal(await quiet.isVisible(), false);
        await stop.focus();
        await page.keyboard.press("Enter");
        await mode("idle");
        assert.deepEqual(await counts(), [1, 1, "ended"]);
        assert.equal(retiredSession, startedSession);
        assert.deepEqual(violations, []);
        console.log(`PASS ${width}: trusted cut retains reachable mic stop; next Tab and natural completion preserve focus; no implicit capture or output`);
      } finally {
        for (const release of model) await release();
      }
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
