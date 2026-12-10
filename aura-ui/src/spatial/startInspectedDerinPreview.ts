import type * as Three from "three";
import { derinFullFrameDistance, derinView, DERIN_PREVIEW_ASSET, eligibleDerinPreview, NEUTRAL_DERIN_VIEW, permitEmbeddedDerinImage,
  previewCanvasDimensions, readDerinPreview, type DerinView } from "./inspectedDerinPreview";
import type { CharacterArtifactReceipt, CharacterArtifactReview } from "./singleCharacterArtifactReview";

import {derinSkinChannels,readDerinReferenceImages,type DerinReferenceImages,type DerinSkinMode} from "./derinSkinMaterialStudy";

export type DerinSkinControls=Readonly<{
  install:(file:File,signal:AbortSignal)=>Promise<void>;
  select:(mode:DerinSkinMode)=>boolean;
  clear:()=>void;
}>;

type Surface = Three.Mesh<Three.BufferGeometry, Three.Material | Three.Material[]>;
type BoneMesh = Three.SkinnedMesh<Three.BufferGeometry, Three.Material | Three.Material[]>;
export type InspectedDerinSession = Readonly<{apply: (next: DerinView) => void; close: () => void; skinStudy:DerinSkinControls|null}>;

function inventory(root: Three.Object3D) {
  const meshes = new Set<Surface>();
  const skeletons = new Set<Three.Skeleton>();
  const materials = new Set<Three.Material>();
  const textures = new Set<Three.Texture>();
  const bitmaps = new Set<ImageBitmap>();
  const morphs = new Set<string>();
  let bound = 0, jaw = 0, skin: Three.MeshStandardMaterial | null = null;
  root.traverse(object => {
    const mesh=object as BoneMesh;
    if (!mesh.isMesh) return;
    meshes.add(mesh);
    if (mesh.isSkinnedMesh) {bound++; skeletons.add(mesh.skeleton);}
    for (const key of Object.keys(mesh.morphTargetDictionary ?? {})) {
      morphs.add(key);
      if (key === "jawOpen") jaw++;
    }
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      materials.add(mat);
      if ((mat as Three.MeshStandardMaterial).isMeshStandardMaterial && mat.name === DERIN_PREVIEW_ASSET.skin) {
        skin = mat as Three.MeshStandardMaterial;
      }
    }
  });
  for (const mat of materials) {
    for (const value of Object.values(mat)) {
      if (!(value as Three.Texture | undefined)?.isTexture) continue;
      const tex=value as Three.Texture;
      textures.add(tex);
      if (typeof ImageBitmap !== "undefined" && tex.source.data instanceof ImageBitmap) bitmaps.add(tex.source.data);
    }
  }
  function release() {
    new Set([...meshes].map(mesh=>mesh.geometry)).forEach(x=>x.dispose());
    materials.forEach(x=>x.dispose());
    textures.forEach(x=>x.dispose());
    bitmaps.forEach(x=>x.close());
    skeletons.forEach(x=>x.dispose());
  }
  return {meshes,skeletons,bound,morphs,jaw,skin:skin as Three.MeshStandardMaterial | null,release};
}

export async function startInspectedDerinPreview(host: HTMLDivElement, file: File,
  receipt: CharacterArtifactReceipt, proof: CharacterArtifactReview,
  signal: AbortSignal, died: () => void): Promise<InspectedDerinSession> {
  const bytes=await readDerinPreview(file,receipt,proof,signal);
  const [three,{GLTFLoader}]=await Promise.all([import("three"),import("three/addons/loaders/GLTFLoader.js")]);
  signal.throwIfAborted();
  const boundURLs=new Set<string>();
  const manager=new three.LoadingManager();
  manager.setURLModifier(value=>{
    // Exact bytes are pinned and URI-free. Only the loader's short-lived
    // object URLs for embedded image buffer views reach this point.
    const url=permitEmbeddedDerinImage(value,location.origin);
    boundURLs.add(url);
    return url;
  });
  const result=await new GLTFLoader(manager).parseAsync(bytes,"").finally(()=>{
    boundURLs.forEach(url=>URL.revokeObjectURL(url));
  });
  const parts=inventory(result.scene);
  const atlas=parts.skin?.map?.source.data as {width?:number;height?:number}|undefined;
  let cleanup: (()=>void) | undefined;
  try {
    signal.throwIfAborted();
    if (result.animations.length || parts.meshes.size!==9 || parts.bound!==9
       || !parts.skeletons.size || [...parts.skeletons].some(rig=>rig.bones.length!==53)
       || parts.jaw<3 || parts.morphs.size!==7 || DERIN_PREVIEW_ASSET.morphs.some(key=>!parts.morphs.has(key))
       || !parts.skin || parts.skin.transparent || !parts.skin.depthWrite
       || atlas?.width!==2048 || atlas.height!==2048) {
      throw Error("Bu Derin’in opak cildi veya hareket kapsamı doğrulanamadı.");
    }
    const bodyMaterial=parts.skin;
    const revisedColor=bodyMaterial.map, revisedRoughness=bodyMaterial.roughnessMap;
    const canStudy=eligibleDerinPreview(receipt,proof)==="ten-denemesi";
    if(canStudy&&(!revisedColor||!revisedRoughness||bodyMaterial.metalness!==0||result.scene.visible!==true))
      throw Error("Derin’in cilt denemesi için iki sabit doku gerekli.");
    const model=result.scene;
    const box=new three.Box3().setFromObject(model);
    const center=box.getCenter(new three.Vector3());
    const height=box.getSize(new three.Vector3()).y;
    if (!Number.isFinite(height) || height<1 || height>3) throw Error("Derin’in görünüm sınırı uygun değil.");
    const stage=new three.Scene();
    stage.background=new three.Color("#303238");
    stage.add(model,new three.HemisphereLight("#fff8eb","#7d81a8",.8));
    for (const [x,y,z,brightness,color] of [
      [-.5,2.1,1.3,1.65,"#fff0dd"],[.7,1.7,.7,.84,"#e4f0ff"],[.5,2.1,-.7,1.25,"#fff4e7"],
    ] as const) {
      const lamp=new three.DirectionalLight(color,brightness);
      lamp.position.set(x,y,z);
      lamp.target.position.set(center.x,box.min.y+height*.89,center.z);
      stage.add(lamp,lamp.target);
    }
    let renderer: Three.WebGLRenderer;
    try { renderer=new three.WebGLRenderer({antialias:false,powerPreference:"low-power"}); }
    catch { throw Error("Bu cihazda 3B görünüm açılamadı."); }
    renderer.toneMapping=three.ACESFilmicToneMapping;
    const camera=new three.PerspectiveCamera(26,1,.03,10);
    const offsets=[box.min.x,box.max.x].flatMap(x=>[box.min.y,box.max.y].flatMap(y=>
      [box.min.z,box.max.z].map(z=>new three.Vector3(x-center.x,y-center.y,z-center.z))));
    const canvas=renderer.domElement;
    canvas.setAttribute("role","img");
    canvas.setAttribute("aria-label","Derin’in yerel, etkileşimli 3B görünümü");
    canvas.className="local-derin-preview-canvas";
    let view=NEUTRAL_DERIN_VIEW,closed=false;
    let observer: ResizeObserver | null=null;
    let skinRevision=0;
    let reference:{owned:DerinReferenceImages;color:Three.Texture;roughness:Three.Texture}|null=null;
    const clearSkin=()=>{
      skinRevision++;
      bodyMaterial.map=revisedColor;
      bodyMaterial.roughnessMap=revisedRoughness;
      if(reference){
        reference.color.dispose();reference.roughness.dispose();reference.owned.close();
        reference=null;
      }
    };
    const skinStudy:DerinSkinControls|null=canStudy&&revisedColor&&revisedRoughness?{
      async install(file,requested){
        if(closed||requested.aborted)throw new DOMException("İnceleme kapalı.","AbortError");
        clearSkin();
        draw();
        const intended=skinRevision;
        const acquired=await readDerinReferenceImages(file,AbortSignal.any([requested,signal]));
        if(closed||requested.aborted||signal.aborted||intended!==skinRevision){
          acquired.close();
          throw new DOMException("Yerel dosya seçimi değişti.","AbortError");
        }
        let color:Three.Texture|undefined,roughness:Three.Texture|undefined;
        try{
          // Keep the reviewed glTF color-space and UV sampling semantics; the
          // only two new GPU resources are locally decoded reference maps.
          color=revisedColor.clone();color.source=new three.Source(acquired.color);color.needsUpdate=true;
          roughness=revisedRoughness.clone();roughness.source=new three.Source(acquired.roughness);roughness.needsUpdate=true;
          reference={owned:acquired,color,roughness};
        }catch(error){color?.dispose();roughness?.dispose();acquired.close();throw error;}
      },
      select(mode){
        if(closed||!reference)return false;
        const channels=derinSkinChannels(mode);
        if(!channels)return false;
        bodyMaterial.map=channels.color?revisedColor:reference.color;
        bodyMaterial.roughnessMap=channels.roughness?revisedRoughness:reference.roughness;
        draw();
        return true;
      },
      clear(){clearSkin();draw();},
    }:null;
    const visible=()=>!closed&&!signal.aborted&&!document.hidden&&host.isConnected;
    const reportLost=()=>{
      if (closed) return;
      close();
      died();
    };
    const close=()=>{
      if (closed) return;
      closed=true;
      observer?.disconnect();
      signal.removeEventListener("abort",close);
      document.removeEventListener("visibilitychange",resize);
      canvas.removeEventListener("webglcontextlost",reportLost);
      canvas.remove();
      clearSkin();
      parts.release();
      renderer.dispose();
      renderer.forceContextLoss();
    };
    cleanup=close;
    function draw() {
      if (!visible()) return;
      const full=view.frame==="govde";
      const yaw=view.rotation*Math.PI/180;
      if(full){
        const depth=new three.Vector3(Math.sin(yaw),.065,Math.cos(yaw)).normalize();
        const right=new three.Vector3(0,1,0).cross(depth).normalize();
        const up=new three.Vector3().crossVectors(depth,right);
        const r=derinFullFrameDistance(offsets.map(p=>[p.dot(right),p.dot(up),p.dot(depth)]),camera.aspect);
        camera.far=Math.max(10,r+height*4);
        camera.updateProjectionMatrix();
        camera.position.copy(center).addScaledVector(depth,r);
        camera.lookAt(center);
      }else{
        if(camera.far!==10){camera.far=10;camera.updateProjectionMatrix();}
        const r=height*.50;
        const target=box.min.y+height*.891;
        camera.position.set(center.x+Math.sin(yaw)*r,target+height*.047,Math.cos(yaw)*r+center.z);
        camera.lookAt(center.x,target,center.z+.055);
      }
      renderer.render(stage,camera);
    }
    function resize() {
      if (!visible()) return;
      const {w,h,scale}=previewCanvasDimensions(host.clientWidth,host.clientHeight,window.devicePixelRatio || 1);
      renderer.setPixelRatio(scale);
      renderer.setSize(w,h,false);
      camera.aspect=w/h;
      camera.updateProjectionMatrix();
      draw();
    }
    function apply(next: DerinView) {
      if (closed) return;
      view=derinView(next.rotation,next.jaw,next.frame);
      for (const mesh of parts.meshes) {
        const d=mesh.morphTargetDictionary,weights=mesh.morphTargetInfluences;
        if (d?.jawOpen!==undefined && weights) weights[d.jawOpen]=view.jaw/100;
      }
      draw();
    }
    signal.addEventListener("abort",close,{once:true});
    canvas.addEventListener("webglcontextlost",reportLost,{once:true});
    document.addEventListener("visibilitychange",resize);
    signal.throwIfAborted();
    host.appendChild(canvas);
    observer=new ResizeObserver(resize);
    observer.observe(host);
    resize();
    return {apply,close,skinStudy};
  } catch (reason) {
    if (cleanup) cleanup(); else parts.release();
    throw reason;
  }
}
