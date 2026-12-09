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
    let startedSession, retiredSession;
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
        if (url.pathname === "/api/speech/sessions/interrupt" && request.method() === "POST") {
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
      const brand = page.locator(".astral-brand");
      const status = crest.locator(".crest-label");
      const notice = page.locator("[data-astral-voice-output]");
      const capture = page.locator(".astral-capture-anchor");
      const drawer = page.getByRole("dialog");
      const openTools = () => activate(button("Ayarlar ve araçlar"));
      const toolsChoice = name => activate(page.getByRole("group", { name: "AURA ayarları ve araçları", exact: true }).getByRole("button", { name, exact: true }));
      const openVoice = async () => { await openTools(); await toolsChoice("Sesli sohbet"); await drawer.waitFor(); };
      const closeVoice = async () => { await activate(drawer.getByRole("button", { name: "Kapat", exact: true })); await drawer.waitFor({ state:"detached" }); };
      const counts = () => page.evaluate(() => [window.syntheticMic.opened, window.syntheticMic.closed, window.syntheticMic.track?.readyState ?? null]);
      const link = connected => page.evaluate(value => window.setSyntheticVoiceLink(value), connected);
      async function politeOwners(text) {
        const { nodes } = await cdp.send("Accessibility.getFullAXTree");
        const byId = new Map(nodes.map(node => [node.nodeId, node]));
        const read = node => !node ? "" : node.role?.value === "StaticText" ? node.name?.value || ""
          : (node.childIds || []).map(id => read(byId.get(id))).join(" ");
        return nodes.filter(node => !node.ignored && node.role?.value === "status"
          && node.properties?.some(prop => prop.name === "live" && prop.value.value === "polite")
          && read(node).includes(text)).length;
      }

      await mode("idle");
      assert.deepEqual(await counts(), [0, 0, null]);
      assert.equal(await notice.count(), 0);
      assert.equal(await quiet.isVisible(), false);
      await openVoice();
      await activate(drawer.getByRole("button", { name: "Karşılıklı sohbet başlat", exact: true }));
      await capture.getByRole("button", { name: "Mikrofonu kapat", exact: true }).waitFor();
      await closeVoice();
      await mode("listening");
      assert.deepEqual(await counts(), [1, 0, "live"]);
      const pendingText = "Sesli yanıt bağlantısı kesildi";
      await link(false);
      if (stock) {
        await openVoice();
        await drawer.getByText(/^Ses bağlantısı kesildi\. Bekleyen sesler iptal edildi/).waitFor();
        await closeVoice();
        assert.equal(await politeOwners(pendingText), 0);
        assert.equal(await status.innerText(), "Dinliyor");
        assert.deepEqual(await counts(), [1, 0, "live"]);
        console.log(`STOCK ${width}: quiet crest only displays listening while known output delivery failed`);
        continue;
      }

      await notice.filter({ hasText: pendingText }).waitFor();
      assert.equal(await notice.getAttribute("data-astral-voice-output"), "unavailable");
      assert.equal(await crest.getAttribute("data-presence"), "listening");
      assert.equal(await brand.getAttribute("data-connection"), "online");
      assert.equal(await status.locator(".crest-status-primary").innerText(), "Dinliyor");
      assert.equal(await quiet.isVisible(), false);
      assert.deepEqual(await counts(), [1, 0, "live"]);
      assert.equal(await politeOwners(pendingText), 1);
      const sameText = await notice.elementHandle();
      await link(false);
      assert.equal(await notice.evaluate((node, old) => node === old, sameText), true);
      assert.equal(await politeOwners(pendingText), 1);
      if (evidence) await page.screenshot({ path: join(evidence, `voice-output-lost-${width}.png`) });

      await openTools();
      await toolsChoice("Yetenek merkezi");
      await page.getByRole("heading", { name: "YETENEK VE ARAÇ MERKEZİ" }).waitFor();
      assert.equal(await crest.count(), 0);
      assert.equal(await politeOwners(pendingText), 1, "one discoverable live owner remains away from the amblem");
      await openTools();
      await toolsChoice("Ana ekran");
      await mode("listening");
      assert.equal(await politeOwners(pendingText), 1);

      await openVoice();
      const mute = drawer.getByRole("button", { name: "Yanıt sesi", exact: true });
      await activate(mute);
      assert.equal(await mute.getAttribute("aria-pressed"), "false");
      await closeVoice();
      await notice.filter({ hasText: "Yanıt sesi kapalı" }).waitFor();
      assert.equal(await notice.getAttribute("data-astral-voice-output"), "muted");
      assert.equal(await politeOwners("Yanıt sesi kapalı"), 1);
      assert.equal(await politeOwners(pendingText), 0);
      await link(true);
      assert.equal(await notice.getAttribute("data-astral-voice-output"), "muted", "reconnect must not override a deliberate mute");
      await openVoice();
      await activate(drawer.getByRole("button", { name: "Yanıt sesi", exact: true }));
      await closeVoice();
      await notice.waitFor({ state: "detached" });
      assert.deepEqual(await counts(), [1, 0, "live"], "no reconnect or output toggle can reopen the microphone");
      await activate(capture.getByRole("button", { name: "Mikrofonu kapat", exact: true }));
      await mode("idle");
      assert.deepEqual(await counts(), [1, 1, "ended"]);
      assert.equal(retiredSession, startedSession);
      assert.equal(await quiet.isVisible(), false);
      assert.deepEqual(violations, []);
      console.log(`PASS ${width}: independent quiet output state, one live owner across home and tools, deliberate mute, connected restore and immediate stop`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
