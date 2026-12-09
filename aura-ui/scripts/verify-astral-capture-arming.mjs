import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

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
const evidence=process.env.AURA_EVIDENCE_DIR;
if (evidence) await mkdir(evidence,{recursive:true});

try {
  for (const [width,height,touch] of [[1280,800,false],[390,760,true]]) {
    const page=await browser.newPage({viewport:{width,height},hasTouch:touch});
    try {
      const wrong=[];
      await page.emulateMedia({reducedMotion:"reduce",forcedColors:touch?"active":"none"});
      page.on("pageerror",error=>wrong.push(error.message));
      await page.addInitScript(()=>{
        window.testCapture={waiting:[],requests:0,releases:0,draws:0};
        Object.defineProperty(window,"AudioWorkletNode",{value:undefined,configurable:true});
        const source=new AudioContext(), connect=AudioNode.prototype.connect;
        AudioNode.prototype.connect=function(destination,...args){
          if (destination instanceof AudioDestinationNode) throw Error("Unexpected native audio destination");
          return connect.call(this,destination,...args);
        };
        navigator.mediaDevices.getDisplayMedia=()=>{throw Error("Unexpected native display request");};
        navigator.mediaDevices.getUserMedia=()=>{
          window.testCapture.requests++;
          return new Promise((resolve,reject)=>{
            window.testCapture.deny=()=>reject(new DOMException("Test permission denied.", "NotAllowedError"));
            window.testCapture.waiting.push(()=>{
              const stream=source.createMediaStreamDestination().stream;
              const track=stream.getAudioTracks()[0], stop=track.stop.bind(track);
              track.stop=()=>{if (track.readyState==="live") window.testCapture.releases++; stop();};
              resolve(stream);
            });
          });
        };
        class MemoryRecorder extends EventTarget {
          static isTypeSupported(type){return type.startsWith("audio/webm");}
          constructor(_,opts){super();this.mimeType=opts.mimeType;this.state="inactive";}
          start(){this.state="recording";queueMicrotask(()=>this.onstart?.());}
          stop(){if (this.state==="inactive") return; this.state="inactive";queueMicrotask(()=>this.onstop?.());}
        }
        Object.defineProperty(window,"MediaRecorder",{value:MemoryRecorder,configurable:true});
        const clear=CanvasRenderingContext2D.prototype.clearRect;
        CanvasRenderingContext2D.prototype.clearRect=function(...args){
          if (this.canvas.matches(".astral-core > canvas")) window.testCapture.draws++;
          return clear.apply(this,args);
        };
      });
      await page.route("**/*",route=>{
        const request=route.request(), url=new URL(request.url());
        if (url.origin!==origin.origin) {wrong.push(url.origin);return route.abort();}
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (request.method()!=="GET") wrong.push(request.method()+" "+url.pathname);
        if (url.pathname==="/api/health") return route.fulfill({json:{status:"healthy",components:{}}});
        if (url.pathname.endsWith("/contract")) return route.fulfill({json:{contract_version:1}});
        return route.fulfill({status:503,json:{}});
      });
      await page.goto(origin.href,{waitUntil:"domcontentloaded"});
      const button=name=>page.getByRole("button",{name,exact:true});
      const keyboard=async target=>{await target.focus();await page.keyboard.press("Enter");};
      const activate=touch?target=>target.tap():keyboard;
      const core=page.locator(".astral-core");
      const writer=page.locator("#aura-text-panel");
      const microphone=page.locator(".astral-capture-anchor");
      const mast=core.locator(".crest-label");
      const starts=page.getByRole("group",{name:"Yerel mikrofon başlatma seçenekleri",exact:true});
      const mode=which=>page.locator('.astral-core[data-presence="'+which+'"]').waitFor();
      const sensors=()=>page.evaluate(()=>[window.testCapture.requests,window.testCapture.releases]);
      const phase=()=>core.evaluate(node=>{
        const crest=node.querySelector(".crest-toggle");
        return {phrase:node.querySelector(".crest-status-primary").innerText,
          mark:node.querySelector(".crest-label svg").dataset.signalMark,
          mode:node.dataset.presence,seal:[...crest.querySelectorAll(".crest-seal path")]
            .filter(path=>getComputedStyle(path).display!=="none").map(path=>path.getAttribute("class")),
          apertures:[...crest.querySelectorAll("[data-aperture]")].filter(gate=>getComputedStyle(gate).display!=="none").length,
          animations:crest.getAnimations({subtree:true}).length,
        };
      });
      const footPreparation=label=>page.getByText(
        label==="Mikrofon"?"Mikrofon hazırlanıyor. İstersen iptal edebilirsin.":"Yerel dinleme hazırlanıyor. İstersen iptal edebilirsin.",
        {exact:true},
      );
      async function start(label){
        await activate(button("Yazı panelini aç"));
        await activate(starts.getByRole("button",{name:label,exact:true}));
        await microphone.waitFor();
        if (!baseline) {
          const note=footPreparation(label);
          await note.waitFor();
          assert.equal(await note.getAttribute("aria-live"),"off","an expanded writer can show extra text but not announce preparation again");
        }
        await activate(button("Yazı panelini gizle"));
        await writer.waitFor({state:"hidden"});
        if (!baseline) {
          assert.equal(await footPreparation(label).count(),0,"the quiet writer does not show redundant instructions");
          assert.equal(await page.locator("[data-voice-session-status]").isVisible(),false,"a closed writer cannot advertise Enter while awaiting permission");
        }
      }
      await mode("idle");
      assert.deepEqual(await sensors(),[0,0],"the ready screen has not requested devices");
      await start("Mikrofon");
      assert.equal(await microphone.getByRole("status").innerText(),"Mikrofon hazırlanıyor");
      assert.equal(await microphone.getAttribute("data-capture-active"),"false");
      assert.deepEqual(await sensors(),[1,0]);
      const pending=await phase();
      if (evidence) await page.screenshot({path:join(evidence,`capture-pending-${baseline?"stock":"fixed"}-${width}.png`)});
      if (baseline) {
        assert.equal(pending.mode,"idle");
        console.log(`STOCK ${width}: pending cancel chip versus crest ${pending.phrase}`);
        continue;
      }
      assert.deepEqual(pending,{phrase:"Mikrofon hazırlanıyor",mark:"arming",mode:"arming",
        seal:["crest-seal-arming"],apertures:0,animations:0});
      assert.equal(await core.locator(":scope > .astral-contrast-dial [data-contrast-signal]").getAttribute("data-contrast-signal"),"arming");
      await page.waitForFunction(()=>{
        const draws=window.testCapture.draws;
        const prior=window.testCapture.armingSettled||{draws,began:performance.now()};
        if (prior.draws!==draws) window.testCapture.armingSettled={draws,began:performance.now()};
        else window.testCapture.armingSettled=prior;
        return performance.now()-window.testCapture.armingSettled.began>250;
      });
      const frozen=await page.evaluate(()=>window.testCapture.draws);
      await page.waitForTimeout(180);
      assert.equal(await page.evaluate(()=>window.testCapture.draws),frozen,"permission wait is not a meter or continuous animation");
      assert.notEqual(await mast.getAttribute("aria-live"),"off");
      assert.equal(await microphone.getByRole("status").getAttribute("aria-live"),"off");
      const cancel=microphone.getByRole("button",{name:"Mikrofon açılışını iptal et",exact:true});
      assert.equal(await cancel.evaluate(node=>node.getAttribute("aria-describedby")),
        await microphone.getByRole("status").getAttribute("id"),"the stop remains self-describing");
      await activate(button("Ayarlar ve araçlar"));
      await activate(button("Belgeler"));
      const modal=page.getByRole("dialog");
      await modal.waitFor();
      assert.equal(await modal.locator(".astral-capture-stop").count(),1);
      assert.equal(await mast.getAttribute("aria-live"),"off");
      assert.notEqual(await modal.locator(".astral-capture-indicator[role=status]").getAttribute("aria-live"),"off");
      await page.keyboard.press("Escape");
      await modal.waitFor({state:"hidden"});
      assert.notEqual(await mast.getAttribute("aria-live"),"off");
      await keyboard(cancel);
      await mode("idle");
      await page.evaluate(()=>window.testCapture.waiting.shift()?.());
      await page.waitForFunction(()=>window.testCapture.releases===1);
      assert.equal(await microphone.count(),0,"a late stream after cancel is never presented as active");

      await start("Sürekli dinle");
      await mode("arming");
      await page.evaluate(()=>window.testCapture.waiting.shift()?.());
      await mode("listening");
      assert.equal(await microphone.getAttribute("data-capture-active"),"true");
      assert.equal(await microphone.getByRole("status").innerText(),"Mikrofon açık");
      assert.equal((await phase()).mark,"listen");
      await activate(microphone.getByRole("button",{name:"Dinlemeyi kapat",exact:true}));
      await mode("idle");
      await page.waitForFunction(()=>window.testCapture.releases===2);
      await start("Mikrofon");
      await page.evaluate(()=>window.testCapture.deny());
      await mode("error");
      const alert=page.getByRole("alert").filter({hasText:/mikrofon/i});
      await alert.waitFor();
      assert.notEqual(await alert.getAttribute("aria-live"),"off","real permission errors are never hidden or silenced");
      assert.equal(await microphone.count(),0,"there is no pending cancel button once failure is known");
      assert.equal(await writer.isVisible(),false);
      assert.deepEqual(wrong,[]);
      console.log(`PASS ${width}: real delayed permission is distinct, one live notice in the correct layer, late cleanup and active listening unchanged`);
    } finally {await page.close();}
  }
} finally {await browser.close();}
