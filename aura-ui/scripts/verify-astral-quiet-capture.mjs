import assert from "node:assert/strict";
const origin=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if (origin.protocol!=="http:"||origin.hostname!=="127.0.0.1") throw Error("Run only against loopback production preview.");
const { chromium }=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const runtime=process.env.AURA_TEST_CHROMIUM_MODULE?(await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default:null;

const focusedPrivacy = process.argv.includes("--focused-privacy-fallback");
const crestPrivacy = process.argv.includes("--crest-privacy-lanes");
const workshopPrivacy = process.argv.includes("--workshop-privacy-draft") || process.argv.includes("--baseline-workshop-privacy-draft");
const stockWorkshop = process.argv.includes("--baseline-workshop-privacy-draft");
const privacyLanes = workshopPrivacy || focusedPrivacy || crestPrivacy || process.argv.includes("--privacy-lanes-only") || process.argv.includes("--baseline-privacy-lanes");
const baselinePrivacy = process.argv.includes("--baseline-privacy-lanes");
const cases = (focusedPrivacy || workshopPrivacy) ? [[390,300,true]] : privacyLanes ? [[2048,290,true],[1920,300,true],[1280,270,true],[390,300,true]]
  : [[1280,800,false],[390,760,true],[320,460,true],[568,320,false]].filter(([value])=>!process.argv[2]||value===Number(process.argv[2]));
const restricted = new Set(["--disable-web-security","--disable-site-isolation-trials","--allow-running-insecure-content","--single-process"]);
for (const [width,height,touch] of cases) {
  const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE||await runtime?.executablePath(),args:runtime?.args.filter(arg=>!restricted.has(arg.split("=")[0])) ?? ["--no-sandbox","--disable-dev-shm-usage","--mute-audio"],headless:true});
  try {
    const page=await browser.newPage({viewport:{width,height},hasTouch:touch});
    await page.emulateMedia({reducedMotion:"reduce",forcedColors:privacyLanes && [1920,390].includes(width)?"active":"none"});
    const external=[],errors=[],posts=[];
    await page.route("**/*",route=>{
      const url=new URL(route.request().url());
      if (url.origin!==origin.origin) { external.push(url.origin); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname.endsWith("/health")) return route.fulfill({json:{status:"healthy",components:{}}});
      if (url.pathname.endsWith("/contract")) return route.fulfill({json:{contract_version:1}});
      if (route.request().method()!=="GET") posts.push(url.pathname);
      if (url.pathname.endsWith("/transcribe")) return route.fulfill({json:{text:"Yerel test kaydı"}});
      return route.fulfill({status:503,json:{}});
    });
    page.on("pageerror",error=>errors.push(error.message));
    await page.addInitScript(()=>{
      window.mock={hold:false,requests:0,releases:0,deliver:null,tracks:[]};
      Object.defineProperty(window,"AudioWorkletNode",{value:undefined,configurable:true});
      const source=new AudioContext();
      navigator.mediaDevices.getDisplayMedia=()=>{throw Error("Unexpected native display request");};
      navigator.mediaDevices.getUserMedia=()=>{
        window.mock.requests++;
        return new Promise(resolve=>{
          const deliver=()=>{
            const created=source.createMediaStreamDestination().stream;
            const track=created.getAudioTracks()[0], stop=track.stop.bind(track);
            track.stop=()=>{ if (track.readyState==="live") window.mock.releases++; stop(); };
            window.mock.tracks.push(track); resolve(created);
          };
          if (window.mock.hold) window.mock.deliver=deliver; else deliver();
        });
      };
      class FakeRecorder extends EventTarget {
        static isTypeSupported(type) { return type.startsWith("audio/webm"); }
        constructor(_stream,options) { super(); this.mimeType=options.mimeType; this.state="inactive"; }
        start() { this.state="recording"; queueMicrotask(()=>this.onstart?.()); }
        stop() {
          if (this.state==="inactive") return;
          this.state="inactive";
          queueMicrotask(()=>{
            this.ondataavailable?.({data:new Blob(["synthetic local clip"],{type:"audio/webm"})});
            this.onstop?.();
          });
        }
      }
      Object.defineProperty(window,"MediaRecorder",{value:FakeRecorder,configurable:true});
    });
    await page.goto(origin.href,{waitUntil:"domcontentloaded"});
    await page.locator('.astral-core[data-presence="idle"]').waitFor({timeout:12_000}).catch(async cause=>{
      throw Error("Hazır amblem görünmedi: "+JSON.stringify({body:(await page.locator("body").innerText()).slice(0,250),errors}),{cause});
    });
    const act=locator=>touch?locator.tap():locator.click();
    const utility=page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true});
    const group=page.getByRole("group",{name:"AURA ayarları ve araçları",exact:true});
    const crest=page.getByRole("button",{name:"AURA kısayolları",exact:true});
    const text=page.locator("#aura-text-panel");
    const open=page.getByRole("button",{name:"Yazı panelini aç",exact:true});
    const close=page.getByRole("button",{name:"Yazı panelini gizle",exact:true});
    const voice=page.getByRole("dialog");
    const mic=page.locator(".astral-capture-anchor");
    const stop=mic.getByRole("button");
    const starts=page.getByRole("group",{name:"Yerel mikrofon başlatma seçenekleri",exact:true});
    const checks=()=>page.evaluate(()=>[window.mock.requests,window.mock.releases]);
    assert.deepEqual((await page.locator(".astral-top").getByRole("button").allTextContents()).map(s=>s.trim()),["Ayarlar ve araçlar"]);
    assert.equal(await page.locator("[data-voice-session-status]").isVisible(),false);
    assert.equal(await text.isVisible(),false);
    assert.equal(await mic.count(),0);
    if (privacyLanes) {
      // Only a user action starts the software-origin recording stand-in.
      // CDP changes the visual viewport, not a mock measurement or layout.
      await act(open);
      await act(starts.getByRole("button",{name:"Mikrofon",exact:true}));
      await page.waitForFunction(()=>document.querySelector(".astral-capture-anchor")?.dataset.captureActive==="true");
      await act(close);
      assert.deepEqual(await checks(),[1,0]);
      const cdp=await page.context().newCDPSession(page);
      if (workshopPrivacy) {
        const panel = page.getByRole("group",{name:"Amblem görünümü ayarları",exact:true});
        const entry = page.getByRole("button",{name:"Amblem görünümünü değiştir",exact:true});
        const apply = panel.getByRole("button",{name:"Görünümü uygula",exact:true});
        const night = panel.getByRole("radio",{name:"Gece",exact:true});
        const motion = panel.getByRole("button",{name:"Hareket",exact:true});
        const shapes = panel.getByRole("button",{name:"Biçim",exact:true});
        const horizon = panel.getByRole("radio",{name:"Ufuk",exact:true});
        const surfaces = panel.getByRole("button",{name:"Yüzey",exact:true});
        const say = page.locator(".crest-appearance-notice");
        const startingAppearance = await page.locator(".astral-core").getAttribute("data-appearance");
        const openChoices = async () => {
          await crest.focus();
          await page.keyboard.press("Enter");
          await entry.waitFor();
          await entry.press("Enter");
          await panel.waitFor();
        };
        const frame = async () => page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const applyMediaScale = async scale => {
          await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:scale});
          await page.waitForFunction(value=>Math.abs(window.visualViewport.scale-value)<.01,scale);
          await frame();
        };
        const checkSoleStop = async () => {
          assert.equal(await stop.count(),1);
          await stop.waitFor();
          assert.equal(await stop.evaluate(el=>{
            const b=el.getBoundingClientRect(),v=window.visualViewport;
            const x=(b.right+b.left)/2,y=(b.top+b.bottom)/2;
            return x>v.offsetLeft && x<v.offsetLeft+v.width && y>v.offsetTop
              && y<v.offsetTop+v.height && el.contains(document.elementFromPoint(x,y));
          }),true,"the only Stop remains a native hit target");
          assert.deepEqual(await checks(),[1,0]);
          assert.deepEqual(posts,[]);
        };
        await openChoices();
        await night.check();
        assert.equal(await night.isChecked(),true);
        assert.equal(await apply.getAttribute("aria-disabled"),"false");
        await shapes.press("Enter");
        await horizon.check();
        assert.equal(await horizon.isChecked(),true);
        await motion.press("Enter");
        const quiet = panel.getByRole("radio",{name:"Odak",exact:true});
        await quiet.check();
        assert.equal(await quiet.isChecked(),true);
        await applyMediaScale(3.75);
        await panel.waitFor({state:"hidden"});
        assert.equal(await crest.getAttribute("aria-expanded"),"false");
        assert.equal(await page.locator(".astral-core").getAttribute("data-appearance"),startingAppearance);
        await checkSoleStop();
        const notice=await say.textContent();
        if (stockWorkshop) assert.doesNotMatch(notice,/taslağı duruyor/u);
        else assert.match(notice,/taslağı duruyor/u);
        await applyMediaScale(1);
        assert.equal(await panel.isVisible(),false,"resize never opens the workshop automatically");
        await crest.press("Enter");
        await entry.waitFor();
        assert.equal(await panel.isVisible(),false,"opening shortcuts is not consent to reopen the workshop");
        await entry.press("Enter");
        await panel.waitFor();
        const restoredMotion = await motion.getAttribute("aria-pressed");
        if (!stockWorkshop) {
          assert.equal(restoredMotion,"true","resumed workshop returns to the last section");
          assert.equal(await quiet.isChecked(),true,"motion preference also remains a draft");
        }
        else assert.equal(restoredMotion,"false","stock falls back to default section after forced closure");
        await shapes.press("Enter");
        assert.equal(await horizon.isChecked(),!stockWorkshop,"shape selection changes only in the resumed draft");
        await surfaces.press("Enter");
        if (stockWorkshop) {
          assert.equal(await night.isChecked(),false,"stock drops unapplied draft when Stop needs the lane");
          assert.equal(await apply.getAttribute("aria-disabled"),"true");
        } else {
          assert.equal(await night.isChecked(),true,"explicit reopening restores the unapplied selection");
          assert.equal(await apply.getAttribute("aria-disabled"),"false");
          await page.keyboard.press("Escape");
          await panel.waitFor({state:"hidden"});
          await entry.press("Enter");
          await panel.waitFor();
          assert.equal(await night.isChecked(),false,"deliberate Escape still discards the unapplied draft");
          assert.equal(await apply.getAttribute("aria-disabled"),"true");
        }
        assert.equal(await page.locator(".astral-core").getAttribute("data-appearance"),startingAppearance);
        await stop.focus();
        await page.keyboard.press("Enter");
        await page.waitForFunction(()=>window.mock.releases===1);
        await mic.waitFor({state:"detached"});
        assert.deepEqual(await checks(),[1,1]);
        assert.deepEqual(external,[]);
        assert.deepEqual(errors,[]);
        assert.ok(posts.length<=1 && posts.every(path=>path==="/api/speech/transcribe"));
        console.log(stockWorkshop ? "STOCK 390: native zoom hides workshop for the sole Stop and loses unapplied draft" : "PASS 390: native zoom leaves sole Stop reachable; explicit workshop reopen recovers unapplied draft, Escape discards it");
        continue;
      }
      const opener=crestPrivacy?crest:utility;
      if (focusedPrivacy) {
        await opener.focus();
        await page.keyboard.press("Enter");
        await page.keyboard.press("Tab");
        const entry=group.getByRole("button",{name:"Sesli sohbet",exact:true});
        assert.equal(await entry.evaluate(node=>document.activeElement===node),true);
        assert.equal(await group.isVisible(),true);
        // Keep focus on the actual menu action across native pinch zoom.
        // Do not programmatically scroll/focus after the zoom.
        await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:3.75});
      } else {
        await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:3.75});
        await opener.focus();
        await opener.evaluate(node=>node.scrollIntoView({block:"start",inline:"center",behavior:"instant"}));
        await page.keyboard.press("Enter");
      }
      const sample=()=>page.evaluate(crestMode=>{
        const v=visualViewport, box=document.querySelector(crestMode?".crest-links":".astral-home-utility");
        const stop=document.querySelector(".astral-capture-stop");
        const action=box.querySelector(crestMode?".crest-shortcut-first button":"section button");
        const x=v.offsetLeft,y=v.offsetTop,r=x+v.width,b=y+v.height;
        const bounds=element=>element?.getBoundingClientRect();
        const hits=element=>{
          if (!element) return false;
          const p=bounds(element),cx=(p.left+p.right)/2,cy=(p.top+p.bottom)/2;
          const hit=document.elementFromPoint(cx,cy);
          return cx>x&&cx<r&&cy>y&&cy<b&&element.contains(hit);
        };
        const a=bounds(box),m=bounds(stop);
        return {height:a.height,width:a.width, menuBox:[a.left,a.top,a.right,a.bottom], stopBox:[m.left,m.top,m.right,m.bottom],
          viewport:[x,y,r,b], hidden:box.hidden, scale:v.scale, layout:innerWidth, stopCount:document.querySelectorAll(".astral-capture-stop").length,
          noOverlap:a.right<=m.left || a.left>=m.right || a.bottom<=m.top || a.top>=m.bottom,
          complete:a.left>=x-1&&a.right<=r+1&&a.top>=y-1&&a.bottom<=b+1, canChoose:hits(action), canStop:hits(stop)};
      },crestPrivacy);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      if (width===390) {
        const small=await sample();
        assert.equal(small.hidden,true,"no viable column in the narrow visual viewport");
        assert.equal(small.canStop,true,"no-space fallback cannot obscure Stop");
        if (!baselinePrivacy) {
          const note=crestPrivacy?page.locator(".crest-appearance-notice"):page.locator(".astral-utilities").getByRole("status");
          assert.equal((await note.textContent()).trim(), (crestPrivacy?"Kısayolları":"Ayarları")+" açmak için görünümü küçültüp tekrar dene.");
          assert.ok((await opener.getAttribute("aria-describedby")).split(" ").includes(await note.getAttribute("id")));
          assert.equal(await opener.getAttribute("aria-expanded"),"false");
        }
        if (focusedPrivacy) {
          const active=await stop.evaluate(node=>document.activeElement===node);
          assert.equal(active,true,"after the focused menu is removed at zoom, keyboard can reach the visible sole Stop");
          assert.equal(small.stopCount,1);
          assert.deepEqual(await checks(),[1,0],"focus must not stop or restart capture");
          assert.deepEqual(posts,[],"automatic focus must not send captured data");
        } else await stop.focus();
        await page.keyboard.press("Enter");
        await page.waitForFunction(()=>window.mock.releases===1);
        assert.equal(await mic.count(),0);
        assert.equal(await text.isVisible(),false);
        if (focusedPrivacy) {
          assert.deepEqual(await checks(),[1,1]);
          assert.deepEqual(errors,[]);
          assert.deepEqual(external,[]);
          assert.ok(posts.length<=1 && posts.every(path=>path==="/api/speech/transcribe"),
            "Enter may submit only the one recorded take for local text review, never a response or task");
          console.log("PASS 390: zoom dismisses focused menu and transfers focus to visible sole Stop without panning or activating it");
        }
        if (!baselinePrivacy) console.log("PASS 390: no usable settings lane; one reachable Stop releases one synthetic track");
        continue;
      }
      const placed=await sample();
      assert.equal(placed.scale,3.75);
      assert.equal(placed.layout,width);
      assert.equal(placed.stopCount,1);
      assert.equal(placed.canStop,true);
      if (baselinePrivacy) {
        assert.ok(placed.height<44&&!placed.canChoose,JSON.stringify(placed));
        console.log(`STOCK ${width}: real viewport leaves settings action unreachable (${Math.round(placed.height)} px), Stop still owns capture`);
        continue;
      }
      assert.equal(placed.hidden,false);
      assert.ok(placed.height>=54&&placed.width>=150,JSON.stringify(placed));
      assert.ok(placed.complete&&placed.noOverlap&&placed.canChoose,JSON.stringify(placed));
      await page.keyboard.press("Tab");
      const entry=crestPrivacy?page.locator(".crest-shortcut-first").getByRole("button",{name:"Yazı alanına git",exact:true}):group.getByRole("button",{name:"Sesli sohbet",exact:true});
      assert.equal(await entry.evaluate(el=>document.activeElement===el),true);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal((await sample()).canChoose,true);
      await page.keyboard.press("Escape");
      await (crestPrivacy?page.locator(".crest-links"):group).waitFor({state:"hidden"});
      assert.equal(await opener.evaluate(el=>document.activeElement===el),true);
      assert.deepEqual(await checks(),[1,0],"opening or closing the compact tools never starts or stops capture");
      await stop.focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction(()=>window.mock.releases===1);
      await mic.waitFor({state:"detached"});
      assert.deepEqual(await checks(),[1,1]);
      assert.equal(await text.isVisible(),false);
      assert.deepEqual(external,[]);
      assert.deepEqual(errors,[]);
      console.log(`PASS ${width}: native ${crestPrivacy?"crest":"utility"} side lane fits keyboard action beside sole Stop; no extra track or automatic writer`);
      continue;
    }
    const originalCrest=await crest.boundingBox();
    if (touch) await utility.tap(); else { await utility.focus(); await page.keyboard.press("Enter"); }
    const bounds=await group.boundingBox();
    assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width+1&&bounds.y+bounds.height<=height+1);
    assert.deepEqual(await crest.boundingBox(),originalCrest);
    if (!touch) {
      await page.keyboard.press("Tab");
      assert.equal(await group.getByRole("button",{name:"Sesli sohbet",exact:true}).evaluate(node=>document.activeElement===node),true);
      await page.keyboard.press("Escape");
      assert.equal(await utility.evaluate(node=>document.activeElement===node),true);
      await page.keyboard.press("Enter");
    }
    await act(group.getByRole("button",{name:"Sesli sohbet",exact:true}));
    await voice.waitFor();
    assert.equal(await voice.getByRole("tab",{name:"Sohbet ve ses",exact:true}).getAttribute("aria-selected"),"true");
    const mute=voice.getByRole("button",{name:"Yanıt sesi",exact:true});
    await act(mute);
    assert.equal(await mute.getAttribute("aria-pressed"),"false");
    assert.deepEqual(await checks(),[0,0],"opening settings and muting output never request media");
    await act(voice.getByRole("button",{name:"Kapat",exact:true}));
    await page.waitForFunction(()=>document.activeElement?.classList.contains("astral-home-utility-toggle"));
    assert.equal(await group.isVisible(),false);
    if (width>=390) {
      await act(utility); await act(crest);
      assert.equal(await group.isVisible(),false,"utility must not cover the separately operable crest");
      await act(page.getByRole("button",{name:"Yazı alanına git",exact:true}));
      await text.getByRole("textbox",{name:"AURA sohbet mesajı",exact:true}).focus();
      await page.keyboard.press("Escape");
      assert.equal(await crest.evaluate(node=>document.activeElement===node),true,"return to the actual persistent crest opener");
      await act(utility);
      await act(group.getByRole("button",{name:"Yetenek merkezi",exact:true}));
      assert.equal(await page.getByRole("heading",{name:"YETENEK VE ARAÇ MERKEZİ"}).evaluate(node=>document.activeElement===node),true);
      await act(utility);
      await act(group.getByRole("button",{name:"Ana ekran",exact:true}));
      assert.equal(await utility.evaluate(node=>document.activeElement===node),true);
    }
    await act(open);
    const draft=text.getByRole("textbox",{name:"AURA sohbet mesajı",exact:true});
    await draft.fill("Yerel taslak");
    await page.keyboard.press("Escape");
    await act(open);
    assert.equal(await draft.inputValue(),"Yerel taslak");
    await act(close);
    assert.equal(await text.isVisible(),false);
    assert.deepEqual(await checks(),[0,0]);

    if (width===390) {
      const session=await page.context().newCDPSession(page);
      const zoom=scale=>session.send("Emulation.setPageScaleFactor",{pageScaleFactor:scale});
      const start=async(label)=>{ await act(open); await act(starts.getByRole("button",{name:label,exact:true})); };
      const ready=async(active)=>{
        await page.waitForFunction(value=>document.querySelector(".astral-capture-anchor")?.dataset.captureActive===value,String(active));
        assert.equal(await mic.getByRole("status").innerText(),active?"Mikrofon açık":"Mikrofon hazırlanıyor");
        await act(close);
        assert.equal(await text.isVisible(),false);
        assert.equal(await stop.count(),1);
      };
      const dock=async(label)=>{
        await zoom(2.35);
        await page.waitForFunction(()=>window.visualViewport.scale>2&&document.querySelector(".astral-capture-anchor")?.dataset.floating==="true");
        const button=await stop.elementHandle();
        await page.waitForFunction(node=>{
          const r=node.getBoundingClientRect(),v=window.visualViewport,hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
          return r.left>=v.offsetLeft-1&&r.right<=v.offsetLeft+v.width+1&&r.top>=v.offsetTop-1&&r.bottom<=v.offsetTop+v.height+1&&(node===hit||node.contains(hit));
        },button);
        assert.equal(await stop.getAttribute("aria-label"),label);
      };
      const resetZoom=async()=>{ await zoom(1); await page.waitForFunction(()=>window.visualViewport.scale===1); };
      const openDocuments=async()=>{
        await act(utility);
        await act(group.getByRole("button",{name:"Belgeler",exact:true}));
        await voice.waitFor();
        assert.equal(await mic.count(),1);
        assert.equal(await voice.locator(".astral-capture-stop").count(),1,"the only persistent stop must be inside the modal");
      };
      const closeDocuments=async()=>{
        await page.keyboard.press("Escape");
        await voice.waitFor({state:"detached"});
        await resetZoom();
      };
      await page.evaluate(()=>window.mock.hold=true);
      await start("Mikrofon"); await ready(false);
      assert.deepEqual(await checks(),[1,0]);
      await openDocuments();
      await dock("Mikrofon açılışını iptal et"); await act(stop);
      await mic.waitFor({state:"detached"});
      await page.evaluate(()=>{window.mock.hold=false;window.mock.deliver();});
      await page.waitForFunction(()=>window.mock.releases===1);
      assert.deepEqual(posts,[]);
      await closeDocuments();

      await start("Mikrofon"); await ready(true);
      await openDocuments();
      await dock("Durdur"); await stop.focus(); await page.keyboard.press("Enter");
      await page.waitForFunction(()=>window.mock.releases===2);
      await mic.waitFor({state:"detached"});
      await closeDocuments();
      await start("Sürekli dinle"); await ready(true);
      await dock("Dinlemeyi kapat"); await act(stop);
      await page.waitForFunction(()=>window.mock.releases===3);
      await mic.waitFor({state:"detached"});
      assert.deepEqual(await checks(),[3,3]);
      assert.equal(await page.evaluate(()=>window.mock.tracks.every(track=>track.readyState==="ended")),true);
      assert.ok(posts.length<=1,"continuous silence and cancelled permission do not submit audio");
    }
    if (width === 390 || width === 568) {
      // The visible writer already owns the opposite mode when the reviewed
      // transcript is accepted. Focus must follow the selected destination.
      const viewportSession = await page.context().newCDPSession(page);
      await viewportSession.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
      await page.waitForFunction(() => window.visualViewport.scale === 1);
      await viewportSession.detach();
      const destinations = ["Görev / 3B", "Sohbet"];
      const textbox = title => text.getByRole("textbox", { name: title, exact: true });
      const taskBox = textbox("AURA görev taslağı");
      const chatBox = textbox("AURA sohbet mesajı");
      const previousChat = "https://example.invalid/sakla";
      const previousTask = "Raf genişliğini 40 santimetre yap";
      const review = page.getByRole("region", { name: "Ses metnini incele", exact: true });
      const discardPrevious = review.getByRole("button", { name: "Ses metnini bırak", exact: true });
      if (await discardPrevious.isVisible()) {
        await discardPrevious.focus();
        await page.keyboard.press("Enter");
        await review.waitFor({ state: "hidden" });
      }
      await open.focus();
      await page.keyboard.press("Enter");
      await chatBox.fill(previousChat);
      await act(text.getByRole("button", { name: destinations[0], exact: true }));
      await taskBox.fill(previousTask);
      async function reviewInto(button, destination) {
        const before = await checks();
        const previousPosts = posts.length;
        await act(starts.getByRole("button", { name: "Mikrofon", exact: true }));
        await page.waitForFunction(() => document.querySelector(".astral-capture-anchor")?.dataset.captureActive === "true");
        await act(stop);
        const into = review.getByRole("button", { name: button, exact: true });
        await into.focus();
        await page.keyboard.press("Enter");
        await review.waitFor({ state: "hidden" });
        assert.equal(await destination.evaluate(el => document.activeElement === el), true,
          "focus must be committed to the visible destination rather than the old editor");
        assert.deepEqual(await checks(), [before[0]+1, before[1]+1]);
        assert.deepEqual(posts.slice(previousPosts), ["/api/speech/transcribe"]);
      }
      await reviewInto("Sohbete ekle", chatBox);
      assert.equal(await chatBox.inputValue(), previousChat + " Yerel test kaydı");
      await reviewInto("Görev taslağına ekle", taskBox);
      assert.equal(await taskBox.inputValue(), previousTask + " Yerel test kaydı");
      await act(text.getByRole("button", { name: destinations[1], exact: true }));
      assert.equal(await chatBox.inputValue(), previousChat + " Yerel test kaydı");
      await act(close);
    }
    assert.equal(await text.isVisible(),false);
    assert.deepEqual(external,[]);
    assert.deepEqual(errors,[]);
    console.log(`PASS quiet home ${width}×${height}${width===390?" and all three synthetic legacy release paths at 2.35×":""}`);
  } finally { await browser.close(); }
}
