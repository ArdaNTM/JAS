import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { installSyntheticAcousticCapture } from "../tests/browser/acoustic-capture-fixture.mjs";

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
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 500, serviceWorkers: "block" });
    await installSyntheticAcousticCapture(context);
    const page = await context.newPage();
    const wrong = [], started = [], retired = [];
    try {
      page.setDefaultTimeout(9000);
      await page.emulateMedia({ reducedMotion: "reduce", forcedColors: width < 500 ? "active" : "none", colorScheme: "dark" });
      await page.addInitScript(() => {
        navigator.mediaDevices.getDisplayMedia = () => { throw Error("Unexpected native display request"); };
      });
      page.on("pageerror", error => wrong.push(error.message));
      page.on("dialog", dialog => {
        if (dialog.type() !== "confirm" || !dialog.message().includes("Yalnız Hey AURA")) {
          wrong.push(dialog.message());
          void dialog.dismiss();
        } else void dialog.accept();
      });
      await page.route("**/*", route => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin !== origin.origin) { wrong.push(url.origin); return route.abort(); }
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (url.pathname === "/api/health") return route.fulfill({ json: { status:"healthy", components:{} } });
        if (url.pathname.endsWith("/contract")) return route.fulfill({ json: { contract_version:1 } });
        if (url.pathname === "/api/speech/health") return route.fulfill({ json: {
          sherpa_onnx: { enabled:true, available:true, asr_language:"tr-TR", wake_phrase:"Hey AURA" },
          tts_readiness: { provider:"piper", registered:true, turkish_config_validated:true },
          local_acoustic_conversation_available:true, full_duplex_available:true,
        } });
        if (url.pathname === "/api/speech/sessions" && request.method() === "POST") {
          const body = request.postDataJSON();
          assert.equal(body.confirmed, true);
          assert.equal(body.acoustic_chat, true);
          assert.ok(!started.includes(body.session_id));
          started.push(body.session_id);
          return route.fulfill({ json: { session_id:body.session_id, state:"listening", acoustic_chat:true, targeted_interrupt:true } });
        }
        if (url.pathname === "/api/speech/sessions/" + started.at(-1) && request.method() === "DELETE") {
          const id = started.at(-1);
          retired.push(id);
          return route.fulfill({ json: { session_id:id, state:"idle" } });
        }
        if (url.pathname === "/api/speech/sessions/pcm" && request.method() === "POST") {
          const body = request.postDataJSON();
          assert.equal(body.session_id, started.at(-1));
          assert.ok(Buffer.from(body.pcm_base64, "base64").every(byte => byte === 0));
          return route.fulfill({ json: { session_id:body.session_id, listening:false, wake_detected:false, complete:false, transcript:"" } });
        }
        if (request.method() !== "GET") wrong.push(request.method() + " " + url.pathname);
        return route.fulfill({ status:503, json:{} });
      });
      await page.goto(origin.href, { waitUntil:"domcontentloaded" });
      const cdp = await context.newCDPSession(page);
      const button = name => page.getByRole("button", { name, exact:true });
      const crest = page.locator(".astral-core");
      const latch = button("AURA kısayolları");
      const drawer = page.getByRole("dialog");
      const quiet = page.locator("#aura-text-panel");
      const note = page.locator("[data-astral-acoustic-ended]");
      const stopMic = button("Mikrofonu kapat");
      const activate = async target => {
        if (width < 500) return target.tap();
        await target.focus();
        await page.keyboard.press("Enter");
      };
      const mode = value => page.locator('.astral-core[data-presence="' + value + '"]').waitFor();
      const openTools = () => activate(button("Ayarlar ve araçlar"));
      const toolsChoice = name => activate(page.getByRole("group", { name:"AURA ayarları ve araçları", exact:true }).getByRole("button", { name, exact:true }));
      const openVoice = async () => { await openTools(); await toolsChoice("Sesli sohbet"); await drawer.waitFor(); };
      const closeVoice = async () => { await activate(drawer.getByRole("button", { name:"Kapat", exact:true })); await drawer.waitFor({ state:"detached" }); };
      const link = up => page.evaluate(ready => {
        for (const transport of window.__voice.events) if (!transport.closed) {
          if (ready) transport.onopen?.(new Event("open"));
          else transport.onerror?.(new Event("error"));
        }
      }, up);
      const trackState = () => page.evaluate(() => window.__voice.tracks.map(track => [track.readyState, track.stops]));

      async function politeOwners(text) {
        const { nodes } = await cdp.send("Accessibility.getFullAXTree");
        const byId = new Map(nodes.map(node => [node.nodeId, node]));
        const read = node => !node ? "" : node.role?.value === "StaticText" ? node.name?.value || ""
          : (node.childIds || []).map(id => read(byId.get(id))).join(" ");
        return nodes.filter(node => !node.ignored && node.role?.value === "status"
          && node.properties?.some(prop => prop.name === "live" && prop.value.value === "polite")
          && read(node).includes(text)).length;
      }
      async function start({ keepDrawer = false } = {}) {
        await openVoice();
        await activate(drawer.getByRole("button", { name:"Yerel ses hazırlığını kontrol et", exact:true }));
        await activate(drawer.getByRole("button", { name:"Hey AURA ile Türkçe sohbet başlat", exact:true }));
        await drawer.getByRole("button", { name:"Mikrofonu kapat", exact:true }).waitFor();
        await page.evaluate(() => {
          clearInterval(window.fakeQuietInput);
          window.fakeQuietInput = setInterval(() => window.__voice.frames.at(-1)?.({
            frames: new ArrayBuffer(6400), end:false,
          }), 200);
        });
        if (!keepDrawer) await closeVoice();
        await mode("wake");
      }
      async function ends(action) {
        const reached = page.waitForRequest(request => request.method() === "DELETE");
        await action();
        assert.equal(decodeURIComponent(new URL((await reached).url()).pathname.split("/").at(-1)), started.at(-1));
        await stopMic.waitFor({ state:"detached" });
        assert.deepEqual((await trackState()).at(-1), ["ended", 1]);
      }

      await mode("idle");
      assert.deepEqual(await trackState(), []);
      assert.equal(await note.count(), 0);
      await start();
      await ends(() => link(false));
      await mode(stock ? "idle" : "acoustic_stopped");
      if (stock) {
        assert.equal(await crest.locator(".crest-status-primary").innerText(), "Hazır");
        assert.equal(await note.count(), 0);
        await openVoice();
        await drawer.getByText("Ses bağlantısı kesildi; akustik sohbet durduruldu.", { exact:true }).waitFor();
        console.log(`STOCK ${width}: confirmed acoustic release is hidden behind “Hazır”; exact cause only in settings`);
        continue;
      }

      const linkLost = "Ses bağlantısı kesildi";
      await note.filter({ hasText:linkLost }).waitFor();
      assert.equal(await note.getAttribute("data-astral-acoustic-ended"), "audio-link");
      assert.equal(await politeOwners(linkLost), 1);
      assert.equal(await crest.locator(".crest-seal-acoustic-stop").isVisible(), true);
      assert.equal(await quiet.isVisible(), false);
      if (width < 500) assert.equal(await crest.locator(":scope > .astral-contrast-dial [data-contrast-signal]").getAttribute("data-contrast-signal"), "acoustic_stopped");
      if (evidence) await page.screenshot({ path:join(evidence, `acoustic-closed-${width}.png`) });

      await link(true);
      await mode("acoustic_stopped");
      assert.equal(await started.length, 1, "reconnect must not reopen a microphone");
      await openTools();
      await toolsChoice("Yetenek merkezi");
      await page.getByRole("heading", { name:"YETENEK VE ARAÇ MERKEZİ" }).waitFor();
      assert.equal(await crest.count(), 0);
      assert.equal(await politeOwners(linkLost), 1, "one live owner remains away from the amblem");
      await openTools();
      await toolsChoice("Ana ekran");
      await mode("acoustic_stopped");
      await activate(latch);
      const dismiss = button("Ses durumu bildirimini kapat");
      await dismiss.focus();
      await page.keyboard.press("Enter");
      await mode("idle");
      assert.equal(await note.count(), 0);
      assert.equal(await latch.evaluate(node => document.activeElement === node), true);
      assert.equal(await started.length, 1);

      await start({ keepDrawer:true });
      const mute = drawer.getByRole("button", { name:"Yanıt sesi", exact:true });
      await ends(() => activate(mute));
      await closeVoice();
      await mode("acoustic_stopped");
      assert.equal(await note.getAttribute("data-astral-acoustic-ended"), "output-disabled");
      await openVoice();
      await activate(drawer.getByRole("button", { name:"Yanıt sesi", exact:true }));
      await closeVoice();
      await mode("acoustic_stopped");
      assert.equal(await started.length, 2);

      // Explicitly starting a replacement clears the old reason; hardware
      // removal is simulated by an event on the released in-memory track.
      await start();
      assert.equal(await note.count(), 0);
      await ends(() => page.evaluate(() => window.__voice.tracks.at(-1).deliverDeviceEnd()));
      await mode("acoustic_stopped");
      assert.equal(await note.getAttribute("data-astral-acoustic-ended"), "input-path");
      await start();
      await ends(() => activate(stopMic));
      await mode("idle");
      assert.equal(await note.count(), 0, "deliberate stop is not described as an error");
      assert.deepEqual(await trackState(), Array(4).fill(["ended", 1]));
      assert.deepEqual(retired, started);
      assert.equal(await quiet.isVisible(), false);
      assert.deepEqual(wrong, []);
      console.log(`PASS ${width}: real acoustic stop paths, quiet source-specific labels, one live owner, exact release and no automatic restart`);
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
