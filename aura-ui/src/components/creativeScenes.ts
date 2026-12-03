import * as THREE from "three";

export type CreativeModelId = "house-v1" | "character-v1";
export const creativeParts = {
  "house-v1": [
    { id: "Çatı", details: "Çatıyı ayırarak iç planı ve mekânların yerleşimini gör." },
    { id: "Cephe", details: "Dış duvarlar, pencereler, giriş ve taşıyıcı olmayan cephe detayları." },
    { id: "İç plan", details: "Temsili yaşam alanı, bölme ve mobilya düzeni." },
  ],
  "character-v1": [
    { id: "Baş", details: "Silüeti ve yüz ayrıntılarını farklı açılardan incele." },
    { id: "Gövde", details: "Renk paleti, katmanlar ve göğüs detayları." },
    { id: "Eklem ve uzuvlar", details: "Kol ve bacaklar ayrı gruplar; tasarım taslağı, iskelet rig’i değil." },
  ],
} as const;

export function isCreativeModel(id: string): id is CreativeModelId {
  return id === "house-v1" || id === "character-v1";
}

const fold = (text: string) => text.toLocaleLowerCase("tr-TR").normalize("NFKD")
  .replace(/\p{M}/gu, "").replace(/ı/g, "i");
export function classifyCreativeScene(text: string): CreativeModelId | undefined {
  const request = fold(text.slice(0, 120));
  if (/\b(karakter(?:i|ini)?|character|robot|avatar)\b/.test(request)) return "character-v1";
  if (/\b(ev|evi|evini|villa|house|cabin|kulube|konut)\b/.test(request)) return "house-v1";
}

export function creativeStyle(modelId: CreativeModelId, request: string) {
  const text = fold(request.slice(0, 120));
  const color = /\b(mavi|blue)\b/.test(text) ? 0x327cc3 :
    /\b(kirmizi|red)\b/.test(text) ? 0xab454d :
    /\b(yesil|green)\b/.test(text) ? 0x43866b : undefined;
  const scale = /\b(kucuk|small|mini)\b/.test(text) ? .83 :
    /\b(buyuk|large|genis)\b/.test(text) ? 1.12 : 1;
  if (modelId === "house-v1") {
    const modern = /\b(modern|minimalist|minimal|beton)\b/.test(text);
    return { modern, robotic: false, color: color ?? (modern ? 0x9daebd : 0xc98e62), scale };
  }
  const robotic = /\b(robot|robotik|sci-fi|futuristik|android)\b/.test(text);
  return { modern: false, robotic, color: color ?? (robotic ? 0x587f99 : 0x866dc2), scale };
}

const mat = (color: number, metalness = .14) =>
  new THREE.MeshStandardMaterial({ color, roughness: .48, metalness, emissive: 0x202530, emissiveIntensity: .16 });
function group(name: string) {
  const g = new THREE.Group();
  g.name = name;
  return g;
}
function box(g: THREE.Group, surface: THREE.Material, size: [number, number, number], pos: [number, number, number]) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), surface);
  mesh.position.set(...pos);
  g.add(mesh);
  return mesh;
}
function round(g: THREE.Group, surface: THREE.Material, size: [number, number, number], pos: [number, number, number]) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), surface);
  mesh.scale.set(...size);
  mesh.position.set(...pos);
  g.add(mesh);
  return mesh;
}
function makeHouse(style: ReturnType<typeof creativeStyle>) {
  const model = group("Ev modeli");
  const shell = group("Cephe"), roof = group("Çatı"), interior = group("İç plan");
  roof.userData.explodeDirection = [0, 1, 0];
  shell.userData.explodeDirection = [0, 0, -1];
  interior.userData.explodeDirection = [0, 0, 1];
  const wall = mat(style.color), trim = mat(0xe4d8c6), dark = mat(0x243b4c);
  const glazing = new THREE.MeshStandardMaterial({ color:0x86d9ec, transparent:true, opacity:.55, depthWrite:false, roughness:.23 });
  const timber = mat(0x8a6240), plants = mat(0x437c61), furniture = mat(0x427e86);
  box(interior, dark, [3.38,.14,2.38], [0,-.96,0]);
  box(interior, timber, [3.14,.08,2.14], [0,-.85,0]);
  box(shell, wall, [.12,1.45,2.13], [-1.52,-.08,0]);
  box(shell, wall, [.12,1.45,2.13], [1.52,-.08,0]);
  box(shell, wall, [3.15,1.45,.12], [0,-.08,-1.05]);
  box(shell, wall, [3.15,.22,.11], [0,.54,1.05]);
  box(shell, wall, [.36,1.43,.11], [-1.37,-.08,1.05]);
  box(shell, wall, [.34,1.43,.11], [1.38,-.08,1.05]);
  for (const x of [-.78,.78]) {
    box(shell, dark, [.81,.91,.08], [x,.03,1.08]);
    box(shell, glazing, [.72,.81,.085], [x,.04,1.097]);
    box(shell, trim, [.028,.81,.055], [x,.04,1.148]);
    box(shell, trim, [.72,.03,.055], [x,.04,1.148]);
  }
  box(shell, timber, [.49,1.10,.09], [0,-.27,1.10]);
  round(shell, trim, [.027,.027,.02], [.16,-.17,1.157]);
  box(interior, trim, [.07,1.04,1.06], [.38,-.33,-.55]);
  box(interior, furniture, [1.01,.22,.52], [-.81,-.68,-.58]);
  box(interior, furniture, [1.01,.34,.12], [-.81,-.51,-.82]);
  box(interior, timber, [.63,.12,.43], [-.78,-.59,.05]);
  box(interior, trim, [.74,.15,.86], [.93,-.7,-.43]);
  box(interior, furniture, [.72,.08,.56], [.93,-.59,-.34]);
  box(interior, dark, [.27,.25,.27], [.91,-.7,.67]);
  for (const dx of [-.09,0,.09]) round(interior, plants, [.075,.22,.07], [.91+dx,-.46,.67]);
  if (style.modern) {
    box(roof, dark, [3.40,.17,2.42], [0,.79,0]);
    box(roof, trim, [3.19,.07,2.22], [0,.91,0]);
    box(roof, glazing, [.82,.04,.57], [-.7,.96,.04]);
  } else {
    for (const side of [-1,1]) {
      const slope = box(roof, dark, [1.85,.13,2.46], [side*.79,1.05,0]);
      slope.rotation.z = -side*.36;
      for (let i=0;i<8;i++) {
        const offset = (i - 3.5)*.212;
        const seam = box(roof, trim, [.015,.027,2.4], [side*.79+offset,1.13-side*offset*.37,0]);
        seam.rotation.z = slope.rotation.z;
      }
    }
    box(roof, timber, [.24,.46,.25], [.84,1.20,-.47]);
  }
  model.add(interior, shell, roof);
  model.scale.setScalar(style.scale);
  return model;
}
function makeCharacter(style: ReturnType<typeof creativeStyle>) {
  const model = group("Karakter modeli");
  const head = group("Baş"), torso = group("Gövde"), limbs = group("Eklem ve uzuvlar");
  head.userData.explodeDirection = [0, 1, 0];
  torso.userData.explodeDirection = [0, 0, 1];
  limbs.userData.explodeDirection = [0, -1, 0];
  const primary = mat(style.color, style.robotic ? .67 : .15);
  const dark = mat(0x253246, .37), bright = mat(style.robotic ? 0x8eebff : 0xffc7a6);
  const pale = mat(style.robotic ? 0xbccdce : 0xdcae97);
  const accent = new THREE.MeshStandardMaterial({color:0x64cef2, emissive:0x33b6eb, emissiveIntensity:.75});
  if (style.robotic) {
    box(head, pale,[.66,.56,.58],[0,1.15,0]);
    box(head, dark,[.60,.22,.085],[0,1.18,.305]);
    for (const x of [-.145,.145]) box(head, accent,[.135,.069,.04],[x,1.18,.36]);
    box(head, dark,[.025,.18,.025],[.205,1.52,-.05]);
    round(head, accent,[.05,.05,.05],[.205,1.62,-.05]);
    box(torso, primary,[.73,.65,.44],[0,.39,0]);
  } else {
    round(head, pale,[.38,.42,.34],[0,1.14,0]);
    round(head, primary,[.40,.25,.36],[0,1.36,-.045]);
    for (const x of [-.133,.133]) round(head, dark,[.038,.052,.025],[x,1.16,.307]);
    round(head, dark,[.086,.034,.023],[0,1.00,.293]);
    round(torso, primary,[.41,.51,.245],[0,.39,0]);
    round(torso, bright,[.23,.25,.095],[0,.40,.209]);
  }
  box(torso, dark,[.46,.18,.36],[0,-.01,0]);
  box(torso, accent,[.16,.09,.04],[0,.43,.268]);
  for (const x of [-1,1]) {
    round(limbs, bright,[.14,.15,.139],[x*.45,.68,0]);
    if (style.robotic) {
      box(limbs, primary,[.18,.48,.21],[x*.48,.36,0]).rotation.z = x*.15;
      box(limbs, primary,[.20,.46,.24],[x*.20,-.45,0]);
    } else {
      round(limbs, primary,[.15,.34,.16],[x*.47,.39,0]).rotation.z = x*.18;
      round(limbs, dark,[.14,.37,.15],[x*.19,-.45,0]);
    }
    round(limbs, pale,[.115,.13,.11],[x*.53,.06,.02]);
    box(limbs, dark,[.28,.15,.40],[x*.197,-.83,.08]);
  }
  model.add(limbs, torso, head);
  model.scale.setScalar(style.scale);
  return model;
}

export function makeCreativeScene(modelId: CreativeModelId, request: string) {
  const style = creativeStyle(modelId, request);
  return modelId === "house-v1" ? makeHouse(style) : makeCharacter(style);
}
