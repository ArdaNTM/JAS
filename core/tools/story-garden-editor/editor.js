/* AURA's local garden plan editor. No accounts, server, or durable browser storage. */
(() => {
  "use strict";
  const model=globalThis.GardenPlan;
  const $ = id => document.getElementById(id);
  const namespace="http://www.w3.org/2000/svg";
  const positions={sol:[60,69],sag:[410,69]};
  const size=[286,164];
  const initial=roof=>({mekan:roof||"",sulama_yolu:true,bitkiler:[]});
  let state=initial(), rooms=[], selected=-1, history=[], future=[], drag=null;
  let storyRevision=0,gardenRevision=0;
  const ids = () => rooms.map(r=>r.id);
  const chosen = () => state.bitkiler[selected];
  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
  const say = text => { $("message").textContent=text; };
  const cleanMessage = err => err instanceof SyntaxError ? "Dosya geçerli JSON değil." : err.message;
  const bounded=async (file,max) => {
    if(!file || !file.size || file.size>max) throw new Error("Dosya boş veya boyut sınırını aşıyor.");
    const buffer=await file.arrayBuffer();
    try { return new TextDecoder("utf-8",{fatal:true}).decode(buffer); }
    catch { throw new Error("Dosya UTF-8 biçiminde olmalı."); }
  };
  function svg(name,attrs,text){
    const elem=document.createElementNS(namespace,name);
    Object.entries(attrs).forEach(([key,value])=>elem.setAttribute(key,value));
    if(text!==undefined) elem.textContent=text;
    return elem;
  }
  function option(text,value){
    const el=document.createElement("option"); el.value=value; el.textContent=text; return el;
  }
  const screenX=(bed,n)=>positions[bed][0]+(n+64)*size[0]/128;
  const screenY=(bed,n)=>positions[bed][1]+(60-n)*size[1]/40;
  function coordinates(evt,bed){
    const [x0,y0]=positions[bed];
    const svgPoint=$("map").createSVGPoint(); svgPoint.x=evt.clientX; svgPoint.y=evt.clientY;
    const p=svgPoint.matrixTransform($("map").getScreenCTM().inverse());
    return [clamp(Math.round((p.x-x0)*128/size[0]-64),-64,64),
            clamp(Math.round(60-(p.y-y0)*40/size[1]),20,60)];
  }

  function drawBeds() {
    const group=$("beds");
    group.replaceChildren();
    for(const bed of model.BEDS){
      const [x,y]=positions[bed];
      group.append(svg("rect",{x,y,width:size[0],height:size[1],rx:9,class:"bed-fill"}));
      group.append(svg("rect",{x,y,width:size[0],height:size[1],rx:9,class:"bed-outline","data-bed":bed}));
      group.append(svg("text",{x:x+2,y:y-17,class:"map-text"},model.LABELS[bed]));
      group.append(svg("text",{x,y:y+size[1]+24,class:"map-axis"},"−64"));
      group.append(svg("text",{x:x+size[0]/2,y:y+size[1]+24,class:"map-axis","text-anchor":"middle"},"0"));
      group.append(svg("text",{x:x+size[0],y:y+size[1]+24,class:"map-axis","text-anchor":"end"},"64"));
      group.append(svg("text",{x:x-9,y:y+5,class:"map-axis","text-anchor":"end"},"60"));
      group.append(svg("text",{x:x-9,y:y+size[1],class:"map-axis","text-anchor":"end"},"20"));
      if(state.sulama_yolu) group.append(svg("line",{x1:x,x2:x+size[0],y1:y+size[1]/2,y2:y+size[1]/2,class:"drip"}));
    }
  }

  function plantIcon(row,i) {
    const flower=row.tur==="al-yaprak";
    const x=screenX(row.yatak,clamp(Number(row.x_cm)||0,-64,64));
    const y=screenY(row.yatak,clamp(Number(row.y_cm)||20,20,60));
    const size=clamp(Number(row.boy_cm)||24,16,54);
    const icon=svg("g",{transform:`translate(${x} ${y})`,"data-index":i,class:`plant${selected===i?" selected":""}`,
      tabindex:"0",role:"button","aria-pressed":i===selected?"true":"false",
      "aria-label":`${row.id}, ${model.LABELS[row.tur]}, ${model.LABELS[row.yatak]}, ${row.boy_cm} cm`});
    icon.append(svg("circle",{r:14+size/12,fill:"transparent",class:"ring"}));
    for(let j=0;j<(flower?5:3);j++){
      const count=flower?5:3;
      icon.append(svg("ellipse",{cx:0,cy:-6,rx:flower?4.1:2.5,ry:7+size/15,
        fill:flower?"#82b77b":"#accd87",transform:`rotate(${j*360/count+17})`,class:"core"}));
    }
    icon.append(svg("circle",{r:3.3,fill:flower?"#ed9a65":"#d4a9e9"}));
    if(i===selected) icon.append(svg("text",{"text-anchor":"middle",y:-19-size/20,class:"plant-label"},row.id));
    return icon;
  }
  function drawPlants() {
    const elems=state.bitkiler.map((row,i)=>plantIcon(row,i));
    if(elems[selected]) elems.push(...elems.splice(selected,1));
    $("plants").replaceChildren(...elems);
  }
  function inspect() {
    const row=chosen();
    $("plant-count").textContent=`${state.bitkiler.length} / 12 BİTKİ`;
    const list=$("pick");
    list.replaceChildren(option("Bitki seçilmedi",""),...state.bitkiler.map((p,i)=>option(p.id,String(i))));
    list.value=row?String(selected):"";
    list.disabled=!state.bitkiler.length;
    $("fields").disabled=!row;
    if(row){
      $("pid").value=row.id; $("bed").value=row.yatak; $("species").value=row.tur;
      $("px").value=row.x_cm??""; $("py").value=row.y_cm??""; $("height").value=row.boy_cm??"";
    }
  }
  function controls(){
    const errors=model.validate(state,ids());
    $("errors").replaceChildren(...errors.map(text=>{const li=document.createElement("li");li.textContent=text;return li;}));
    $("preview").textContent=JSON.stringify(state,null,2);
    $("download").disabled=Boolean(errors.length||drag);
    $("undo").disabled=!history.length||Boolean(drag); $("redo").disabled=!future.length||Boolean(drag);
    $("add-left").disabled=!state.mekan||state.bitkiler.length>=12;
    $("add-right").disabled=$("add-left").disabled;
    $("irrigation").checked=state.sulama_yolu;
    $("open-garden").disabled=!rooms.length;
    $("pick-garden-file").disabled=!rooms.length;
    $("roof").disabled=!rooms.length;
    $("roof").value=state.mekan;
  }
  function render(){drawBeds();drawPlants();inspect();controls();}
  function snapshot(){return {state:model.copy(state),selected};}
  function remember(before) {
    history.push(before);
    if(history.length>24)history.shift();
    future=[];
  }
  function change(action){
    if(drag)return;
    const before=snapshot();
    action();
    if(JSON.stringify(before.state)!==JSON.stringify(state)) remember(before);
    say(""); render();
  }
  function travel(from,to) {
    if(!from.length||drag)return;
    to.push(snapshot());
    const next=from.pop();
    state=next.state;selected=next.selected;
    say(""); render();
  }
  function add(bed,coords){
    if(!state.mekan){say("Önce öyküde bir çatı seç.");return;}
    const newPlant=model.nextPlant(state,bed,coords);
    if(!newPlant){say("Burada yeterli yer yok ya da 12 bitki sınırına ulaştın.");return;}
    change(()=>{state.bitkiler.push(newPlant);selected=state.bitkiler.length-1;});
  }
  function bind(id,key,numeric=false) {
    $(id).addEventListener("change",()=>{
      if(!chosen())return;
      const raw=$(id).value;
      change(()=>{chosen()[key]=numeric?(raw.trim()?Number(raw):null):raw.trim();});
    });
  }
  bind("pid","id"); bind("bed","yatak"); bind("species","tur");
  bind("px","x_cm",true); bind("py","y_cm",true); bind("height","boy_cm",true);
  $("pick").addEventListener("change",()=>{selected=$("pick").value===""?-1:Number($("pick").value);render();});
  $("irrigation").addEventListener("change",()=>change(()=>{state.sulama_yolu=$("irrigation").checked;}));
  $("undo").addEventListener("click",()=>travel(history,future));
  $("redo").addEventListener("click",()=>travel(future,history));
  $("add-left").addEventListener("click",()=>add("sol"));
  $("add-right").addEventListener("click",()=>add("sag"));
  $("remove").addEventListener("click",()=>change(()=>{if(!chosen())return;state.bitkiler.splice(selected,1);selected=Math.min(selected,state.bitkiler.length-1);}));
  $("roof").addEventListener("change",()=>change(()=>{state.mekan=$("roof").value;}));

  $("pick-story-file").addEventListener("click",()=>$("story").click());
  $("pick-garden-file").addEventListener("click",()=>$("open-garden").click());
  $("story").addEventListener("change",async()=>{
    const file=$("story").files[0];
    const rev=++storyRevision;
    try{
      const data=model.roofs(await bounded(file,32768));
      if(rev!==storyRevision)return;
      if(state.bitkiler.length&&!window.confirm("Yeni öyküyü açmak, indirilmemiş bahçe taslağını temizler. Devam edilsin mi?"))return;
      rooms=data; gardenRevision++; state=initial(rooms[0].id);selected=-1;history=[];future=[];
      $("roof").replaceChildren(...rooms.map(room=>option(room.label,room.id)));
      $("story-name").textContent=file.name;
      say("Öykü açıldı. Şimdi bitkileri yerleştirebilirsin.");render();
    }catch(err){if(rev===storyRevision)say(cleanMessage(err));}
  });
  $("open-garden").addEventListener("change",async()=>{
    const file=$("open-garden").files[0];
    const rev=++gardenRevision;
    const story=storyRevision;
    try{
      const data=model.readGarden(await bounded(file,8192),ids());
      if(rev!==gardenRevision||story!==storyRevision)return;
      change(()=>{state=data; selected=0;});
      say("Bahçe açıldı. Düzenlemeler henüz yalnız bu sayfada.");
    }catch(err){if(rev===gardenRevision&&story===storyRevision)say(cleanMessage(err));}
    finally{if(rev===gardenRevision)$("open-garden").value="";}
  });

  $("map").addEventListener("pointerdown",evt=>{
    if(evt.button!==0||drag)return;
    const item=evt.target.closest("[data-index]");
    if(!item){const plot=evt.target.closest("[data-bed]");if(plot)add(plot.dataset.bed,coordinates(evt,plot.dataset.bed));return;}
    selected=Number(item.dataset.index);
    const bed=chosen().yatak;
    const pointer=coordinates(evt,bed);
    drag={id:evt.pointerId,before:snapshot(),start:pointer};
    $("map").setPointerCapture(evt.pointerId);
    drawPlants();inspect();controls();
    evt.preventDefault();
  });
  $("map").addEventListener("pointermove",evt=>{
    if(!drag||drag.id!==evt.pointerId||!chosen())return;
    const row=chosen(), initial=drag.before.state.bitkiler[selected];
    const [x,y]=coordinates(evt,row.yatak);
    row.x_cm=clamp((initial.x_cm??0)+x-drag.start[0],-64,64);
    row.y_cm=clamp((initial.y_cm??20)+y-drag.start[1],20,60);
    drawPlants();inspect();controls();
  });
  function dragEnd(evt,cancel){
    if(!drag||drag.id!==evt.pointerId)return;
    const before=drag.before;
    drag=null;
    if(cancel){state=before.state;selected=before.selected;}
    else if(JSON.stringify(before.state)!==JSON.stringify(state)) remember(before);
    drawPlants();inspect();controls();
    $("plants").querySelector(`[data-index="${selected}"]`)?.focus();
  }
  $("map").addEventListener("pointerup",evt=>dragEnd(evt,false));
  $("map").addEventListener("pointercancel",evt=>dragEnd(evt,true));
  $("map").addEventListener("lostpointercapture",evt=>dragEnd(evt,true));
  $("map").addEventListener("keydown",evt=>{
    const item=evt.target.closest("[data-index]");
    if(!item||drag)return;
    const keys={ArrowUp:[0,1],ArrowDown:[0,-1],ArrowLeft:[-1,0],ArrowRight:[1,0]};
    const move=keys[evt.key];
    if(!move&&evt.key!=="Enter"&&evt.key!==" ")return;
    selected=Number(item.dataset.index);
    if(move) change(()=>{
      const k=evt.shiftKey?5:1,row=chosen();
      row.x_cm=clamp((row.x_cm??0)+move[0]*k,-64,64);
      row.y_cm=clamp((row.y_cm??20)+move[1]*k,20,60);
    });
    else render();
    $("plants").querySelector(`[data-index="${selected}"]`)?.focus();
    evt.preventDefault();
  });

  $("download").addEventListener("click",()=>{
    if(drag)return;
    try{
      const data=model.validateExport(state,ids());
      const url=URL.createObjectURL(new Blob([data],{type:"application/json"}));
      const link=document.createElement("a");
      link.href=url;link.download=`bahce-${state.mekan}.json`;
      document.body.append(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),2000);
      say("Bahçe planı indirildi. Üretmeden önce iki onay izini al.");
    }catch(err){say(cleanMessage(err));}
  });
  render();
})();
