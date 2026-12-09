import assert from "node:assert/strict";

const origin=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if (origin.protocol!=="http:"||origin.hostname!=="127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium }=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const runtime=process.env.AURA_TEST_CHROMIUM_MODULE?(await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default:null;
const disallowed=new Set(["--disable-web-security","--disable-site-isolation-trials","--allow-running-insecure-content","--single-process"]);
const browser=await chromium.launch({
  executablePath:process.env.AURA_BROWSER_EXECUTABLE||await runtime?.executablePath(),
  args:runtime?.args.filter(arg=>!disallowed.has(arg.split("=")[0])),
});
const baseline=process.argv.includes("--baseline-only");

function generatedWave(seconds) {
  const hz=16000, frames=hz*seconds, wav=Buffer.alloc(44+frames*2);
  wav.write("RIFF",0); wav.writeUInt32LE(wav.length-8,4);
  wav.write("WAVEfmt ",8); wav.writeUInt32LE(16,16);
  wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(hz,24); wav.writeUInt32LE(hz*2,28);
  wav.writeUInt16LE(2,32); wav.writeUInt16LE(16,34);
  wav.write("data",36); wav.writeUInt32LE(frames*2,40);
  for (let i=0;i<frames;i++) wav.writeInt16LE(Math.round(400*Math.sin(2*Math.PI*320*i/hz)),44+2*i);
  return {mime_type:"audio/wav",audio_base64:wav.toString("base64")};
}

try {
  for (const [width,height,touch] of [[1280,800,false],[390,760,true]]) {
    const page=await browser.newPage({viewport:{width,height},hasTouch:touch});
    let releaseReplay;
    const replayGate=new Promise(resolve=>{releaseReplay=resolve;});
    try {
      const wrong=[];
      let answers=0,syntheses=0;
      await page.emulateMedia({reducedMotion:touch?"reduce":"no-preference",forcedColors:touch?"active":"none"});
      page.on("pageerror",error=>wrong.push(error.message));
      await page.addInitScript(()=>{
        navigator.mediaDevices.getUserMedia=()=>{throw Error("Unexpected native device request");};
        navigator.mediaDevices.getDisplayMedia=()=>{throw Error("Unexpected native display request");};
        HTMLMediaElement.prototype.play=()=>{throw Error("Hardware media playback is forbidden in this fixture");};
        const connect=AudioNode.prototype.connect, start=AudioBufferSourceNode.prototype.start;
        const destinations=new WeakMap();
        window.replayInMemory={routes:0,starts:0};
        AudioNode.prototype.connect=function(destination,...args){
          if (destination instanceof AudioDestinationNode) {
            let stream=destinations.get(this.context);
            if (!stream) {stream=this.context.createMediaStreamDestination();destinations.set(this.context,stream);}
            window.replayInMemory.routes++;
            return connect.call(this,stream,...args);
          }
          return connect.call(this,destination,...args);
        };
        AudioBufferSourceNode.prototype.start=function(...args){
          window.replayInMemory.starts++;
          return start.apply(this,args);
        };
      });
      await page.route("**/*",async route=>{
        const request=route.request(), url=new URL(request.url());
        if (url.origin!==origin.origin) {wrong.push(url.origin);return route.abort();}
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (url.pathname==="/api/health") return route.fulfill({json:{status:"healthy",components:{}}});
        if (url.pathname.endsWith("/contract")) return route.fulfill({json:{contract_version:1}});
        if (url.pathname==="/api/assistant/respond/stream" && request.method()==="POST") {
          answers++;
          return route.fulfill({contentType:"application/x-ndjson",body:'{"delta":"Kısa yerel yanıt hazır."}\n{"done":true}\n'});
        }
        if (url.pathname==="/api/speech/synthesize" && request.method()==="POST") {
          syntheses++;
          if (syntheses===2) await replayGate;
          return route.fulfill({json:generatedWave(syntheses===1?.7:6)});
        }
        if (request.method()!=="GET") wrong.push(request.method()+" "+url.pathname);
        return route.fulfill({status:503,json:{}});
      });
      await page.goto(origin.href,{waitUntil:"domcontentloaded"});
      const button=name=>page.getByRole("button",{name,exact:true});
      const activate=target=>touch?target.tap():target.click();
      const core=page.locator(".astral-core");
      const writer=page.locator("#aura-text-panel");
      const showMode=mode=>page.locator('.astral-core[data-presence="'+mode+'"]').waitFor();
      const readArt=()=>core.evaluate(node=>{
        const visible=[...node.querySelectorAll(".crest-toggle [data-aperture]")]
          .filter(aperture=>getComputedStyle(aperture).display!=="none");
        return {phase:node.dataset.presence,label:node.querySelector(".crest-status-primary").innerText,
          mark:node.querySelector(".crest-label svg").dataset.signalMark,
          aperture:visible.map(aperture=>aperture.dataset.aperture),
          motion:visible.map(aperture=>getComputedStyle(aperture.querySelector(".crest-aperture-line")).animationName)};
      });
      await showMode("idle");
      assert.equal(await writer.isVisible(),false);
      await activate(button("Yazı panelini aç"));
      await writer.getByRole("textbox",{name:"AURA sohbet mesajı",exact:true}).fill("Merhaba AURA.");
      await activate(writer.getByRole("button",{name:"Sohbeti gönder",exact:true}));
      await page.waitForFunction(()=>window.replayInMemory.starts===1);
      await showMode("idle");
      const replay=button("Son yanıtı seslendir");
      await activate(replay);
      await page.getByText("Bölüm 1 hazırlanıyor.",{exact:true}).waitFor();
      assert.equal((await readArt()).phase,"idle","synthesis alone cannot claim audible replay");
      assert.equal(await page.evaluate(()=>window.replayInMemory.starts),1);
      releaseReplay();

      await page.getByText("Bölüm 1 seslendiriliyor.",{exact:true}).waitFor();
      await page.waitForFunction(()=>window.replayInMemory.starts===2);
      const accepted=await readArt();
      if (baseline) assert.equal(accepted.phase,"idle");
      else {
        assert.equal(accepted.phase,"speaking");
        assert.equal(accepted.label,"Konuşuyor");
        assert.equal(accepted.mark,"speak");
        assert.deepEqual(accepted.aperture,["speaking"]);
        assert.deepEqual(accepted.motion,[touch?"none":"crest-aperture-entry"]);
      }
      await activate(writer.getByRole("button",{name:"Yazıyı gizle",exact:true}));
      await writer.waitFor({state:"hidden"});
      assert.equal((await readArt()).phase,accepted.phase,"hiding the optional writer does not change accepted playback");
      assert.equal(await page.locator(".astral-capture-stop").count(),0,"replay is not microphone capture");
      await activate(button("Okumayı durdur"));
      await showMode("idle");
      assert.deepEqual((await readArt()).aperture,[]);
      assert.equal(await writer.isVisible(),false);
      assert.ok(await page.evaluate(()=>window.replayInMemory.routes>0));
      assert.equal(answers,1,"manual replay must not submit another conversation");
      assert.equal(syntheses,2);
      assert.deepEqual(wrong,[]);
      console.log(`${baseline?"STOCK":"PASS"} ${width}: accepted native replay phase=${accepted.phase}; pending idle and stop/quiet-home isolated from devices`);
    } finally {releaseReplay();await page.close();}
  }
} finally {await browser.close();}
