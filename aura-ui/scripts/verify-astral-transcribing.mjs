import assert from "node:assert/strict";
import { readCrestStage } from "../tests/browser/crest-stage-inspection.mjs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const restricted = new Set(["--disable-web-security", "--disable-site-isolation-trials", "--allow-running-insecure-content", "--single-process"]);
const browser = await chromium.launch({
  executablePath: process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath(),
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-background-networking", "--mute-audio",
    ...(runtime?.args.filter(arg => !restricted.has(arg.split("=")[0])) ?? [])],
});
const stock = process.argv.includes("--baseline-only");
const evidence = process.env.AURA_EVIDENCE_DIR;
if (evidence) await mkdir(evidence, { recursive: true });

try {
  for (const [width, height] of [[1280, 800], [390, 760]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 500 });
    const violations = [];
    let startedSession, retiredSession;
    const recognition = [];
    try {
      page.setDefaultTimeout(12000);
      await page.emulateMedia({ reducedMotion: width < 500 ? "reduce" : "no-preference",
        forcedColors: width < 500 ? "active" : "none", colorScheme: "dark" });
      await page.addInitScript(() => {
        class LocalEvents {
          constructor() { queueMicrotask(() => this.onopen?.(new Event("open"))); }
          close() {}
        }
        window.EventSource = LocalEvents;
        window.recognitionFixture = { input: 0, recordings: 0, paints: 0 };
        AnalyserNode.prototype.getFloatTimeDomainData = function (samples) {
          samples.fill(window.recognitionFixture.input);
        };
        const clear = CanvasRenderingContext2D.prototype.clearRect;
        CanvasRenderingContext2D.prototype.clearRect = function (...args) {
          if (this.canvas.matches(".astral-core > canvas")) window.recognitionFixture.paints++;
          return clear.apply(this, args);
        };
        class MemoryRecorder extends EventTarget {
          static isTypeSupported(type) { return type.startsWith("audio/webm"); }
          constructor() { super(); this.state = "inactive"; this.mimeType = "audio/webm"; }
          start() { this.state = "recording"; window.recognitionFixture.recordings++; }
          stop() {
            if (this.state === "inactive") return;
            this.state = "inactive";
            queueMicrotask(() => {
              this.ondataavailable?.({ data: new Blob(["fixture-only local synthetic samples"], { type: "audio/webm" }) });
              this.onstop?.();
            });
          }
        }
        window.MediaRecorder = MemoryRecorder;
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
        if (url.pathname === "/api/speech/sessions/audio" && request.method() === "POST") {
          const body = request.postDataJSON();
          assert.equal(body.session_id, startedSession);
          assert.equal(body.confirmed, true);
          assert.equal(Buffer.from(body.audio_base64, "base64").toString("utf8"), "fixture-only local synthetic samples");
          return new Promise(resolve => {
            let settled = false;
            recognition.push(async transcript => {
              if (settled) return;
              settled = true;
              try { await route.fulfill({ json: { transcript } }); }
              catch { /* The old mock response may already be detached. */ }
              finally { resolve(); }
            });
          });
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
      const status = crest.locator(".crest-label");
      const capture = page.locator(".astral-capture-anchor");
      const drawer = page.getByRole("dialog");
      const openTools = () => activate(button("Ayarlar ve araçlar"));
      const toolsChoice = name => activate(page.getByRole("group", { name: "AURA ayarları ve araçları", exact: true }).getByRole("button", { name, exact: true }));
      const openVoice = async () => { await openTools(); await toolsChoice("Sesli sohbet"); await drawer.waitFor(); };
      const closeVoice = async () => { await activate(drawer.getByRole("button", { name: "Kapat", exact: true })); await drawer.waitFor({ state:"detached" }); };
      const counts = () => page.evaluate(() => [window.syntheticMic.opened, window.syntheticMic.closed, window.syntheticMic.track?.readyState ?? null]);
      async function politeOwners(text) {
        const { nodes } = await cdp.send("Accessibility.getFullAXTree");
        const byId = new Map(nodes.map(node => [node.nodeId, node]));
        const read = node => !node ? "" : node.role?.value === "StaticText" ? node.name?.value || ""
          : (node.childIds || []).map(id => read(byId.get(id))).join(" ");
        return nodes.filter(node => !node.ignored && node.role?.value === "status"
          && node.properties?.some(prop => prop.name === "live" && prop.value.value === "polite")
          && read(node).includes(text)).length;
      }

      const label = "Sesi metne çeviriyor";
      const head = page.locator(".astral-activity-badge");
      const footer = page.locator("[data-voice-session-status]");
      const input = value => page.evaluate(next => { window.recognitionFixture.input = next; }, value);
      const nRecordings = () => page.evaluate(() => window.recognitionFixture.recordings);
      const paints = () => page.evaluate(() => window.recognitionFixture.paints);
      async function startClip() {
        const submitted = page.waitForRequest(request => new URL(request.url()).pathname === "/api/speech/sessions/audio");
        const before = await nRecordings();
        await input(.09);
        await page.waitForFunction(count => window.recognitionFixture.recordings === count + 1, before);
        await page.waitForTimeout(330);
        await input(0);
        await submitted;
      }

      try {
        await mode("idle");
        assert.deepEqual(await counts(), [0, 0, null]);
        assert.equal(await quiet.isVisible(), false);
        await openVoice();
        await activate(drawer.getByRole("button", { name: "Karşılıklı sohbet başlat", exact: true }));
        await drawer.getByRole("button", { name: "Mikrofonu kapat", exact: true }).waitFor();
        await closeVoice();
        await mode("listening");
        const face = crest.locator(".crest-toggle > .sovereign-emblem");
        if (!stock) assert.deepEqual((await readCrestStage(face)).map(({name})=>name), ["receive"]);
        await startClip();
        await mode(stock ? "listening" : "recognizing");
        assert.equal(await crest.locator(".crest-status-primary").innerText(), stock ? "Dinliyor" : label);
        assert.deepEqual(await counts(), [1, 0, "live"]);
        assert.equal(await quiet.isVisible(), false);
        assert.equal(await nRecordings(), 1);
        await input(.1);
        await page.waitForTimeout(180);
        await input(0);
        assert.equal(await nRecordings(), 1, "an outstanding ASR response does not admit a second recording");
        if (evidence) await page.screenshot({ path: join(evidence, `recognition-${stock ? "stock" : "fixed"}-${width}.png`) });
        if (stock) {
          assert.equal(await politeOwners(label), 0);
          console.log(`STOCK ${width}: a held real transcription blocks another local recording, but the cockpit claims listening`);
          continue;
        }
        assert.equal(await crest.locator(".crest-label [data-signal-mark]").getAttribute("data-signal-mark"), "recognizing");
        assert.equal(await crest.locator(".crest-seal-recognizing").isVisible(), true);
        const decoder = await readCrestStage(face);
        assert.deepEqual(decoder.map(({name,animation})=>[name,animation]), [["decode","none"]]);
        assert.ok(decoder[0].width > 90 && decoder[0].height > 20);
        assert.equal(await crest.locator(".crest-toggle [data-aperture=listening]").isVisible(), false);
        assert.equal(await head.count(), 0, "quiet home has only the central status, not a duplicate mast badge");
        assert.equal(await footer.isVisible(), false, "quiet home does not repeat the same stage in the writer footer");
        assert.equal(await politeOwners(label), 1);
        if (width < 500) assert.equal(await crest.locator(":scope > .astral-contrast-dial [data-contrast-signal]").getAttribute("data-contrast-signal"), "recognizing");
        const settled = await paints();
        await page.evaluate(() => {
          window.dispatchEvent(new CustomEvent("aura:audio-spectrum", { detail: { source: "microphone", bands: Array(64).fill(.8) } }));
        });
        await page.waitForTimeout(200);
        assert.equal(await paints(), settled, "pending transcription is a fixed state, not a live input meter");

        await activate(button("Yazı panelini aç"));
        assert.equal(await head.innerText(), label);
        assert.equal(await head.getAttribute("aria-live"), "off");
        assert.match(await footer.innerText(), /^Sesi metne çeviriyor/);
        await activate(button("Yazı panelini gizle"));
        assert.equal(await quiet.isVisible(), false);
        assert.equal(await head.count(), 0);

        await openTools();
        await toolsChoice("Yetenek merkezi");
        await page.getByRole("heading", { name: "YETENEK VE ARAÇ MERKEZİ" }).waitFor();
        assert.equal(await crest.count(), 0);
        assert.equal(await politeOwners(label), 1, "one live owner remains away from the amblem");
        await openTools();
        await toolsChoice("Ana ekran");
        await mode("recognizing");

        assert.equal(typeof recognition[0], "function");
        await recognition[0]("");
        await mode("listening");
        assert.equal(await politeOwners(label), 0);
        await startClip();
        await mode("recognizing");
        assert.equal(await nRecordings(), 2);

        const retire = page.waitForRequest(request => request.method() === "DELETE");
        await activate(capture.getByRole("button", { name: "Mikrofonu kapat", exact: true }));
        await mode("idle");
        await retire;
        assert.equal(retiredSession, startedSession);
        assert.deepEqual(await counts(), [1, 1, "ended"]);
        await recognition[1]("Geç gelen ve asla sohbete gönderilmemesi gereken test metni");
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.deepEqual(await counts(), [1, 1, "ended"]);
        assert.equal(await quiet.isVisible(), false);
        assert.deepEqual(violations, []);
        console.log(`PASS ${width}: actual ASR pending with static truthful state and one live owner; clean return, immediate track stop and late input ignored`);
      } finally {
        for (const resolve of recognition) await resolve("");
      }
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
