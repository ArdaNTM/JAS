import {Matrix4,Quaternion,Vector3} from "three";
import {decodeBoundedLocalStoryObject} from "./storyCostumeDraft";
import {inspectCharacterGlbContainer} from "./singleCharacterArtifactReview";
import {allocatePortraitTriangleSamples,portraitSampledTriangle} from "./receiptPortraitSampling";
import {inspectPortraitMaterials,NO_MATERIAL_INDEX,type PortraitMaterialInspection} from "./receiptPortraitSurface";
import type {PortraitProductionProof,PortraitProductionSelection} from "./storyPortraitProduction";

export const NATIVE_PORTRAIT_GLB_MAX=48_000_000;
const LIMIT={json:2_000_000,nodes:1_200,mesh:400,primitives:600,vertices:600_000,triangles:900_000,sampled:12_000,depth:40};
type FileContents=Pick<File,"name"|"size"|"arrayBuffer">;
type RecordValue=Record<string,unknown>;
type AssetScope=Pick<PortraitProductionSelection,"actor"|"room">;
type Position=readonly [number,number,number];
export type NativePortraitMeshInspection=Readonly<{
  triangles:number;vertices:number;meshes:number;primitiveCount:number;joints:number;expressionTargetCount:number;
  points:Float32Array; surface:PortraitMaterialInspection; width:number;height:number;depth:number; fileSize:number;manifest:string;assetSha:string;
}>;

const bad=()=>Error("Bu yerel GLB, tek seçili karakter için desteklenen geometriyi içermiyor.");
const invalidCopy=()=>Error("Seçilen karakter GLB’si bu doğrulanan yerel makbuzdaki dosya değil.");

function row(value:unknown):RecordValue{
  if(!value||typeof value!=="object"||Array.isArray(value))throw bad();
  return value as RecordValue;
}
function list(value:unknown,limit:number,min=0):unknown[]{
  if(!Array.isArray(value)||value.length<min||value.length>limit)throw bad();
  return value;
}
function integer(value:unknown,min:number,max:number):number{
  if(typeof value!=="number"||!Number.isSafeInteger(value)||value<min||value>max)throw bad();
  return value;
}
function real(value:unknown,absMax:number):number{
  if(typeof value!=="number"||!Number.isFinite(value)||Math.abs(value)>absMax)throw bad();
  return value;
}
function tuple(value:unknown,length:number,absMax:number):number[]{
  return list(value,length,length).map(part=>real(part,absMax));
}
function selectRecord(rows:unknown[],index:unknown):RecordValue{
  return row(rows[integer(index,0,rows.length-1)]);
}
function transform(node:RecordValue):Matrix4{
  if(node.matrix!==undefined){
    if(node.translation!==undefined||node.rotation!==undefined||node.scale!==undefined)throw bad();
    const m=tuple(node.matrix,16,2_000);
    if(m[3]!==0||m[7]!==0||m[11]!==0||m[15]!==1)throw bad();
    return new Matrix4().fromArray(m);
  }
  const position=new Vector3().fromArray(tuple(node.translation??[0,0,0],3,1_000));
  const rotation=new Quaternion().fromArray(tuple(node.rotation??[0,0,0,1],4,1));
  if(Math.abs(rotation.lengthSq()-1)>.0005)throw bad();
  const scale=new Vector3().fromArray(tuple(node.scale??[1,1,1],3,1_000));
  if(!scale.x||!scale.y||!scale.z)throw bad();
  return new Matrix4().compose(position,rotation.normalize(),scale);
}

type Accessor=Readonly<{read:(index:number,axis:number)=>number; count:number}>;
function reader(doc:RecordValue,binary:DataView,request:unknown,kind:"position"|"index"|"color"):Accessor{
  const accessor=selectRecord(list(doc.accessors,6_000,1),request);
  if(accessor.sparse!==undefined||accessor.normalized===true)throw bad();
  const isPosition=kind!=="index";
  const type=integer(accessor.componentType,5121,5126);
  if(isPosition?(type!==5126||accessor.type!=="VEC3"):
    (![5121,5123,5125].includes(type)||accessor.type!=="SCALAR"))throw bad();
  const scalarSize=type===5121?1:type===5123?2:4;
  const elementSize=scalarSize*(isPosition?3:1);
  const buffer=selectRecord(list(doc.bufferViews,6_000,1),accessor.bufferView);
  if(buffer.buffer!==0||buffer.extensions!==undefined)throw bad();
  const length=integer(buffer.byteLength,elementSize,binary.byteLength);
  const base=integer(buffer.byteOffset??0,0,binary.byteLength-length);
  const offset=integer(accessor.byteOffset??0,0,length-elementSize);
  const stride=integer(buffer.byteStride??elementSize,elementSize,252);
  const count=integer(accessor.count,isPosition?3:1,isPosition?LIMIT.vertices:LIMIT.triangles*3);
  if((base+offset)%scalarSize||stride%scalarSize||(!isPosition&&stride!==elementSize)||
    offset+(count-1)*stride+elementSize>length)throw bad();
  return {count,read(index,axis){
    const address=base+offset+index*stride+axis*scalarSize;
    if(type===5126){
      const value=real(binary.getFloat32(address,true),kind==="color"?1:1_000);
      if(kind==="color"&&value<0)throw bad();
      return value;
    }
    if(type===5125)return binary.getUint32(address,true);
    if(type===5123)return binary.getUint16(address,true);
    return binary.getUint8(address);
  }};
}

type Primitive=Readonly<{positions:Accessor;indices:Accessor|null;triangles:number;world:Matrix4;material:number;color:Accessor|null;unsupportedColor:boolean}>;
type MeshSummary=Readonly<{primitives:Primitive[];meshes:number;vertices:number;triangles:number;joints:number;targetCount:number}>;
function inspectDocument(doc:RecordValue,binary:DataView,scope:AssetScope):MeshSummary{
  // CPU-only preview: no generic GLTF loader, used extensions, materials,
  // texture decode, shaders, URL resolution, or animation execution.
  if((doc.extensionsRequired!==undefined&&list(doc.extensionsRequired,20).length)
    ||doc.extensions!==undefined)throw bad();
  const nodes=list(doc.nodes,LIMIT.nodes,1);
  const scenes=list(doc.scenes,1,1);
  if(doc.scene!==undefined&&doc.scene!==0)throw bad();
  const roots=list(row(scenes[0]).nodes,LIMIT.nodes,1);
  const meshes=list(doc.meshes,LIMIT.mesh,1);
  const skins=list(doc.skins,20,1);
  // One AURA rig in the whole asset, belonging to this exact actor and room.
  const rigs=nodes.map((value,index)=>({node:row(value),index})).filter(({node})=>
    node.extras&&row(node.extras).aura_role==="character-rig");
  if(rigs.length!==1)throw bad();
  const e=row(rigs[0].node.extras);
  if(e.aura_story_id!==scope.actor||e.aura_location_id!==scope.room)throw bad();

  const seen=new Set<number>(),rigFamily=new Set<number>(),skinIds=new Set<number>(),jointIds=new Set<number>();
  const primitives:Primitive[]=[];
  let vertexCount=0, triangleCount=0, meshCount=0, targetCount=0;
  function walk(id:unknown,parent:Matrix4,depth:number,insideRig:boolean){
    const index=integer(id,0,nodes.length-1);
    if(seen.has(index)||depth>LIMIT.depth)throw bad();
    seen.add(index);
    const belongsToRig=insideRig||index===rigs[0].index;
    if(belongsToRig)rigFamily.add(index);
    const node=row(nodes[index]);
    const world=parent.clone().multiply(transform(node));
    if(node.skin!==undefined){
      if(node.mesh===undefined)throw bad();
      skinIds.add(integer(node.skin,0,skins.length-1));
    }
    if(node.mesh!==undefined){
      const mesh=selectRecord(meshes,node.mesh);
      meshCount++;
      for(const value of list(mesh.primitives,LIMIT.primitives,1)){
        const primitive=row(value);
        if(primitive.extensions!==undefined||(primitive.mode!==undefined&&primitive.mode!==4)
          ||primitives.length>=LIMIT.primitives)throw bad();
        const attributes=row(primitive.attributes);
        const positions=reader(doc,binary,attributes.POSITION,"position");
        const indices=primitive.indices===undefined?null:reader(doc,binary,primitive.indices,"index");
        const count=indices?.count??positions.count;
        if(!count||count%3)throw bad();
        const triangles=count/3;
        triangleCount+=triangles;
        vertexCount+=positions.count;
        if(triangleCount>LIMIT.triangles||vertexCount>LIMIT.vertices)throw bad();
        // These are shape-key channels declared by the output, not poses
        // evaluated by this mesh inspector.
        if(primitive.targets!==undefined)
          targetCount=Math.max(targetCount,list(primitive.targets,80).length);
        // An unsupported material slot is isolated from neutral geometry.
        const material=primitive.material===undefined?NO_MATERIAL_INDEX:
          (typeof primitive.material==="number"&&Number.isSafeInteger(primitive.material)&&primitive.material>=0
            &&primitive.material<160?primitive.material:160);
        let unsupportedColor=Object.keys(attributes).some(key=>key.startsWith("COLOR_")&&key!=="COLOR_0");
        let color:Accessor|null=null;
        if(attributes.COLOR_0!==undefined){
          try{
            const candidate=reader(doc,binary,attributes.COLOR_0,"color");
            if(candidate.count!==positions.count)throw bad();
            color=candidate;
          }catch{unsupportedColor=true;}
        }
        primitives.push({positions,indices,triangles,world,material,color,unsupportedColor});
      }
    }
    for(const child of list(node.children??[],LIMIT.nodes))walk(child,world,depth+1,belongsToRig);
  }
  for(const root of roots)walk(root,new Matrix4(),0,false);
  if(!seen.has(rigs[0].index)||seen.size!==nodes.length||!skinIds.size||!primitives.length)throw bad();
  for(const id of skinIds){
    const skin=selectRecord(skins,id);
    const local=new Set<number>();
    for(const v of list(skin.joints,LIMIT.nodes,1)){
      const joint=integer(v,0,nodes.length-1);
      if(!rigFamily.has(joint)||local.has(joint))throw bad();
      local.add(joint);
      jointIds.add(joint);
    }
  }
  return {primitives,meshes:meshCount,vertices:vertexCount,triangles:triangleCount,joints:jointIds.size,targetCount};
}

function inspectGeometry(data:ArrayBuffer,scope:AssetScope,signal:AbortSignal){
  signal.throwIfAborted();
  inspectCharacterGlbContainer(data);
  const header=new DataView(data);
  const jsonEnd=20+header.getUint32(12,true);
  const doc=decodeBoundedLocalStoryObject(data.slice(20,jsonEnd),LIMIT.json);
  const mesh=inspectDocument(doc,new DataView(data,jsonEnd+8),scope);
  const scratch=new Vector3(), minimum=[Infinity,Infinity,Infinity],maximum=[-Infinity,-Infinity,-Infinity];
  const counts=allocatePortraitTriangleSamples(mesh.primitives.map(p=>p.triangles),LIMIT.sampled);
  const sampled:number[]=[],materialIds:number[]=[],cornerColors:number[]=[];
  let badColor=mesh.primitives.some(p=>p.unsupportedColor);
  const hasColor=mesh.primitives.some(p=>p.color!==null);
  const materialUse=new Map<number,number>();
  function transformed(primitive:Primitive,v:number){
    scratch.set(primitive.positions.read(v,0),primitive.positions.read(v,1),primitive.positions.read(v,2)).applyMatrix4(primitive.world);
    return [real(scratch.x,10_000),real(scratch.y,10_000),real(scratch.z,10_000)] as const;
  }
  for(const [primitiveIndex,p] of mesh.primitives.entries()){
    signal.throwIfAborted();
    materialUse.set(p.material,(materialUse.get(p.material)??0)+p.triangles);
    for(let i=0;i<p.positions.count;i++){
      const point=transformed(p,i);
      if(!badColor&&p.color){
        try{p.color.read(i,0);p.color.read(i,1);p.color.read(i,2);}
        catch{badColor=true;}
      }
      for(let a=0;a<3;a++){
        minimum[a]=Math.min(minimum[a],point[a]);
        maximum[a]=Math.max(maximum[a],point[a]);
      }
    }
    const desired=counts[primitiveIndex];
    let cursor=0,next=portraitSampledTriangle(0,p.triangles,desired);
    for(let t=0;t<p.triangles;t++){
      const at=t*3;
      const corners=p.indices?[p.indices.read(at,0),p.indices.read(at+1,0),p.indices.read(at+2,0)]:[at,at+1,at+2];
      if(corners.some(i=>i<0||i>=p.positions.count))throw bad();
      if(t!==next)continue;
      cursor++;
      next=cursor<desired?portraitSampledTriangle(cursor,p.triangles,desired):-1;
      materialIds.push(p.material);
      for(const i of corners){
        sampled.push(...transformed(p,i));
        if(hasColor&&!badColor){
          cornerColors.push(p.color?.read(i,0)??1,p.color?.read(i,1)??1,p.color?.read(i,2)??1);
        }
      }
    }
  }
  const widths=maximum.map((value,i)=>value-minimum[i]);
  if(!widths.every(value=>Number.isFinite(value)&&value>=.0001&&value<=1_000))throw bad();
  const larger=Math.max(...widths);
  const normalized=Float32Array.from(sampled,(value,index)=>{
    const a=index%3;
    return (value-(minimum[a]+maximum[a])/2)/larger;
  });
  const surface=inspectPortraitMaterials(doc.materials,materialUse,Uint16Array.from(materialIds),badColor,hasColor&&!badColor?Float32Array.from(cornerColors):undefined);
  return {points:normalized,surface,width:widths[0],height:widths[1],depth:widths[2],vertices:mesh.vertices,triangles:mesh.triangles,
    meshes:mesh.meshes,primitiveCount:mesh.primitives.length,joints:mesh.joints,expressionTargetCount:mesh.targetCount};
}

export async function inspectReceiptNativePortraitGlb(
  file:FileContents,selection:AssetScope,proof:PortraitProductionProof,signal:AbortSignal,
):Promise<NativePortraitMeshInspection>{
  signal.throwIfAborted();
  const name=`karakter-${selection.actor}.glb`;
  const pin=proof.files.get(name);
  if(!pin||file.name!==name||!Number.isSafeInteger(file.size)||file.size<32||file.size>NATIVE_PORTRAIT_GLB_MAX||
    !globalThis.crypto?.subtle)throw invalidCopy();
  const bytes=await file.arrayBuffer();
  signal.throwIfAborted();
  if(bytes.byteLength!==file.size)throw invalidCopy();
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  signal.throwIfAborted();
  const observed=Array.from(new Uint8Array(hash),ordinal=>ordinal.toString(16).padStart(2,"0")).join("");
  if(observed!==pin)throw invalidCopy();
  return {...inspectGeometry(bytes,selection,signal),fileSize:file.size,manifest:proof.manifest,assetSha:observed};
}

export type NativePortraitView=Readonly<{yaw:number;zoom:number}>;
export function portraitMeshView(yaw:number,zoom:number):NativePortraitView{
  return {yaw:Number.isFinite(yaw)?Math.round(Math.max(-90,Math.min(90,yaw))):0,
    zoom:Number.isFinite(zoom)?Math.max(.7,Math.min(1.7,zoom)):1};
}

export function portraitMeshProjector(view:NativePortraitView,side:number){
  const angle=view.yaw*Math.PI/180, cos=Math.cos(angle),sin=Math.sin(angle);
  const upright=Math.cos(.10),tilt=Math.sin(.10),scale=side*.80*view.zoom;
  return ([x,y,z]:Position):readonly [number,number]=>{
    const across=x*cos-z*sin,away=z*cos+x*sin;
    return [across*scale,-(y*upright+away*tilt)*scale];
  };
}
