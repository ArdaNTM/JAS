// Run against npm run preview. Browser tooling is deliberately not an app dependency.
// AURA_BROWSER_MODULE=/abs/node_modules/playwright-core/index.mjs lets a test workspace supply it.
// Optional AURA_BROWSER_EXECUTABLE selects a local Chromium binary.
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") {
  throw new Error("Verification must use a loopback production preview on 127.0.0.1.");
}
import assert from 'node:assert/strict';
const customRuntime = process.env.AURA_TEST_CHROMIUM_MODULE
  ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const browser = await chromium.launch({
  executablePath: process.env.AURA_BROWSER_EXECUTABLE || await customRuntime?.executablePath(),
  args: customRuntime?.args,
  headless: true,
});
try {
  const page = await browser.newPage({viewport:{width:1280,height:800},hasTouch:true});
  page.setDefaultTimeout(12000);
  const errors = [];
  let online = false;
  await page.route('**/*', route => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
  await page.route('**/api/**', route => {
    const url = route.request().url();
    if (url.includes('/api/assistant/respond')) {
      // Keep the synthetic reply pending until the browser closes; no real Core is contacted.
      return new Promise(resolve => page.once('close', resolve));
    }
    return route.fulfill({
      json: url.endsWith('/health') ? {status:'healthy', components:{}} : {contract_version:1},
      status: url.endsWith('/contract') || (online && url.endsWith('/health')) ? 200 : 503
    });
  });
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    window.mediaRequests = 0;
    window.crestPaints = 0;
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (this.canvas.matches(".astral-core canvas")) window.crestPaints++;
      return clear.apply(this, args);
    };
    navigator.mediaDevices.getUserMedia = () => { window.mediaRequests++; throw Error('unexpected capture'); };
  });
  const button = page.locator('.astral-composer-toggle');
  const composer = page.locator('#aura-text-panel');
  const chat = composer.getByRole('textbox',{name:'AURA sohbet mesajı'});
  const crest = page.getByRole('button',{name:'AURA kısayolları'});
  const guideButton = page.getByRole('button',{name:'Amblem durumlarını göster'});
  const guide = page.getByRole('region',{name:'Amblem durumları'});
  const currentGuideEntry = guide.locator('[data-current=true]');
  const back = guide.getByRole('button',{name:'Kısayollara dön'});
  const track = page.locator('.crest-track');
  const sheen = page.locator('.crest-sheen');
  const statusLabel = page.locator('.crest-label');
  const statusMark = statusLabel.locator('.astral-signal-mark');
  const labelContrast = () => statusLabel.evaluate(element => {
    const css = getComputedStyle(element);
    const relativeLuminance = rgb => rgb.map(value => {
      const v = value / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, value, index) => sum + [0.2126, 0.7152, 0.0722][index] * value, 0);
    const colors = [css.color, css.backgroundColor].map(color => relativeLuminance(color.match(/[0-9.]+/g).slice(0,3).map(Number))).sort((a,b)=>a-b);
    return (colors[1] + .05) / (colors[0] + .05);
  });
  for (const [width,height] of [process.argv[2] === '390' ? [390,760] : [1280,800]]) {
    await page.setViewportSize({width,height});
    await page.emulateMedia({reducedMotion:'no-preference'});
    online = false;
    await page.goto(origin.href, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-presence=offline] .crest-seal-offline').waitFor();
    assert.equal(await statusMark.getAttribute('data-signal-mark'),'offline');
    assert.equal(await statusMark.getAttribute('aria-hidden'),'true');
    assert.ok(await labelContrast() >= 4.5);
    assert.equal(await sheen.evaluate(el=>getComputedStyle(el).animationName),'none');
    assert.equal(await track.evaluate(el=>getComputedStyle(el).animationName),'none');
    await crest.tap();
    await guideButton.tap();
    assert.match(await currentGuideEntry.innerText(), /Çekirdek çevrimdışı/);
    assert.ok((await guide.boundingBox()).width <= width - 25);
    assert.equal(await back.evaluate(el => document.activeElement===el), true);
    online = true;
    await page.waitForFunction(() => { const glyph = document.querySelector('[data-presence=idle] .crest-seal-rest'); return glyph && getComputedStyle(glyph).display === 'inline'; });
    assert.match(await currentGuideEntry.innerText(), /Hazır/);
    assert.equal(await statusMark.getAttribute('data-signal-mark'),'rest');
    assert.equal(await currentGuideEntry.locator('svg').getAttribute('data-signal-mark'),'rest');
    assert.equal(await sheen.evaluate(el=>getComputedStyle(el).animationName),'none');
    assert.ok((await statusLabel.boundingBox()).x >= 0);
    assert.ok(await labelContrast() >= 4.5);
    await page.emulateMedia({forcedColors:'active'});
    assert.ok(await labelContrast() >= 4.5);
    await page.emulateMedia({forcedColors:'none'});
    await page.keyboard.press('Escape');
    assert.equal(await guideButton.evaluate(el => document.activeElement===el), true);
    await page.keyboard.press('Escape');
    assert.equal(await crest.evaluate(el => document.activeElement===el), true);
    assert.equal(await crest.getAttribute('aria-expanded'), 'false');
    await crest.tap();
    await guideButton.tap();
    await page.locator('.astral-brand').tap();
    assert.equal(await guide.isVisible(),false);
    assert.equal(await composer.isVisible(),false);
    await crest.focus();
    await page.keyboard.press('Enter');
    const voiceSettings = page.getByRole('button',{name:'Ses ayarlarını aç'});
    await voiceSettings.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    assert.equal(await dialog.getByRole('tab',{name:'Sohbet ve ses'}).getAttribute('aria-selected'),'true');
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    await page.waitForFunction(() => document.activeElement?.classList.contains('crest-toggle'));
    assert.equal(await crest.evaluate(el=>document.activeElement===el),true, 'Escape should return focus to the crest that opened voice settings');
    await crest.tap();
    await voiceSettings.tap();
    await dialog.getByRole('button',{name:'Kapat',exact:true}).tap();
    await dialog.waitFor({state:'hidden'});
    await page.waitForFunction(() => document.activeElement?.classList.contains('crest-toggle'));
    assert.equal(await crest.evaluate(el=>document.activeElement===el),true, 'closing by touch should restore focus without reopening the shortcut list');
    assert.equal(await crest.getAttribute('aria-expanded'),'false');
    assert.equal(await composer.isVisible(),false);
    assert.equal(await page.evaluate(()=>window.mediaRequests),0);
    await page.keyboard.press('Tab');
    await crest.focus();
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.crest-activation-hint')).visibility === 'visible');
    assert.equal(await crest.getAttribute('aria-describedby'), await page.locator('.crest-activation-description').getAttribute('id'));
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('.crest-activation-hint').evaluate(el=>getComputedStyle(el).visibility),'hidden');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await chat.fill('Günaydın AURA');
    await page.keyboard.press('Escape');
    assert.equal(await composer.isVisible(),false);
    await button.tap();
    assert.equal(await chat.inputValue(),'Günaydın AURA');
    await composer.getByRole('button',{name:'Sohbeti gönder'}).tap();
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.crest-seal-work')).display === 'inline');
    assert.equal(await track.evaluate(el=>getComputedStyle(el).animationName),'crest-travel');
    assert.equal(await statusMark.getAttribute('data-signal-mark'),'work');
    assert.ok(await labelContrast() >= 4.5);
    assert.equal(await sheen.evaluate(el=>getComputedStyle(el).animationName),'crest-material-entry');
    assert.equal(await sheen.evaluate(el=>getComputedStyle(el).animationIterationCount),'1');
    assert.ok(await sheen.evaluate(el=>el.parentElement.getAttribute('clip-path').includes('-face-clip')));
    await crest.tap();
    const calm = page.getByRole('button',{name:'Amblemi ve halkaları sabitle'});
    await calm.tap();
    assert.equal(await calm.getAttribute('aria-pressed'),'true');
    assert.equal(await sheen.evaluate(el=>getComputedStyle(el).animationName),'none');
    assert.equal(await track.evaluate(el=>getComputedStyle(el).animationName),'none');
    await calm.tap();
    assert.equal(await calm.getAttribute('aria-pressed'),'false');
    assert.equal(await track.evaluate(el=>getComputedStyle(el).animationName),'crest-travel');
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await sheen.evaluate(el=>getComputedStyle(el).animationName),'none');
    assert.equal(await track.evaluate(el=>getComputedStyle(el).animationName),'none');
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.crest-seal-work')).display === 'inline');
    await guideButton.tap();
    assert.match(await currentGuideEntry.innerText(), /İşliyor|Yanıt hazırlıyor/);
    await back.tap();
    assert.equal(await guideButton.evaluate(el => document.activeElement===el), true);
    // Create inert extra scroll room in the harness so desktop and mobile take the same path.
    await page.keyboard.press('Escape');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await crest.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelector('.astral-core').dataset.crestVisible === 'true');
    const before = await page.evaluate(() => window.crestPaints);
    await page.waitForFunction(previous => window.crestPaints >= previous + 2, before);
    await page.evaluate(() => {
      const room = document.createElement('div');
      room.setAttribute('aria-hidden', 'true');
      room.style.height = '200vh';
      document.body.append(room);
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
    await page.waitForFunction(() => document.querySelector('.astral-core').dataset.crestVisible === 'false');
    assert.equal(await track.evaluate(el=>getComputedStyle(el).animationName),'crest-travel');
    const suspended = () => track.evaluate(el=>{
      const animation=el.getAnimations().find(animation=>animation.animationName==="crest-travel");
      return {phase:animation?.currentTime,playState:animation?.playState};
    });
    const frozenPhase = await suspended();
    assert.equal(frozenPhase.playState,'paused');
    const stopped = await page.evaluate(() => window.crestPaints);
    await page.waitForTimeout(240);
    const offscreenDraws = await page.evaluate(() => window.crestPaints) - stopped;
    assert.equal(offscreenDraws,0);
    assert.deepEqual(await suspended(),frozenPhase,"the visible sweep phase does not advance offscreen");
    await crest.scrollIntoViewIfNeeded();
    await page.waitForFunction(previous => window.crestPaints >= previous + 2, stopped);
    assert.equal(await track.evaluate(el=>getComputedStyle(el).animationName),'crest-travel');
    assert.equal(await page.evaluate(()=>window.mediaRequests),0);
    console.log(`Observed ${offscreenDraws} offscreen ring paints in 240 ms while a reply was pending`);
    console.log(`PASS ${width}×${height}`);
  }
  // Separate contexts make the first impression test meaningful: hasTouch
  // alone on a desktop-sized context does not represent every input mode.
  for (const profile of [
    {width:390,height:760,hasTouch:true},
    {width:320,height:480,hasTouch:true},
    {width:1280,height:800,hasTouch:false},
  ]) {
    const device = await browser.newPage({viewport:{width:profile.width,height:profile.height},hasTouch:profile.hasTouch});
    await device.addInitScript(() => {
      window.mediaRequests = 0;
      navigator.mediaDevices.getUserMedia = () => { window.mediaRequests++; throw Error('unexpected capture'); };
    });
    await device.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin.origin) return route.abort();
      if (url.pathname.endsWith('/health')) return route.fulfill({ json:{status:'healthy',components:{}} });
      if (url.pathname.endsWith('/contract')) return route.fulfill({ json:{contract_version:1} });
      if (url.pathname.startsWith('/api/')) return route.fulfill({status:503,json:{}});
      return route.continue();
    });
    await device.goto(origin.href, {waitUntil:'domcontentloaded'});
    const crestButton = device.getByRole('button',{name:'AURA kısayolları',exact:true});
    const cue = crestButton.locator('.crest-touch-caption');
    const art = crestButton.locator('.sovereign-emblem');
    const status = device.locator('.crest-label');
    const writing = device.locator('#aura-text-panel');
    await crestButton.waitFor();
    assert.equal(await device.evaluate(() => matchMedia('(hover:none)').matches),profile.hasTouch);
    assert.equal(await crestButton.count(),1);
    assert.equal(await cue.isVisible(),profile.hasTouch);
    assert.equal(await writing.isVisible(),false);
    if (profile.hasTouch) {
      const cueBox = await cue.boundingBox();
      const artBox = await art.boundingBox();
      const statusBox = await status.boundingBox();
      assert.ok(cueBox.x >= 0 && cueBox.x + cueBox.width <= profile.width);
      assert.ok(cueBox.y >= artBox.y + artBox.height - 1);
      assert.ok(cueBox.y + cueBox.height <= statusBox.y + 1);
      assert.equal(await cue.getAttribute('aria-hidden'),'true');
      await cue.tap();
      assert.equal(await crestButton.getAttribute('aria-expanded'),'true');
      assert.equal(await cue.locator('svg').evaluate(el=>getComputedStyle(el).transform),'matrix(-1, 0, 0, -1, 0, 0)');
      await device.getByRole('button',{name:'Kısayolları kapat',exact:true}).tap();
      if (process.env.AURA_CREST_SCREENSHOT_DIR) await device.screenshot({
        path:`${process.env.AURA_CREST_SCREENSHOT_DIR}/crest-touch-${profile.width}.png`,animations:'disabled'
      });
    } else {
      await device.keyboard.press('Tab');
      await crestButton.focus();
      const hint = device.locator('.crest-activation-hint');
      await device.waitForFunction(el=>getComputedStyle(el).visibility==='visible',await hint.elementHandle());
      await device.keyboard.press('Enter');
      assert.equal(await crestButton.getAttribute('aria-expanded'),'true');
      await device.keyboard.press('Escape');
    }
    assert.equal(await crestButton.getAttribute('aria-expanded'),'false');
    assert.equal(await writing.isVisible(),false);
    assert.equal(await device.evaluate(()=>window.mediaRequests),0);
    console.log(`PASS crest affordance ${profile.width}×${profile.height} ${profile.hasTouch ? 'touch' : 'keyboard'}`);
  }
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
