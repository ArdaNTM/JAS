/* AURA approved garden GLB static geometry profile. Does not read image data,
 * resolve URIs, run extensions, or create an editable/exportable scene. */
(function(root,factory){
  if(typeof module==="object"&&module.exports) module.exports=factory(require("./plan.js"));
  else root.GardenGeometry=factory(root.GardenPlan);
})(globalThis,function(plan){
  "use strict";
  const LIMIT={bytes:8*1024*1024,json:1024*1024,views:2048,accessors:2048,nodes:512,
               meshes:352,parts:384,triangles:120000,coordinates:360000,depth:27};
  const EXT="KHR_materials_emissive_strength";
  const DENY=new Set(["uri","url","script","scripts","extensionsRequired","skins","skin","animations","targets","weights"]);
  const SURFACES={
    stone:[.55,.59,.63],brick:[.61,.26,.18],timber:[.57,.36,.19],steel:[.57,.65,.71],
    earth:[.37,.23,.16],foliage:[.36,.63,.23],herb:[.32,.68,.38],root:[.37,.49,.21],
    "copper-petal":[.84,.47,.23],"violet-petal":[.66,.45,.79],signal:[.88,.63,.24],
    enamel:[.29,.49,.64],paper:[.78,.71,.56],
  };
  const neutral=[.58,.65,.66];
  const identity=()=>[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
  function bad(){throw new Error("GLB, desteklenen yerel ve sabit bahçe geometrisine uymuyor.");}
  function object(x) {if(!x||typeof x!=="object"||Array.isArray(x))bad();return x;}
  function array(x,max){if(!Array.isArray(x)||x.length>max)bad();return x;}
  function int(x,hi){if(!Number.isSafeInteger(x)||x<0||x>hi)bad();return x;}
  function scalar(x,lo,hi){if(typeof x!=="number"||!Number.isFinite(x)||x<lo||x>hi)bad();return x;}
  function entry(a,i){return object(a[int(i,a.length-1)]);}
  function tuple(x,size,lo,hi){if(!Array.isArray(x)||x.length!==size)bad();return x.map(v=>scalar(v,lo,hi));}
  function safeText(x,fallback){
    return typeof x==="string"?(x.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,"").trim().slice(0,100)||fallback):fallback;
  }
  function noResources(root) {
    let walked=0;
    function inspect(value,depth) {
      if(!value||typeof value!=="object")return;
      if(depth>32||++walked>80000)bad();
      for(const [key,val] of Object.entries(value)){
        if(DENY.has(key))bad();
        if(key==="extensionsUsed"&&(!Array.isArray(val)||val.length!==1||val[0]!==EXT))bad();
        if(key==="extensions"){
          const ext=object(val),scalar=object(ext[EXT]);
          if(Object.keys(ext).length!==1||Object.keys(scalar).length!==1||
             typeof scalar.emissiveStrength!=="number"||!Number.isFinite(scalar.emissiveStrength)||scalar.emissiveStrength<0)bad();
        }
        inspect(val,depth+1);
      }
    }
    inspect(root,0);
  }
  function matrix(node) {
    if(node.matrix!==undefined){
      if(node.translation!==undefined||node.scale!==undefined||node.rotation!==undefined)bad();
      const m=tuple(node.matrix,16,-3000,3000);
      if(m[3]||m[7]||m[11]||m[15]!==1)bad();
      return m;
    }
    const [tx,ty,tz]=tuple(node.translation??[0,0,0],3,-1000,1000);
    const [sx,sy,sz]=tuple(node.scale??[1,1,1],3,-100,100);
    if(!sx||!sy||!sz)bad();
    let [x,y,z,w]=tuple(node.rotation??[0,0,0,1],4,-1.001,1.001);
    const len=Math.hypot(x,y,z,w);
    if(Math.abs(len-1)>.002)bad();
    x/=len;y/=len;z/=len;w/=len;
    return [
      (1-2*(y*y+z*z))*sx,2*(x*y+z*w)*sx,2*(x*z-y*w)*sx,0,
      2*(x*y-z*w)*sy,(1-2*(x*x+z*z))*sy,2*(y*z+x*w)*sy,0,
      2*(x*z+y*w)*sz,2*(y*z-x*w)*sz,(1-2*(x*x+y*y))*sz,0,
      tx,ty,tz,1,
    ];
  }
  function times(a,b) {
    const out=new Array(16);
    for(let i=0;i<16;i++){
      const c=i-i%4, r=i%4;
      out[i]=a[r]*b[c]+a[4+r]*b[c+1]+a[8+r]*b[c+2]+a[12+r]*b[c+3];
      scalar(out[i],-10000,10000);
    }
    return out;
  }
  function worldPoint(m,x,y,z) {
    return [m[0]*x+m[4]*y+m[8]*z+m[12],m[1]*x+m[5]*y+m[9]*z+m[13],m[2]*x+m[6]*y+m[10]*z+m[14]]
      .map(value=>scalar(value,-2000,2000));
  }
  function normal(a,b,c) {
    const d=b.map((v,i)=>v-a[i]),e=c.map((v,i)=>v-a[i]);
    const n=[d[1]*e[2]-d[2]*e[1],d[2]*e[0]-d[0]*e[2],d[0]*e[1]-d[1]*e[0]];
    const length=Math.hypot(...n);
    return length>1e-12?n.map(x=>x/length):[0,1,0];
  }
  function decode(bytes) {
    if(!(bytes instanceof ArrayBuffer)||bytes.byteLength<32||bytes.byteLength>LIMIT.bytes)bad();
    const data=new DataView(bytes);
    const u32=offset=>data.getUint32(offset,true);
    if(u32(0)!==0x46546c67||u32(4)!==2||u32(8)!==bytes.byteLength)bad();
    const len=u32(12), binHeader=20+len, binStart=binHeader+8;
    if(!len||len%4||len>LIMIT.json||u32(16)!==0x4e4f534a||binStart>bytes.byteLength||
       u32(binHeader+4)!==0x004e4942||u32(binHeader)+binStart!==bytes.byteLength)bad();
    const doc=object(plan.parseJson(new TextDecoder("utf-8",{fatal:true}).decode(new Uint8Array(bytes,20,len)),LIMIT.json));
    noResources(doc);
    if(object(doc.asset).version!=="2.0")bad();
    const buffers=array(doc.buffers,1);
    if(buffers.length!==1)bad();
    const bufferLimit=int(entry(buffers,0).byteLength,u32(binHeader));
    if(u32(binHeader)-bufferLimit>3)bad();
    const buffersView=array(doc.bufferViews,LIMIT.views),accessors=array(doc.accessors,LIMIT.accessors);
    const meshes=array(doc.meshes,LIMIT.meshes),nodes=array(doc.nodes,LIMIT.nodes);
    const materials=array(doc.materials??[],256);
    function span(index,position){
      const a=entry(accessors,index),v=entry(buffersView,a.bufferView);
      if(a.type!==(position?"VEC3":"SCALAR")||a.sparse!==undefined||
        (a.normalized!==undefined&&a.normalized!==false)||v.buffer!==0)bad();
      const unit=position?(a.componentType===5126?12:0):({5121:1,5123:2,5125:4}[a.componentType]??0);
      if(!unit)bad();
      const start=int(v.byteOffset??0,bufferLimit), available=int(v.byteLength,bufferLimit);
      const offset=int(a.byteOffset??0,available), count=int(a.count,LIMIT.coordinates);
      const stride=int(v.byteStride??unit,252),align=position?4:unit;
      if(!count||stride<unit||stride%align||(start+offset)%align||start+available>bufferLimit||
          offset+(count-1)*stride+unit>available||(!position&&v.byteStride!==undefined))bad();
      return {offset:binStart+start+offset,count,stride,unit};
    }
    function style(primitive,node){
      const mat=primitive.material===undefined?{}:entry(materials,primitive.material);
      const pbr=object(mat.pbrMetallicRoughness??{});
      const explicit=pbr.baseColorFactor===undefined?null:tuple(pbr.baseColorFactor,4,0,1).slice(0,3);
      const kind=node.extras?.aura_detail_surface;
      const surface=typeof kind==="string"&&Object.hasOwn(SURFACES,kind)?SURFACES[kind]:neutral;
      return {name:safeText(mat.name,"Malzeme belirtilmemiş"),color:explicit??surface,
              hasTexture:pbr.baseColorTexture!==undefined,
              roughness:scalar(pbr.roughnessFactor??1,0,1),metallic:scalar(pbr.metallicFactor??1,0,1)};
    }
    // Complete resource, graph, and aggregate budgets before creating vertex arrays.
    const chosen=entry(array(doc.scenes,12),doc.scene??0), visited=new Set(), source=[];
    let triangles=0,coords=0;
    function visit(number,parent,depth) {
      number=int(number,nodes.length-1);
      if(depth>LIMIT.depth||visited.has(number))bad();
      visited.add(number);
      const node=entry(nodes,number);
      const m=times(parent,matrix(node));
      if(node.mesh!==undefined){
        const mesh=entry(meshes,node.mesh);
        for(const [i,p] of array(mesh.primitives,16).entries()){
          object(p);
          if((p.mode??4)!==4 || source.length>=LIMIT.parts)bad();
          const positions=span(object(p.attributes).POSITION,true);
          const indices=p.indices===undefined?null:span(p.indices,false);
          const count=indices?.count??positions.count;
          if(count<3||count%3)bad();
          triangles+=count/3;coords+=positions.count;
          if(triangles>LIMIT.triangles||coords>LIMIT.coordinates)bad();
          source.push({label:safeText(node.name??mesh.name,"Parça "+(source.length+1)),id:number+":"+i,
                       m,positions,indices,count,mat:style(p,node)});
        }
      }
      for(const child of array(node.children??[],LIMIT.nodes))visit(child,m,depth+1);
    }
    for(const n of array(chosen.nodes??[],LIMIT.nodes))visit(n,identity(),0);
    if(!triangles)bad();
    const min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity];
    const parts=source.map(p=>{
      const vertices=new Float32Array(p.count*6);
      const low=[Infinity,Infinity,Infinity], high=[-Infinity,-Infinity,-Infinity];
      function point(corner) {
        let v=corner;
        if(p.indices){
          const q=p.indices,o=q.offset+q.stride*corner;
          v=q.unit===4?u32(o):q.unit===2?data.getUint16(o,true):data.getUint8(o);
        }
        if(v>=p.positions.count)bad();
        const o=p.positions.offset+p.positions.stride*v;
        return worldPoint(p.m,data.getFloat32(o,true),data.getFloat32(o+4,true),data.getFloat32(o+8,true));
      }
      for(let i=0;i<p.count;i+=3){
        const points=[point(i),point(i+1),point(i+2)];
        const n=normal(...points);
        points.forEach((v,j)=>{
          vertices.set(v,6*(i+j));vertices.set(n,6*(i+j)+3);
          for(let k=0;k<3;k++){
            low[k]=Math.min(low[k],v[k]); high[k]=Math.max(high[k],v[k]);
            min[k]=Math.min(min[k],v[k]); max[k]=Math.max(max[k],v[k]);
          }
        });
      }
      return {id:p.id,label:p.label,material:p.mat,vertices,triangles:p.count/3,min:low,max:high};
    });
    if(!max.some((last,i)=>last-min[i]>.0001))bad();
    return {parts,triangles,min,max};
  }
  return {decode,LIMIT};
});
