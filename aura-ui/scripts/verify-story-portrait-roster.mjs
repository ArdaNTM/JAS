/** Real Chromium → local Core/Gateway → separately reviewed Blender per roster role. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {readFile, writeFile, readdir} from "node:fs/promises";
import {join, resolve} from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";

const origin=new URL(process.env.AURA_PREVIEW_URL);
assert.equal(origin.protocol,"http:");
assert.equal(origin.hostname,"127.0.0.1");
const root=resolve(process.env.AURA_PORTRE_ROSTER_CORE_ROOT);
const initial=join(root,"draft");
const output=join(root,"explicit-private-workspace");
const runner=fileURLToPath(new URL("../../core/scripts/story_portrait_roster_review.py",import.meta.url));
const sha=raw=>createHash("sha256").update(raw).digest("hex");
const read=pathname=>readFile(pathname);
const file=(name,buffer)=>({name,buffer,mimeType:"application/json"});
const recipe=async folder=>{
  const raw=await read(join(folder,"aura-portre-isleri.json"));
  return {raw,value:JSON.parse(raw),hash:sha(raw),story:await read(join(folder,"oyku.json"))};
};
const initialPacket=await recipe(initial);
assert.deepEqual(initialPacket.value.isler.map(x=>x.karakter),["jale","ipek"]);
const {chromium}=await import(pathToFileURL(process.env.AURA_BROWSER_MODULE).href);
const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE,headless:true,
  args:["--no-sandbox","--disable-background-networking","--mute-audio"]});
const api="/api/creative/local-portrait";

async function downloadFile(page,region,label,name){
  const [artifact]=await Promise.all([
    page.waitForEvent("download"),
    region.getByRole("link",{name:label,exact:true}).click(),
  ]);
  assert.equal(artifact.suggestedFilename(),name);
  return read(await artifact.path());
}

async function createInStudio(page,roster,observable,state){
  const original=await read(join(root,"original-portreler.json"));
  const body=JSON.parse(initialPacket.story);
  const names=new Map(body.characters.map(({id,name})=>[id,name]));
  const author=roster.getByRole("region",{name:"Yeni yerel portre iş sırası",exact:true});
  await roster.getByRole("button",{name:"Yeni iş sırası hazırla",exact:true}).click();
  const localStory=author.getByLabel("Yeni iş sırası için öykü dosyası",{exact:true});
  const localPortrait=author.getByLabel("Yeni iş sırası için sürüm 2 portre taslağı",{exact:true});
  const inspect=author.getByRole("button",{name:"Kaynakları yalnız bu cihazda incele",exact:true});
  await localStory.setInputFiles(file("owner-story.json",initialPacket.story));
  const incorrect=Buffer.from(JSON.stringify({...JSON.parse(original),surum:2,izin:"none"}));
  await localPortrait.setInputFiles(file("owner-portraits.json",incorrect));
  await inspect.click();
  await author.getByRole("alert").waitFor();
  await localPortrait.setInputFiles(file("owner-portraits.json",original));
  await inspect.click();
  const jobs=author.getByRole("list",{name:"Düzenlenen portre işlerinin sırası",exact:true});
  const prepare=author.getByRole("button",{name:"Yalnız seçili portrelerin iş sırasını hazırla",exact:true});
  await jobs.waitFor({state:"attached"});
  assert.equal(await prepare.isDisabled(),true,"owner must explicitly choose each role");
  assert.equal(await jobs.getByRole("listitem").count(),0);
  const labels={iris:"Ayrıntılı iris",bakis:"Yatay bakış",kas:"Kaş mimikleri","goz-acikligi":"Göz açıklığı",yuz:"Yüz işçiliği"};
  // Add in reverse. The user can set independent options and explicitly reorder.
  for(const item of initialPacket.value.isler.slice().reverse()){
    const name=names.get(item.karakter);
    await author.getByRole("checkbox",{name:name+" iş sırasına eklensin",exact:true}).check();
    const card=jobs.getByRole("group",{name:new RegExp("^"+name+" · İş","u")});
    await card.getByLabel(name+" için çıktı kısa adı",{exact:true}).fill(item.cikti_adi);
    for(const option of item.secenekler.slice().reverse())await card.getByRole("checkbox",{name:labels[option],exact:true}).check();
  }
  const [first,second]=initialPacket.value.isler;
  const firstName=names.get(first.karakter),secondName=names.get(second.karakter);
  const path=jobs.getByLabel(secondName+" için çıktı kısa adı",{exact:true});
  await path.fill(first.cikti_adi);
  assert.equal(await prepare.isDisabled(),true);
  assert.equal(await jobs.getByText("Bu çıktı adı iki ayrı işte kullanılıyor.",{exact:true}).count(),2);
  await path.fill("../not-an-output");
  assert.equal(await prepare.isDisabled(),true);
  await path.fill(second.cikti_adi);
  await jobs.getByRole("button",{name:firstName+" sırasını öne al",exact:true}).click();
  await prepare.click();
  const prepared=author.getByRole("region",{name:"Hazırlanan yerel iş sırası",exact:true});
  await prepared.waitFor();
  assert.equal(await prepared.locator("[data-roster-digest=manifest]").innerText(),initialPacket.hash);
  assert.equal(await prepared.getByRole("listitem").count(),2);
  const zip=await downloadFile(page,prepared,"İş sırasını ZIP olarak indir","aura-portre-isleri.zip");
  const selection=await downloadFile(page,prepared,"Özgün iş seçimi dosyasını indir","portre-is-secimi.json");
  assert.equal(sha(selection),initialPacket.value.secim_sha256);
  assert.equal(await prepared.locator("[data-roster-digest=selection]").innerText(),sha(selection));
  const chosenPath=join(root,"owner-selection.json"), zipPath=join(root,"owner-draft.zip"), directory=join(root,"owner-draft");
  await writeFile(chosenPath,selection,{flag:"wx"});
  await writeFile(zipPath,zip,{flag:"wx"});
  const namesInZip=execFileSync("unzip",["-Z","-1",zipPath],{encoding:"utf8"}).trim().split("\n").sort();
  assert.deepEqual(namesInZip,(await readdir(initial)).sort(),"archive has only exact reviewed portable files");
  execFileSync("unzip",["-q",zipPath,"-d",directory]);
  for(const name of namesInZip)assert.deepEqual(await read(join(directory,name)),await read(join(initial,name)),
    "independent native compiler emits exactly same file: "+name);
  const nativeArgs=["--taslak",directory,"--taslak-onayi",initialPacket.hash];
  const run=(action,args)=>execFileSync(process.env.AURA_TEST_PYTHON,[runner,action,...args],{encoding:"utf8"});
  assert.match(run("dogrula",nativeArgs),/Hiçbir onay verilmedi/u);
  assert.match(run("kaynak",[...nativeArgs,"--oyku",join(initial,"oyku.json"),"--portreler",join(root,"original-portreler.json"),
    "--secim",chosenPath,"--secim-onayi",sha(selection)]),/üç tam özgün kaynakla doğrulandı/u);
  await prepared.getByRole("button",{name:"Rol seçimlerini değiştir",exact:true}).click();
  assert.equal(await prepared.count(),0,"editing removes both previous download actions");
  await prepare.click();
  await prepared.waitFor();
  assert.equal(await prepared.locator("[data-roster-digest=manifest]").innerText(),initialPacket.hash,"unchanged review is deterministic");
  assert.deepEqual(await observable(),state,"source selection and downloads must not start a provider");
  await prepared.getByRole("button",{name:"Hazırlanan iş sırasını incele",exact:true}).click();
  await roster.getByRole("list",{name:"Bu iş sırasındaki roller",exact:true}).waitFor();
  await roster.getByRole("button",{name:"İş sırasının hazırlandığı ekrana dön",exact:true}).click();
  await prepared.getByRole("button",{name:"Hazırlanan iş sırasını incele",exact:true}).click();
}

try {
  const prior=[];
  let previousReport;
  for(const [number,width] of [390,1280].entries()){
    const currentFolder=number===0?initial:join(root,"remaining");
    const current=await recipe(currentFolder);
    assert.deepEqual(current.story,initialPacket.story);
    const chosen=current.value.isler[0];
    const original=initialPacket.value.isler[number];
    assert.deepEqual(chosen,original,"resume must preserve original exact approved inputs");
    const portrait=await read(join(currentFolder,chosen.portre_dosyasi));
    assert.equal(sha(portrait),chosen.portre_sha256);
    const ctx=await browser.newContext({viewport:{width,height:900},hasTouch:width===390,serviceWorkers:"block"});
    const page=await ctx.newPage();
    page.setDefaultTimeout(7500);
    const outside=[],errors=[],writes=[];
    const responses=new Map();
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",route=>{
      const target=new URL(route.request().url());
      if(target.origin!==origin.origin){outside.push(target.hostname);return route.abort();}
      if(!target.pathname.startsWith(api+"/")||route.request().method()!=="POST")return route.continue();
      const body=route.request().postDataJSON();
      writes.push({path:target.pathname,body});
      return route.fetch({timeout:60_000}).then(async response=>{
        responses.set(target.pathname,{status:response.status(),body:await response.json()});
        return route.fulfill({response});
      });
    });
    const direct=(path,data)=>ctx.request.post(new URL(path,origin).href,{data});
    const observable=async()=>{
      const reply=await ctx.request.get(new URL("/api/browser-test/portrait-roster-state",origin).href);
      assert.equal(reply.status(),200);
      return reply.json();
    };
    const previous={outputs:initialPacket.value.isler.slice(0,number).map(x=>x.cikti_adi).sort(),worker_starts:number};
    assert.deepEqual(await observable(),previous);
    await page.goto(origin.href,{waitUntil:"domcontentloaded"});
    await page.getByRole("button",{name:"AURA kısayolları",exact:true}).click();
    const images=page.getByRole("button",{name:"Görüntü stüdyosu",exact:true});
    if(!await images.isVisible())await page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true}).click();
    await images.click();
    const studio=page.getByRole("region",{name:"Öykü portre atölyesi",exact:true});
    await studio.getByRole("button",{name:"Portre atölyesini aç",exact:true}).click();
    const roster=studio.getByRole("region",{name:"Yerel portre iş sırası",exact:true});
    await roster.getByRole("button",{name:"Portre iş sırasını aç",exact:true}).click();
    if(number===0)await createInStudio(page,roster,observable,previous);
    else {
      const rosterFile=roster.getByLabel(/^Yerel iş sırası dosyası/u);
      const storyFile=roster.getByLabel(/^İş sırasındaki tam öykü dosyası/u);
      const rosterPin=roster.getByLabel("İş sırasının beklenen SHA-256 izi",{exact:true});
      const verify=roster.getByRole("button",{name:"İş sırasını yalnız bu cihazda doğrula",exact:true});
      await rosterFile.setInputFiles(file("aura-portre-isleri.json",current.raw));
      await storyFile.setInputFiles(file("oyku.json",Buffer.concat([current.story,Buffer.from(" ")])));
      await rosterPin.fill("0".repeat(64));
      await verify.click();
      await roster.getByRole("alert").getByText(/İş sırası dosyası beklenen izle eşleşmedi/u).waitFor();
      await rosterPin.fill(current.hash);
      await verify.click();
      await roster.getByRole("alert").getByText(/Öykü dosyası .* eşleşmedi/u).waitFor();
      await storyFile.setInputFiles(file("oyku.json",current.story));
      await verify.click();
    }
    const roleList=roster.getByRole("list",{name:"Bu iş sırasındaki roller",exact:true});
    await roleList.waitFor();
    assert.equal(await roleList.getByRole("listitem").count(),current.value.isler.length);
    assert.ok(await roster.getByRole("heading",{name:number===0?/İncelenen portre işleri/u:/Kalan portre işleri/u}).evaluate(e=>e===document.activeElement));
    const roleButtons=roleList.getByRole("button",{name:/için yalnız bu işi seç/u});
    const chosenButton=roleButtons.nth(0);
    const local=roster.getByRole("region",{name:"İzinli yerel portre üretimi"});
    async function selectRole(button,filename,raw){
      await button.click();
      const picker=roster.getByLabel("Seçilen tek karakterin portre dosyası",{exact:true});
      if(number===0)assert.equal(await picker.count(),0,"authored snapshot supplies only the chosen local portrait");
      else await picker.setInputFiles(file(filename,raw));
      await roster.getByRole("button",{name:"Yalnız bu portreyi yerelde hazırla",exact:true}).click();
    }
    const report=roster.getByRole("region",{name:"Yerel teslim raporu",exact:true});
    async function loadReport(raw,pin=sha(raw)){
      const opener=report.getByRole("button",{name:"Yalnız yerel teslim raporu aç",exact:true});
      if(await opener.isVisible())await opener.click();
      await report.getByLabel("Doğrulanmış yerel teslim raporu dosyası",{exact:true}).setInputFiles(file("teslim.json",raw));
      await report.getByLabel("Teslim raporunun beklenen SHA-256 izi",{exact:true}).fill(pin);
      await report.getByRole("button",{name:"Teslim raporunu yalnız yerelde oku",exact:true}).click();
    }
    if(number){
      await loadReport(previousReport);
      await report.getByRole("alert").getByText(/Bu rapor açık iş sırasına .* ait değil/u).waitFor();
      await report.getByRole("button",{name:"Teslim raporunu bırak",exact:true}).click();
      assert.equal(await roster.getByText("Seçilen rapora göre yerel dosyalar eşleşti.",{exact:true}).count(),0);
    }
    if(number){
      await selectRole(chosenButton,chosen.portre_dosyasi,Buffer.concat([portrait,Buffer.from(" ")]));
      await roster.getByRole("alert").getByText(/Hazırlık sırasında incelenmiş kaynak değişti/u).waitFor();
    }
    await selectRole(chosenButton,chosen.portre_dosyasi,portrait);
    await local.getByRole("region",{name:"İzin bekleyen üretim seçimi",exact:true}).waitFor();
    assert.equal(await local.getByRole("checkbox").count(),0,"fixed choices are not editable");
    assert.equal(await local.getByLabel(/Yerel çıktı klasörünün kısa adı/u).count(),0);
    assert.ok((await local.innerText()).includes(chosen.cikti_adi));
    assert.deepEqual(writes,[]);
    const checkBefore=await observable();
    assert.deepEqual(checkBefore,previous,"draft viewing must not start a provider");
    await local.getByRole("button",{name:"Ayrı yetkili inceleme iste",exact:true}).click();
    const pending=local.getByRole("region",{name:"Yerel üretim onay durumu",exact:true});
    await pending.waitFor();
    assert.equal(responses.get(api+"/incele").status,202);
    const review=responses.get(api+"/incele").body;
    const token=review.onay_kimligi;
    const payload={oyku:current.story.toString("base64"),oyku_izi:current.value.oyku_sha256,
      portre:portrait.toString("base64"),portre_izi:chosen.portre_sha256,karakter:chosen.karakter,
      cikti_adi:chosen.cikti_adi,secenekler:chosen.secenekler};
    assert.deepEqual(writes[0],{path:api+"/incele",body:payload},"same options/plans in draft and actual browser");
    assert.deepEqual(review.inceleme.secenekler,chosen.secenekler);
    const attempt={...payload,onay_kimligi:token};
    assert.equal((await direct(api+"/uret",attempt)).status(),403);
    assert.deepEqual(await observable(),previous);
    if(number) {
      assert.notEqual(prior[0].token,token);
      assert.equal((await direct(api+"/uret",{...attempt,onay_kimligi:prior[0].token})).status(),403);
    }
    if(number===0){
      const other=current.value.isler[1];
      const otherRaw=await read(join(currentFolder,other.portre_dosyasi));
      await selectRole(roleButtons.nth(1),other.portre_dosyasi,otherRaw);
      assert.equal(await pending.count(),0,"changing actors must discard the prior role's local approval");
      await local.getByLabel(/^Önceki yerel inceleme kimliği/u).fill(token);
      await local.getByRole("button",{name:"Önceki incelemeyi bu kesin seçime bağla",exact:true}).click();
      await local.getByRole("alert").waitFor();
      assert.equal(await pending.count(),0,"another actor cannot attach the token");
      assert.deepEqual(await observable(),previous);
      await selectRole(chosenButton,chosen.portre_dosyasi,portrait);
      await local.getByLabel(/^Önceki yerel inceleme kimliği/u).fill(token);
      await local.getByRole("button",{name:"Önceki incelemeyi bu kesin seçime bağla",exact:true}).click();
      await pending.getByRole("status").getByText("Yetkili inceleme bekleniyor.",{exact:true}).waitFor();
    }
    const independent=await direct("/api/browser-test/portrait-roster-review",{approval:token});
    assert.equal(independent.status(),200);
    await pending.getByRole("button",{name:"Bu incelemenin durumunu kontrol et",exact:true}).click();
    await pending.getByRole("status").getByText("Ayrı yetkili onayı doğrulandı.",{exact:true}).waitFor();
    await pending.getByRole("checkbox",{name:"Onaylı bu seçimi yerelde üret",exact:true}).check();
    await pending.getByRole("button",{name:"Onaylı yerel üretimi dene",exact:true}).click();
    const result=local.getByRole("region",{name:"Doğrulanan yerel üretim makbuzu",exact:true});
    await result.waitFor({timeout:60_000});
    const baked=responses.get(api+"/uret");
    assert.equal(baked.status,200);
    assert.deepEqual(baked.body.makbuz.options,chosen.secenekler);
    assert.deepEqual(writes.at(-1),{path:api+"/uret",body:attempt});
    const packagePath=join(output,chosen.cikti_adi);
    const receipt=await read(join(packagePath,"uretim-makbuzu.json"));
    assert.deepEqual(JSON.parse(receipt),baked.body.makbuz);
    const manifestRaw=await read(join(packagePath,"manifest.json"));
    assert.equal(sha(manifestRaw),baked.body.makbuz.manifest_sha256);
    const manifest=JSON.parse(manifestRaw);
    assert.deepEqual(manifest.characters.map(x=>x.id),[chosen.karakter]);
    assert.deepEqual(manifest.locations.map(x=>x.id),[chosen.mekan]);
    for(const [key,expected] of Object.entries(baked.body.makbuz.files))
      assert.equal(sha(await read(join(packagePath,key))),expected);
    assert.equal((await ctx.request.get(new URL(api+"/"+chosen.cikti_adi+"/karakter-"+chosen.karakter+".glb",origin).href)).status(),404);
    assert.deepEqual(await observable(),{outputs:[...previous.outputs,chosen.cikti_adi].sort(),worker_starts:number+1});
    const ledger=roster.getByRole("region",{name:"Bu oturumdaki teslim seçimi",exact:true});
    const ledgerCheck=ledger.getByRole("checkbox",{name:/makbuzunu ekle/u});
    const stageLedger=ledger.getByRole("button",{name:"Yalnız seçili makbuzların dosyasını hazırla",exact:true});
    const downloadLink=ledger.getByRole("link",{name:"Teslim seçimini indir",exact:true});
    assert.equal(await ledgerCheck.count(),1,"not every roster role has a verified receipt");
    assert.equal(await stageLedger.isDisabled(),true,"no receipt is selected automatically");
    const reportWriteCount=writes.length;
    await ledgerCheck.check();
    await stageLedger.click();
    await downloadLink.waitFor();
    await ledgerCheck.uncheck();
    await downloadLink.waitFor({state:"detached"});
    await ledgerCheck.check();
    await stageLedger.click();
    const [download]=await Promise.all([page.waitForEvent("download"),downloadLink.click()]);
    assert.equal(download.suggestedFilename(),"portre-teslim-secimi.json");
    const artifact=await read(await download.path());
    const fromBrowser=JSON.parse(artifact);
    assert.deepEqual(fromBrowser,{surum:1,taslak_sha256:current.hash,teslimler:[
      {karakter:chosen.karakter,makbuz_sha256:sha(receipt)},
    ]},"owner download must contain the actual native published receipt hash");
    assert.ok(await ledger.getByText(sha(artifact),{exact:true}).isVisible());
    assert.equal(writes.length,reportWriteCount);
    assert.equal(artifact.includes(token),false);
    prior.push({...fromBrowser.teslimler[0],token});
    const received=number===0?artifact:Buffer.from(JSON.stringify({surum:1,taslak_sha256:initialPacket.hash,
      teslimler:prior.map(({karakter,makbuz_sha256})=>({karakter,makbuz_sha256}))})+"\n");
    if(number){
      const separately=join(root,"teslim-kalan.json");
      await writeFile(separately,artifact,{flag:"wx"});
      const checkResume=execFileSync(process.env.AURA_TEST_PYTHON,[runner,"durum",
        "--taslak",currentFolder,"--taslak-onayi",current.hash,"--yerel-cikti-koku",output,
        "--teslimler",separately,"--teslim-onayi",sha(artifact)],{encoding:"utf8"});
      assert.deepEqual(JSON.parse(checkResume).isler.map(({karakter,durum})=>[karakter,durum]),[["ipek","dosyalar_eslesti"]]);
    }
    const selected=join(root,"teslim-"+number+".json");
    await writeFile(selected,received,{flag:"wx"});
    const args=["--taslak",initial,"--taslak-onayi",initialPacket.hash,"--yerel-cikti-koku",output,
      "--teslimler",selected,"--teslim-onayi",sha(received)];
    const run=(action,params=args)=>execFileSync(process.env.AURA_TEST_PYTHON,[runner,action,...params],{encoding:"utf8"});
    const reportBytes=Buffer.from(run("durum"));
    const checked=JSON.parse(reportBytes);
    if(number===0){
      previousReport=reportBytes;
      const beforeCount=writes.length;
      await loadReport(reportBytes,"0".repeat(64));
      await report.getByRole("alert").getByText(/Teslim raporu beklenen izle eşleşmedi/u).waitFor();
      await loadReport(reportBytes);
      await roster.getByText("Seçilen rapora göre yerel dosyalar eşleşti.",{exact:true}).waitFor();
      await roster.getByText("Raporda bu role ait teslim seçilmemiş.",{exact:true}).waitFor();
      const actual=checked.isler[0];
      await roleList.getByText(/için teslim izleri/u).click();
      assert.equal(await roleList.getByText(actual.makbuz_sha256,{exact:true}).isVisible(),true);
      assert.equal(await roleList.getByText(actual.bildirim_sha256,{exact:true}).isVisible(),true);
      assert.equal(writes.length,beforeCount,"opening report must not POST or touch Gateway");
    }
    assert.deepEqual(checked.isler.map(row=>row.durum),number===0?
      ["dosyalar_eslesti","teslim_secilmedi"]:["dosyalar_eslesti","dosyalar_eslesti"]);
    const remainder=join(root,number===0?"remaining":"not-produced");
    const response=run("kalan",[...args,"--cikti",remainder]);
    if(number===0){
      assert.match(response,/Kalan yerel/);
      const left=await recipe(remainder);
      assert.deepEqual(left.value.isler,[initialPacket.value.isler[1]]);
      assert.match(run("kalan-dogrula",["--taslak",remainder,"--taslak-onayi",left.hash,
        "--ilk-taslak",initial,"--ilk-taslak-onayi",initialPacket.hash,...args.slice(4)]),/Hiçbir onay taşınmadı/u);
    }else{
      assert.match(response,/kalan iş yok/u);
      assert.equal((await readdir(root)).includes("not-produced"),false);
    }
    assert.deepEqual([errors,outside],[[],[]]);
    await ctx.close();
    console.log(`PASS ${width}: ${chosen.karakter} approved independently, real native package and browser-downloaded receipt selection, exact ${number===0?"one-role remainder":"all roles matched"}.`);
  }
} finally { await browser.close(); }
