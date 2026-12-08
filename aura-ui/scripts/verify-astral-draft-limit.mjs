import assert from "node:assert/strict";
const origin=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if (origin.protocol!=="http:"||origin.hostname!=="127.0.0.1") throw Error("Run only against the launchable loopback production preview.");
const { chromium }=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const runtime=process.env.AURA_TEST_CHROMIUM_MODULE?(await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default:null;

for (const [width,height,touch] of [[568,320,false],[390,760,true]]) {
  const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE||await runtime?.executablePath(),args:runtime?.args,headless:true});
  try {
    const page=await browser.newPage({viewport:{width,height},hasTouch:touch,permissions:["clipboard-read","clipboard-write"]});
    await page.emulateMedia({reducedMotion:"reduce"});
    const external=[],writes=[],errors=[];
    await page.route("**/*",route=>{
      const req=route.request(), url=new URL(req.url());
      if (url.origin!==origin.origin) { external.push(url.origin); return route.abort(); }
      if (url.pathname.endsWith("/health")) return route.fulfill({json:{status:"healthy",components:{}}});
      if (url.pathname.endsWith("/contract")) return route.fulfill({json:{contract_version:1}});
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (req.method()!=="GET") writes.push({path:url.pathname,body:req.postData()});
      if (url.pathname.endsWith("/assistant/respond/stream")) return route.fulfill({
        contentType:"application/x-ndjson",body:'{"delta":"Sınır denendi."}\n{"done":true}\n',
      });
      if (url.pathname.endsWith("/assistant/respond")) return route.fulfill({json:{text:"Sınır denendi."}});
      return route.fulfill({status:503,json:{}});
    });
    page.on("pageerror",error=>errors.push(error.message));
    await page.addInitScript(()=>{
      window.mockRequests=0;
      navigator.mediaDevices.getUserMedia=()=>{ window.mockRequests++; throw Error("unexpected capture"); };
    });
    await page.goto(origin.href,{waitUntil:"domcontentloaded"});
    const act=locator=>touch?locator.tap():locator.click();
    const opener=page.getByRole("button",{name:"Yazı panelini aç",exact:true});
    const panel=page.locator("#aura-text-panel");
    const chat=panel.getByRole("textbox",{name:"AURA sohbet mesajı",exact:true});
    const status=panel.locator(".astral-command-editor:not([hidden]) .astral-draft-notice");
    const send=panel.getByRole("button",{name:"Sohbeti gönder",exact:true});
    await act(opener);
    const switchTo=name=>act(panel.getByRole("button",{name,exact:true}));
    const pasted=" https://example.invalid/mobil?son=KORUNMALI";
    const intro="Şu bağlantıya bak:";
    await chat.focus();
    await page.keyboard.insertText(intro);
    await page.evaluate(value=>navigator.clipboard.writeText(value),pasted);
    await page.keyboard.press("Control+v");
    assert.equal(await chat.inputValue(),intro+pasted,"real Chromium clipboard insertion");
    await switchTo("Görev / 3B");
    assert.equal(await panel.getByRole("textbox").count(),1,"only the active editor is exposed");
    await switchTo("Sohbet");
    await chat.focus();
    await page.keyboard.press("Control+z");
    assert.equal(await chat.inputValue(),intro,"visiting the other mode must not lose native paste undo");
    await page.keyboard.press("Control+Shift+z");
    assert.equal(await chat.inputValue(),intro+pasted,"native redo must restore the exact link");
    await chat.fill("");
    const long="https://example.invalid/tetkik?imza="+"a".repeat(4100)+"&son=KORUNMALI";
    await chat.focus();
    await page.keyboard.insertText(long);
    assert.equal(await chat.inputValue(),long);
    assert.equal(await chat.getAttribute("aria-invalid"),"true");
    assert.ok((await chat.getAttribute("aria-describedby")).includes(await status.getAttribute("id")));
    assert.match(await status.innerText(),/4\.000 karakter/);
    assert.equal(await send.isDisabled(),true);
    await page.keyboard.press("Enter");
    await chat.evaluate(node=>node.form.requestSubmit());
    assert.equal(await chat.inputValue(),long);
    assert.deepEqual(writes,[]);

    await page.keyboard.press("Escape");
    assert.equal(await panel.isVisible(),false);
    await act(opener);
    assert.equal(await chat.inputValue(),long,"closing the quiet drawer cannot truncate the draft");
    await chat.evaluate(node=>node.setSelectionRange(3,8));
    const blocked=await chat.evaluate(node=>{
      const data=new DataTransfer();
      data.setData("text/plain","X".repeat(16001));
      return !node.dispatchEvent(new ClipboardEvent("paste",{clipboardData:data,cancelable:true,bubbles:true}));
    });
    assert.equal(blocked,true);
    assert.equal(await chat.inputValue(),long);
    assert.deepEqual(await chat.evaluate(node=>[node.selectionStart,node.selectionEnd]),[3,8]);
    assert.match(await status.innerText(),/Önceki taslak değişmedi/);
    await act(panel.getByRole("button",{name:"Görev / 3B",exact:true}));
    const task=panel.getByRole("textbox",{name:"AURA görev taslağı",exact:true});
    await task.fill("x".repeat(4001));
    assert.equal(await panel.getByRole("button",{name:"Görevi gönder",exact:true}).isDisabled(),true);
    await task.evaluate(node=>node.form.requestSubmit());
    assert.equal((await task.inputValue()).length,4001);
    assert.deepEqual(writes,[],"the form-level limit prevents invalid task dispatch as well");
    await act(panel.getByRole("button",{name:"Sohbet",exact:true}));
    assert.equal(await chat.inputValue(),long);
    await page.emulateMedia({forcedColors:"active",reducedMotion:"reduce"});
    const focusStyle=await chat.evaluate(node=>getComputedStyle(node).outlineStyle);
    assert.notEqual(focusStyle,"none");
    const feedback=await status.boundingBox();
    assert.ok(feedback.width<=width&&feedback.x>=0);
    const boundary="ç".repeat(3990)+"SON_SIG_UI";
    assert.equal(boundary.length,4000);
    await chat.fill(boundary);
    assert.equal(await chat.getAttribute("aria-invalid"),null);
    assert.equal(await send.isEnabled(),true);
    await chat.focus();
    const sent=page.waitForRequest(req=>req.method()==="POST"&&req.url().includes("/assistant/respond"));
    await page.keyboard.press("Enter");
    const request=await sent;
    assert.ok(request.postData()?.includes(boundary),"valid input at the exact limit is sent whole");
    assert.equal(await page.evaluate(()=>window.mockRequests),0);
    assert.deepEqual(external,[]);
    assert.deepEqual(errors,[]);
    console.log(`PASS ${width}×${height}: retained ${long.length} chars, rejected oversize paste with selection, blocked both forms, sent exact 4000`);
  } finally { await browser.close(); }
}
