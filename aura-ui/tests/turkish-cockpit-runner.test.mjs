import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { diagnostic, fixtureFile, outputPath, port, processLog, safeBase } from "../scripts/verify-turkish-cockpit-candidate.mjs";

test("the software benchmark rejects repo output and non-private/non-numeric listening ports",()=>{
  for(const unsafe of ["","relative",resolve("src"),resolve("dist"),resolve("..")]){
    assert.throws(()=>outputPath(unsafe));
  }
  assert.equal(outputPath(join(tmpdir(),"aura-unique-evidence")),join(tmpdir(),"aura-unique-evidence"));
  for(const unsafe of [0,80,65536,1.5,"4294967296","NaN",""]){
    assert.throws(()=>port(unsafe),/özel yerel/);
  }
  assert.equal(port("4311"),4311);
});

test("isolated subprocess drops unrelated app tokens/device configuration and preserves executable selection",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"aura-acceptance-guard-"));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  const secret="synthetic-browser-only-fixture-token";
  const layer=join(dir,"selected");
  await mkdir(layer);
  const env=safeBase(layer);
  assert.equal(env.HOME,layer);
  assert.equal(env.AURA_EVOLUTION_ROOT,join(layer,"evolution"));
  for(const key of ["AURA_API_BEARER_TOKEN","VITE_AUTH_TOKEN","AURA_CORE_PORT","AURA_PIPER_VOICE_PROFILE",
    "AURA_LIVE_VOICE_LOCAL_MODEL","HUGGING_FACE_HUB_TOKEN","HTTPS_PROXY","HTTP_PROXY"]){
    assert.equal(Object.hasOwn(env,key),false);
  }
  assert.equal(env.NO_PROXY,"127.0.0.1");
  const raw="prefix\u001b[0m ("+secret+")";
  assert.equal(diagnostic(raw,secret),"prefix ([yerel-deneme-anahtari])");
  const module=join(dir,"playwright-fixture.mjs");
  await writeFile(module,"export const synthetic=true");
  await assert.rejects(fixtureFile(dir,"Klasör"),/normal yerel/);
  assert.equal(await fixtureFile(module,"Test modülü"),module);
  if(process.platform!=="win32"){
    const selected=join(dir,"local-executable");
    await symlink(process.execPath,selected);
    assert.equal(await fixtureFile(selected,"Seçilen çalıştırıcı",true),selected);
  }
});

test("split readiness is assembled without using child output as commands; timeout cleans the private process",async()=>{
  const ready=processLog(process.execPath,["-e",
    "process.stdout.write('{\\\"port\\\":');setTimeout(()=>process.stdout.write('4311}\\n'),15);setInterval(()=>{},200)"],
    process.cwd(),safeBase(tmpdir()));
  try {
    assert.equal((await ready.readiness(/^\{"port":(\d{1,5})\}$/m,1500))[1],"4311");
    await assert.rejects(ready.readiness(/^\{"unknown":true\}$/m,20),/açılışı/);
  } finally {await ready.stop();}
  const outcome=await ready.finished;
  assert.ok(outcome.signal||outcome.code!==null);
  const closed=processLog(process.execPath,["-e","process.exit(7)"],process.cwd(),safeBase(tmpdir()));
  await assert.rejects(closed.readiness(/Never/,1500),/hazır olmadan kapandı/);
  assert.equal((await closed.finished).code,7);
});
