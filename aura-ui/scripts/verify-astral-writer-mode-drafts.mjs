/** Real Chromium writer actions; only local fixture health is accepted. */
import assert from "node:assert/strict";

const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
assert.equal(origin.protocol,"http:");
assert.equal(origin.hostname,"127.0.0.1");
const stock = process.argv.includes("--baseline");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const browser = await chromium.launch({
  executablePath:process.env.AURA_BROWSER_EXECUTABLE,
  args:["--no-sandbox","--disable-background-networking"],
});
try {
  for (const [width,height,touch] of [[390,760,true],[1280,800,false]]) {
    const page=await browser.newPage({viewport:{width,height},hasTouch:touch});
    await page.emulateMedia({reducedMotion:"reduce",forcedColors:touch?"active":"none"});
    const errors=[], denied=[];
    page.on("pageerror",error=>errors.push(error.message));
    await page.addInitScript(()=>{
      window.writerCaptureCalls=0;
      for(const name of ["getUserMedia","getDisplayMedia"]){
        navigator.mediaDevices[name]=()=>{window.writerCaptureCalls++;throw Error("Writer modes must never request a device");};
      }
    });
    await page.route("**/*",route=>{
      const req=route.request(), url=new URL(req.url());
      if(url.origin!==origin.origin || req.method()!=="GET") {
        denied.push(req.method()+" "+url.pathname);
        return route.abort();
      }
      if(url.pathname==="/api/health")return route.fulfill({json:{status:"healthy",components:{}}});
      if(url.pathname.endsWith("/contract"))return route.fulfill({json:{contract_version:1}});
      if(url.pathname.startsWith("/api/"))return route.fulfill({status:503,json:{}});
      return route.continue();
    });
    await page.goto(origin.href,{waitUntil:"domcontentloaded"});
    await page.locator('.astral-core[data-presence="idle"]').waitFor();
    const button=name=>page.getByRole("button",{name,exact:true});
    const latch=button("Yazı panelini aç");
    const writer=page.locator("#aura-text-panel");
    const chat=button("Sohbet"), task=button("Görev / 3B");
    const chatEdit=page.getByRole("textbox",{name:"AURA sohbet mesajı",exact:true});
    const taskEdit=page.getByRole("textbox",{name:"AURA görev taslağı",exact:true});
    const badge=mode=>mode.locator(".astral-writer-draft-marker");
    const press=async (target,key)=>{await target.press(key);};
    const focused=target=>target.evaluate(el=>document.activeElement===el);
    const selected=(btn)=>btn.getAttribute("aria-pressed");
    async function checkBadge(btn, expected){
      assert.equal(await badge(btn).isVisible(),expected);
      if(!expected)return;
      assert.equal(await badge(btn).textContent(),"Taslak");
      assert.equal(await badge(btn).getAttribute("aria-hidden"),"true");
      assert.equal(await btn.evaluate(el=>{
        const id=el.getAttribute("aria-describedby");
        return id && el.ownerDocument.getElementById(id)?.textContent;
      }), btn===chat?"Gönderilmemiş sohbet taslağı var.":"Gönderilmemiş görev taslağı var.");
    }
    const chatDraft="Düzenlenebilir not: https://ornek.test/sahne";
    const taskDraft="Küçük modern mavi ev";
    assert.equal(await writer.isVisible(),false);
    if(touch)await latch.tap();else await latch.click();
    await chatEdit.waitFor();
    assert.equal(await badge(chat).count(),0);
    assert.equal(await badge(task).count(),0);
    await chatEdit.fill(chatDraft);
    await press(chatEdit,"Control+Home");
    await press(chatEdit,"ArrowRight");
    assert.equal(await chatEdit.evaluate(el=>el.selectionStart),1,"editor arrow remains a caret key");
    assert.equal(await selected(chat),"true");
    if(touch)await task.tap();else await task.click();
    await taskEdit.fill(taskDraft);
    await chat.click();
    assert.equal(await chatEdit.inputValue(),chatDraft);
    assert.equal(await chatEdit.evaluate(el=>el.selectionStart),1,"independent editor caret survives mode changes");
    if(stock) {
      await checkBadge(chat,false);
      await checkBadge(task,false);
      await press(chat,"ArrowRight");
      assert.equal(await selected(chat),"true","stock does not support group-scoped arrow mode change");
      assert.equal(await focused(chat),true);
      console.log(`STOCK ${width}: both unsent drafts lack a mode marker; ArrowRight leaves chat selected`);
    } else {
      await checkBadge(chat,true);
      await checkBadge(task,true);
      await press(chat,"Control+ArrowRight");
      assert.equal(await selected(chat),"true","modifier chord not consumed");
      await press(chat,"ArrowRight");
      assert.equal(await focused(task),true);
      assert.equal(await selected(task),"true");
      assert.equal(await taskEdit.inputValue(),taskDraft);
      await press(task,"ArrowLeft");
      assert.equal(await focused(chat),true);
      assert.equal(await selected(chat),"true");
      assert.equal(await chatEdit.evaluate(el=>el.selectionStart),1);
      await press(chat,"End");
      assert.equal(await focused(task),true);
      assert.equal(await selected(task),"true");
      await press(task,"Home");
      assert.equal(await focused(chat),true);
      assert.equal(await selected(chat),"true");
      await press(chat,"End");
      await taskEdit.fill("");
      await checkBadge(task,false);
      await checkBadge(chat,true);
      await press(taskEdit,"Escape");
      await writer.waitFor({state:"hidden"});
      assert.equal(await focused(latch),true,"close returns focus to text latch");
      assert.equal(await badge(chat).isVisible(),false,"hidden writer exposes neither draft mark nor content");
      await latch.press("Enter");
      await taskEdit.waitFor();
      assert.equal(await taskEdit.inputValue(),"");
      await press(task,"Home");
      assert.equal(await chatEdit.inputValue(),chatDraft);
      await checkBadge(chat,true);
      console.log(`PASS ${width}: distinct draft badges and scoped keyboard modes retain both text buffers and caret; no submit or mic`);
    }
    assert.equal(await page.evaluate(()=>window.writerCaptureCalls),0);
    assert.deepEqual(errors,[]);
    assert.deepEqual(denied,[]);
    await page.close();
  }
} finally {
  await browser.close();
}
