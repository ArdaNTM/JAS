/**
 * Reproducible, isolated AURA desktop/mobile software acceptance. The suite
 * runs the exact checked-out UI and real Core/HTTP/SSE with a synthetic
 * recognizer/model and Chromium's native offline renderer (no devices).
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { access, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const app=fileURLToPath(new URL("../",import.meta.url));
const root=resolve(app,"..");
const LOOPBACK="127.0.0.1";
const MAX_CAPTURE=320_000;
const ownTest="tests/browser/";
const ownScripts="scripts/";
const checks = [
  { id:"yanit-zinciri", path:ownTest+"verified-voice-core.mjs", expects:/PASS Chromium → Vite → Core/,
    fact:"Yerel Core, model uç zamanlaması ve ilk güvenli sesin tutulmaması." },
  { id:"yaniti-yerelde-yinele", path:ownTest+"verified-acoustic-answer-replay.mjs",
    expects:/PASS 1280: cut is ineligible; same-session acoustic replay/,
    fact:"Aynı oturumda biten yanıt yeniden seslenir; kesilen yanıt ve tekrar konuşma belleğine girmez." },
  { id:"amblem-yerel-ses-cozumu", path:ownScripts+"verify-astral-transcribing.mjs",
    expects:/PASS 390:/,
    fact:"Gerçek yazılım ses çözümlemesi beklerken amblem sahte dinleme göstermez; durdurma erişilir." },
  { id:"akustik-durma-nedeni", path:ownScripts+"verify-astral-acoustic-stop-status.mjs",
    expects:/PASS 390:/,
    fact:"Yerel ses akışı gerçekten durunca kapalı ana ekranda bir neden görünür; yeniden izin açılmaz." },
  { id:"durdurma-yaninda-araclar", path:ownScripts+"verify-astral-quiet-capture.mjs", args:["--privacy-lanes-only"],
    expects:/PASS 1280:.*sole Stop/,
    fact:"Yüksek büyütmede araç, tek mikrofon durdurucusunu örtmeden açılır; dar görünümde durdurma korunur." },
  { id:"durdurma-yaninda-kisayol", path:ownScripts+"verify-astral-quiet-capture.mjs", args:["--crest-privacy-lanes"],
    expects:/PASS 1280: native crest side lane.*sole Stop/,
    fact:"Yüksek büyütmede amblem kısayolu klavyeyle erişilir; tek mikrofon durdurma düğmesi her durumda korunur." },
  { id:"bekleyen-istemciden-donus", path:ownTest+"verified-voice-delivery-recovery.mjs",
    expects:/PASS 1280: real Core interim HTTP writer timed out/,
    fact:"Sıkışan istemci eski ara yanıtı duyurmaz; yeni gerçek arayüz hitabı kendi yerel sesini sıraya alır." },
  { id:"dijital-ses", path:ownTest+"acoustic-targeted-interrupt.mjs", args:["--lead-in-only"], expects:/PASS acoustic cut synchronously revokes/,
    fact:"Sanal ses örnekleri, ilk sessizlik ve sonraki doğal durak." },
  { id:"kisa-turkce-karsilik", path:ownTest+"acoustic-targeted-interrupt.mjs", args:["--acknowledgment-only"],
    expects:/PASS brief Turkish acknowledgment:/,
    fact:"Kesin ilk Türkçe karşılık, modelin açıklaması bekletilirken tek başına çalmaya hazırlandı." },
  { id:"ilk-ses-istegi-reddi", path:ownTest+"acoustic-targeted-interrupt.mjs", args:["--first-synthesis-failure-only"],
    expects:/PASS first synthesis failure: late HTTP failure cannot revoke already-started output/,
    fact:"İlk ses isteği reddedildiğinde uyuşmayan yanıt iptal olur; başlamış sesin üstüne eski hata yazılmaz." },
  { id:"onayli-ilk-ses-cozulemedi", path:ownTest+"acoustic-targeted-interrupt.mjs", args:["--acknowledged-audio-failure-only"],
    expects:/PASS acknowledged first audio failure: dispatched continuation remains eligible/,
    fact:"İlk ses onaylı olsa da oynatılamazsa yalnız bekleyen tur biter; gönderilen devam korunur." },
  { id:"sessiz-kesmeden-sonra-hitap", path:ownTest+"acoustic-targeted-interrupt.mjs", args:["--manual-quiet-cut-only"],
    expects:/PASS manual quiet cut: active playback keeps the echo guard/,
    fact:"Çalmayan yanıt kesilince yeni hitap yankı beklemez; gerçekten çalan sesin koruması kalır." },
  { id:"onayli-ses-olayi-gelmedi", path:ownTest+"acoustic-targeted-interrupt.mjs", args:["--missing-ready-only"],
    expects:/PASS missing AudioReady: valid continuing speech retains authority/,
    fact:"İlk ses olayı süresinde gelmezse eski bekleme biter; geç ses ve başlatılmış devam birbirine karışmaz." },
  { id:"onayli-ilk-ses-uzaktan-kesildi", path:ownTest+"acoustic-targeted-interrupt.mjs", args:["--remote-ack-cut-only"],
    expects:/PASS acknowledged remote stop: valid continuing speech retains authority/,
    fact:"Çalmayan ilk ses kesin kesilince eski bekleme biter; yanlış kapsam ve çalan devam etkilenmez." },
  { id:"tamamlanan-sesi-yeniden-kesme", path:ownTest+"acoustic-targeted-interrupt.mjs", args:["--completed-cut-only"],
    expects:/PASS completed cut ticket: next pre-synthesis cancel is browser-only/,
    fact:"Önceki ses bittiyse yeni metni durdurmak eski sesi hedeflemez; güncel ses ve geçmiş korunur." },
  { id:"ilk-ses-cikisi-kesintisi", path:ownTest+"acoustic-targeted-interrupt.mjs", args:["--output-loss-only"],
    expects:/PASS browser output loss: independently issued continuation resumes after suspension/,
    fact:"İlk yerel oynatma durursa eski model beklemesi kapanır; kabul edilmiş devam ve yeni hitap korunur." },
  { id:"kalan-ses-parcasini-kes", path:ownTest+"acoustic-targeted-interrupt.mjs", args:["--fallback-target-only"],
    expects:/PASS exact fallback: retiring the newest clip preserves the actual preceding target/,
    fact:"Sıradaki ses iptal olsa da hâlâ geçerli parça doğru hedeflenir; tamamlanmış ses geri gelmez." },
  { id:"eski-kesme-uyarisi", path:ownTest+"acoustic-targeted-interrupt.mjs", args:["--obsolete-cut-warning-only"],
    expects:/PASS acoustic warning:/,
    fact:"Eski kesme isteğinin hatası yeni Türkçe yanıtı ezmez; geçerli kesme hatası görünebilir." },
  { id:"onay-sirasi", path:ownTest+"acoustic-targeted-interrupt.mjs", args:["--ack-handoff-only"], expects:/PASS/,
    fact:"Geciken doğrulama, ses sırası ve kapsamlı iptal." },
  { id:"amblem-hareketi", path:ownScripts+"verify-astral-motion-visible-start.mjs", expects:/PASS.*(?:390|1280)/i,
    fact:"Amblem hareketi ve görünür iptal/manuel adım; gerçek mikrofon açılmaz." },
  { id:"gercek-amblem-hareketi", path:ownScripts+"verify-astral-effective-motion.mjs",
    expects:/PASS 390: physical motion vs stored and staged choice/,
    fact:"Sistemin sabitlediği amblem, kayıtlı ve önizlenen hareketten ayrı gösterilir." },
  { id:"amblem-yuzeyleri", path:ownScripts+"verify-astral-palette-comparison.mjs", expects:/PASS.*(?:390|1280)/i,
    fact:"Aynı örnekte iki gerçek yüzey; büyük yazı ve klavye karşılaştırması." },
  { id:"konusma-ve-gorunum", path:ownTest+"acoustic-and-appearance-isolation.mjs", expects:/PASS.*1280.*one live browser session/i,
    fact:"Görünüm taslağı açıkken mevcut ses ve sonraki ayrı hitap kendi oturumunda kalır." },
  { id:"gorsele-sigan-cizim", path:ownScripts+"verify-astral-visual-viewport-paint.mjs", expects:/PASS 390.*genuinely hidden/,
    fact:"Yerel tarayıcı yakınlaştırmasında yalnız gerçekten görünür amblem çizilir." },
  { id:"gorunur-ortam", path:ownScripts+"verify-astral-ambient-visibility.mjs", expects:/PASS 390.*off-window timelines froze/,
    fact:"Yerel tarayıcı yakınlaştırmasında yalnız görülebilecek atmosfer katmanları hareket eder." },
  { id:"istege-bagli-tanilama", path:ownScripts+"verify-astral-deferred-voice-diagnostics.mjs",
    expects:/PASS 390: quiet-home defers local voice diagnostics/,
    fact:"İsteğe bağlı ses tanılaması yalnız açık seçimde yüklenir; mikrofon kullanılmaz." },
  { id:"yazi-mandali-paleti", path:ownScripts+"verify-astral-writer-palette.mjs", expects:/PASS 390:/,
    fact:"Gizli yazı geçidi sistem karşıtlık renklerinde odak ve görünür işaretini koruyor." },
  { id:"kisa-pencerede-yazi-mandali", path:ownScripts+"verify-astral-quiet-short-window.mjs",
    expects:/PASS 568×320 forced: separate first-view crest and writing latch/,
    fact:"Kısa pencerede yazı oku ilk görünümde; kapatınca odak ve gönderilmemiş bağlantı korunur." },
  { id:"buyuk-yazi-kisa-pencere", path:ownScripts+"verify-astral-quiet-short-window.mjs", args:["--large-label"],
    expects:/PASS 390×300 forced text 200%: separate first-view crest and writing latch/,
    fact:"Kısa pencerede yüzde 200 yazıda AURA durumu ve sohbet oku ayrı ve görünür kalıyor." },
  { id:"yazi-mandali-odagi", path:ownScripts+"verify-astral-writer-latch-focus.mjs",
    expects:/PASS 390:.*2\.35× keyboard keeps visible focus/,
    fact:"Yazıyı alt okla kapatınca odak aynı düğmede ve taslak yerinde kalır." },
  { id:"cekirdek-erisim-sirasi", path:ownScripts+"verify-astral-core-health-order.mjs",
    expects:/PASS 390: delayed health ordering/,
    fact:"Ulaşılabilir sınırlı çekirdek çevrimdışı görünmez; eski hata yeni durumu bozamaz." },
  { id:"cekirdek-ilk-kontrol", path:ownScripts+"verify-astral-core-checking.mjs",
    expects:/PASS 390: initial probe pending/,
    fact:"İlk bağlantı kontrolü, doğrulanmış çevrimdışı durum ve geri bağlantı ayrı gösterilir." },
  { id:"ses-yaniti-baglantisi", path:ownScripts+"verify-astral-voice-output-status.mjs",
    expects:/PASS 390:/,
    fact:"Mikrofon açıkken yanıt bağlantısının kesilmesi ve isteyerek susturma ayrı gösterilir." },
  { id:"mikrofon-hazirligi", path:ownScripts+"verify-astral-capture-arming.mjs",
    expects:/PASS 390: real delayed permission is distinct/,
    fact:"İzin beklerken tek doğru hazırlık durumu; geç kalan kayıt akışı yalnız kendi oturumunda kapanır." },
  { id:"yeniden-seslendirme", path:ownScripts+"verify-astral-replay-presence.mjs",
    expects:/PASS 390: accepted native replay phase=speaking/,
    fact:"Amblem yalnız kabul edilen ses çalınca konuşma durumuna geçer; mikrofon açılmaz." },
  { id:"gorsel-yedek", path:ownScripts+"verify-astral-demo-canvas-fallback.mjs", expects:/PASS.*(?:390|1280)/i,
    fact:"Çizim donanımı kullanılamadığında yerel SVG ve geri dönülebilir görünüm." },
];

function outputPath(value) {
  if(typeof value!=="string"||!value||!isAbsolute(value))throw Error("Çıktı için mutlak, yeni bir klasör seç.");
  const output=resolve(value);
  const local=relative(root,output);
  if(!local.startsWith("..")&&!isAbsolute(local))throw Error("Kanıtlar kaynak deposunun dışında yazılmalı.");
  return output;
}

async function fixtureFile(value, label, execute=false) {
  if(typeof value!=="string"||!value||!isAbsolute(value))throw Error(label+" için mevcut yerel dosya yolunu ver.");
  const file=await realpath(value);
  if(!(await stat(file)).isFile())throw Error(label+" normal yerel dosya olmalı.");
  await access(file,execute?constants.X_OK:constants.R_OK);
  return execute ? resolve(value) : file;
}

function diagnostic(raw,secret) {
  return raw.replaceAll(secret,"[yerel-deneme-anahtari]").replace(/\x1b\[[0-9;]*m/g,"");
}

function safeBase(temp) {
  const parent=process.env;
  const keys=["PATH","PATHEXT","SYSTEMROOT","SystemRoot","WINDIR","LANG","LC_ALL",
    "LD_LIBRARY_PATH","DYLD_LIBRARY_PATH","LIBGL_DRIVERS_PATH","TERM"];
  const env=Object.fromEntries(keys.flatMap(key=>parent[key]===undefined?[]:[[key,parent[key]]]));
  return {...env, HOME:temp, USERPROFILE:temp, TMPDIR:temp, TEMP:temp, TMP:temp,
    XDG_DATA_HOME:join(temp,"data"),XDG_CONFIG_HOME:join(temp,"config"),XDG_CACHE_HOME:join(temp,"cache"),
    AURA_EVOLUTION_ROOT:join(temp,"evolution"),NO_PROXY:LOOPBACK,no_proxy:LOOPBACK,
    PYTHONNOUSERSITE:"1",PYTHONDONTWRITEBYTECODE:"1",PYTHONIOENCODING:"utf-8"};
}

function processLog(command,args,cwd,env) {
  const child=spawn(command,args,{cwd,env,stdio:["ignore","pipe","pipe"],windowsHide:true,detached:process.platform!=="win32"});
  let content="",hitLimit=false;
  const lines=new Set();
  function record(data) {
    if(hitLimit)return;
    const value=data.toString("utf8");
    if(content.length+value.length>MAX_CAPTURE){
      content+="\n[yerel deneme günlüğü sınırlandırıldı]\n";
      hitLimit=true;
    }else content+=value;
    for(const listener of lines)listener(content);
  }
  child.stdout.on("data",record);
  child.stderr.on("data",record);
  const finished=new Promise((resolve,reject)=>{
    child.once("error",reject);
    child.once("close",(code,signal)=>resolve({code,signal}));
  });
  // Detached POSIX children include Chromium's short-lived renderer helpers.
  function signal(kind){
    if(child.exitCode!==null||child.signalCode!==null||!child.pid)return;
    try{
      if(process.platform==="win32")child.kill(kind);
      else process.kill(-child.pid,kind);
    }catch(error){if(error.code!=="ESRCH")throw error;}
  }
  async function stop(){
    signal("SIGTERM");
    await Promise.race([finished.catch(()=>{}),new Promise(resolve=>setTimeout(resolve,1500).unref())]);
    signal("SIGKILL");
    await finished.catch(()=>{});
  }
  async function readiness(regex,waitMs) {
    let timer,listener;
    try{
      return await Promise.race([
        new Promise(resolve=>{
          listener=buffer=>{const match=buffer.match(regex);if(match)resolve(match);};
          lines.add(listener);listener(content);
        }),
        finished.then(()=>{throw Error("Yerel deneme süreci hazır olmadan kapandı.");}),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Yerel sürecin açılışı beklenen sürede tamamlanmadı.")),waitMs);}),
      ]);
    } finally {clearTimeout(timer);lines.delete(listener);}
  }
  return {finished,stop,readiness,get content(){return content;}};
}

function port(value) {
  const converted=typeof value==="string"&&/^\d{4,5}$/u.test(value)?Number(value):value;
  if(!Number.isSafeInteger(converted)||converted<1024||converted>65535)throw Error("Deneme yalnız özel yerel bağlantı noktası kullanır.");
  return converted;
}

async function currentLock() {
  const raw=await readFile(join(root,"release-manifest.final.json"),"utf8");
  if(raw.length>4_000_000)throw Error("Sürüm kaydı boyutu beklenenden büyük.");
  const value=JSON.parse(raw);
  if(typeof value.release_digest!=="string"||!/^sha256:[a-f0-9]{64}$/u.test(value.release_digest)){
    throw Error("Tam AURA sürüm izi geçersiz.");
  }
  return value.release_digest;
}

async function main() {
  const {values}=parseArgs({options:{
    python:{type:"string"},chromium:{type:"string"},playwright:{type:"string"},
    cikti:{type:"string"},yardim:{type:"boolean"},
  },strict:true,allowPositionals:false});
  if(values.yardim){
    console.log("node scripts/verify-turkish-cockpit-candidate.mjs --python MUTLAK --chromium MUTLAK --playwright MUTLAK --cikti YENI_MUTLAK");
    console.log("Her denemede kaynak izleri kontrol edilir ve arayüz yeni dizinde derlenir. Fiziksel mikrofon, hoparlör veya gerçek model kullanılmaz.");
    return;
  }
  const output=outputPath(values.cikti);
  const [python,chromium,playwright,candidate]=await Promise.all([
    fixtureFile(values.python,"Kurulu Python",true),
    fixtureFile(values.chromium,"Kurulu Chromium",true),
    fixtureFile(values.playwright,"Kurulu Playwright modülü"),
    currentLock(),
  ]);
  const outputParent=await realpath(dirname(output));
  if(resolve(outputParent,output.split(/[\\/]/u).at(-1))!==output)throw Error("Kanıt klasörü bağlantı üzerinden yazılamaz.");
  await mkdir(output,{mode:0o700});
  const temp=await mkdtemp(join(tmpdir(),"aura-cockpit-fixture-"));
  const secret="synthetic-browser-"+randomBytes(24).toString("hex");
  const env=safeBase(temp);
  for(const key of ["XDG_DATA_HOME","XDG_CONFIG_HOME","XDG_CACHE_HOME","AURA_EVOLUTION_ROOT"]){
    await mkdir(env[key],{mode:0o700});
  }
  const report={surum:1,aday_izi:candidate,sinif:"yerel-sentetik-yazilim",
    sinir:"Süreler deneme çalıştırmasına aittir; fiziksel ses veya 12 GB sunucu gecikmesi ölçülmedi.",denetimler:[]};
  let core,frontend,active;
  async function logged({id,command,args,cwd,variables,expects,fact,timeout=90_000}) {
    const start=performance.now();
    active=processLog(command,args,cwd,variables);
    let timer,result;
    try{
      result=await Promise.race([active.finished,new Promise(resolve=>{
        timer=setTimeout(()=>resolve({code:null,signal:"SINIR"}),timeout);
      })]);
    }finally{clearTimeout(timer);}
    await active.stop();
    const captured=diagnostic(active.content,secret);
    active=undefined;
    const passed=result.code===0&&(!expects||expects.test(captured));
    const filename=id+".log";
    await writeFile(join(output,filename),captured,{flag:"wx",mode:0o600});
    report.denetimler.push({kimlik:id,durum:passed?"gecti":"basarisiz",deneme_ms:Math.round(performance.now()-start),
      not:fact,gunluk:filename});
    if(!passed)throw Error("Yerel doğrulama durdu: "+id);
  }
  async function verifyLock(id) {
    await logged({id,command:python,args:["-B",join(root,"core/scripts/verify_final_lock.py")],cwd:root,variables:env,
      expects:/AURA FINAL RELEASE LOCK: PASS/,fact:"Bu kaynak dosyaları kayıtlı sürümle eşleşiyor."});
    if(await currentLock()!==candidate)throw Error("Deneme sırasında kullanılan sürüm izi değişti.");
  }
  try{
    await verifyLock("kaynak-baslangic");
    for(const [name,config] of [["tipler-arayuz","tsconfig.app.json"],["tipler-yerel-sunucu","tsconfig.node.json"]]){
      await logged({id:name,command:process.execPath,args:[join(app,"node_modules/typescript/bin/tsc"),"-p",config,"--pretty","false"],
        cwd:app,variables:env,fact:"Seçili kaynaklar yeniden tip denetiminden geçti."});
    }
    const testDist=join(temp,"native-ui-dist");
    const viteBuild=[
      "import {build} from 'vite';",
      "await build({build:{outDir:process.env.AURA_REVIEW_BUILD_DIR,emptyOutDir:true}});",
      "process.stdout.write('AURA_PREVIEW_BUILD_OK\\n');",
    ].join("\n");
    await logged({id:"derleme",command:process.execPath,args:["--input-type=module","-e",viteBuild],cwd:app,
      variables:{...env,AURA_REVIEW_BUILD_DIR:testDist},expects:/AURA_PREVIEW_BUILD_OK/,
      fact:"Önceki dist kullanılmadı; seçili kaynaklardan yalıtılmış yeni arayüz."});
    const protectedEnv={...env,AURA_API_BEARER_TOKEN:secret,PYTHONPATH:[join(root,"core/src"),join(root,"core/scripts")].join(process.platform==="win32"?";":":")};
    const preview=join(app,"node_modules/vite/bin/vite.js");
    const viteLauncher=[
      "import {preview} from 'vite';",
      "const s=await preview({build:{outDir:process.env.AURA_REVIEW_BUILD_DIR},preview:{host:'127.0.0.1',port:0,strictPort:true}});",
      "console.log(JSON.stringify({port:s.httpServer.address().port}));",
    ].join("\n");
    await access(preview,constants.R_OK);

    async function runFixture(label, fixtureChecks, extraCore, extraBrowser) {
      let pairCore, pairFrontend;
      try {
        pairCore=core=processLog(python,["-B",join(app,ownTest,"fixtures/live_voice_core.py")],root,
          {...protectedEnv,...extraCore});
        const bound=port((await pairCore.readiness(/^\{"core_port":\s*(\d{1,5})\}$/m,12000))[1]);
        pairFrontend=frontend=processLog(process.execPath,["--input-type=module","-e",viteLauncher],app,
          {...protectedEnv,AURA_CORE_PORT:String(bound),AURA_REVIEW_BUILD_DIR:testDist});
        const frontPort=port((await pairFrontend.readiness(/^\{"port":(\d{1,5})\}$/m,12000))[1]);
        if(bound===frontPort)throw Error("Arayüz ve çekirdek aynı soketi kullanamaz.");
        const url="http://"+LOOPBACK+":"+frontPort+"/";
        const browserEnv={...env,AURA_TEST_BROWSER_URL:url,AURA_PREVIEW_URL:url,AURA_TEST_PYTHON:python,
          AURA_TEST_PLAYWRIGHT:playwright,AURA_BROWSER_MODULE:pathToFileURL(playwright).href,
          AURA_TEST_CHROMIUM:chromium,AURA_BROWSER_EXECUTABLE:chromium,...extraBrowser};
        for(const entry of fixtureChecks){
          await logged({...entry,command:process.execPath,args:[join(app,entry.path),...(entry.args??[])],
            cwd:app,variables:browserEnv});
        }
      }finally{
        await Promise.allSettled([pairFrontend?.stop(),pairCore?.stop()]);
        core=frontend=undefined;
        for(const [name,staged] of [["vite",pairFrontend],["core",pairCore]]) {
          if(staged)await writeFile(join(output,label+"-"+name+".log"),diagnostic(staged.content,secret),
            {flag:"wx",mode:0o600});
        }
      }
    }

    await runFixture("kokpit",checks,{},{});
    for(const width of [390,1280]){
      await runFixture("sesli-tur-asamalari-"+width,[{
        id:"sesli-tur-izi-"+width,path:ownTest+"verified-acoustic-turn-analysis.mjs",
        expects:new RegExp("PASS "+width+": exact native failure/recovery/cut traces"),
        fact:"İlk yerel ses başarısız olsa bile gerçek yazılım aşamaları gösterilir; eski iz yeni hitaba taşınmaz.",
      }],{AURA_BROWSER_TEST_STABLE_CATALOG:"1",AURA_BROWSER_TEST_ACOUSTIC_TRACE:"1"},{AURA_TEST_VIEWPORT_WIDTH:String(width)});
    }
    await runFixture("sesli-tur-istege-bagli-panel",[{
      id:"bozuk-sesli-tur-parcasi",path:ownTest+"verified-acoustic-turn-analysis.mjs",args:["--reject-turn-panel"],
      expects:/PASS 1280: rejected optional trace chunk did not alter native voice recovery/,
      fact:"Tanılamanın isteğe bağlı kodu yüklenemezse yerel konuşma, mikrofon ve yeni hitap etkilenmez.",
    }],{AURA_BROWSER_TEST_STABLE_CATALOG:"1",AURA_BROWSER_TEST_ACOUSTIC_TRACE:"1"},{});

    await runFixture("ilk-yanit-grafigi",[
      {id:"ilk-sinyal-yerel-grafik",path:ownScripts+"verify-first-reply-graph.mjs",
       expects:/PASS OfflineAudioContext:/,fact:"Yalnız tarayıcı grafiğindeki sentetik sinyal ölçülür; sessiz veya geç bağlanan ses ölçüm üretmez."},
      {id:"ilk-sinyal-aura-arayuzu",path:ownTest+"acoustic-targeted-interrupt.mjs",args:["--graph-onset-only"],
       expects:/PASS exact Turkish first reply: loaded native Worklet matched/,
       fact:"İlk yerel Türkçe ses sinyali ayrı gösteriliyor; tam yanıt makbuzu veya fiziksel zaman iddiası olmaz."},
    ],{},{AURA_REVIEW_BUILD_DIR:testDist});
    for(const width of [390,1280]){
      await runFixture("piper-sira-"+width,[{
        id:"ses-bildirimden-once-"+width,path:ownTest+"verified-piper-foreground-cockpit.mjs",
        expects:new RegExp("PASS "+width+": authorized Piper audio reached Web Audio"),
        fact:"Yetkili yerel ses, sıradaki HUD işlemi ve isteğe bağlı tanılama bitmeden çalma kuyruğuna girdi.",
      }],{AURA_BROWSER_TEST_PIPER_PRIORITY:"1"},{AURA_TEST_VIEWPORT_WIDTH:String(width)});
    }
    for(const [width,id,args,pass] of [
      [390,"uzun-sohbet-dar",[],"five complete units before held terminal"],
      [1280,"uzun-sohbet-genis",[],"five complete units before held terminal"],
      [390,"uzun-sohbet-eski-anlasma",["--without-targeted-interrupt"],"three units before held terminal"],
      [390,"uzun-sohbet-tam-kes",["--cut-after-fourth"],"exact cut after the fourth clip"],
      [1280,"uzun-sohbet-kesin-onay",["--hold-first-ack"],"first natural end waited for exact ACK"],
    ]){
      await runFixture(id,[{id,path:ownTest+"verified-voice-rolling-window.mjs",args,
        expects:new RegExp("PASS "+width+":.*"+pass),
        fact:"Tamamlanan yerel cümlelerin sırası, kesin onay, araya girme ve eski ses anlaşması ayrı sınanır.",
      }],{AURA_BROWSER_TEST_VOICE_ROLLING_WINDOW:"1",AURA_BROWSER_TEST_STABLE_CATALOG:"1"},
        {AURA_TEST_VIEWPORT_WIDTH:String(width)});
    }
    for(const [w,flavor,flags,expected] of [
      [390,"normal",[],/five complete units before held terminal/],
      [1280,"ack",["--hold-first-ack"],/first natural end waited for exact ACK/],
      [1280,"cut",["--cut-after-fourth"],/exact cut after the fourth clip/],
      [390,"legacy",["--without-targeted-interrupt"],/numbered legacy\/stock stayed at one witnessed unit/],
    ]){
      const id="ses-numarali-"+flavor;
      await runFixture(id,[{id,path:ownTest+"verified-voice-rolling-window.mjs",
        args:["--numbered-structure",...flags],expects:expected,
        fact:"Tam numaralı maddeler, sıradaki başlama kanıtı, kesme ve uyum sınırı."
      }],{AURA_BROWSER_TEST_VOICE_ROLLING_WINDOW:"1",AURA_BROWSER_TEST_VOICE_ROLLING_NUMBERED:"1",
        AURA_BROWSER_TEST_STABLE_CATALOG:"1"},{AURA_TEST_VIEWPORT_WIDTH:String(w)});
    }

    for(const [width,legacy] of [[390,false],[1280,false],[1280,true]]){
      const id="gonderilmemis-ilk-ses-"+width+(legacy?"-eski-anlasma":"");
      await runFixture(id,[{
        id,path:ownTest+"verified-voice-rolling-window.mjs",
        args:["--reject-first-prepost",...(legacy?["--without-targeted-interrupt"]:[])],
        expects:new RegExp("PASS "+width+": first pre-POST refusal stopped the held model; the next utterance played"),
        fact:"İlk yerel ses isteği gönderilmeden reddedilince bekleyen yanıt kapanır; aynı oturum sonraki hitabı oynatır.",
      }],{AURA_BROWSER_TEST_VOICE_ROLLING_WINDOW:"1",AURA_BROWSER_TEST_STABLE_CATALOG:"1"},
        {AURA_TEST_VIEWPORT_WIDTH:String(width)});
    }
    await runFixture("sesli-tur-yerel-sifirlama",[
      {id:"yerel-ses-blok-sifirlama",path:ownScripts+"verify-native-turn-worklet-reset.mjs",
       expects:/PASS native Worklet reset:/,
       fact:"Ses iş parçacığı önceki parçayı ve konuşma eşik durumunu silip yalnız tam eşleşen onayı verir."},
    ],{},{});
    for(const width of [390,1280]){
      await runFixture("yerel-ses-hatasi-"+width,[{
        id:"yerel-ses-sonraki-hitap-"+width,path:ownTest+"acoustic-native-turn-recovery.mjs",
        expects:new RegExp("PASS "+width+": native failure reset fences old PCM"),
        fact:"Doğrulanan yerel isteğin hatası sonrası eski ses gitmez, yeni kesin hitap aynı açık oturumda çalışır.",
      // Synthetic catalog drift is deliberately exercised by the main fixture,
      // not during the two explicit starts in this provider-loss scenario.
      }],{AURA_BROWSER_TEST_NATIVE_TURN_RECOVERY:"1",AURA_BROWSER_TEST_STABLE_CATALOG:"1"},
        {AURA_TEST_VIEWPORT_WIDTH:String(width)});
    }
    for(const width of [390,1280]){
      await runFixture("akustik-uc-"+width,[{
        id:"dogal-is-parcasi-"+width,path:ownTest+"acoustic-native-endpoint.mjs",
        expects:new RegExp("PASS "+width+": exact native Worklet"),
        fact:"Gerçek yazılım sonlandırıcısı 400 ms duraklamayı korudu, 600 ms ayrılmayı gösterdi; yankı yeni model isteği açmadı.",
      }],{AURA_BROWSER_TEST_NATIVE_ENDPOINT:"1"},{AURA_TEST_VIEWPORT_WIDTH:String(width)});
    }
    for(const width of [390,1280]){
      await runFixture("akustik-yeniden-acis-"+width,[{
        id:"turkce-oturum-yeniden-acis-"+width,path:ownTest+"acoustic-active-restart.mjs",
        expects:new RegExp("PASS "+width+": exact active retirement resumes the explicit restart"),
        fact:"Önceki oturum kapanırken doğrulanmış yeni seçim bir kez sürer; iptal ve bağlantı kaybı mikrofonu açmaz.",
      // Like the independent restart runner, own a stable catalog in this
      // fixture. The separate main fixture still tests refusal after drift.
      }],{AURA_BROWSER_TEST_ACTIVE_RESTART:"1",AURA_BROWSER_TEST_STABLE_CATALOG:"1"},
        {AURA_TEST_VIEWPORT_WIDTH:String(width)});
    }
    await verifyLock("kaynak-bitis");
    console.log("AURA_COCKPIT_SOFTWARE_OK: "+report.denetimler.length+" yalıtılmış yazılım denetimi");
  }finally{
    await Promise.allSettled([active?.stop(),frontend?.stop(),core?.stop()]);
    await writeFile(join(output,"deneme-makbuzu.json"),JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});
    await rm(temp,{recursive:true,force:true});
  }
}

export { diagnostic, outputPath, fixtureFile, safeBase, processLog, port };

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  main().catch(error=>{console.error(error.message);process.exitCode=2;});
}
