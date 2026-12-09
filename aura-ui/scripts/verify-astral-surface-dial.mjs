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
  args:runtime?.args.filter(arg => !restrictedArgs.has(arg.split("=")[0])),
});
const evidence = process.env.AURA_EVIDENCE_DIR;
if (evidence) await mkdir(evidence, {recursive:true});

try {
  for (const [width, height, touch] of [[1280,800,false],[390,760,true]]) {
    const page = await browser.newPage({ viewport:{ width,height }, hasTouch:touch, deviceScaleFactor:touch?2:1 });
    try {
      const wrong = [];
      await page.emulateMedia({ reducedMotion:"reduce" });
      await page.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected native device request"); };
      });
      page.on("pageerror", error => wrong.push(error.message));
      await page.route("**/*", route => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin !== origin.origin) { wrong.push(url.origin); return route.abort(); }
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (request.method() !== "GET") wrong.push(request.method() + " " + url.pathname);
        if (url.pathname === "/api/health") return route.fulfill({ json:{ status:"healthy",components:{} } });
        if (url.pathname.endsWith("/contract")) return route.fulfill({ json:{ contract_version:1 } });
        return route.fulfill({ status:503,json:{} });
      });
      await page.goto(origin.href, { waitUntil:"domcontentloaded" });
      const button = name => page.getByRole("button", { name,exact:true });
      const crest = button("AURA kısayolları");
      const keyboard = async target => { await target.focus(); await page.keyboard.press("Enter"); };
      const activate = touch ? target => target.tap() : keyboard;
      await page.locator('.astral-core[data-crest-canvas-ready="true"][data-presence="idle"]').waitFor();
      const core = page.locator(".astral-core").filter({has:crest});
      const liveDial = core.locator(":scope > .astral-contrast-dial");
      const liveLabel = await core.getByRole("status").first().innerText();
      const liveArt = crest.locator(".sovereign-emblem");
      await activate(crest);
      await activate(button("Amblem görünümünü değiştir"));
      const workshop = page.getByRole("region", { name:"Amblem görünümü",exact:true });
      await workshop.waitFor();
      const plate = workshop.locator('[data-surface-study="draft"] .crest-preview-plate');
      const dial = plate.locator("[data-dial-study]");
      const sample = workshop.getByRole("combobox", { name:"Örnek durum",exact:true });
      const geometry = locator => locator.evaluate(svg => Array.from(svg.querySelectorAll("[data-dial-rail]")).map(path =>
        [path.dataset.dialRail,path.tagName,path.getAttribute("r") || path.getAttribute("d")]));
      const paints = locator => locator.evaluate(svg => {
        const physical = el => { const css=getComputedStyle(el); return [css.stroke,css.strokeWidth]; };
        const frame = svg.getBoundingClientRect(), badge = svg.parentElement.querySelector(".sovereign-emblem").getBoundingClientRect();
        const id = svg.querySelector("radialGradient").id;
        return {
          rails:Array.from(svg.querySelectorAll("[data-dial-rail]")).map(physical),
          stations:physical(svg.querySelector(".astral-contrast-cardinals")),
          lighting:Array.from(svg.querySelectorAll("radialGradient stop")).map(stop=>getComputedStyle(stop).stopColor),
          glow:getComputedStyle(svg.querySelector(".crest-study-glow")).display,
          accessible:svg.getAttribute("aria-hidden") === "true" && svg.getAttribute("focusable") === "false",
          geometry:[frame.width,frame.height,badge.width / frame.width,
            badge.x + badge.width/2 - frame.x - frame.width/2,
            badge.y + badge.height/2 - frame.y - frame.height/2],
          animations:svg.parentElement.getAnimations({subtree:true}).length,
          uniqueGradient:Array.from(document.querySelectorAll("[id]")).filter(node=>node.id === id).length,
        };
      });

      await dial.waitFor();
      assert.deepEqual(await geometry(dial),await geometry(liveDial),"same machining as live Zırh");
      const finishes = [];
      for (const [label,id] of [["Astral","astral"],["Gece","oled"],["Net","clear"]]) {
        await workshop.getByRole("radio", {name:label,exact:true}).check();
        assert.equal(await dial.getAttribute("data-dial-study"),id);
        const appearance = await paints(dial);
        assert.equal(appearance.accessible,true);
        assert.equal(appearance.uniqueGradient,1);
        assert.equal(appearance.animations,0);
        const [w,h,ratio,offsetX,offsetY]=appearance.geometry;
        assert.ok(w >= 90 && Math.abs(w-h)<1 && Math.abs(ratio-.67)<.01 && Math.abs(offsetX)<1 && Math.abs(offsetY)<1,
          JSON.stringify(appearance.geometry));
        finishes.push(appearance);
        if (evidence) await plate.screenshot({path:join(evidence,`surface-${width}-${id}.png`)});
      }
      assert.equal(await core.getAttribute("data-appearance"),"astral","evaluating materials must not apply changes");
      assert.equal(new Set(finishes.map(value=>value.rails[0][0])).size,3);
      assert.equal(new Set(finishes.map(value=>value.lighting[0])).size,3);
      assert.equal(new Set(finishes.map(value=>value.stations[0])).size,3);
      assert.ok(parseFloat(finishes[2].rails[1][1]) > parseFloat(finishes[0].rails[1][1]), "Net etches a visibly stronger rail");

      const specimens = [
        ["idle","Hazır","rest"],["checking","Çekirdek bağlantısı kontrol ediliyor","checking"],["arming","Mikrofon hazırlanıyor","arming"],["wake","Uyandırma sözü bekleniyor","wake"],["listening","Dinliyor","listen"],
        ["processing","İşliyor","work"],["responding","Yanıt hazırlıyor","work"],["speaking","Konuşuyor","speak"],
        ["awaiting_approval","Onay bekliyor","review"],["offline","Çekirdek çevrimdışı","offline"],["error","Hata","offline"],["limited","Çekirdek sınırlı çalışıyor","limited"],["recognizing","Sesi metne çeviriyor","recognizing"],["acoustic_stopped","Akustik sohbet durdu","acoustic-stop"],
      ];
      assert.deepEqual(await sample.getByRole("option").allTextContents(),specimens.map(([,label])=>label));
      assert.equal(await sample.inputValue(),"idle");
      const glyphs = new Set();
      async function chooseSpecimen(mode,mark) {
        await sample.selectOption(mode);
        assert.equal(await plate.getAttribute("data-presence"),mode);
        const outer = dial.locator("[data-contrast-signal]");
        assert.equal(await outer.getAttribute("data-contrast-signal"),mode);
        assert.equal(await plate.locator(".sovereign-emblem").getAttribute("data-crest-sample"),mark);
        const visibleMarks = await plate.locator(".crest-seal path").evaluateAll(nodes=>nodes
          .filter(path=>getComputedStyle(path).display!=="none").map(path=>path.getAttribute("class")));
        assert.deepEqual(visibleMarks,["crest-seal-"+mark],"exactly one shape is presented for the specimen");
        assert.equal(await core.getAttribute("data-presence"),"idle","specimens cannot mutate the live state");
        assert.equal(await plate.evaluate(node=>node.getAnimations({subtree:true}).length),0);
        return outer.getAttribute("d");
      }
      for (const [mode,,mark] of specimens) glyphs.add(await chooseSpecimen(mode,mark));
      assert.equal(glyphs.size,specimens.length,"the orbit conveys each state even without using colors");

      await sample.focus();
      await page.keyboard.press("Home");
      await page.keyboard.press("ArrowDown");
      assert.equal(await sample.inputValue(),"checking","a native keyboard change also changes the specimen");
      assert.equal(await plate.getAttribute("data-presence"),"checking");
      await chooseSpecimen("awaiting_approval","review");
      await activate(button("Biçim"));
      const comparison = workshop.getByRole("combobox", { name:"Örnek durum",exact:true });
      assert.equal(await comparison.inputValue(),"awaiting_approval");
      await workshop.getByRole("radio", {name:"Ufuk",exact:true}).check();
      await comparison.selectOption("responding");
      await activate(button("Hareket"));
      await activate(button("Yüzey"));
      assert.equal(await sample.inputValue(),"responding","appearance tabs share only the staged specimen");
      assert.equal(await dial.locator("[data-contrast-signal]").getAttribute("data-contrast-signal"),"responding");
      const draftGeometry = await geometry(dial);
      assert.ok(draftGeometry.every(([,element])=>element === "path"),"Ufuk uses the real open rail segments");
      assert.equal(await liveArt.getAttribute("data-crest-shape"),"armor");
      await page.emulateMedia({reducedMotion:"reduce",forcedColors:"active",colorScheme:touch?"light":"dark"});
      const forced = await paints(dial);
      assert.equal(forced.glow,"none");
      assert.equal(forced.animations,0);
      assert.equal(new Set(forced.rails.map(([ink])=>ink)).size,1,"system ink supersedes all material hues");
      assert.deepEqual(await geometry(dial),draftGeometry);
      for (const [mode,,mark] of specimens) {
        assert.ok(glyphs.has(await chooseSpecimen(mode,mark)));
      }
      await chooseSpecimen("awaiting_approval","review");
      if (evidence) await plate.screenshot({path:join(evidence,`surface-${width}-forced-ufuk-onay.png`)});
      await page.emulateMedia({reducedMotion:"reduce",forcedColors:"none"});
      await activate(button("Görünümü uygula"));
      assert.deepEqual(await geometry(liveDial),draftGeometry);
      assert.equal(await core.getAttribute("data-appearance"),"clear");
      assert.equal(await liveArt.getAttribute("data-crest-shape"),"horizon");
      assert.equal(await liveDial.locator("[data-contrast-signal]").getAttribute("data-contrast-signal"),"idle",
        "applying a visual finish must not apply the sample state");
      await activate(button("Amblem görünümünü değiştir"));
      assert.equal(await sample.inputValue(),"idle","a newly opened workshop starts at rest");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      assert.equal(await core.getByRole("status").first().innerText(),liveLabel);
      assert.equal(await page.locator("#aura-text-panel").isVisible(),false);
      assert.deepEqual(wrong,[]);
      console.log(`PASS ${width}: three material palettes, all shared state specimens, separate static preview and actual state`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
