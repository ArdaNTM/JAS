/** A material-ID diagnostic, not a GLTF or Blender renderer. */
export type BaseColor=readonly [number,number,number];
export type PortraitSurfaceMaterial=Readonly<{
  id:number;name:string;color:BaseColor;roughness:number;metallic:number;triangles:number;sampledTriangles:number;
}>;
export type MaterialRead=Omit<PortraitSurfaceMaterial,"triangles"|"sampledTriangles">;
export type PortraitMaterialInspection=
  | Readonly<{state:"ready";materials:readonly PortraitSurfaceMaterial[];sampleIds:Uint16Array;cornerColors?:Float32Array}>
  | Readonly<{state:"unsupported";reason:"malzeme"|"doku"|"saydamlik"|"renk-niteligi"}>;
type MaterialReason=Extract<PortraitMaterialInspection,{state:"unsupported"}>["reason"];

export const NO_MATERIAL_INDEX=65_535;
const defaultMaterial=Object.freeze({
  id:NO_MATERIAL_INDEX,name:"Varsayılan yüzey",color:[1,1,1] as BaseColor,roughness:1,metallic:1,
});
type RawRow=Record<string,unknown>;

class UnsupportedMaterial extends Error{
  readonly reason:MaterialReason;
  constructor(reason:MaterialReason){super(reason);this.reason=reason;}
}
const deny=(reason:MaterialReason):never=>{throw new UnsupportedMaterial(reason);};

function field(value:unknown,keys:readonly string[]):RawRow{
  if(!value||typeof value!=="object"||Array.isArray(value))return deny("malzeme");
  const row=value as RawRow;
  if(Object.keys(row).some(key=>!keys.includes(key)))return deny("malzeme");
  return row;
}
function factor(value:unknown,fallback:number):number{
  if(value===undefined)return fallback;
  if(typeof value!=="number"||!Number.isFinite(value)||value<0||value>1)return deny("malzeme");
  return value;
}
function materialLabel(value:unknown,id:number):string{
  return typeof value==="string"&&value.length<=80&&value.trim()===value&&
    /^[\p{L}\p{M}\p{N} ._()•·+–-]{1,80}$/u.test(value)
    ? value : `Malzeme ${id+1}`;
}
function readMaterial(raw:unknown,id:number):MaterialRead{
  const keys=["name","pbrMetallicRoughness","alphaMode","alphaCutoff","doubleSided",
    "emissiveFactor","extensions","extras","normalTexture","occlusionTexture","emissiveTexture"];
  const material=field(raw,keys);
  if(material.alphaMode!==undefined&&material.alphaMode!=="OPAQUE"||material.alphaCutoff!==undefined)return deny("saydamlik");
  if(material.doubleSided!==undefined&&typeof material.doubleSided!=="boolean")return deny("malzeme");
  if(material.normalTexture!==undefined||material.occlusionTexture!==undefined||material.emissiveTexture!==undefined)
    return deny("doku");
  if(material.extensions!==undefined)return deny("malzeme");
  if(material.emissiveFactor!==undefined&&(!Array.isArray(material.emissiveFactor)
    ||material.emissiveFactor.length!==3||material.emissiveFactor.some(value=>value!==0)))return deny("malzeme");
  const pbr=material.pbrMetallicRoughness===undefined?{}:field(material.pbrMetallicRoughness,
    ["baseColorFactor","roughnessFactor","metallicFactor","baseColorTexture","metallicRoughnessTexture","extensions"]);
  if(pbr.baseColorTexture!==undefined||pbr.metallicRoughnessTexture!==undefined)return deny("doku");
  if(pbr.extensions!==undefined)return deny("malzeme");
  const rgba=pbr.baseColorFactor===undefined?[1,1,1,1]:pbr.baseColorFactor;
  if(!Array.isArray(rgba)||rgba.length!==4)return deny("malzeme");
  if(factor(rgba[3],1)!==1)return deny("saydamlik");
  return {id,name:materialLabel(material.name,id),color:[factor(rgba[0],1),factor(rgba[1],1),factor(rgba[2],1)],
    roughness:factor(pbr.roughnessFactor,1),metallic:factor(pbr.metallicFactor,1)};
}

/** Only layers which the local receipt actually draws are interpreted, and
 * report failure separately so the byte-verified neutral wireframe still works. */
export function inspectPortraitMaterials(
  rawLibrary:unknown,uses:ReadonlyMap<number,number>,sampleIds:Uint16Array,unsupportedVertexColor:boolean,
  cornerColors?:Float32Array,
):PortraitMaterialInspection{
  try {
    if(unsupportedVertexColor||(cornerColors&&cornerColors.length!==sampleIds.length*9))return deny("renk-niteligi");
    if(!uses.size||uses.size>160)return deny("malzeme");
    if(rawLibrary!==undefined&&(!Array.isArray(rawLibrary)||rawLibrary.length>160))return deny("malzeme");
    const library=rawLibrary as unknown[]|undefined;
    const sampled=new Map<number,number>();
    for(const id of sampleIds){
      if(!uses.has(id))return deny("malzeme");
      sampled.set(id,(sampled.get(id)??0)+1);
    }
    const materials:Array<PortraitSurfaceMaterial>=[];
    for(const [id,triangles] of [...uses].sort((a,b)=>a[0]-b[0])){
      const material=id===NO_MATERIAL_INDEX?defaultMaterial:readMaterial(library?.[id],id);
      const sampledTriangles=sampled.get(id)??0;
      if(sampledTriangles>triangles)return deny("malzeme");
      materials.push({...material,triangles,sampledTriangles});
    }
    return {state:"ready",materials,sampleIds,...(cornerColors?{cornerColors}:{})};
  }catch(error){
    if(error instanceof UnsupportedMaterial)return {state:"unsupported",reason:error.reason};
    throw error;
  }
}

// glTF base color factors are linear; convert only for a display swatch and
// the diagnostic rasterizer. This is not a GPU color-management claim.
export function linearToDisplay(value:number):number{
  const v=Math.max(0,Math.min(1,value));
  return Math.round(255*(v<=.0031308?v*12.92:1.055*Math.pow(v,1/2.4)-.055));
}
export function materialSwatch(color:BaseColor):string{
  return `rgb(${color.map(linearToDisplay).join(", ")})`;
}

export const SURFACE_DIMENSION_MAX=432;
export const SURFACE_PIXEL_VISIT_MAX=6_000_000;
export const SURFACE_FRAME_BUDGET_MS=48;
const BACK=[16,30,41] as const;
const displayTable=Uint8Array.from({length:4097},(_,i)=>linearToDisplay(i/4096));
const shadeChannel=(value:number)=>displayTable[Math.max(0,Math.min(4096,Math.round(value*4096)))];
type Projected=readonly [number,number,number];
type SurfaceFrame=Readonly<{
  width:number;height:number;drawnPixels:number;rgba:Uint8ClampedArray<ArrayBuffer>;
}>;
export type PortraitSurfaceFrame=SurfaceFrame|Readonly<{width:number;height:number;reason:"budget"}>;

const clampSize=(v:number)=>Number.isFinite(v)?Math.min(SURFACE_DIMENSION_MAX,Math.max(32,Math.round(v))):32;
const cross=(ax:number,ay:number,bx:number,by:number)=>ax*by-ay*bx;
const det=(a:Projected,b:Projected,x:number,y:number)=>cross(b[0]-a[0],b[1]-a[1],x-a[0],y-a[1]);

function shade(a:Projected,b:Projected,c:Projected):number{
  // x/y/z already use a common output-unit scale. The positive z component
  // is the nearer surface; using its magnitude preserves double-sided lines.
  const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2];
  const ex=c[0]-a[0],ey=c[1]-a[1],ez=c[2]-a[2];
  const nx=dy*ez-dz*ey,ny=dz*ex-dx*ez,nz=dx*ey-dy*ex;
  const length=Math.hypot(nx,ny,nz);
  if(!length)return .28;
  return .28+.64*Math.abs((nx*(-.36)+ny*(-.48)+nz*.8)/length);
}

/** Orthographic CPU z test for the bounded sampled neutral geometry. If the
 * finite pixel budget is exceeded, return no frame instead of a partial one. */
export function rasterPortraitSurface(
  points:Float32Array, inspection:Extract<PortraitMaterialInspection,{state:"ready"}>,
  yaw:number, zoom:number, requestedWidth:number, requestedHeight:number, focus:number|null,
  shouldStop:()=>boolean=()=>false,
):PortraitSurfaceFrame{
  const width=clampSize(requestedWidth),height=clampSize(requestedHeight);
  if(shouldStop()||points.length/9!==inspection.sampleIds.length||!inspection.materials.length||points.length>108_000)
    return {width,height,reason:"budget"};
  const viewAngle=(Number.isFinite(yaw)?Math.min(90,Math.max(-90,yaw)):0)*Math.PI/180;
  const cos=Math.cos(viewAngle),sin=Math.sin(viewAngle),upright=Math.cos(.10),tilt=Math.sin(.10);
  const designScale=Number.isFinite(zoom)?Math.max(.7,Math.min(1.7,zoom)):1;
  const scale=Math.min(width,height)*.8*designScale;
  const projected=(i:number):Projected=>{
    const x=points[i],y=points[i+1],z=points[i+2];
    const across=x*cos-z*sin,away=z*cos+x*sin;
    return [width/2+across*scale,height/2-(y*upright+away*tilt)*scale,(away*upright-y*tilt)*scale];
  };
  const rgba=new Uint8ClampedArray(width*height*4),zBuffer=new Float32Array(width*height);
  zBuffer.fill(-Infinity);
  for(let i=0;i<rgba.length;i+=4){rgba[i]=BACK[0];rgba[i+1]=BACK[1];rgba[i+2]=BACK[2];rgba[i+3]=255;}
  const palette=new Map(inspection.materials.map(material=>[material.id,material.color]));
  const cornerColors=inspection.cornerColors;
  if(cornerColors&&cornerColors.length!==points.length)return {width,height,reason:"budget"};
  let visited=0,drawnPixels=0;
  for(let i=0,triangle=0;i<points.length;i+=9,triangle++){
    if(triangle%64===0&&shouldStop())return {width,height,reason:"budget"};
    const id=inspection.sampleIds[triangle];
    const color=palette.get(id);
    if(!color)return {width,height,reason:"budget"};
    const a=projected(i),b=projected(i+3),c=projected(i+6);
    const area=det(a,b,c[0],c[1]);
    if(!Number.isFinite(area)||Math.abs(area)<1e-4)continue;
    const minX=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0]))),maxX=Math.min(width-1,Math.ceil(Math.max(a[0],b[0],c[0])));
    const minY=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1]))),maxY=Math.min(height-1,Math.ceil(Math.max(a[1],b[1],c[1])));
    if(minX>maxX||minY>maxY)continue;
    visited+=(maxX-minX+1)*(maxY-minY+1);
    if(visited>SURFACE_PIXEL_VISIT_MAX)return {width,height,reason:"budget"};
    const selected=focus===null||focus===id;
    const light=shade(a,b,c);
    const rgb=(selected?color:[.13,.16,.18]).map(channel=>channel*light);
    const solid=!cornerColors||!selected?rgb.map(shadeChannel):null;
    for(let y=minY;y<=maxY;y++){
      if(maxX-minX>180&&y%16===0&&shouldStop())return {width,height,reason:"budget"};
      for(let x=minX;x<=maxX;x++){
        const w0=det(b,c,x+.5,y+.5)/area,w1=det(c,a,x+.5,y+.5)/area,w2=1-w0-w1;
        if(w0<0||w1<0||w2<0)continue;
        const z=w0*a[2]+w1*b[2]+w2*c[2];
        const cursor=y*width+x;
        if(z<=zBuffer[cursor])continue;
        if(zBuffer[cursor]===-Infinity)drawnPixels++;
        zBuffer[cursor]=z;
        const pixel=cursor*4;
        for(let channel=0;channel<3;channel++){
          rgba[pixel+channel]=solid?.[channel]??shadeChannel(rgb[channel]*(
            w0*cornerColors![i+channel]+w1*cornerColors![i+3+channel]+w2*cornerColors![i+6+channel]));
        }
      }
    }
  }
  return {width,height,drawnPixels,rgba};
}
