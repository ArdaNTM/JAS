import { ROOM_DESK, ROOM_DESK_ID, ROOM_DESK_LABEL, ROOM_FURNITURE_LABEL, ROOM_LABEL, type DeskSide } from "./officeDeskRevision.ts";
import { DEFAULT_SHOULDER_WIDTH, SHOULDER_FRAME_ID, SHOULDER_SOCKETS } from "./toyShoulderAssembly.ts";
import { DEFAULT_TOY_ARM_LENGTH, DEFAULT_TOY_ARM_POSE, type ToyArmPose } from "./toyArmOperation.ts";
import { makeRelief, reliefProfileFromTitle } from "./decorativeRelief.ts";
import * as THREE from "three";
import { LAMP_BODY_SHAFT, LAMP_PARTS, lampRenderStyle, SHADE_WIDTH, type LampSceneState } from "./lampDesign.ts";

import { toyRobotRenderStyle, type ToyRobotSceneState } from "./toyRobotDesign.ts";

export type CreativeModelId = "house-v1" | "character-v1" | "room-v1" | "lamp-v1" | "relief-v1" | "toy-robot-v1";
export const creativeParts = {
  "toy-robot-v1": [
    { id: "Baş", details: "Yuvarlak gözlü dekoratif oyuncak yüzü." },
    { id: "Gövde", details: "Temsili renkli gövde; elektronik içermez." },
    { id: "Eklem ve uzuvlar", details: "Oyuncak silüetini oluşturan sabit parçalar." },
  ],
  "relief-v1": [
    { id: "Ana plaka", details: "2B konturdan yükseltilen dekoratif yüzey." },
    { id: "Rölyef yüzü", details: "Seçilen renkteki kabartma tabakası." },
    { id: "Merkez deseni", details: "Süsleme için ayrı dekoratif katman." },
  ],
  "lamp-v1": [
    { id: "Abajur", details: "Renkli dekoratif başlık; ışık ve elektrik hesabı değildir." },
    { id: "Gövde", details: "Temsili bağlantı ve gövde." },
    { id: "Taban", details: "Konsept taban; üretim ölçüsü değildir." },
  ],
  "house-v1": [
    { id: "Çatı", details: "Çatıyı ayırarak iç planı ve mekânların yerleşimini gör." },
    { id: "Cephe", details: "Dış duvarlar, pencereler, giriş ve taşıyıcı olmayan cephe detayları." },
    { id: "İç plan", details: "Temsili yaşam alanı, bölme ve mobilya düzeni." },
  ],
  "room-v1": [
    { id: "Zemin ve halı", details: "Ahşap kaplama, alanı belirleyen halı ve yükseltilmiş maket tabanı." },
    { id: "Duvar ve pencere", details: "İki duvarı ayrı incele. Açık cepheler yerleşimin görülmesini sağlar." },
    { id: "Mobilya ve yerleşim", details: "Oturma odası, çalışma alanı veya stüdyo yerleşiminin temsili mobilyaları." },
    { id: "Aydınlatma ve aksesuar", details: "Aydınlatma, saksı ve küçük dekorasyon parçaları. Işık hesabı değildir." },
  ],
  "character-v1": [
    { id: "Baş", details: "Silüeti ve yüz ayrıntılarını farklı açılardan incele." },
    { id: "Gövde", details: "Renk paleti, katmanlar ve göğüs detayları." },
    { id: "Eklem ve uzuvlar", details: "Kol ve bacaklar ayrı gruplar; tasarım taslağı, iskelet rig’i değil." },
  ],
} as const;

export function isCreativeModel(id: string): id is CreativeModelId {
  return id === "house-v1" || id === "character-v1" || id === "room-v1" || id === "lamp-v1" || id === "relief-v1" || id === "toy-robot-v1";
}

const fold = (text: string) => text.toLocaleLowerCase("tr-TR").normalize("NFKD")
  .replace(/\p{M}/gu, "").replace(/ı/g, "i");
export function classifyCreativeScene(text: string): CreativeModelId | undefined {
  const request = fold(text.slice(0, 120));
  if (/\b(karakter(?:i|ini)?|character|robot|avatar)\b/.test(request)) return "character-v1";
  if (/\b(oda(?:yi|si|sini)?|room|interior|ofis(?:i)?|office|studyo(?:yu)?|studio)\b/.test(request)) return "room-v1";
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
function makeCharacter(style: ReturnType<typeof creativeStyle>, toy = false, arms: ToyArmPose = DEFAULT_TOY_ARM_POSE, shoulderWidth = DEFAULT_SHOULDER_WIDTH, armPitch = DEFAULT_TOY_ARM_POSE, armLength = DEFAULT_TOY_ARM_LENGTH) {
  const model = group(toy ? "Oyuncak robot konsepti" : "Karakter modeli");
  const head = group("Baş"), torso = group("Gövde"), limbs = group("Eklem ve uzuvlar");
  head.userData.explodeDirection = [0, 1, 0];
  torso.userData.explodeDirection = [0, 0, 1];
  if (toy) torso.userData.shoulderFrameId = SHOULDER_FRAME_ID;
  limbs.userData.explodeDirection = [0, -1, 0];
  const primary = mat(style.color, style.robotic && !toy ? .67 : .15);
  const dark = mat(0x253246, .37), bright = mat(style.robotic ? 0x8eebff : 0xffc7a6);
  const pale = mat(style.robotic ? 0xbccdce : 0xdcae97);
  const accent = new THREE.MeshStandardMaterial({color:0x64cef2, emissive:0x33b6eb, emissiveIntensity:.75});
  if (style.robotic) {
    box(head, pale,[.66,.56,.58],[0,1.15,0]);
    box(head, dark,[.60,.22,.085],[0,1.18,.305]);
    for (const x of [-.145,.145]) {
      if (toy) round(head, bright, [.045,.053,.025], [x,1.196,.36]);
      else box(head, accent,[.135,.069,.04],[x,1.18,.36]);
    }
    if (toy) {
      round(head, bright, [.067,.017,.024], [0,1.125,.36]);
      for (const side of [-1,1]) round(head, primary, [.082,.112,.102], [side*.34,1.15,0]);
    }
    box(head, dark,[.025,.18,.025],[.205,1.52,-.05]);
    round(head, accent,[.05,.05,.05],[.205,1.62,-.05]);
    box(torso, primary,[toy ? .73 + (shoulderWidth - DEFAULT_SHOULDER_WIDTH) / 100 : .73,.65,.44],[0,.39,0]);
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
    if (!toy) round(limbs, bright,[.14,.15,.139],[x*.45,.68,0]);
    if (toy) {
      const socketDefinition = SHOULDER_SOCKETS[x < 0 ? 0 : 1];
      const socket = group(socketDefinition.label);
      socket.userData.shoulderSocketId = socketDefinition.id;
      socket.position.set(x * shoulderWidth / 200,.68,0);
      round(socket, bright,[.14,.15,.139],[0,0,0]);
      torso.add(socket);
      const partId = socketDefinition.armId;
      const pivot = group(x < 0 ? "Sol kol" : "Sağ kol");
      pivot.userData.partId = partId;
      // XYZ composes shoulder-parent X pitch with the established mirrored Z side raise.
      pivot.rotation.set(THREE.MathUtils.degToRad(armPitch[partId]), 0, arms[partId] ? x * THREE.MathUtils.degToRad(arms[partId]) : 0, "XYZ");
      // Stretch only along the authored arm axis, leaving the socket/pivot origin and quaternion intact.
      pivot.scale.y = armLength[partId] / 100;
      box(pivot, primary,[.18,.48,.21],[x*.03,-.32,0]).rotation.z = x*.15;
      round(pivot, pale,[.115,.13,.11],[x*.08,-.62,.02]);
      socket.add(pivot);
      box(limbs, primary,[.20,.46,.24],[x*.20,-.45,0]);
    } else if (style.robotic) {
      box(limbs, primary,[.18,.48,.21],[x*.48,.36,0]).rotation.z = x*.15;
      box(limbs, primary,[.20,.46,.24],[x*.20,-.45,0]);
    } else {
      round(limbs, primary,[.15,.34,.16],[x*.47,.39,0]).rotation.z = x*.18;
      round(limbs, dark,[.14,.37,.15],[x*.19,-.45,0]);
    }
    if (!toy) round(limbs, pale,[.115,.13,.11],[x*.53,.06,.02]);
    box(limbs, dark,[.28,.15,.40],[x*.197,-.83,.08]);
  }
  model.add(limbs, torso, head);
  model.scale.setScalar(style.scale);
  return model;
}

export function roomStyle(request: string) {
  const text = fold(request.slice(0, 120));
  const style = creativeStyle("house-v1", text);
  const office = /\b(ofis(?:i)?|office|workspace)\b|\bcalisma odasi\b/.test(text);
  const studio = /\b(studyo(?:yu)?|studio|yatak|bedroom)\b/.test(text);
  return { ...style, layout: office ? "office" : studio ? "studio" : "lounge" } as const;
}

function makeRoom(request: string, deskSide: DeskSide = "right") {
  const style = roomStyle(request);
  const model = group(ROOM_LABEL);
  const floor = group("Zemin ve halı");
  const shell = group("Duvar ve pencere");
  const furniture = group(ROOM_FURNITURE_LABEL);
  const details = group("Aydınlatma ve aksesuar");
  floor.userData.explodeDirection = [0,-1,0];
  shell.userData.explodeDirection = [-1,0,-1];
  furniture.userData.explodeDirection = [1,.2,0];
  details.userData.explodeDirection = [0,.9,.65];

  const wood = mat(style.modern ? 0x996c49 : 0x704b36), base = mat(0x293950);
  const walls = mat(style.modern ? 0xc3cdd5 : 0xd2af91), trim = mat(0xf0dfc9);
  const accent = mat(style.color), dark = mat(0x263244), lightGlass = mat(0x81b8ce);
  const rug = mat(style.modern ? 0x5d7180 : 0x775255);
  const green = mat(0x477f55);
  const lampShade = new THREE.MeshStandardMaterial({ color:0xffe6bc, emissive:0xffbd78, emissiveIntensity:.35, roughness:.65 });
  const soft = (g: THREE.Group, surface: THREE.Material, size: [number, number, number], pos: [number, number, number]) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), surface);
    mesh.scale.set(...size); mesh.position.set(...pos); g.add(mesh);
    return mesh;
  };
  const cylindrical = (g: THREE.Group, surface: THREE.Material, top: number, bottom: number, height: number, pos: [number, number, number]) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, height, 12), surface);
    mesh.position.set(...pos); g.add(mesh);
    return mesh;
  };
  function table(x: number, z: number, width: number, depth: number, y: number, parent = furniture) {
    box(parent, wood, [width,.065,depth], [x,y,z]);
    for (const dx of [-1,1]) for (const dz of [-1,1])
      box(parent, dark, [.045,y+.78,.045], [x+dx*(width/2-.08),(y-.84)/2,z+dz*(depth/2-.07)]);
  }

  box(floor, base, [3.7,.16,2.95], [0,-.96,0]);
  for (let i=0; i<10; i++) {
    box(floor, i%3 === 0 ? trim : wood, [3.56,.055,.269], [0,-.862,(i-4.5)*.274]);
  }
  box(floor, rug, [1.71,.024,1.34], [.44,-.819,.3]);
  for (const z of [-.31,.91]) box(floor, accent, [1.64,.008,.024], [.44,-.803,z]);

  // A cutaway with a real opening rather than a pane pasted onto a solid wall.
  box(shell, walls, [.105,1.84,2.78], [-1.76,.08,0]);
  box(shell, walls, [1.68,1.84,.105], [-.91,.08,-1.34]);
  box(shell, walls, [.74,1.84,.105], [1.37,.08,-1.34]);
  box(shell, walls, [1.07,.59,.105], [.47,-.54,-1.34]);
  box(shell, walls, [1.07,.32,.105], [.47,.84,-1.34]);
  box(shell, lightGlass, [1.01,.89,.032], [.47,.214,-1.34]);
  for (const x of [-.055,.47,.995]) box(shell, trim, [.039,.965,.088], [x,.214,-1.28]);
  for (const y of [-.254,.684]) box(shell, trim, [1.12,.043,.105], [.47,y,-1.28]);

  if (style.layout === "office") {
    const desk = group(ROOM_DESK_LABEL);
    desk.userData.roomDeskId = ROOM_DESK_ID;
    desk.position.x = ROOM_DESK[deskSide] - ROOM_DESK.right;
    furniture.add(desk);
    table(ROOM_DESK.right, ROOM_DESK.z, ROOM_DESK.width, ROOM_DESK.depth, -.13, desk);
    box(desk, dark, [.62,.34,.06], [.65,.121,-.91]).name = "Monitör";
    box(desk, lightGlass, [.56,.278,.018], [.65,.129,-.867]);
    box(desk, dark, [.27,.037,.13], [.65,-.08,-.85]);
    box(desk, trim, [.38,.023,.10], [.65,-.085,-.59]);
    cylindrical(furniture, dark, .17,.24,.055,[.54,-.784,-.05]);
    cylindrical(furniture, dark, .029,.031,.29,[.54,-.604,-.05]);
    soft(furniture, accent, [.27,.065,.25], [.54,-.435,-.05]).name = "Ofis sandalyesi";
    soft(furniture, accent, [.25,.24,.064], [.54,-.251,.139]);
    box(furniture, wood, [.35,.96,.49], [-1.47,-.34,-.88]);
    for (const y of [-.62,-.36,-.10,.14]) box(furniture, trim, [.37,.028,.52], [-1.46,y,-.88]);
  } else if (style.layout === "studio") {
    box(furniture, wood, [1.22,.16,1.62], [-.76,-.728,-.19]);
    box(furniture, trim, [1.15,.12,1.52], [-.76,-.593,-.19]).name = "Yatak";
    box(furniture, accent, [1.17,.085,.99], [-.76,-.494,.045]);
    box(furniture, wood, [1.2,.43,.09], [-.76,-.56,-.96]);
    for (const x of [-1.02,-.50]) soft(furniture, trim, [.21,.085,.15], [x,-.477,-.69]);
    table(.29,-.72,.35,.38,-.39);
    box(furniture, wood, [.46,1.12,.54], [1.32,-.26,-.95]);
    box(furniture, trim, [.015,.94,.06], [1.10,-.23,-.88]);
  } else {
    box(furniture, dark, [1.75,.13,.61], [.01,-.743,-.73]);
    box(furniture, accent, [1.7,.37,.135], [.01,-.493,-.98]).name = "Kanepe";
    for (const x of [-.54,0,.54]) {
      box(furniture, accent, [.51,.14,.56], [x,-.614,-.706]);
      soft(furniture, trim, [.19,.14,.07], [x,-.429,-.89]);
    }
    for (const x of [-.82,.82]) soft(furniture, accent, [.108,.158,.332], [x,-.54,-.713]);
    table(.22,.38,.84,.50,-.51);
    box(furniture, trim, [.23,.032,.15], [.31,-.457,.39]);
    box(furniture, wood, [.39,.23,.57], [-1.38,-.714,.56]);
  }

  cylindrical(details, dark, .135,.15,.046, [1.39,-.802,.71]);
  cylindrical(details, dark, .019,.022,1.14,[1.39,-.23,.71]);
  cylindrical(details, lampShade, .109,.229,.24,[1.39,.38,.71]).name = "Lambader";
  cylindrical(details, trim, .165,.119,.23,[-1.42,-.711,1.00]);
  for (const i of [-1,0,1]) {
    const leaf = soft(details, green, [.104,.24,.083], [-1.42+i*.092,-.46,1.00+Math.abs(i)*.07]);
    leaf.rotation.z = -i*.7;
  }
  box(details, wood, [.028,.49,.59], [-1.692,.433,-.05]);
  box(details, accent, [.009,.39,.49], [-1.672,.433,-.05]);
  box(details, trim, [.009,.12,.19], [-1.663,.45,-.03]);

  floor.userData.roomProjectionGroup = "oda-zemin";
  shell.userData.roomProjectionGroup = "oda-duvar";
  furniture.userData.roomProjectionGroup = "oda-mobilya";
  details.userData.roomProjectionGroup = "oda-aydinlatma";
  model.add(floor, shell, furniture, details);
  model.scale.setScalar(style.scale);
  return model;
}

function makeLamp(request: string, state?: LampSceneState) {
  const style = lampRenderStyle(request, state);
  const { color, scale, shadeWidth, bodyLength, separated } = style;
  const shadeRatio = shadeWidth * 100 / SHADE_WIDTH.standard;
  const model = group("Masa lambası konsepti");
  const shade = group("Abajur"), stem = group("Gövde"), base = group("Taban");
  shade.userData.explodeDirection = [0, 1, 0];
  stem.userData.explodeDirection = [1, 0, 0];
  base.userData.explodeDirection = [0, -1, 0];
  const cylinder = (parent: THREE.Group, surface: THREE.Material, top: number, bottom: number, height: number, y: number) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, height, 24), surface);
    mesh.position.y = y;
    parent.add(mesh);
    return mesh;
  };
  const finish = mat(color), steel = mat(0x475568, .55), warm = mat(0xffe6bc);
  if ("finish" in style && style.finish) {
    finish.setValues(style.finish === "matte" ? { roughness: .82, metalness: 0 } : { roughness: .26, metalness: .83 });
  }
  cylinder(base, steel, .42, .48, .13, -.83);
  cylinder(base, finish, .40, .42, .045, -.75);
  // The collar-side endpoint stays fixed; only this decorative shaft changes.
  const shaft = cylinder(stem, steel, .06, .085, bodyLength, .52 - bodyLength / 2);
  shaft.name = LAMP_BODY_SHAFT.label;
  shaft.userData.lampElementId = LAMP_BODY_SHAFT.id;
  cylinder(stem, finish, .115, .085, .12, .48);
  cylinder(shade, finish, .24 * shadeRatio, shadeWidth / 2, .48, .79);
  cylinder(shade, warm, .53 * shadeRatio, .53 * shadeRatio, .03, .55);
  [shade, stem, base].forEach((part, index) => {
    const { id, separated: offset } = LAMP_PARTS[index];
    part.userData.lampPartId = id;
    if (separated) part.position.set(offset[0], offset[1], offset[2]);
  });
  model.add(shade, stem, base);
  model.scale.setScalar(scale);
  return model;
}

export function makeCreativeScene(modelId: CreativeModelId, request: string, sceneState?: ToyRobotSceneState, reliefWidth?: number, lampSceneState?: LampSceneState, deskSide?: DeskSide) {
  if (modelId === "toy-robot-v1") {
    const style = toyRobotRenderStyle(request, sceneState);
    return makeCharacter({ ...style, modern: false, robotic: true }, true, style.arms, style.shoulderWidth, "armPitch" in style ? style.armPitch : undefined, "armLength" in style ? style.armLength : undefined);
  }
  if (modelId === "room-v1") return makeRoom(request, deskSide);
  if (modelId === "lamp-v1") return makeLamp(request, lampSceneState);
  if (modelId === "relief-v1") return makeRelief(reliefProfileFromTitle(request), reliefWidth);
  const style = creativeStyle(modelId, request);
  return modelId === "house-v1" ? makeHouse(style) : makeCharacter(style);
}
