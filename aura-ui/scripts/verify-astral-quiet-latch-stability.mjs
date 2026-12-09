import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const executablePath = process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath();
const unsafe = new Set(["--disable-web-security","--disable-site-isolation-trials","--allow-running-insecure-content","--single-process"]);
const browserArgs = runtime?.args.filter(arg => !unsafe.has(arg.split("=")[0]));
const evidence = process.env.AURA_EVIDENCE_DIR;

for (const [width,height,touch] of [[1280,800,false],[390,760,true],[320,460,true]]) {
  const browser = await chromium.launch({ executablePath,args:browserArgs });
  try {
    const page = await browser.newPage({ viewport:{ width,height },hasTouch:touch });
    await page.emulateMedia({ reducedMotion:"reduce",forcedColors:touch?"active":"none" });
    const violations = [];
    let release, releaseTask, replies = 0;
    page.on("pageerror",error => violations.push(error.message));
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected native device request"); };
    });
    await page.route("**/*",route => {
      const request=route.request(), url=new URL(request.url());
      if (url.origin !== origin.origin) { violations.push(url.origin); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname==="/api/health") return route.fulfill({ json:{ status:"healthy",components:{} } });
      if (url.pathname.endsWith("/contract")) return route.fulfill({ json:{ contract_version:1 } });
      if (url.pathname==="/api/assistant/respond/stream" && request.method()==="POST") {
        replies++;
        return new Promise(resolve => {
          release = () => resolve(route.fulfill({
            contentType:"application/x-ndjson", body:'{"delta":"Kısa yerel deneme tamamlandı."}\n{"done":true}\n',
          }));
        });
      }
      if (url.pathname==="/api/tasks/plan" && request.method()==="POST") {
        return new Promise(resolve => { releaseTask = () => resolve(route.fulfill({ status:503, json:{} })); });
      }
      if (request.method()!=="GET") violations.push(request.method()+" "+url.pathname);
      return route.fulfill({ status:503,json:{} });
    });
    await page.goto(origin.href,{ waitUntil:"domcontentloaded" });
    const button = name => page.getByRole("button",{ name,exact:true });
    const activate = async target => {
      if (touch) await target.tap();
      else { await target.focus(); await page.keyboard.press("Enter"); }
    };
    const latch=button("Yazı panelini aç");
    const writer=page.locator("#aura-text-panel");
    const footer=page.locator(".astral-bottom");
    const status=footer.locator("[data-voice-session-status]");
    const crestStatus=page.locator(".crest-status-primary");
    const author=writer.getByRole("textbox",{ name:"AURA sohbet mesajı",exact:true });
    const idle=page.locator('.astral-core[data-presence="idle"]');
    const active=page.locator('.astral-core[data-presence="processing"]');
    const geometry=()=>latch.evaluate(node => {
      const box=node.getBoundingClientRect();
      const session=document.querySelector("[data-voice-session-status]").getBoundingClientRect();
      const emblem=document.querySelector(".crest-label").getBoundingClientRect();
      return {
        latch:[box.x,box.y,box.width,box.height],
        status:[session.y,session.height],
        badge:[emblem.y,emblem.height],
      };
    });
    const save = async name => {
      if (!evidence) return;
      await mkdir(evidence,{ recursive:true });
      await page.screenshot({path:join(evidence,width+"-"+name+".png")});
    };
    await idle.waitFor();
    assert.equal(await writer.isVisible(),false);
    await activate(button("Ayarlar ve araçlar"));
    await activate(button("Sesli sohbet"));
    const dialog=page.getByRole("dialog");
    const output=dialog.getByRole("button",{ name:"Yanıt sesi",exact:true });
    if (await output.getAttribute("aria-pressed")==="true") await activate(output);
    assert.equal(await output.getAttribute("aria-pressed"),"false");
    await activate(dialog.getByRole("button",{ name:"Kapat",exact:true }));

    async function send(text) {
      await author.fill(text);
      await activate(button("Sohbeti gönder"));
      await active.waitFor();
      await activate(button("Yazıyı gizle"));
      await status.waitFor({state:"hidden"});
      assert.equal(await writer.isVisible(),false);
    }
    await activate(latch);
    await activate(writer.getByRole("button",{ name:"Görev / 3B",exact:true }));
    await writer.getByRole("textbox",{ name:"AURA görev taslağı",exact:true }).fill("https://example.invalid/sahne");
    await activate(writer.getByRole("button",{ name:"Sohbet",exact:true }));
    // A real first turn also moves the mocked app out of its voice mute
    // notice, which otherwise may be an error state before any turn.
    await send("İlk yerel deneme.");
    await release();
    await idle.waitFor();
    await status.waitFor({state:"hidden"});

    const neutral=await geometry();
    const [x,y,w,h]=neutral.latch;
    assert.ok(h>=44 && y+h<=height);
    assert.ok(neutral.badge[0]+neutral.badge[1]<=y-8);
    await save("idle");
    await activate(latch);
    await send("İkinci yerel deneme.");
    const working=await geometry();
    assert.deepEqual(working.latch,neutral.latch,"a reply must not move the known writing target");
    assert.equal(working.status[1],0,"the quiet writer does not duplicate reply status");
    assert.ok(working.badge[0]+working.badge[1]<=y-8,"the actual crest status remains visible and clear of the latch");
    assert.equal(await page.locator('.astral-activity-badge[data-mode="answering"]').isVisible(),false);
    assert.equal(await crestStatus.innerText(),"İşliyor");
    await save("processing");
    assert.equal(await page.evaluate(([px,py])=>document.elementFromPoint(px,py)?.closest("button")?.classList.contains("astral-composer-toggle"),[x+w/2,y+h-6]),true,
      "the parked lower-edge coordinate is still the actual browser touch target");
    assert.equal(await latch.evaluate(node=>document.activeElement===node),true);
    await release();
    await idle.waitFor();
    await status.waitFor({state:"hidden"});
    assert.deepEqual((await geometry()).latch,neutral.latch);
    assert.equal(await latch.evaluate(node=>document.activeElement===node),true);
    if (touch) await page.touchscreen.tap(x+w/2,y+h-6);
    else await page.keyboard.press("Enter");
    await writer.waitFor();
    await activate(writer.getByRole("button",{ name:"Görev / 3B",exact:true }));
    assert.equal(await writer.getByRole("textbox",{ name:"AURA görev taslağı",exact:true }).inputValue(),"https://example.invalid/sahne");
    // A real held task is independent of the voice-only simplification.
    // Its substantive planning status must still be readable with the writer closed.
    await writer.getByRole("textbox",{ name:"AURA görev taslağı",exact:true }).fill("Bir yerel not taslağı oluştur.");
    const planning = page.waitForRequest(request => new URL(request.url()).pathname === "/api/tasks/plan");
    await activate(writer.getByRole("button",{ name:"Görevi gönder",exact:true }));
    await planning;
    await activate(button("Yazıyı gizle"));
    await writer.waitFor({state:"hidden"});
    const task = page.locator('.astral-activity-badge[data-mode="planning"]');
    assert.equal(await task.innerText(),"Görev planlanıyor");
    assert.match(await status.innerText(), /PLANLANIYOR/);
    assert.doesNotMatch(await status.innerText(), /BEKLEMEDE/);
    await releaseTask();
    await page.getByRole("alert").waitFor();
    assert.equal(replies,2);
    assert.deepEqual(violations,[]);
    console.log(`PASS ${width}×${height}: unchanged latch ${x},${y}; truthful activity, parked hit and saved draft`);
  } finally { await browser.close(); }
}
