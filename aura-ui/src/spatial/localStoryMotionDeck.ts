import { STORY_CAST_BATCH } from "./storyCostumeDraft.ts";
const ID = /^[a-z][a-z0-9-]{0,31}(?![\s\S])/;
const SHA = /^[a-f0-9]{64}(?![\s\S])/;
export type MotionFrame = Readonly<{ tick: number; file: string; bytes: number; sha: string }>;
export type MotionDeck = Readonly<{ id: string; name: string; clip: string; frames: readonly MotionFrame[] }>;
type Row = Record<string, unknown>;
const error = () => Error("Hareket kareleri öykü paketiyle eşleşmiyor veya biçim geçersiz.");
const row = (value: unknown): Row => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw error();
  return value as Row;
};
const exact = (obj: Row, fields: string[]) => Object.keys(obj).length === fields.length && fields.every(field=>Object.hasOwn(obj,field));
const matches = (value: unknown, pattern: RegExp): value is string => typeof value === "string" && pattern.test(value);
const label = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 &&
  value.length <= 90 && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);
const integer = (value: unknown, low: number, high: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && low <= value && value <= high;

async function sha(bytes: ArrayBuffer) {
  if (!globalThis.crypto?.subtle) throw Error("Kareleri güvenli bir AURA oturumunda incele.");
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),n => n.toString(16).padStart(2,"0")).join("");
}

function decode(bytes: ArrayBuffer, max: number) {
  if (!bytes.byteLength || bytes.byteLength > max) throw error();
  try {
    const text = new TextDecoder("utf-8",{fatal:true}).decode(bytes);
    const parsed: unknown = JSON.parse(text);
    const tokens = text.match(/"(?:\\.|[^"\\])*"|[{}\[\]:,]|[^\s{}\[\]:,]+/gu) || [];
    const stack: (Set<string> | null)[] = [];
    for (const [index,token] of tokens.entries()) {
      if (token === "{") stack.push(new Set());
      else if (token === "[") stack.push(null);
      else if (token === "}" || token === "]") stack.pop();
      else if (token.startsWith('"') && tokens[index+1] === ":") {
        const key: string = JSON.parse(token);
        const object = stack.at(-1);
        if (!object || object.has(key)) throw error();
        object.add(key);
      }
    }
    return row(parsed);
  } catch {
    throw error();
  }
}

export async function inspectMotionDeck(assembly: ArrayBuffer, provenance: ArrayBuffer): Promise<MotionDeck> {
  const deck = decode(assembly,8192);
  if (!exact(deck,["surum","karakter","ad","klip","fps","en","boy","oyku_paketi_sha256","hareket_sha256","glb_sha256","kareler"]) ||
    deck.surum !== 1 || deck.fps !== 24 || deck.en !== 400 || deck.boy !== 460 || !matches(deck.karakter,ID) ||
    !label(deck.ad) || typeof deck.klip !== "string" || !["Selamlama","Bekleme","Adım"].includes(deck.klip) ||
    ![deck.oyku_paketi_sha256,deck.hareket_sha256,deck.glb_sha256].every(value=>matches(value,SHA)) ||
    !Array.isArray(deck.kareler) || deck.kareler.length<3 || deck.kareler.length>12) throw error();
  const original = decode(provenance,64000);
  if (await sha(provenance) !== deck.oyku_paketi_sha256 ||
      original.mode !== "parametric-game-blockout" || original.external_upload !== false || original.organic_generation !== false ||
      !Array.isArray(original.characters)||original.characters.length>STORY_CAST_BATCH) throw error();
  const cast = original.characters.map(row);
  const owners = cast.filter(person=>person.id===deck.karakter);
  if (owners.length!==1 || owners[0].name!==deck.ad) throw error();
  const owner=owners[0], glb=row(row(owner.files).glb), motion=row(owner.local_motion_plan), plan=row(motion.plan);
  if (glb.file!=="karakter-"+deck.karakter+".glb" || glb.sha256!==deck.glb_sha256 ||
      motion.sha256!==deck.hareket_sha256 || plan.karakter!==deck.karakter || plan.klip!==deck.klip ||
      !Array.isArray(plan.kareler) || plan.kareler.length!==deck.kareler.length) throw error();
  const approvedFrames: unknown[] = plan.kareler;
  let previous=0;
  const frames = deck.kareler.map((item,index): MotionFrame=>{
    const f=row(item);
    if (!exact(f,["kare","dosya","bayt","sha256"])||!integer(f.kare,previous+1,144)||
        (!index && f.kare!==1)||f.kare!==row(approvedFrames[index]).kare||
        f.dosya!==("kare-"+String(f.kare).padStart(3,"0")+".png")||
        !integer(f.bayt,33,900_000)||!matches(f.sha256,SHA)) throw error();
    previous=f.kare;
    return Object.freeze({tick:f.kare,file:f.dosya,bytes:f.bayt,sha:f.sha256});
  });
  return Object.freeze({id:deck.karakter,name:deck.ad,clip:deck.klip,frames:Object.freeze(frames)});
}

export async function verifyMotionFrame(frame: MotionFrame, bytes: ArrayBuffer) {
  if (frame.bytes!==bytes.byteLength || bytes.byteLength<33 || bytes.byteLength>900_000)
    throw Error("Kare dosyasının boyutu inceleme kaydıyla eşleşmedi.");
  const data = new DataView(bytes);
  if (data.getUint32(0)!==0x89504E47 || data.getUint32(4)!==0x0D0A1A0A || data.getUint32(8)!==13 ||
      data.getUint32(12)!==0x49484452 || data.getUint32(16)!==400 || data.getUint32(20)!==460 ||
      data.getUint8(24)!==8 || data.getUint8(25)!==2 || data.getUint8(26)!==0 || data.getUint8(27)!==0 ||
      data.getUint8(28)!==0 || await sha(bytes)!==frame.sha)
    throw Error("PNG karesi veya dosya izi inceleme kaydıyla eşleşmedi.");
}
