/* Local interactive editor constraints mirror core/scripts/story_garden_plan.py. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.GardenPlan = api;
})(globalThis, function () {
  "use strict";
  const BEDS = ["sol", "sag"], SPECIES = ["koku-otu", "al-yaprak"];
  const LABELS = {"sol":"Sol yatak","sag":"Sağ yatak","koku-otu":"Koku otu","al-yaprak":"Al yaprak"};
  const sameKeys = (object, keys) => object !== null && typeof object === "object" && !Array.isArray(object)
    && Object.keys(object).length === keys.length && keys.every(k => Object.hasOwn(object,k));
  const tag = value => typeof value === "string" && /^[a-z][a-z0-9-]{0,31}(?![\s\S])/.test(value);
  const number = (value, lo, hi) => typeof value === "number" && Number.isFinite(value) && value >= lo && value <= hi;
  const copy = state => JSON.parse(JSON.stringify(state));
  function parseJson(text, limit) {
    if (!text || new TextEncoder().encode(text).length > limit) throw new Error("Dosya boş veya boyut sınırını aşıyor.");
    text = text.replace(/^\uFEFF/, "");
    const parsed = JSON.parse(text);
    const tokens = text.match(/"(?:\\.|[^"\\])*"|[{}\[\]:,]|[^\s{}\[\]:,]+/gu) || [];
    const stack = [];
    for (let i=0; i<tokens.length; i++) {
      const t=tokens[i];
      if(t==="{") stack.push(new Set());
      else if(t==="[") stack.push(null);
      else if(t==="}" || t==="]") stack.pop();
      else if(t.startsWith('"') && tokens[i+1]===":") {
        const name=JSON.parse(t);
        const keys=stack.at(-1);
        if (!keys || keys.has(name)) throw new Error("Aynı JSON alanı birden fazla kez yazılmış.");
        keys.add(name);
      }
    }
    return parsed;
  }
  function roofs(text) {
    const data=parseJson(text,32768);
    if (!Array.isArray(data?.locations) || !data.locations.length || data.locations.length>3)
      throw new Error("Öykü planında mekân listesi bulunamadı.");
    const found=new Set();
    for(const row of data.locations) {
      if(!tag(row?.id)||typeof row.label!=="string"||!row.label.trim()||row.label.length>80||found.has(row.id))
        throw new Error("Mekân adı veya kimliği geçersiz.");
      found.add(row.id);
    }
    const list=data.locations.filter(row=>row.kind==="roof").map(({id,label})=>({id,label}));
    if(!list.length) throw new Error("Bu öyküde çatı mekânı yok.");
    return list;
  }
  function validate(state, roofIds) {
    const errors=[];
    if(!sameKeys(state,["mekan","sulama_yolu","bitkiler"])) return ["Bahçe planının alanları eksik veya fazladan alan var."];
    if(!tag(state.mekan) || !roofIds.includes(state.mekan)) errors.push("Öykü dosyasında tanımlı bir çatı seç.");
    if(typeof state.sulama_yolu!=="boolean") errors.push("Sulama seçimi açık veya kapalı olmalı.");
    if(!Array.isArray(state.bitkiler)||state.bitkiler.length<1||state.bitkiler.length>12)
      return [...errors,"Bahçede 1–12 bitki olmalı."];
    const seen=new Set(), good=[];
    for(const [i,row] of state.bitkiler.entries()) {
      if(!sameKeys(row,["id","yatak","tur","x_cm","y_cm","boy_cm"])) {
        errors.push(`${i+1}. bitkinin alanları hatalı.`); continue;
      }
      if(!tag(row.id)||seen.has(row.id)) errors.push(`${i+1}. bitkinin kimliği geçersiz veya yineleniyor.`);
      seen.add(row.id);
      if(!BEDS.includes(row.yatak)||!SPECIES.includes(row.tur)) errors.push(`${i+1}. bitkinin yatağı veya türü desteklenmiyor.`);
      if(!number(row.x_cm,-64,64)||!number(row.y_cm,20,60)||!number(row.boy_cm,16,54)) {
        errors.push(`${i+1}. bitkinin ölçüsü sınır dışında.`); continue;
      }
      const close=good.find(other=>other.yatak===row.yatak&&Math.hypot(other.x_cm-row.x_cm,other.y_cm-row.y_cm)<24);
      if(close) errors.push(`${close.id} ile ${row.id} en az 24 cm ayrı olmalı.`);
      good.push(row);
    }
    return errors;
  }
  function readGarden(text, roofIds) {
    const data=parseJson(text,8192);
    const errors=validate(data,roofIds);
    if(errors.length) throw new Error(errors[0]);
    return data;
  }
  function nextPlant(state, bed, coordinates) {
    if(state.bitkiler.length>=12) return null;
    const points=coordinates?[coordinates]:[-48,-16,16,48].flatMap(x=>[24,56].map(y=>[x,y]));
    const at=points.find(([x,y])=>!state.bitkiler.some(o=>o.yatak===bed&&Math.hypot(o.x_cm-x,o.y_cm-y)<24));
    if(!at) return null;
    let i=1;
    while(state.bitkiler.some(o=>o.id===`bitki-${i}`)) i++;
    return {id:`bitki-${i}`,yatak:bed,tur:"koku-otu",x_cm:at[0],y_cm:at[1],boy_cm:32};
  }
  function validateExport(state,ids) {
    const errors=validate(state,ids);
    if(errors.length) throw new Error(errors[0]);
    return JSON.stringify(copy(state),null,2)+"\n";
  }
  return {BEDS,SPECIES,LABELS,copy,parseJson,roofs,validate,readGarden,nextPlant,validateExport};
});
