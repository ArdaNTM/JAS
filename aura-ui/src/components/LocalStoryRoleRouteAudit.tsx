import { useEffect, useRef, useState } from "react";
import { STORY_LAYOUTS } from "../spatial/storyCastDraft";
import LocalStoryRoleRouteCorrectionNote from "./LocalStoryRoleRouteCorrectionNote";
import type { ApprovedRoleReference, RoleStoryReceipt } from "../spatial/storyRoleAdoption";
import {
  inspectRoleRouteAudit, ROLE_OLD_ROUTE_BYTES, ROLE_ROUTE_AUDIT_BYTES, ROLE_ROUTE_FINDINGS, type RoleRouteAudit,
} from "../spatial/storyRoleRouteAudit";

type Point=RoleRouteAudit["edges"][number]["departure"];

function Impact({value,caption}:{value:Point;caption:string}) {
  const departed=value.oldPeople.filter(id=>!value.newPeople?.includes(id));
  const arrived=value.newPeople?.filter(id=>!value.oldPeople.includes(id))??[];
  return <section aria-label={caption} className="story-passage-end">
    <h6>{caption} · {value.name}</h6>
    <p>Önceki kesin dilim: <code>{value.scene}</code> · {value.x} / {value.depth} cm</p>
    <p>3B düzen: {STORY_LAYOUTS[value.oldLayout]} → {STORY_LAYOUTS[value.newLayout]}</p>
    <p>Kadro: {value.oldPeople.length} → {value.newPeople===null?"Aynı dilim yok":value.newPeople.length}</p>
    {value.findings.length>0?<ul>
      {value.findings.map(item=><li key={item}>{ROLE_ROUTE_FINDINGS[item]}</li>)}
    </ul>:<p>Bu dilimde kayıtlı değişiklik yok. Önceki konum yeni teslimde otomatik onaylanmadı.</p>}
    {!!value.newPeople&&departed.length>0&&<p>Ayrılan kişiler: {departed.join(", ")}</p>}
    {!!value.newPeople&&arrived.length>0&&<p>Eklenen kişiler: {arrived.join(", ")}</p>}
    <details>
      <summary>Yeni teslimde aynı mekân kimliğine sahip dilimler</summary>
      <ul>{value.sources.map(item=><li key={item}><code>{item}</code></li>)}</ul>
      <p>Bunlar mevcut dilimlerdir, seçilmiş eşik veya önerilmiş rota değildir.</p>
    </details>
  </section>;
}

export default function LocalStoryRoleRouteAudit({previous,next,roles}:{
  previous:RoleStoryReceipt;next:RoleStoryReceipt;roles:ApprovedRoleReference;
}) {
  const [route,setRoute]=useState<File|null>(null);
  const [report,setReport]=useState<File|null>(null);
  const [expected,setExpected]=useState("");
  const [result,setResult]=useState<RoleRouteAudit|null>(null);
  const [selected,setSelected]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const epoch=useRef(0);
  const resultTitle=useRef<HTMLHeadingElement>(null);
  const active=result?.edges.find(item=>item.id===selected);
  const ready=!!route&&!!report&&expected.trim().length===64&&!busy;

  function clear() {
    epoch.current++;
    setResult(null);
    setSelected("");
    setBusy(false);
    setError("");
  }
  useEffect(()=>()=>{epoch.current++;},[]);
  useEffect(()=>{if(result)resultTitle.current?.focus();},[result]);

  async function inspect() {
    if(!ready||!route||!report)return;
    clear();
    const ticket=epoch.current;
    try {
      if(route.size<1||route.size>ROLE_OLD_ROUTE_BYTES)throw Error("Önceki rota dosyası boş veya 32 KiB sınırının dışında.");
      if(report.size<1||report.size>ROLE_ROUTE_AUDIT_BYTES)throw Error("Etki raporu boş veya 56 KiB sınırının dışında.");
      setBusy(true);
      const [reportBytes,routeBytes]=await Promise.all([report.arrayBuffer(),route.arrayBuffer()]);
      if(epoch.current!==ticket)return;
      if(reportBytes.byteLength!==report.size||routeBytes.byteLength!==route.size)throw Error("Seçilen dosyanın boyutu okunurken değişti.");
      const compared=await inspectRoleRouteAudit(reportBytes,routeBytes,expected.trim(),previous,next,roles);
      if(epoch.current!==ticket)return;
      setSelected(compared.edges[0].id);
      setResult(compared);
    } catch (reason) {
      if(epoch.current===ticket)setError(reason instanceof Error?reason.message:"Rota etki raporu incelenemedi.");
    } finally { if(epoch.current===ticket)setBusy(false); }
  }

  return <section aria-label="Önceki rotanın yeni kadroya etkisi" className="story-passage-editor">
    <h5>Önceki rotanın yeni kadroya etkisi</h5>
    <p>Önceki eşikleri, oyuncuyu ve gözlem kişilerini yeni teslimle karşılaştır. Bu ekran konum veya
      izin taşımaz; yeni rota için eşikleri yeniden seçip Godot’ta ayrıca dene.</p>
    <details>
      <summary>Rota etki raporunu hazırlayan yerel komut</summary>
      <p>Yerel dosya ve klasör yollarını kendi seçimlerinle değiştir. Her iki Godot tesliminin ve
        önceki rota dosyasının izini ayrı ayrı gir. Komut eski ve yeni stüdyoyu değiştirmez.</p>
      <pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{[
        "python core/scripts/story_role_route_audit.py",
        `--oyku "OYKU.txt" --oyku-onayi ${roles.sourceSha}`,
        `--rol-plani "ROLLER.json" --rol-onayi ${roles.roleSha}`,
        `--onceki-plan "ONCEKI.json" --onceki-kaynak-onayi ${previous.sha}`,
        '--onceki-studyo "ONCEKI-GODOT" --onceki-teslim-onayi ONCEKI_TESLIM_IZI',
        `--sonraki-plan "YENI.json" --sonraki-kaynak-onayi ${next.sha}`,
        '--sonraki-studyo "YENI-GODOT" --sonraki-teslim-onayi YENI_TESLIM_IZI',
        '--rota "ONCEKI-ROTA.json" --rota-onayi ONCEKI_ROTA_IZI --cikti "aura-rota-etkisi.json"',
      ].join(" ")}</pre>
    </details>
    <div className="story-passage-ends">
      <label className="aura-stage-field">Önceki onaylı rota dosyası
        <input aria-label="Önceki onaylı rota dosyası" type="file" accept=".json,application/json" onChange={event=>{
          clear();setRoute(event.currentTarget.files?.[0]??null);event.currentTarget.value="";
        }} />
      </label>
      <label className="aura-stage-field">Yerel rota etki raporu
        <input aria-label="Yerel rota etki raporu" type="file" accept=".json,application/json" onChange={event=>{
          clear();setReport(event.currentTarget.files?.[0]??null);event.currentTarget.value="";
        }} />
      </label>
    </div>
    <label className="aura-stage-field">Komuttan kaydedilen rota raporu izi
      <input aria-label="Komuttan kaydedilen rota raporu izi" type="text" maxLength={70} value={expected}
        onChange={event=>{clear();setExpected(event.currentTarget.value);}} />
    </label>
    <button className="astral-pill" type="button" disabled={!ready} onClick={()=>void inspect()}>
      {busy?"Rota etkisi inceleniyor…":"Eski rotanın etkisini karşılaştır"}
    </button>
    {error&&<p role="alert">{error}</p>}
    {result&&active&&<section aria-label="Önceki rotanın doğrulanan bulguları">
      <h5 ref={resultTitle} tabIndex={-1}>Önceki rotanın doğrulanan bulguları</h5>
      <p role="status">{result.edges.length} geçit · Sürüm {result.version} · Kesin kaynaklar eşleşti.</p>
      <p>{result.player.name} (<code>{result.player.id}</code>): <code>{result.player.oldScene}</code> →
        {" "}<code>{result.player.newScene}</code></p>
      <p>{result.player.stayed?"Oyuncu önceki başlangıç diliminde.":"Oyuncu artık önceki başlangıç diliminde değil."}
        {result.player.inArrival&&" Önceki bir varışta aynı oyuncu zaten yer alıyor; yeni rota ayrı bir oyuncu yerleşimi ister."}</p>
      <label className="aura-stage-field">Bulguları gösterilecek geçit
        <select aria-label="Bulguları gösterilecek geçit" value={selected} onChange={event=>setSelected(event.currentTarget.value)}>
          {result.edges.map((edge,index)=><option key={edge.id} value={edge.id}>{index+1}. {edge.departure.name} → {edge.arrival.name}</option>)}
        </select>
      </label>
      <div className="story-passage-ends">
        <Impact value={active.departure} caption="Önceki çıkış işareti" />
        <Impact value={active.arrival} caption="Önceki varış işareti" />
      </div>
      {result.observations.length>0&&<section aria-label="Gözlem kişileri">
        <h6>Gözlem kişileri</h6>
        <ul>{result.observations.map((item,index)=><li key={item.id+"-"+index}>
          {item.name} · {item.person}: <code>{item.scene}</code> → <code>{item.newScene}</code>
          {item.stayed?" · Aynı dilim":" · Önceki gözleme yeniden kişi seç"}
        </li>)}</ul>
      </section>}
      {result.recalls.length>0&&<section aria-label="Karar dayanakları">
        <h6>Karar dayanakları</h6>
        <ul>{result.recalls.map((item,index)=><li key={item.scene+"-"+index}>
          <code>{item.scene}</code> → <code>{item.reference}</code>
          {item.exists?" · Önceki dayanak dilimi mevcut":" · Önceki dayanak dilimi yok"}
        </li>)}</ul>
      </section>}
      <details>
        <summary>Kesin eski rota ve teslim izleri</summary>
        <dl className="aura-stage-receipt">
          <dt>Önceki rota</dt><dd><code>{result.routeSha}</code></dd>
          <dt>Önceki teslim</dt><dd><code>{result.before.receipt}</code></dd>
          <dt>Yeni teslim</dt><dd><code>{result.after.receipt}</code></dd>
          <dt>Yerel etki raporu</dt><dd><code>{result.digest}</code></dd>
        </dl>
      </details>
      <p>Rapor hazır. Yeni rota, konum, zeminin yürünebilirliği veya çalıştırma onayı verilmedi.</p>
      <LocalStoryRoleRouteCorrectionNote key={result.digest+":" + next.sha} audit={result} revisedSource={next.sha} />
    </section>}
  </section>;
}
