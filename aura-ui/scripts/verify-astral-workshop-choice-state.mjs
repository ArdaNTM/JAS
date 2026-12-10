import assert from "node:assert/strict";

const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Use a loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const browser = await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE, args:["--no-sandbox","--disable-background-networking"]});
const stock = process.argv.includes("--baseline-only");

try {
  for (const [width,height] of [[390,760],[1280,800]]) {
    const page = await browser.newPage({viewport:{width,height},hasTouch:width<600});
    try {
      page.setDefaultTimeout(9000);
      const unexpected = [];
      page.on("pageerror",error=>unexpected.push(error.message));
      await page.emulateMedia({reducedMotion:"reduce",forcedColors:width<600?"active":"none"});
      await page.addInitScript(()=>{
        for (const method of ["getUserMedia","getDisplayMedia"])
          navigator.mediaDevices[method] = () => { throw Error("Unexpected native device request"); };
      });
      await page.route("**/*",route=>{
        const request=route.request(),url=new URL(request.url());
        if (url.origin!==origin.origin || request.method()!=="GET") {
          unexpected.push(request.method()+" "+url.pathname); return route.abort();
        }
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (url.pathname.endsWith("/contract")) return route.fulfill({json:{contract_version:1}});
        return route.fulfill({status:503,json:{}});
      });
      await page.goto(origin.href,{waitUntil:"domcontentloaded"});
      const cdp=await page.context().newCDPSession(page);
      await cdp.send("Accessibility.enable");
      const crest=page.getByRole("button",{name:"AURA kısayolları",exact:true});
      const core=page.locator(".astral-core").filter({has:crest});
      const workshop=page.getByRole("region",{name:"Amblem görünümü",exact:true});
      const button=name=>workshop.getByRole("button",{name,exact:true});
      async function open(){
        if(await crest.getAttribute("aria-expanded")==="false") await crest.press("Enter");
        await page.getByRole("button",{name:"Amblem görünümünü değiştir",exact:true}).press("Enter");
        await workshop.waitFor();
      }
      async function radio(name){
        const {nodes}=await cdp.send("Accessibility.getFullAXTree");
        const matches=nodes.filter(n=>n.role?.value==="radio"&&n.name?.value===name);
        assert.equal(matches.length,1,"accessible radio name remains unique and stable");
        const n=matches[0];
        return {applied:/Şu anda kullanılan/iu.test(n.description?.value??""),
          described: Boolean(n.description?.value?.length), checked:n.properties?.find(p=>p.name==="checked")?.value.value==="true"};
      }
      async function assertChoices(used,draft){
        assert.deepEqual(await radio(used),{applied:!stock,described:true,checked:used===draft});
        if(used!==draft) assert.deepEqual(await radio(draft),{applied:false,described:true,checked:true});
      }
      await open();
      await assertChoices("Astral","Astral");
      await workshop.getByRole("radio",{name:"Astral",exact:true}).press("ArrowRight");
      await assertChoices("Astral","Gece");
      assert.equal(await core.getAttribute("data-appearance"),"astral","surface draft is not applied");
      await button("Biçim").press("Enter");
      await assertChoices("Zırh","Zırh");
      await workshop.getByRole("radio",{name:"Zırh",exact:true}).press("ArrowRight");
      await assertChoices("Zırh","Ufuk");
      await button("Görünümü uygula").press("Enter");
      await open();
      await assertChoices("Gece","Gece");
      assert.equal((await radio("Astral")).applied,false);
      await button("Biçim").press("Enter");
      await assertChoices("Ufuk","Ufuk");
      assert.equal((await radio("Zırh")).applied,false);
      assert.deepEqual(unexpected,[]);
      console.log(`${stock?"STOCK":"PASS"} ${width}×${height}: browser accessibility tree ${stock?"loses":"distinguishes"} applied surface and shape from radio draft; keyboard apply; no devices or writes.`);
    } finally {await page.close();}
  }
} finally {await browser.close();}
