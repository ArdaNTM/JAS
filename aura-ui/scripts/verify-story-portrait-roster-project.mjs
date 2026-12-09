/** Real independent approval for the first and last of 30 planned roles, two packages. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {readFile,writeFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";

const origin=new URL(process.env.AURA_PREVIEW_URL);
assert.equal(origin.protocol,"http:");
assert.equal(origin.hostname,"127.0.0.1");
const root=resolve(process.env.AURA_PORTRE_ROSTER_CORE_ROOT);
const runner=fileURLToPath(new URL("../../core/scripts/story_portrait_roster_review.py",import.meta.url));
const sha=raw=>createHash("sha256").update(raw).digest("hex");
const file=(name,buffer)=>({name,buffer,mimeType:"application/json"});
const names=["ilk-halka","son-halka"],manifest="aura-portre-isleri.json",story="oyku.json";
const api="/api/creative/local-portrait";
const {chromium}=await import(pathToFileURL(process.env.AURA_BROWSER_MODULE).href);
const native=(command,args)=>execFileSync(process.env.AURA_TEST_PYTHON,[runner,command,...args],{encoding:"utf8"});

async function readPackage(folder){
  const [book,source]=await Promise.all([readFile(join(folder,manifest)),readFile(join(folder,story))]);
  return {folder,book,source,meta:JSON.parse(book),pin:sha(book)};
}
const packets=await Promise.all(names.map(name=>readPackage(join(root,name))));
for(const [i,packet] of packets.entries()){
  const full=join(root,names[i]+"-portreler.json"), chosen=join(root,names[i]+"-secim.json");
  assert.match(native("kaynak",["--taslak",packet.folder,"--taslak-onayi",packet.pin,
    "--oyku",join(packet.folder,story),"--portreler",full,"--secim",chosen,
    "--secim-onayi",sha(await readFile(chosen))]),/üç tam özgün kaynakla doğrulandı/u);
}
assert.deepEqual(packets.map(packet=>packet.meta.isler.length),[25,5]);

function expectedVolume(){
  return {surum:1,profil:"yerel-portre-projesi-1",paketler:packets.map((packet,index)=>({
    paket:names[index],is_sirasi_sha256:packet.pin,oyku_sha256:sha(packet.source),
    roller:packet.meta.isler.map(({portre_dosyasi:_,...row})=>row),
  }))};
}

async function setup(browser,width){
  const ctx=await browser.newContext({viewport:{width,height:900},hasTouch:width===390,serviceWorkers:"block"});
  const page=await ctx.newPage();
  page.setDefaultTimeout(7500);
  const external=[],posts=[],errors=[],responses=new Map();
  page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",route=>{
    const target=new URL(route.request().url());
    if(target.origin!==origin.origin){external.push(target.href);return route.abort();}
    if(route.request().method()!=="POST")return route.continue();
    if(!target.pathname.startsWith(api+"/")){
      posts.push({path:target.pathname,body:null});
      return route.continue();
    }
    const body=route.request().postDataJSON();
    posts.push({path:target.pathname,body});
    return route.fetch({timeout:60_000}).then(async response=>{
      responses.set(target.pathname,{status:response.status(),body:await response.json()});
      return route.fulfill({response});
    });
  });
  const state=async()=>await (await ctx.request.get(new URL("/api/browser-test/portrait-roster-state",origin).href)).json();
  const post=(path,data)=>ctx.request.post(new URL(path,origin).href,{data});
  await page.goto(origin.href,{waitUntil:"domcontentloaded"});
  await page.getByRole("button",{name:"AURA kısayolları",exact:true}).click();
  const images=page.getByRole("button",{name:"Görüntü stüdyosu",exact:true});
  if(!await images.isVisible())await page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true}).click();
  await images.click();
  const studio=page.getByRole("region",{name:"Öykü portre atölyesi",exact:true});
  await studio.getByRole("button",{name:"Portre atölyesini aç",exact:true}).click();
  const roster=studio.getByRole("region",{name:"Yerel portre iş sırası",exact:true});
  await roster.getByRole("button",{name:"Portre iş sırasını aç",exact:true}).click();
  await roster.getByRole("button",{name:"Birden çok portre paketiyle çalış",exact:true}).click();
  return {ctx,page,roster,project:roster.getByRole("region",{name:"Portre proje paketleri",exact:true}),
    external,posts,errors,responses,state,post};
}

async function inspectIndex(h,bytes){
  const p=h.project;
  await p.getByRole("heading",{name:"Açık proje cildi · 2 paket · 30 rol",exact:true}).waitFor();
  assert.equal(await p.locator("[data-roster-project-digest=volume]").innerText(),sha(bytes));
  for(const [i,name] of names.entries()){
    await p.getByText(name+" paketinin özgün rol kimlikleri",{exact:true}).click();
    assert.equal(await p.getByRole("list",{name:name+" özgün rol kimlikleri",exact:true}).getByRole("listitem").count(),
      packets[i].meta.isler.length);
  }
  assert.equal(await h.roster.getByRole("region",{name:"İzinli yerel portre üretimi",exact:true}).count(),0);
}

async function addToProject(h,name,pack){
  const p=h.project;
  await p.getByLabel("Paketin kalıcı kısa adı",{exact:true}).fill(name);
  await p.getByLabel("Pakete eklenecek ilk iş sırası",{exact:true}).setInputFiles(file(manifest,pack.book));
  await p.getByLabel("Eklenecek iş sırasının SHA-256 izi",{exact:true}).fill(pack.pin);
  await p.getByLabel("Pakete eklenecek tam öykü",{exact:true}).setInputFiles(file(story,pack.source));
  await p.getByRole("button",{name:"Yalnız bu paketi cilt taslağına ekle",exact:true}).click();
}

async function connect(h,name,pack,remaining=null){
  const p=h.project;
  await p.getByRole("button",{name:name+" paketini seç",exact:true}).click();
  const selector=p.getByRole("region",{name:"Seçilen proje paketini bağla",exact:true});
  await selector.getByLabel("Seçilen ilk iş sırası dosyası",{exact:true}).setInputFiles(file(manifest,pack.book));
  await selector.getByLabel("Seçilen paketin tam öykü dosyası",{exact:true}).setInputFiles(file(story,pack.source));
  const box=selector.getByRole("checkbox",{name:"Bu paketin kalan işlerini aç",exact:true});
  await box.setChecked(Boolean(remaining));
  if(remaining){
    await selector.getByLabel("Yalnız bu paketin kalan iş sırası dosyası",{exact:true}).setInputFiles(file(manifest,remaining.book));
    await selector.getByLabel("Kalan iş sırasının beklenen SHA-256 izi",{exact:true}).fill(remaining.pin);
  }
  await selector.getByRole("button",{name:"Yalnız seçilen proje paketini incele",exact:true}).click();
  return selector;
}

async function bake(h,packet,at,prior){
  const desired=packet.meta.isler.at(at);
  const chosenBody=await readFile(join(packet.folder,desired.portre_dosyasi));
  const pane=h.roster.getByRole("region",{name:"Ciltten açılan tek portre paketi",exact:true});
  const list=pane.getByRole("list",{name:"Bu iş sırasındaki roller",exact:true});
  await list.waitFor();
  await list.getByRole("button",{name:/için yalnız bu işi seç/u}).nth(at).click();
  await pane.getByLabel("Seçilen tek karakterin portre dosyası",{exact:true}).setInputFiles(file(desired.portre_dosyasi,chosenBody));
  await pane.getByRole("button",{name:"Yalnız bu portreyi yerelde hazırla",exact:true}).click();
  const local=pane.getByRole("region",{name:"İzinli yerel portre üretimi",exact:true});
  await local.getByRole("region",{name:"İzin bekleyen üretim seçimi",exact:true}).waitFor();
  assert.deepEqual(h.posts,[],"draft and package selection must not send any requests");
  const previous={outputs:prior?[prior.job]:[],worker_starts:prior?1:0};
  assert.deepEqual(await h.state(),previous);
  await local.getByRole("button",{name:"Ayrı yetkili inceleme iste",exact:true}).click();
  const pending=local.getByRole("region",{name:"Yerel üretim onay durumu",exact:true});
  await pending.waitFor();
  assert.equal(h.responses.get(api+"/incele").status,202);
  const {onay_kimligi:token}=h.responses.get(api+"/incele").body;
  const body={oyku:packet.source.toString("base64"),oyku_izi:packet.meta.oyku_sha256,
    portre:chosenBody.toString("base64"),portre_izi:desired.portre_sha256,karakter:desired.karakter,
    cikti_adi:desired.cikti_adi,secenekler:desired.secenekler};
  assert.deepEqual(h.posts,[{path:api+"/incele",body}],"only the explicit current package story + one portrait crosses the local Gateway");
  const attempt={...body,onay_kimligi:token};
  assert.equal((await h.post(api+"/uret",attempt)).status(),403);
  if(prior){
    assert.notEqual(prior.token,token);
    assert.equal((await h.post(api+"/uret",{...attempt,onay_kimligi:prior.token})).status(),403);
  }
  assert.deepEqual(await h.state(),previous);
  assert.equal((await h.post("/api/browser-test/portrait-roster-review",{approval:token})).status(),200);
  await pending.getByRole("button",{name:"Bu incelemenin durumunu kontrol et",exact:true}).click();
  await pending.getByRole("status").getByText("Ayrı yetkili onayı doğrulandı.",{exact:true}).waitFor();
  await pending.getByRole("checkbox",{name:"Onaylı bu seçimi yerelde üret",exact:true}).check();
  await pending.getByRole("button",{name:"Onaylı yerel üretimi dene",exact:true}).click();
  await local.getByRole("region",{name:"Doğrulanan yerel üretim makbuzu",exact:true}).waitFor({timeout:60_000});
  const made=h.responses.get(api+"/uret");
  assert.equal(made.status,200);
  const receipt=made.body.makbuz;
  assert.equal(receipt.actor,desired.karakter);
  assert.equal(receipt.preview_sha256,desired.izdusus_sha256);
  assert.deepEqual(receipt.options,desired.secenekler);
  const output=join(root,"explicit-private-workspace",desired.cikti_adi);
  const raw=await readFile(join(output,"uretim-makbuzu.json"));
  assert.deepEqual(JSON.parse(raw),receipt);
  for(const [leaf,sum] of Object.entries(receipt.files))assert.equal(sha(await readFile(join(output,leaf))),sum);
  const actual=JSON.parse(await readFile(join(output,"manifest.json")));
  assert.deepEqual(actual.characters.map(item=>item.id),[desired.karakter]);
  assert.deepEqual(actual.locations.map(item=>item.id),[desired.mekan]);
  assert.equal((await h.ctx.request.get(new URL(api+"/"+desired.cikti_adi+"/karakter-"+desired.karakter+".glb",origin).href)).status(),404);
  assert.deepEqual(await h.state(),{outputs:[...previous.outputs,desired.cikti_adi].sort(),worker_starts:previous.worker_starts+1});
  assert.deepEqual([h.external,h.errors],[[],[]]);
  return {desired,token,job:desired.cikti_adi,receiptPin:sha(raw),manifestPin:receipt.manifest_sha256};
}

const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE,headless:true,
  args:["--no-sandbox","--disable-background-networking","--mute-audio"]});
try {
  const mobile=await setup(browser,390);
  await addToProject(mobile,names[0],packets[0]);
  await mobile.project.getByText("1 paket · 25 ayrı rol hazırlandı.",{exact:true}).waitFor();
  await addToProject(mobile,"kopya",packets[0]);
  await mobile.project.getByRole("alert").getByText(/iş sırası izi yinelenemez/u).waitFor();
  await addToProject(mobile,names[1],packets[1]);
  await mobile.project.getByText("2 paket · 30 ayrı rol hazırlandı.",{exact:true}).waitFor();
  await mobile.project.getByRole("button",{name:"Paketleri tek yerel proje dizininde hazırla",exact:true}).click();
  const [download]=await Promise.all([
    mobile.page.waitForEvent("download"),mobile.project.getByRole("link",{name:"Yerel proje cildini indir",exact:true}).click(),
  ]);
  assert.equal(download.suggestedFilename(),"aura-portre-projesi.json");
  const bytes=await readFile(await download.path());
  await writeFile(join(root,"browser-proje.json"),bytes,{flag:"wx"});
  assert.deepEqual(JSON.parse(bytes),expectedVolume());
  assert.equal(bytes.includes("onay_kimligi"),false);
  assert.equal(bytes.includes("portre_dosyasi"),false);
  await inspectIndex(mobile,bytes);
  await connect(mobile,names[0],packets[0]);
  const first=await bake(mobile,packets[0],0,null);
  assert.equal(first.desired.karakter,"oyuncu-01");

  const receipts=Buffer.from(JSON.stringify({surum:1,taslak_sha256:packets[0].pin,
    teslimler:[{karakter:first.desired.karakter,makbuz_sha256:first.receiptPin}]})+"\n");
  const receiptFile=join(root,"ilk-dogrulanan-teslim.json");
  await writeFile(receiptFile,receipts);
  const remainderFolder=join(root,"ilk-kalan");
  const shared=["--yerel-cikti-koku",join(root,"explicit-private-workspace"),
    "--teslimler",receiptFile,"--teslim-onayi",sha(receipts)];
  assert.match(native("kalan",["--taslak",packets[0].folder,"--taslak-onayi",packets[0].pin,
    ...shared,"--cikti",remainderFolder]),/Kalan yerel/u);
  const resume=await readPackage(remainderFolder);
  assert.equal(resume.meta.isler.length,24);
  assert.match(native("kalan-dogrula",["--taslak",remainderFolder,"--taslak-onayi",resume.pin,
    "--ilk-taslak",packets[0].folder,"--ilk-taslak-onayi",packets[0].pin,...shared]),/Hiçbir onay taşınmadı/u);
  await mobile.ctx.close();

  const desktop=await setup(browser,1280);
  await desktop.project.getByRole("button",{name:"Proje cildi dosyası aç",exact:true}).click();
  await desktop.project.getByLabel("Yerel proje cildi dosyası",{exact:true}).setInputFiles(file("aura-portre-projesi.json",bytes));
  const indexPin=desktop.project.getByLabel("Proje cildinin beklenen SHA-256 izi",{exact:true});
  const inspect=desktop.project.getByRole("button",{name:"Yalnız bu cihazda proje dizinini doğrula",exact:true});
  await indexPin.fill("0".repeat(64));await inspect.click();
  await desktop.project.getByRole("alert").getByText(/beklenen SHA-256 iziyle/u).waitFor();
  await indexPin.fill(sha(bytes));await inspect.click();
  await inspectIndex(desktop,bytes);
  const wrong=await connect(desktop,names[1],packets[1],resume);
  await wrong.getByRole("alert").getByText(/bu paketin ilk iş sırasından gelmiyor|Öykü dosyası .* eşleşmedi/u).waitFor();
  await connect(desktop,names[0],packets[0],resume);
  const resumed=desktop.roster.getByRole("region",{name:"Ciltten açılan tek portre paketi",exact:true});
  await resumed.getByText(/Açık iş sırası: 24\/25 rol/u).waitFor();
  const roleButtons=resumed.getByRole("button",{name:/için yalnız bu işi seç/u});
  assert.equal(await roleButtons.count(),24);
  assert.equal(await roleButtons.filter({hasText:"Öykü Oyuncusu 01"}).count(),0);
  assert.deepEqual(desktop.posts,[]);
  assert.deepEqual(await desktop.state(),{outputs:[first.job],worker_starts:1});
  await resumed.getByRole("button",{name:"Proje paketleri listesine dön",exact:true}).click();
  const filter=desktop.project.getByLabel("Proje cildinde rol veya çıktı ara",{exact:true});
  await filter.fill("oyuncu-30");
  const results=desktop.project.getByRole("list",{name:"Ciltte bulunan roller",exact:true});
  assert.equal(await results.getByRole("listitem").count(),1);
  const reveal=results.getByRole("button",{name:"oyuncu-30 rolünün paketini seç",exact:true});
  await reveal.click();
  const target=desktop.project.getByRole("region",{name:"Seçilen proje paketini bağla",exact:true});
  await target.getByRole("heading",{name:/^son-halka/u}).waitFor();
  await target.getByRole("button",{name:"Bu paket seçimini bırak",exact:true}).click();
  assert.ok(await reveal.evaluate(e=>e===document.activeElement));
  await reveal.click();
  await target.getByRole("heading",{name:/^son-halka/u}).waitFor();
  await filter.fill("oyuncu-olmayan");
  await reveal.waitFor({state:"detached"});
  await target.getByRole("button",{name:"Bu paket seçimini bırak",exact:true}).click();
  const projectHeading=desktop.project.getByRole("heading",{name:"Açık proje cildi · 2 paket · 30 rol",exact:true});
  assert.ok(await projectHeading.evaluate(e=>e===document.activeElement),
    "closing must synchronously focus the stable project heading if the result was filtered out");
  assert.deepEqual(desktop.posts,[]);
  assert.deepEqual(await desktop.state(),{outputs:[first.job],worker_starts:1});
  await connect(desktop,names[1],packets[1]);
  const last=await bake(desktop,packets[1],-1,first);
  assert.equal(last.desired.karakter,"oyuncu-30");
  console.log(`PASS 30 stated roles (25+5), 24 exact remaining, separate native first+last and zero extra starts. ${sha(bytes)} ${first.manifestPin} ${last.manifestPin}`);
  await desktop.ctx.close();
} finally { await browser.close(); }
