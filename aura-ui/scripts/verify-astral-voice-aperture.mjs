import assert from "node:assert/strict";
import { readCrestStage } from "../tests/browser/crest-stage-inspection.mjs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const executablePath = process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath();
const disallowed = new Set(["--disable-web-security","--disable-site-isolation-trials","--allow-running-insecure-content","--single-process"]);
const browserArgs = runtime?.args.filter(arg => !disallowed.has(arg.split("=")[0]));
const stockQuiet = process.argv.includes("--baseline-quiet");
const evidence = process.env.AURA_EVIDENCE_DIR;

// Deterministic generated PCM from this test, never a user's recording.
// The browser will decode it normally, but its output routes to memory only.
const rate=16000, frames=rate*6, waveform=Buffer.alloc(44+frames*2);
waveform.write("RIFF",0); waveform.writeUInt32LE(waveform.length-8,4);
waveform.write("WAVEfmt ",8); waveform.writeUInt32LE(16,16);
waveform.writeUInt16LE(1,20); waveform.writeUInt16LE(1,22);
waveform.writeUInt32LE(rate,24); waveform.writeUInt32LE(rate*2,28);
waveform.writeUInt16LE(2,32); waveform.writeUInt16LE(16,34);
waveform.write("data",36); waveform.writeUInt32LE(frames*2,40);
for (let frame=0;frame<frames;frame++) waveform.writeInt16LE(Math.round(400*Math.sin(2*Math.PI*320*frame/rate)),44+2*frame);

for (const [width,height,touch] of [[1280,800,false],[390,760,true]]) {
  const browser = await chromium.launch({ executablePath,args:browserArgs });
  try {
    const page=await browser.newPage({ viewport:{ width,height },hasTouch:touch });
    const violations=[];
    let synthesis=0, answers=0, finishText;
    await page.emulateMedia({ reducedMotion:"no-preference",forcedColors:"none" });
    page.on("pageerror",error=>violations.push(error.message));
    await page.addInitScript(()=>{
      navigator.mediaDevices.getUserMedia=()=>{ throw Error("Unexpected native device request"); };
      const connect=AudioNode.prototype.connect;
      const outputs=new WeakMap();
      window.virtualOutputs=0;
      AudioNode.prototype.connect=function(destination,...args) {
        if (destination instanceof AudioDestinationNode) {
          let stream=outputs.get(this.context);
          if (!stream) { stream=this.context.createMediaStreamDestination(); outputs.set(this.context,stream); }
          window.virtualOutputs++;
          return connect.call(this,stream,...args);
        }
        return connect.call(this,destination,...args);
      };
    });
    await page.route("**/*",route=>{
      const request=route.request(), url=new URL(request.url());
      if (url.origin!==origin.origin) { violations.push(url.origin); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname==="/api/health") return route.fulfill({ json:{ status:"healthy",components:{} } });
      if (url.pathname.endsWith("/contract")) return route.fulfill({ json:{ contract_version:1 } });
      if (url.pathname==="/api/assistant/respond/stream" && request.method()==="POST") {
        answers++;
        return new Promise(resolve => {
          finishText = () => resolve(route.fulfill({
            contentType:"application/x-ndjson", body:'{"delta":"Kısa yerel deneme tamamlandı."}\n{"done":true}\n',
          }));
        });
      }
      if (url.pathname==="/api/speech/synthesize" && request.method()==="POST") {
        synthesis++;
        return route.fulfill({ json:{ mime_type:"audio/wav",audio_base64:waveform.toString("base64") } });
      }
      if (request.method()!=="GET") violations.push(request.method()+" "+url.pathname);
      return route.fulfill({ status:503,json:{} });
    });
    await page.goto(origin.href,{ waitUntil:"domcontentloaded" });
    const button=name=> page.getByRole("button",{ name,exact:true });
    const activate=locator=>touch?locator.tap():locator.click();
    const core=page.locator(".astral-core");
    const writer=page.locator("#aura-text-panel");
    const crest=button("AURA kısayolları");
    const realFace=crest.locator(".sovereign-emblem");
    const liveMode=mode=>page.locator('.astral-core[data-presence="'+mode+'"]').waitFor();
    const shown=target=>target.locator("[data-aperture]").evaluateAll(nodes=>nodes
      .filter(node=>getComputedStyle(node).display!=="none").map(node=>{
        const path=node.querySelector(".crest-aperture-line");
        const css=getComputedStyle(path);
        return { mode:node.dataset.aperture,path:path.getAttribute("d"),name:css.animationName,duration:css.animationDuration,count:css.animationIterationCount };
      }));
    const save=async(name,target)=>{
      if (!evidence) return;
      await mkdir(evidence,{ recursive:true });
      await target.screenshot({path:join(evidence,width+"-"+name+".png")});
    };
    await liveMode("idle");
    assert.deepEqual(await shown(realFace),[]);
    assert.deepEqual(await readCrestStage(realFace),[]);
    assert.equal(await writer.isVisible(),false);
    async function localSpeech(text) {
      await activate(button("Yazı panelini aç"));
      await writer.getByRole("textbox",{ name:"AURA sohbet mesajı",exact:true }).fill(text);
      const submitted = page.waitForRequest(request => new URL(request.url()).pathname === "/api/assistant/respond/stream");
      await activate(writer.getByRole("button",{ name:"Sohbeti gönder",exact:true }));
      await submitted;
      await liveMode("processing");
      const prepare = await readCrestStage(realFace);
      assert.deepEqual(prepare.map(({name})=>name), ["prepare"]);
      assert.ok(prepare[0].width > 60 && prepare[0].height > 10, "model work is legible across the upper casting, not a tiny crystal tint");
      await finishText();
      await liveMode("speaking");
      const progress = page.locator("[data-voice-session-status]");
      await progress.waitFor();
      if (stockQuiet) assert.match(await progress.innerText(), /^YANIT SESLENDİRİLİYOR · (BEKLEMEDE|HAZIR)$/);
      else assert.equal(await progress.innerText(), "YANIT SESLENDİRİLİYOR",
        "the explicitly open writer retains voice progress, not a passive task suffix");
      await activate(writer.getByRole("button",{ name:"Yazıyı gizle",exact:true }));
    }
    await localSpeech("Kısa bir yerel istek.");
    const live=await shown(realFace);
    assert.deepEqual(live.map(({mode,name,duration,count})=>[mode,name,duration,count]),
      [["speaking","crest-aperture-entry","0.24s","1"]]);
    assert.equal(await core.locator(".crest-status-primary").innerText(),"Konuşuyor");
    const projection = await readCrestStage(realFace);
    assert.deepEqual(projection.map(({name,animation,iterations}) => [name,animation,iterations]), [["speak","crest-stage-settle","1"]]);
    assert.ok(projection[0].height > 70, "true playback has opposing vertical cuts above and below the letter");
    assert.equal(await writer.isVisible(),false);
    const header = page.locator('.astral-activity-badge[data-mode="speaking"]');
    const footer = page.locator("[data-voice-session-status]");
    assert.equal(await header.isVisible(), stockQuiet, "quiet speaking should not show a second headline");
    assert.equal(await footer.isVisible(), stockQuiet, "quiet speaking should not show a contradictory task footer");
    if (stockQuiet) assert.match(await footer.innerText(), /YANIT SESLENDİRİLİYOR · BEKLEMEDE/);
    const accessibility = await page.context().newCDPSession(page);
    const { nodes } = await accessibility.send("Accessibility.getFullAXTree");
    const byId = new Map(nodes.map(node => [node.nodeId, node]));
    const staticText = node => !node ? "" : node.role?.value === "StaticText" ? node.name?.value || ""
      : (node.childIds || []).map(id => staticText(byId.get(id))).join(" ");
    assert.equal(nodes.filter(node => !node.ignored && node.role?.value === "status" &&
      node.properties?.some(prop => prop.name === "live" && prop.value.value === "polite") &&
      staticText(node).includes("Konuşuyor")).length, 1, "actual Chromium exposes one polite speaking owner");
    await accessibility.detach();
    await save("live-speech",page);
    await liveMode("idle");
    // Full screenshot capture may outlast a short reply in a loaded browser.
    // Use a separate real turn with no screenshot before the palette change.
    await localSpeech("İkinci kısa yerel istek.");
    // No motion can carry across an OS change, but the truthful shape stays.
    await page.emulateMedia({ reducedMotion:"reduce",forcedColors:"active",colorScheme:"light" });
    assert.deepEqual((await shown(realFace)).map(({mode,name})=>[mode,name]),[["speaking","none"]]);
    assert.deepEqual((await readCrestStage(realFace)).map(({name,animation,stroke})=>[name,animation,stroke]), [["speak","none","rgb(0, 0, 0)"]]);
    await liveMode("idle");
    assert.deepEqual(await shown(realFace),[]);
    assert.ok(await page.evaluate(()=>window.virtualOutputs)>0,"test playback stayed on the virtual stream");

    await activate(crest);
    await activate(button("Amblem görünümünü değiştir"));
    const panel=page.getByRole("region",{ name:"Amblem görünümü",exact:true });
    await activate(panel.getByRole("button",{ name:"Biçim",exact:true }));
    await panel.getByRole("radio",{ name:"Ufuk",exact:true }).check();
    await activate(panel.getByRole("button",{ name:"Hareket",exact:true }));
    const sample=panel.locator(".crest-motion-demo-frame");
    const proposed=sample.locator(".sovereign-emblem");
    const next=panel.getByRole("button",{ name:"Sonraki",exact:true });
    assert.deepEqual(await shown(proposed),[]);
    const geometries=[], stageCuts=[];
    for (const [stage,cut] of [["wake",null],["listening","receive"],[null,"prepare"],["speaking","speak"]]) {
      await activate(next);
      const artwork=await shown(proposed);
      assert.deepEqual(artwork.map(signal=>[signal.mode,signal.name]),stage ? [[stage,"none"]] : []);
      if (stage) geometries.push(artwork[0].path);
      const review = await readCrestStage(proposed);
      assert.deepEqual(review.map(({name,animation}) => [name,animation]), cut ? [[cut,"none"]] : []);
      if (cut) stageCuts.push(review[0].path);
      assert.deepEqual(await readCrestStage(realFace), [], "a studio specimen cannot light the quiet live crest");
    }
    assert.equal(new Set(geometries).size,3);
    assert.equal(new Set(stageCuts).size,3);
    assert.notEqual(stageCuts.at(-1),projection[0].path,"Ufuk has its own projection geometry");
    assert.equal(await proposed.locator(".crest-voice-aperture").getAttribute("transform"),"translate(0 -35)",
      "open Ufuk uses its actual apex instead of drawing across the lower emblem");
    assert.equal(await core.getAttribute("data-presence"),"idle");
    assert.deepEqual(await shown(realFace),[]);
    const forcedStroke=proposed.locator('[data-aperture="speaking"] .crest-aperture-line');
    assert.equal(await forcedStroke.evaluate(node=>getComputedStyle(node).stroke),"rgb(0, 0, 0)");
    assert.equal(await panel.getByText("Üst ve alt işaretler sesli yanıtı gösterir.",{exact:true}).isVisible(),true);
    await save("held-ufuk-speech-forced",panel);
    assert.equal(answers,2);
    assert.equal(synthesis,2);
    assert.deepEqual(violations,[]);
    console.log(`PASS ${width}×${height}: live synthetic speech marks one finite aperture; wake/listen/speak geometry distinct in held forced study, draft isolated`);
  } finally { await browser.close(); }
}
