import assert from "node:assert/strict";
const origin=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if (origin.protocol!=="http:"||origin.hostname!=="127.0.0.1") throw Error("Run only against loopback production preview.");
const { chromium }=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const runtime=process.env.AURA_TEST_CHROMIUM_MODULE?(await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default:null;
const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE||await runtime?.executablePath(),args:runtime?.args,headless:true});

try {
  const page=await browser.newPage({viewport:{width:390,height:760},hasTouch:true});
  await page.emulateMedia({reducedMotion:"reduce"});
  const errors=[],mutations=[],external=[];
  await page.route("**/*",route=>{
    const url=new URL(route.request().url());
    if (url.origin!==origin.origin) { external.push(url.origin); return route.abort(); }
    if (url.pathname.endsWith("/health")) return route.fulfill({json:{status:"healthy",components:{}}});
    if (url.pathname.endsWith("/contract")) return route.fulfill({json:{contract_version:1}});
    if (!url.pathname.startsWith("/api/")) return route.continue();
    if (route.request().method()!=="GET") mutations.push(url.pathname);
    return route.fulfill({status:503,json:{}});
  });
  page.on("pageerror",error=>errors.push(error.message));
  await page.addInitScript(()=>{
    window.mockRequests=0;
    navigator.mediaDevices.getUserMedia=()=>{ window.mockRequests++; throw Error("Unexpected device access"); };
  });
  await page.goto(origin.href,{waitUntil:"domcontentloaded"});
  const utilities=page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true});
  const voice=page.getByRole("button",{name:"Sesli sohbet",exact:true});
  const crest=page.getByRole("button",{name:"AURA kısayolları",exact:true});
  const dialog=page.getByRole("dialog");
  const cdp=await page.context().newCDPSession(page);
  const corners=()=>page.evaluate(()=>[visualViewport.offsetLeft,visualViewport.offsetTop]);
  const zoom=async(scale)=>{
    await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:scale});
    await page.waitForFunction(value=>Math.abs(visualViewport.scale-value)<.03,scale);
  };
  const inViewport=target=>target.evaluate(node=>{
    const viewport=window.visualViewport;
    const rect=node.getBoundingClientRect();
    const x=(rect.left+rect.right)/2, y=(rect.top+rect.bottom)/2;
    return x>=viewport.offsetLeft&&x<=viewport.offsetLeft+viewport.width
      && y>=viewport.offsetTop&&y<=viewport.offsetTop+viewport.height;
  });
  async function focusedInViewport(target) {
    await page.waitForFunction(node=>{
      const viewport=window.visualViewport;
      const rect=node.getBoundingClientRect();
      const x=(rect.left+rect.right)/2, y=(rect.top+rect.bottom)/2;
      return document.activeElement===node&&x>=viewport.offsetLeft&&x<=viewport.offsetLeft+viewport.width
        && y>=viewport.offsetTop&&y<=viewport.offsetTop+viewport.height;
    },await target.elementHandle(),{timeout:3000});
  }

  await utilities.tap();
  await voice.focus();
  const previous=await corners();
  await page.keyboard.press("Escape");
  await focusedInViewport(utilities);
  assert.deepEqual(await corners(),previous,"unmagnified dismiss should not pan");

  await utilities.tap();
  await zoom(2.35);
  await voice.focus();
  assert.equal(await inViewport(voice),true);
  assert.equal(await inViewport(utilities),false,"repro: the moved utility menu is visible while the trigger is outside visual viewport");
  await page.keyboard.press("Escape");
  await focusedInViewport(utilities);
  assert.equal(await utilities.getAttribute("aria-expanded"),"false");
  assert.ok((await corners())[0]>0,"the real visual viewport pans only enough to restore context");

  await zoom(1);
  await utilities.tap();
  await voice.tap();
  await dialog.waitFor();
  await zoom(2.35);
  assert.equal(await inViewport(utilities),false);
  await page.keyboard.press("Escape");
  await dialog.waitFor({state:"detached"});
  await focusedInViewport(utilities);
  assert.equal(await utilities.getAttribute("aria-expanded"),"false");

  await zoom(1);
  await crest.tap();
  await page.getByRole("button",{name:"Amblem durumlarını göster",exact:true}).tap();
  await zoom(2.35);
  await page.getByRole("button",{name:"Geri: Kısayollara dön",exact:true}).focus();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await focusedInViewport(crest);
  assert.equal(await crest.getAttribute("aria-expanded"),"false");
  assert.equal(await page.locator("#aura-text-panel").isVisible(),false);
  assert.equal(await page.evaluate(()=>window.mockRequests),0);
  assert.deepEqual(mutations,[]);
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
  console.log("PASS visual keyboard focus after utility, drawer and crest dismissals at 2.35×; no capture");
} finally { await browser.close(); }
