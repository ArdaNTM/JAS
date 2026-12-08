import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const executablePath = process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath();
const permissiveFlags = new Set([
  "--disable-web-security", "--disable-site-isolation-trials", "--allow-running-insecure-content", "--single-process",
]);
const browserArgs = runtime?.args.filter(arg => !permissiveFlags.has(arg.split("=")[0]));

const baseline = process.env.AURA_COMPARE_BASELINE === "1";
const evidence = process.env.AURA_EVIDENCE_DIR;
const phases = [
  ["idle","rest"],["wake","wake"],["listening","listen"],["processing","work"],
  ["speaking","speak"],["awaiting_approval","review"],["offline","offline"],
];

for (const [width,height,touch] of [[1280,800,false],[390,760,true]]) {
  const browser = await chromium.launch({ executablePath,args:browserArgs });
  try {
    const page = await browser.newPage({ viewport:{ width,height },hasTouch:touch });
    await page.emulateMedia({ reducedMotion:"reduce",forcedColors:"none" });
    const violations = [];
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected native device request"); };
    });
    page.on("pageerror",error => violations.push(error.message));
    await page.route("**/*",route => {
      const request=route.request(), url=new URL(request.url());
      if (url.origin !== origin.origin) { violations.push(url.origin); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname === "/api/health") return route.fulfill({ json:{ status:"healthy",components:{} } });
      if (url.pathname.endsWith("/contract")) return route.fulfill({ json:{ contract_version:1 } });
      if (request.method() !== "GET") violations.push(request.method() + " " + url.pathname);
      return route.fulfill({ status:503,json:{} });
    });
    await page.goto(origin.href,{waitUntil:"domcontentloaded"});
    await page.locator('.astral-core[data-presence="idle"]').waitFor();
    const button = name => page.getByRole("button",{ name,exact:true });
    const crest = button("AURA kısayolları");
    const writer = page.locator("#aura-text-panel");
    const artwork = crest.locator(".sovereign-emblem");
    const activate = async locator => {
      if (touch) await locator.tap();
      else { await locator.focus(); await page.keyboard.press("Enter"); }
    };
    const save = async (target,name) => {
      if (!evidence) return;
      await mkdir(evidence,{ recursive:true });
      await target.screenshot({path:join(evidence,(baseline?"before":"after")+"-"+width+"-"+name+".png")});
    };
    const measure = face => face.evaluate(node => {
      const luminance = value => value.match(/[0-9.]+/g).slice(0,3).reduce((sum,channel,index) => {
        const c = Number(channel)/255;
        const linear = c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4;
        return sum + linear*[.2126,.7152,.0722][index];
      },0);
      const g = node.querySelector(".crest-seal"), marks = [...g.querySelectorAll("path")];
      const shown = marks.filter(path => getComputedStyle(path).display !== "none");
      const svg = node.getBoundingClientRect(), box = shown[0]?.getBoundingClientRect();
      const stroke = getComputedStyle(g).stroke;
      const plate = node.querySelector(".crest-inlay-well") && getComputedStyle(node.querySelector(".crest-inlay-well")).fill;
      const shades = plate ? [luminance(stroke),luminance(plate)].sort((a,b)=>a-b) : null;
      return {
        marks:shown.map(path=>path.getAttribute("class")),
        w:box?.width, h:box?.height,
        centered:box && Math.abs(svg.left+svg.width/2-box.left-box.width/2),
        parentHidden:node.getAttribute("aria-hidden"),
        plate, contrast:shades ? (shades[1]+.05)/(shades[0]+.05) : null,
        static:[...node.getAnimations({subtree:true})].length === 0,
      };
    });
    await save(page,"quiet-home");
    assert.deepEqual((await measure(artwork)).marks,["crest-seal-rest"]);
    assert.equal(await artwork.getAttribute("aria-hidden"),"true");
    assert.equal(await writer.isVisible(),false);
    await activate(crest);
    await activate(button("Amblem görünümünü değiştir"));
    await activate(button("Biçim"));
    const area = page.getByRole("region",{ name:"Biçimleri karşılaştır",exact:true });
    const applied = area.getByRole("figure",{ name:"Kullanılan",exact:true });
    const draft = area.getByRole("figure",{ name:"Önizleme",exact:true });
    const choice = area.getByRole("radio",{ name:"Ufuk",exact:true });
    await choice.check();
    await activate(area.getByRole("button",{ name:"Küçük önizleme",exact:true }));
    const sample = area.getByRole("combobox",{ name:"Örnek durum",exact:true });
    const collected = [];
    for (const [forced,colorScheme] of [["none","dark"],["active","light"]]) {
      await page.emulateMedia({ reducedMotion:"reduce",forcedColors:forced,colorScheme });
      for (const [mode,mark] of phases) {
        await sample.selectOption(mode);
        for (const card of [applied,draft]) {
          const face = card.locator(".sovereign-emblem");
          assert.equal(Math.round((await face.boundingBox()).width),52);
          const info = await measure(face);
          assert.deepEqual(info.marks,["crest-seal-"+mark]);
          assert.equal(info.parentHidden,"true");
          assert.equal(info.static,true);
          if (!baseline) {
            assert.ok(info.w >= 3.5,`visible width ${mode} ${info.w}`);
            assert.ok(info.centered <= 2,`centered ${mode}: ${info.centered}`);
            assert.ok(info.contrast >= 4.5,`visible solid-ink contrast for ${mode}: ${info.contrast}`);
            if (forced==="active") assert.equal(info.plate,"rgb(255, 255, 255)");
          }
          if (forced==="none" && (mode==="idle"||mode==="speaking"||mode==="awaiting_approval")) {
            collected.push([await card.getAttribute("data-review"),mode,+info.w.toFixed(2),+info.h.toFixed(2)]);
          }
        }
        if (mode==="speaking" || mode==="awaiting_approval") {
          await save(area.locator(".crest-review-pair"),forced+"-"+mode);
        }
      }
    }
    assert.equal(await writer.isVisible(),false);
    assert.deepEqual(violations,[]);
    console.log(`PASS ${width}×${height}: one real signal on each 52px shape; ${JSON.stringify(collected)}`);
  } finally { await browser.close(); }
}
