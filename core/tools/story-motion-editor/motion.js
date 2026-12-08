"use strict";
const CLIPS = ["Selamlama", "Bekleme", "Adım"];
const JOINTS = {
  kok:["Kök",29,40,29], govde:["Gövde",45,50,45], boyun:["Boyun",32,43,32], bas:["Baş",45,62,43],
};
for (const [side, name] of [["L","Sol"],["R","Sağ"]]) {
  for (const [joint,label,x,y,z] of [
    ["ustKol","üst kol",150,105,155], ["onKol","ön kol",145,60,145], ["el","el",78,66,74],
    ["ustBacak","üst bacak",112,60,86], ["altBacak","alt bacak",145,27,42], ["ayak","ayak",68,39,44],
  ]) JOINTS[joint+"."+side]=[name+" "+label,x,y,z];
}
const copy = value => JSON.parse(JSON.stringify(value));
const idOK = id => typeof id==="string" && /^[a-z][a-z0-9-]{0,31}(?![\s\S])/.test(id);
const keys = (value, wanted) => value && typeof value==="object" && !Array.isArray(value)
  && Object.keys(value).length===wanted.length && wanted.every(key=>Object.hasOwn(value,key));
const moving = values => values.some(angle=>Math.abs(angle)>1e-6);
const axisNames = ["X","Y","Z"];

function parseJSON(text) {
  let parsed;
  try { parsed=JSON.parse(text); } catch { throw Error("Dosya geçerli JSON biçiminde değil."); }
  const tokens=text.match(/"(?:\\.|[^"\\])*"|[{}\[\]:,]|[^\s{}\[\]:,]+/gu)||[];
  const stack=[];
  for(const [index,token] of tokens.entries()) {
    if(token==="{") stack.push(new Set());
    else if(token==="[") stack.push(null);
    else if(token==="}"||token==="]") stack.pop();
    else if(token.startsWith('"')&&tokens[index+1]===":") {
      const current=stack.at(-1), key=JSON.parse(token);
      if(!current||current.has(key)) throw Error("Aynı JSON alanı birden fazla kez yazılmış.");
      current.add(key);
    }
  }
  return parsed;
}
function castFrom(text) {
  const {characters: rows} = parseJSON(text) || {};
  if(!Array.isArray(rows)||!rows.length||rows.length>10)
    throw Error("Öyküde 1–10 karakter olmalı.");
  const found=new Set();
  return rows.map(row=>{
    if(!idOK(row?.id)||typeof row.name!=="string"||!row.name.trim()||row.name.length>80||found.has(row.id))
      throw Error("Geçersiz veya yinelenen karakter kimliği.");
    found.add(row.id);
    return {id:row.id,name:row.name};
  });
}
function validate(plan, cast, requireMotion=true) {
  if(!keys(plan,["karakter","klip","kareler"])||!cast.some(row=>row.id===plan.karakter)||!CLIPS.includes(plan.klip))
    throw Error("Öyküde bulunan bir karakter ve desteklenen bir klip seç.");
  const frames=plan.kareler;
  if(!Array.isArray(frames)||frames.length<3||frames.length>12) throw Error("3–12 ana kare gerekli.");
  let last=0, joints, hasMotion=false;
  for(const [index,frame] of frames.entries()) {
    if(!keys(frame,["kare","kemikler"])||!Number.isInteger(frame.kare)||frame.kare<=last||
      frame.kare>144||(!index&&frame.kare!==1)) throw Error("Kareler 1’den başlayıp 144’e kadar artmalı.");
    const names=frame.kemikler&&Object.keys(frame.kemikler);
    joints??=names;
    if(!joints?.length||!keys(frame.kemikler,joints)||names.some(name=>!Object.hasOwn(JOINTS,name)))
      throw Error("Her kare aynı desteklenen eklemleri içermeli.");
    for(const name of names) {
      const values=frame.kemikler[name];
      if(!Array.isArray(values)||values.length!==3||values.some((value,axis)=>!Number.isFinite(value)||Math.abs(value)>JOINTS[name][axis+1]))
        throw Error(JOINTS[name][0]+" açısı sınır dışında.");
      if(moving(values)) {
        if(!index||index===frames.length-1) throw Error("İlk ve son ana kare nötr kalmalı.");
        hasMotion=true;
      }
    }
    last=frame.kare;
  }
  if(requireMotion&&!hasMotion) throw Error("Bir ara kareye en az bir hareketli eklem açısı ekle.");
  return plan;
}
function blank(karakter) {
  return {karakter,klip:CLIPS[0],kareler:[1,13,25].map(kare=>({kare,kemikler:{bas:[0,0,0]}}))};
}
function sample(frames, joint, tick) {
  const right=frames.findIndex(f=>f.kare>=tick);
  if(right<=0) return frames[right===0?0:frames.length-1].kemikler[joint];
  const a=frames[right-1], b=frames[right], t=(tick-a.kare)/(b.kare-a.kare);
  return a.kemikler[joint].map((n,index)=>n+(b.kemikler[joint][index]-n)*t);
}
function insertion(frames,tick) {
  const last=frames.at(-1).kare;
  if(tick>1&&tick<last&&!frames.some(f=>f.kare===tick)) return tick;
  let gap=1, key=null;
  for(let i=1;i<frames.length;i++) {
    const next=frames[i].kare-frames[i-1].kare;
    if(next>gap) { gap=next; key=frames[i-1].kare+Math.floor(next/2); }
  }
  return key;
}

async function start() {
  const $=id=>document.getElementById(id);
  const number=new Intl.NumberFormat("tr",{maximumFractionDigits:2});
  const svgNS="http://www.w3.org/2000/svg";
  let cast=[], storyBytes=null, draft=null, active="bas", tick=1, undo=[], redo=[];
  let run=0, sourceRead=0, review=null, playback=null, downloadURL;
  const status=message=>{$("status").textContent=message;};
  const frameList=()=>draft.kareler;
  const last=()=>frameList().at(-1).kare;
  const jointList=()=>Object.keys(frameList()[0].kemikler);
  const ends=i=>i===0||i===frameList().length-1;
  function stop() { if(playback!==null) cancelAnimationFrame(playback); playback=null; $("play").textContent="Oynat"; }
  function invalidate() {
    run++; review=null; $("save").disabled=true; $("hashes").hidden=true;
    $("story-hash").textContent=""; $("motion-hash").textContent="";
  }
  function reset(value) {
    stop(); draft=value; active=jointList()[0]; tick=1; undo=[]; redo=[];
    invalidate(); render();
  }
  function edit(value, rebuild=true) {
    validate(value,cast,false); undo.push(draft); if(undo.length>24) undo.shift();
    redo=[]; stop(); invalidate(); draft=value; status("");
    if(rebuild) render();
    else { graph(); transport(); updateButtons(); }
  }
  function options(el, rows, selected) {
    el.replaceChildren(...rows.map(([value,label])=>new Option(label,value,false,value===selected)));
  }
  function svg(tag, attrs, text) {
    const item=document.createElementNS(svgNS,tag);
    for(const [key,value] of Object.entries(attrs)) item.setAttribute(key,String(value));
    if(text) item.textContent=text;
    return item;
  }
  const px=k=>48+566*(k-1)/Math.max(1,last()-1);
  function graph() {
    const chart=$("chart"), bound=Math.max(...JOINTS[active].slice(1)), y=angle=>106-80*angle/bound;
    const marks=[];
    for(const angle of [bound,0,-bound]){
      marks.push(svg("line",{x1:48,x2:614,y1:y(angle),y2:y(angle),class:"grid"}),
        svg("text",{x:5,y:y(angle)+5,class:"chart-text"},angle+"°"));
    }
    for(const [axis,name] of axisNames.entries()) {
      marks.push(svg("polyline",{points:frameList().map(f=>px(f.kare)+","+y(f.kemikler[active][axis])).join(" "),class:"track axis-"+axis}),
        svg("text",{x:172+axis*148,y:215,class:"chart-text"},name+" açısı"));
      for(const f of frameList()) marks.push(svg("circle",{cx:px(f.kare),cy:y(f.kemikler[active][axis]),r:3,class:"axis-"+axis}));
    }
    marks.push(svg("line",{id:"indicator",x1:px(tick),x2:px(tick),y1:21,y2:191,class:"cursor"}));
    chart.replaceChildren(...marks);
  }
  function transport() {
    tick=Math.min(last(),tick); $("cursor").max=String(last()); $("cursor").value=String(Math.round(tick));
    for(const name of ["x1","x2"]) $("indicator").setAttribute(name,String(px(tick)));
    const pose=sample(frameList(),active,tick).map((value,index)=>axisNames[index]+" "+number.format(value)+"°");
    $("pose").textContent="Kare "+number.format(tick)+" · "+number.format((tick-1)/24)+" sn · "+pose.join(" / ");
  }
  function updateButtons() {
    $("undo").disabled=!undo.length; $("redo").disabled=!redo.length;
    $("remove-joint").disabled=jointList().length<=1;
    $("add-joint").disabled=jointList().length===Object.keys(JOINTS).length;
    $("add-frame").disabled=frameList().length>=12||insertion(frameList(),tick)===null;
  }
  function intInput(value,min,max,label,onChange,disabled=false,step="1") {
    const element=document.createElement("input");
    Object.assign(element,{type:"number",defaultValue:String(value),min:String(min),max:String(max),step,disabled});
    element.setAttribute("aria-label",label);
    element.addEventListener("input",()=>{ invalidate(); });
    element.addEventListener("change",()=>{
      const next=element.valueAsNumber;
      const valid=Number.isFinite(next)&&next>=Number(element.min)&&next<=Number(element.max)&&(step!=="1"||Number.isInteger(next));
      if(!valid) { element.value=element.defaultValue; status("Değer "+element.min+" ile "+element.max+" arasında olmalı."); return; }
      if(next!==Number(element.defaultValue)) { onChange(next); element.defaultValue=String(next); }
    });
    return element;
  }
  function table() {
    const rows=[];
    for(const [index,frame] of frameList().entries()) {
      const tr=document.createElement("tr"), cells=[];
      const min=index===0?1:frameList()[index-1].kare+1;
      const max=index===0?1:(frameList()[index+1]?.kare??145)-1;
      cells.push(intInput(frame.kare,min,max,(index+1)+". ana karenin sıra numarası",value=>{
        const next=copy(draft); next.kareler[index].kare=value; edit(next,false); refreshTableBounds();
      },index===0));
      for(const [axis,value] of frame.kemikler[active].entries()) {
        const bound=JOINTS[active][axis+1];
        cells.push(intInput(value,-bound,bound,frame.kare+". kare "+axisNames[axis]+" açısı",nextValue=>{
          const next=copy(draft); next.kareler[index].kemikler[active][axis]=nextValue; edit(next,false);
        },ends(index),"any"));
      }
      const del=document.createElement("button");
      Object.assign(del,{type:"button",textContent:"×",disabled:ends(index)||frameList().length<=3});
      del.setAttribute("aria-label",frame.kare+". kareyi sil");
      del.onclick=()=>{ const next=copy(draft); next.kareler.splice(index,1); edit(next); $("add-frame").focus(); };
      cells.push(del);
      for(const cell of cells) { const td=document.createElement("td"); td.append(cell); tr.append(td); }
      rows.push(tr);
    }
    $("keys").replaceChildren(...rows);
    $("limits").textContent=JOINTS[active][0]+" · "+JOINTS[active].slice(1).map((max,i)=>axisNames[i]+" ±"+max+"°").join("  /  ");
  }
  function refreshTableBounds() {
    for (const [index, frame] of frameList().entries()) {
      const [time, ...cols]=[...$("keys").rows[index].cells].map(td=>td.firstChild);
      time.min=String(index===0?1:frameList()[index-1].kare+1);
      time.max=String(index===0?1:(frameList()[index+1]?.kare??145)-1);
      for(const [axis,name] of axisNames.entries()) cols[axis].setAttribute("aria-label",frame.kare+". kare "+name+" açısı");
      cols[3].setAttribute("aria-label",frame.kare+". kareyi sil");
    }
  }
  function render() {
    if(!jointList().includes(active)) active=jointList()[0];
    options($("character"),cast.map(row=>[row.id,row.name+" · "+row.id]),draft.karakter);
    options($("clip"),CLIPS.map(clip=>[clip,clip]),draft.klip);
    options($("joint"),jointList().map(id=>[id,JOINTS[id][0]]),active);
    options($("new-joint"),Object.entries(JOINTS).filter(([id])=>!jointList().includes(id)).map(([id,[label]])=>[id,label]));
    $("studio").hidden=false;
    graph(); table(); transport(); updateButtons();
  }
  function listen(id,event,fn) {
    $(id).addEventListener(event,(...args)=>{ try { fn(...args); } catch(reason) { status(reason.message); }});
  }
  async function file(input,limit) {
    const picked=input.files[0]; input.value="";
    if(!picked||!picked.size||picked.size>limit) throw Error("Dosya boş veya boyut sınırını aşıyor.");
    const bytes=await picked.arrayBuffer();
    let text;
    try { text=new TextDecoder("utf-8",{fatal:true}).decode(bytes); } catch { throw Error("Dosya geçerli UTF-8 değil."); }
    return {text,bytes};
  }
  $("story").onchange=async()=>{
    const reading=++sourceRead; stop(); invalidate(); cast=[]; storyBytes=null; draft=null;
    $("studio").hidden=true; $("motion").disabled=true; $("story-state").textContent="Öykü okunuyor…";
    try {
      const {text,bytes}=await file($("story"),32768);
      if(reading!==sourceRead) return;
      cast=castFrom(text); storyBytes=bytes; $("motion").disabled=false;
      $("story-state").textContent=cast.length+" karakter bulundu."; status(""); reset(blank(cast[0].id));
    } catch(reason){ if(reading===sourceRead){ $("story-state").textContent="Öykü seçilmedi."; status(reason.message); } }
  };
  $("motion").onchange=async()=>{
    const reading=++sourceRead; invalidate(); const editVersion=run;
    try {
      const {text}=await file($("motion"),16384);
      if(reading!==sourceRead||editVersion!==run) return;
      reset(validate(parseJSON(text),cast)); status("Hareket taslağı açıldı. İndirmeden önce tekrar incele.");
    } catch(reason){ if(reading===sourceRead&&editVersion===run) status(reason.message); }
  };
  listen("character","change",e=>edit({...draft,karakter:e.target.value}));
  listen("clip","change",e=>edit({...draft,klip:e.target.value}));
  listen("joint","change",e=>{ active=e.target.value; graph(); table(); transport(); });
  listen("add-joint","click",()=>{
    const id=$("new-joint").value;
    if(!Object.hasOwn(JOINTS,id)||jointList().includes(id)) return;
    const next=copy(draft); for(const f of next.kareler) f.kemikler[id]=[0,0,0]; active=id; edit(next);
  });
  listen("remove-joint","click",()=>{
    const next=copy(draft); for(const f of next.kareler) delete f.kemikler[active]; edit(next);
    $("joint").focus();
  });
  listen("add-frame","click",()=>{
    const key=insertion(frameList(),tick);
    if(key===null||frameList().length>=12) return;
    const next=copy(draft);
    next.kareler.push({kare:key,kemikler:Object.fromEntries(jointList().map(id=>[id,sample(frameList(),id,key)]))});
    next.kareler.sort((a,b)=>a.kare-b.kare); tick=key; edit(next);
  });
  for (const id of ["undo","redo"]) listen(id,"click",()=>{
    const from=id==="undo"?undo:redo, to=id==="undo"?redo:undo;
    if(!from.length) return;
    to.push(draft); draft=from.pop(); stop(); invalidate(); status(""); render();
  });
  listen("cursor","input",e=>{ stop(); tick=Number(e.target.value); transport(); updateButtons(); });
  listen("play","click",()=>{
    if(playback!==null){ stop(); return; }
    if(tick>=last()) tick=1;
    const origin=performance.now(), startTick=tick;
    $("play").textContent="Duraklat";
    const step=now=>{
      tick=Math.min(last(),startTick+(now-origin)*0.024); transport();
      if(tick===last()){ stop(); updateButtons(); } else playback=requestAnimationFrame(step);
    };
    playback=requestAnimationFrame(step);
  });
  async function sha(bytes) {
    const data=await globalThis.crypto.subtle.digest("SHA-256",bytes);
    return Array.from(new Uint8Array(data),b=>b.toString(16).padStart(2,"0")).join("");
  }
  $("review").onclick=async()=>{
    invalidate(); const token=run;
    try {
      if(!globalThis.crypto?.subtle) throw Error("İnceleme için sayfayı güvenli yerel oturumda aç.");
      validate(draft,cast);
      const bytes=new TextEncoder().encode(JSON.stringify(draft)+"\n");
      if(bytes.length>16384) throw Error("Hareket planı 16 KiB sınırını aşıyor.");
      const job={bytes,name:"hareket-"+draft.karakter+".json"};
      const [story,motion]=await Promise.all([sha(storyBytes),sha(bytes)]);
      if(token!==run) return;
      review=job; $("story-hash").textContent=story; $("motion-hash").textContent=motion;
      $("hashes").hidden=false; $("save").disabled=false;
      status("Tam dosya izleri hazır. 3B üretim için yerel komut satırında ayrı onay gerekir.");
    } catch(reason){ if(token===run) status(reason.message); }
  };
  listen("save","click",()=>{
    if(!review) return;
    if(downloadURL) URL.revokeObjectURL(downloadURL);
    downloadURL=URL.createObjectURL(new Blob([review.bytes],{type:"application/json"}));
    const a=document.createElement("a"); a.href=downloadURL; a.download=review.name; a.click();
  });
  addEventListener("pagehide",()=>{ if(downloadURL) URL.revokeObjectURL(downloadURL); stop(); invalidate(); });
}
if(typeof module==="object"&&module.exports) module.exports={CLIPS,JOINTS,parseJSON,castFrom,blank,validate,sample,insertion};
else void start();
