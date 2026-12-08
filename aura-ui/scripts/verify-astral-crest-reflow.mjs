import assert from "node:assert/strict";

const origin=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if (origin.protocol!=="http:"||origin.hostname!=="127.0.0.1") throw Error("Loopback production preview required.");
const { chromium }=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const runtime=process.env.AURA_TEST_CHROMIUM_MODULE?(await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default:null;
const modes=[
  ["idle","Hazır","rest"],["wake","Uyandırma sözü bekleniyor","wake"],["listening","Dinliyor","listen"],
  ["processing","İşliyor","work"],["responding","Yanıt hazırlıyor","work"],["speaking","Konuşuyor","speak"],
  ["awaiting_approval","Onay bekliyor","review"],["offline","Çekirdek çevrimdışı","offline"],["error","Hata","offline"],
];
function contrast([fore,back]) {
  const relative=source=>source.match(/[\d.]+/g).slice(0,3).map(Number).map(value=>{
    const level=value/255;
    return level<=.04045?level/12.92:((level+.055)/1.055)**2.4;
  }).reduce((sum,value,index)=>sum+value*[.2126,.7152,.0722][index],0);
  const values=[relative(fore),relative(back)].sort((a,b)=>a-b);
  return (values[1]+.05)/(values[0]+.05);
}
const profiles=[[1280,800,false],[390,760,true],[320,460,true],[568,320,false]];

async function compactSilhouettes(page, figures) {
  // Rasterize the production SVG with the computed theme, at exactly the
  // compact 52 CSS pixels, on the same backing color for both.
  async function art(figure) {
    return figure.locator(".sovereign-emblem").evaluate(source=>{
      const clone=source.cloneNode(true);
      clone.setAttribute("xmlns","http://www.w3.org/2000/svg");
      clone.setAttribute("width","52");
      clone.setAttribute("height","52");
      const properties=["fill","fill-opacity","stroke","stroke-width","stroke-opacity","stop-color","stop-opacity","opacity","display"];
      const copies=[clone,...clone.querySelectorAll("*")];
      [source,...source.querySelectorAll("*")].forEach((node,index)=>{
        const computed=getComputedStyle(node);
        for (const property of properties) {
          const value=computed.getPropertyValue(property).replace(/url\("[^"#]+#/g,'url("#');
          if (value) copies[index].style.setProperty(property,value);
        }
      });
      return new XMLSerializer().serializeToString(clone);
    });
  }
  const sources=await Promise.all(figures.map(art));
  return page.evaluate(async entries=>{
    async function read(xml) {
      const url=URL.createObjectURL(new Blob([xml],{type:"image/svg+xml"}));
      try {
        const image=new Image();
        image.src=url;
        await image.decode();
        const canvas=document.createElement("canvas");
        canvas.width=52; canvas.height=52;
        const ctx=canvas.getContext("2d",{willReadFrequently:true});
        ctx.fillStyle="#05121c";
        ctx.fillRect(0,0,52,52);
        ctx.drawImage(image,0,0,52,52);
        return ctx.getImageData(0,0,52,52).data;
      } finally { URL.revokeObjectURL(url); }
    }
    const [closed,open]=await Promise.all(entries.map(read));
    let closedPixels=0, openPixels=0, difference=0, openMiddle=0, openWings=0;
    for (let y=5; y<47; y++) for (let x=5; x<47; x++) {
      const pos=(y*52+x)*4;
      const light=bytes=>.2126*bytes[pos]+.7152*bytes[pos+1]+.0722*bytes[pos+2];
      const closedBright=light(closed)>=88, openBright=light(open)>=88;
      if (closedBright) closedPixels++;
      if (openBright) openPixels++;
      if (closedBright!==openBright) difference++;
      if (openBright && y>=23 && y<=25) {
        if (x>=24 && x<=28) openMiddle++;
        if (x>=15&&x<=22 || x>=30&&x<=37) openWings++;
      }
    }
    return {closedPixels,openPixels,difference,openMiddle,openWings};
  },sources);
}
for (const [width,height,touch] of profiles.filter(([value])=>!process.argv[2]||value===Number(process.argv[2]))) {
  const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE||await runtime?.executablePath(),args:runtime?.args,headless:true});
  try {
    const page=await browser.newPage({viewport:{width,height},hasTouch:touch});
    await page.emulateMedia({reducedMotion:"reduce"});
    const errors=[],writes=[],external=[];
    await page.route("**/*",route=>{
      const url=new URL(route.request().url());
      if (url.origin!==origin.origin) { external.push(url.origin); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (route.request().method()!=="GET") writes.push(url.pathname);
      return route.fulfill({status:503,json:{}});
    });
    page.on("pageerror",error=>errors.push(error.message));
    await page.addInitScript(()=>{
      window.unexpectedCapture=0;
      navigator.mediaDevices.getUserMedia=()=>{ window.unexpectedCapture++; throw Error("unexpected capture"); };
    });
    await page.goto(origin.href,{waitUntil:"domcontentloaded"});
    const crest=page.getByRole("button",{name:"AURA kısayolları",exact:true});
    const shortcut=page.getByRole("button",{name:"Amblem görünümünü değiştir",exact:true});
    const panel=page.locator(".crest-links").filter({has:page.locator(".crest-design-review")});
    const work=page.getByRole("region",{name:"Amblem görünümü",exact:true});
    const review=work.getByRole("region",{name:"Biçimleri karşılaştır",exact:true});
    const option=review.getByRole("radio",{name:"Ufuk",exact:true});
    const status=review.getByRole("combobox",{name:"Örnek durum",exact:true});
    const compact=review.getByRole("button",{name:"Küçük önizleme",exact:true});
    const before=review.locator('[data-review="applied"]');
    const after=review.locator('[data-review="draft"]');
    const act=locator=>touch?locator.tap():locator.click();
    await act(crest);
    await act(shortcut);
    await act(work.getByRole("button",{name:"Biçim",exact:true}));
    await option.check();
    await act(compact);
    const dimensions=async()=>await page.evaluate(()=>{
      const panel=document.querySelector(".crest-links");
      const items=[...document.querySelectorAll(".crest-review-pair figure")].map(node=>{
        const {x,y,width,height}=node.getBoundingClientRect();
        return {x,y,width,height,art:node.querySelector(".sovereign-emblem").getBoundingClientRect().width};
      });
      return {items,sticky:panel.dataset.workspaceSticky,viewport:visualViewport.width,panel:panel.clientWidth};
    });
    const first=await dimensions();
    const [left,right]=first.items;
    assert.equal(right.art,52);
    assert.equal(left.art,52);
    if (width===320) { assert.ok(right.y>left.y); assert.equal(right.x,left.x); }
    else { assert.equal(right.y,left.y); assert.ok(right.x>left.x); }

    const raster = await compactSilhouettes(page,[before,after]);
    assert.ok(raster.closedPixels>110&&raster.openPixels>110&&raster.difference>85,JSON.stringify(raster));
    assert.ok(raster.openMiddle<=2&&raster.openWings>5,JSON.stringify(raster));
    let lowest=Infinity;
    for (const forcedColors of ["none","active"]) {
      await page.emulateMedia({forcedColors,reducedMotion:"reduce"});
      assert.equal(await option.isChecked(),true,"forced colors did not replace or reset the draft");
      assert.equal(await compact.getAttribute("aria-pressed"),"true");
      for (const [mode,label,mark] of modes) {
        await status.selectOption(mode);
        for (const plate of [before,after]) {
          const caption=plate.locator(".crest-review-status");
          assert.equal(await caption.innerText(),label);
          assert.equal(await caption.locator("svg").getAttribute("data-signal-mark"),mark);
          const computed=await caption.evaluate(node=>{
            const glyph=node.querySelector("svg");
            return {
              text:[getComputedStyle(node).color,getComputedStyle(node.closest("figure")).backgroundColor],
              glyph:[getComputedStyle(glyph).stroke,getComputedStyle(node.closest("figure")).backgroundColor],
              width:glyph.getBoundingClientRect().width,
              overflows:node.scrollWidth>node.clientWidth+1,
            };
          });
          assert.equal(computed.width,13,"long Turkish captions must not squeeze the state glyph");
          assert.equal(computed.overflows,false);
          assert.ok(contrast(computed.text)>=4.5,`text contrast ${label} ${forcedColors}`);
          assert.ok(contrast(computed.glyph)>=3,`glyph contrast ${label} ${forcedColors}`);
          lowest=Math.min(lowest,contrast(computed.text));
        }
      }
      await compact.focus();
      const outline=await compact.evaluate(node=>getComputedStyle(node).outlineStyle);
      assert.equal(outline,"solid");
    }
    await status.selectOption("wake");
    await status.focus();
    if (width===390) {
      const session=await page.context().newCDPSession(page);
      for (const scale of [2,3.2]) {
        await session.send("Emulation.setPageScaleFactor",{pageScaleFactor:scale});
        await page.waitForFunction(current=>Math.abs(window.visualViewport.scale-current)<.03,scale);
        await page.waitForFunction(()=>{
          const panel=document.querySelector(".crest-links");
          const [old,next]=document.querySelectorAll(".crest-review-pair figure");
          return panel.getBoundingClientRect().width<window.visualViewport.width &&
            next.getBoundingClientRect().top>old.getBoundingClientRect().top;
        });
        const reflow=await dimensions();
        assert.equal(reflow.items[0].x,reflow.items[1].x);
        assert.equal(await status.inputValue(),"wake");
        assert.equal(await option.isChecked(),true);
        assert.equal(await status.evaluate(node=>document.activeElement===node),true,"reflow retains the same focused select");
        assert.equal(await compact.getAttribute("aria-pressed"),"true");
        const target = await status.elementHandle();
        const focusGeometry = node=>{
          const p=node.closest(".crest-links"), rect=p.getBoundingClientRect(), item=node.getBoundingClientRect(), view=window.visualViewport;
          const style=getComputedStyle(p), start=Number.parseFloat(style.scrollPaddingBlockStart)||0,end=Number.parseFloat(style.scrollPaddingBlockEnd)||0;
          return {panel:[rect.top,rect.bottom,p.scrollTop],item:[item.top,item.bottom,item.left,item.right],
            view:[view.offsetLeft,view.width],start,end,visible:item.top>=rect.top+start-4&&item.bottom<=rect.bottom-end+4
              && item.left>=view.offsetLeft&&item.right<=view.offsetLeft+view.width+1};
        };
        try {
          await page.waitForFunction(node=>{
            const p=node.closest(".crest-links"), r=p.getBoundingClientRect(), item=node.getBoundingClientRect(), view=window.visualViewport;
            const style=getComputedStyle(p), start=Number.parseFloat(style.scrollPaddingBlockStart)||0,end=Number.parseFloat(style.scrollPaddingBlockEnd)||0;
            return item.top>=r.top+start-4&&item.bottom<=r.bottom-end+4&&item.left>=view.offsetLeft&&item.right<=view.offsetLeft+view.width+1;
          },target,{timeout:1700});
        } catch {
          const info=await status.evaluate(focusGeometry);
          assert.equal(info.visible,true,JSON.stringify({scale,...info}));
        }
        if (scale>3) assert.equal(await panel.getAttribute("data-workspace-sticky"),"false");
      }
      if (process.env.AURA_CREST_SCREENSHOT_DIR) {
        await page.screenshot({path:process.env.AURA_CREST_SCREENSHOT_DIR+"/crest-zoomed-forced-390.png",animations:"disabled"});
      }
      await session.send("Emulation.setPageScaleFactor",{pageScaleFactor:1});
      await page.waitForFunction(()=>window.visualViewport.scale===1&&document.querySelector(".crest-links").clientWidth>290);
      assert.equal((await dimensions()).items[0].y,(await dimensions()).items[1].y);
    }
    assert.equal(await status.inputValue(),"wake");
    assert.equal(await option.isChecked(),true);
    assert.equal(await crest.locator(".sovereign-emblem").getAttribute("data-crest-shape"),"armor");
    await page.keyboard.press("Escape");
    assert.equal(await shortcut.evaluate(node=>document.activeElement===node),true);
    assert.equal(await review.isVisible(),false);
    assert.equal(await page.locator("#aura-text-panel").isVisible(),false);
    assert.equal(await page.evaluate(()=>window.unexpectedCapture),0);
    assert.deepEqual(external,[]);
    assert.deepEqual(writes,[]);
    assert.deepEqual(errors,[]);
    console.log(`PASS crest reflow ${width}×${height}; ${raster.difference} differing bright pixels at 52px, minimum contrast ${lowest.toFixed(2)}:1`);
  } finally { await browser.close(); }
}
