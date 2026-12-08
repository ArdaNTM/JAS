/* Own minimal trusted shaders. Geometry-only viewer; no GLTFLoader/URLs/textures. */
(() => {
  "use strict";
  const VERT=`
  attribute vec3 position;
  attribute vec3 normal;
  uniform vec3 centre;
  uniform vec3 angleScale;
  uniform float aspect;
  varying vec3 n;
  vec3 rotateCamera(vec3 p) {
    float a=angleScale.x,b=angleScale.y;
    vec3 y=vec3(p.x*cos(a)+p.z*sin(a),p.y,p.z*cos(a)-p.x*sin(a));
    return vec3(y.x,y.y*cos(b)-y.z*sin(b),y.z*cos(b)+y.y*sin(b));
  }
  void main() {
    vec3 p=rotateCamera(position-centre)*angleScale.z;
    n=rotateCamera(normal);
    gl_Position=vec4(p.x/aspect,p.y,-p.z*.23,1.);
  }`;
  const FRAG=`
  precision mediump float;
  varying vec3 n;
  uniform vec3 shade;
  uniform float highlight;
  void main() {
    float amount=.38+.61*max(0.,dot(normalize(n),normalize(vec3(.39,.75,.53))));
    vec3 base=mix(shade,vec3(.99,.65,.25),highlight*.66);
    gl_FragColor=vec4(base*amount,1.);
  }`;
  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
  const tr=new Intl.NumberFormat("tr-TR",{maximumFractionDigits:2});
  const couldNotOpen=()=>new Error("Bu cihaz 3B görünümü açamadı; doğrulanmış PNG karesini kullanabilirsin.");

  function setup(canvas) {
    const gl=canvas.getContext("webgl",{antialias:true,alpha:false,preserveDrawingBuffer:false,powerPreference:"low-power"});
    if(!gl)throw couldNotOpen();
    const program=gl.createProgram();
    if(!program)throw couldNotOpen();
    try{
      for(const [type,src] of [[gl.VERTEX_SHADER,VERT],[gl.FRAGMENT_SHADER,FRAG]]){
        const shader=gl.createShader(type);
        if(!shader)throw couldNotOpen();
        try{
          gl.shaderSource(shader,src);gl.compileShader(shader);
          if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw couldNotOpen();
          gl.attachShader(program,shader);
        }finally{gl.deleteShader(shader);}
      }
      gl.linkProgram(program);
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw couldNotOpen();
    }catch(error){gl.deleteProgram(program);throw error;}
    return {gl,program};
  }

  globalThis.GardenViewer={
    open(host,bytes,onError){
      const geometry=globalThis.GardenGeometry.decode(bytes);
      const canvas=host.querySelector("canvas");
      const select=host.querySelector("#garden-mesh");
      const yaw=host.querySelector("#garden-yaw"), pitch=host.querySelector("#garden-pitch");
      const zoom=host.querySelector("#garden-zoom"), isolate=host.querySelector("#garden-isolate");
      const key=host.querySelector("#garden-material");
      const state=host.querySelector("#garden-mesh-status");
      const {gl,program}=setup(canvas);
      const events=new AbortController();
      const bounds=(box)=>({centre:box.min.map((x,i)=>(x+box.max[i])/2),
        radius:Math.hypot(...box.min.map((x,i)=>box.max[i]-x))/2});
      const all=bounds(geometry);
      const buffers=[];
      let disposed=false, scheduled=0, drag=null, resize=null;
      function close(){
        if(disposed)return;
        disposed=true;
        events.abort(); resize?.disconnect();cancelAnimationFrame(scheduled);
        buffers.forEach(p=>gl.deleteBuffer(p.buffer));gl.deleteProgram(program);
        buffers.length=0;select.replaceChildren();key.textContent="";state.textContent="";
        gl.clearColor(.055,.078,.073,1.);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        host.hidden=true;
      }
      try {
        for(const row of geometry.parts){
          const buffer=gl.createBuffer();
          if(!buffer)throw couldNotOpen();
          buffers.push({buffer,row});
          gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
          gl.bufferData(gl.ARRAY_BUFFER,row.vertices,gl.STATIC_DRAW);
        }
        if(gl.getError()!==gl.NO_ERROR)throw couldNotOpen();
        gl.useProgram(program);
        gl.enable(gl.DEPTH_TEST);
        const at={p:gl.getAttribLocation(program,"position"),n:gl.getAttribLocation(program,"normal")};
        const uniform=Object.fromEntries(["centre","angleScale","aspect","shade","highlight"]
          .map(k=>[k,gl.getUniformLocation(program,k)]));
        gl.enableVertexAttribArray(at.p);gl.enableVertexAttribArray(at.n);
        const op=(value,label)=>{const option=document.createElement("option");option.value=value;option.textContent=label;return option;};
        select.replaceChildren(op("","Tüm çatı"),...buffers.map(({row})=>op(row.id,row.label)));
        yaw.value="32";pitch.value="29";zoom.value="100";isolate.checked=false;isolate.disabled=true;
        function current(){return buffers.find(({row})=>row.id===select.value)?.row;}
        function inspect(){
          const part=current();
          isolate.disabled=!part;
          if(!part) isolate.checked=false;
          key.textContent=part?`${part.label} · ${tr.format(part.triangles)} üçgen · ${part.material.name} · Pürüzlülük ${tr.format(part.material.roughness)} · Metalik ${tr.format(part.material.metallic)}`:
            `${tr.format(geometry.parts.length)} parça · ${tr.format(geometry.triangles)} üçgen. Malzemeyi görmek için bir parça seç.`;
          state.textContent=part ? (isolate.checked?"Seçilen parça tek başına gösteriliyor.":"Seçilen parça vurgulanıyor.") : "";
        }
        function draw() {
          if(disposed||gl.isContextLost())return;
          const part=current();
          const fit=part&&isolate.checked?bounds(part):all;
          const width=Math.max(1,Math.min(1200,canvas.clientWidth)),height=Math.max(1,Math.min(800,canvas.clientHeight));
          if(canvas.width!==width)canvas.width=width;
          if(canvas.height!==height)canvas.height=height;
          gl.viewport(0,0,width,height);
          gl.clearColor(.055,.078,.073,1.);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
          gl.uniform3f(uniform.centre,...fit.centre);
          const scale=.84*Math.min(1,width/height)*Number(zoom.value)/100/Math.max(.001,fit.radius);
          gl.uniform3f(uniform.angleScale,Number(yaw.value)*Math.PI/180,Number(pitch.value)*Math.PI/180,scale);
          gl.uniform1f(uniform.aspect,width/height);
          for(const {buffer,row} of buffers){
            if(isolate.checked&&row!==part)continue;
            gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
            gl.vertexAttribPointer(at.p,3,gl.FLOAT,false,24,0);
            gl.vertexAttribPointer(at.n,3,gl.FLOAT,false,24,12);
            gl.uniform3f(uniform.shade,...row.material.color);gl.uniform1f(uniform.highlight,row===part?1:0);
            gl.drawArrays(gl.TRIANGLES,0,row.triangles*3);
          }
          canvas.dataset.drawn="true";
        }
        function queue(){
          if(!disposed&&!scheduled)scheduled=requestAnimationFrame(()=>{scheduled=0;draw();});
        }
        const on=(t,name,fn)=>t.addEventListener(name,fn,{signal:events.signal});
        for(const input of [yaw,pitch,zoom])on(input,"input",queue);
        for(const input of [select,isolate])on(input,"change",()=>{inspect();queue();});
        on(canvas,"pointerdown",evt=>{
          if(evt.button!==0)return;
          canvas.setPointerCapture(evt.pointerId);
          drag={id:evt.pointerId,x:evt.clientX,y:evt.clientY,yaw:Number(yaw.value),pitch:Number(pitch.value)};
        });
        on(canvas,"pointermove",evt=>{
          if(!drag||evt.pointerId!==drag.id)return;
          const rot=((drag.yaw+(evt.clientX-drag.x)*.64)%360+360)%360;
          yaw.value=String(rot);
          pitch.value=String(clamp(drag.pitch+(evt.clientY-drag.y)*.55,-75,75));
          queue();
        });
        for(const name of ["pointerup","pointercancel","lostpointercapture"])on(canvas,name,()=>{drag=null;});
        on(canvas,"webglcontextlost",()=>{
          close();
          onError("3B görüntü kapandı. Doğrulanan PNG karesini kullanabilirsin.");
        });
        resize=new ResizeObserver(queue);
        resize.observe(canvas);
        canvas.dataset.drawn="false";
        host.hidden=false;
        inspect();queue();
        return close;
      }catch(error){close();throw error;}
    },
  };
})();
