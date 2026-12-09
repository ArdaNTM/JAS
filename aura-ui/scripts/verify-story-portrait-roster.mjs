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
  return {value:JSON.parse(raw),hash:sha(raw),story:await read(join(folder,"oyku.json"))};
};
const initialPacket=await recipe(initial);
assert.deepEqual(initialPacket.value.isler.map(x=>x.karakter),["jale","ipek"]);
const {chromium}=await import(pathToFileURL(process.env.AURA_BROWSER_MODULE).href);
const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE,headless:true,
  args:["--no-sandbox","--disable-background-networking","--mute-audio"]});
const api="/api/creative/local-portrait";
const featureLabels={
  iris:"Ayrıntılı iris",bakis:"Yatay bakış",kas:"Kaş mimikleri","goz-acikligi":"Göz açıklığı",yuz:"Yüz işçiliği",
};

try {
  const prior=[];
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
    await studio.getByLabel("Portre öyküsü dosyası seç",{exact:true}).setInputFiles(file("oyku.json",current.story));
    await studio.getByRole("status").getByText(/öykü karakteri bulundu/u).waitFor();
    await studio.getByLabel("Portre taslağı aç",{exact:true}).setInputFiles(file(chosen.portre_dosyasi,portrait));
    await studio.getByRole("status").getByText(/Portre taslağı açıldı/u).waitFor();
    await studio.getByLabel("Öykü karakteri",{exact:true}).selectOption(chosen.karakter);
    await studio.getByRole("button",{name:"Portre planını incele",exact:true}).click();
    const local=studio.getByRole("region",{name:"İzinli yerel portre üretimi"});
    await local.getByRole("button",{name:"İzinli üretim seçimini aç",exact:true}).click();
    await local.getByRole("radio",{name:"Ayrıntıları tek tek seç",exact:true}).check();
    for(const [key,text] of Object.entries(featureLabels).reverse())
      await local.getByRole("checkbox",{name:text,exact:true}).setChecked(chosen.secenekler.includes(key));
    await local.getByLabel(/Yerel çıktı klasörünün kısa adı/u).fill(chosen.cikti_adi);
    await local.getByRole("button",{name:"Yalnız seçili portreyi üretim için incele",exact:true}).click();
    await local.getByRole("region",{name:"İzin bekleyen üretim seçimi",exact:true}).waitFor();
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
    prior.push({karakter:chosen.karakter,makbuz_sha256:sha(receipt),token});
    const received=Buffer.from(JSON.stringify({surum:1,taslak_sha256:initialPacket.hash,
      teslimler:prior.map(({karakter,makbuz_sha256})=>({karakter,makbuz_sha256}))})+"\n");
    const selected=join(root,"teslim-"+number+".json");
    await writeFile(selected,received,{flag:"wx"});
    const args=["--taslak",initial,"--taslak-onayi",initialPacket.hash,"--yerel-cikti-koku",output,
      "--teslimler",selected,"--teslim-onayi",sha(received)];
    const run=(action,params=args)=>execFileSync(process.env.AURA_TEST_PYTHON,[runner,action,...params],{encoding:"utf8"});
    const checked=JSON.parse(run("durum"));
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
    console.log(`PASS ${width}: ${chosen.karakter} approved independently, real native package, exact ${number===0?"one-role remainder":"all roles matched"}.`);
  }
} finally { await browser.close(); }
