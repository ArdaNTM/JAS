import {SURFACE_DIMENSION_MAX,type PortraitMaterialInspection} from "./receiptPortraitSurface";

type Ready=Extract<PortraitMaterialInspection,{state:"ready"}>;
export type SurfaceScene=Readonly<{
  points:Float32Array;inspection:Ready;yaw:number;zoom:number;focus:number|null;
}>;
export type SurfaceLayout=Readonly<{width:number;height:number}>;
type SizePair=readonly [full:SurfaceLayout,reduced:SurfaceLayout];
type Slot=Readonly<{scene:SurfaceScene;layouts:SizePair}>;
type Attempts=Readonly<{slot:Slot;reduced:boolean}>;

type Driver<Frame> = Readonly<{
  schedule:(callback:()=>void)=>number;
  cancel:(id:number)=>void;
  measure:()=>SurfaceLayout;
  draw:(scene:SurfaceScene,layout:SurfaceLayout)=>Frame|null;
  present:(frame:Frame,reduced:boolean)=>void;
  clear:()=>void;
  unavailable:()=>void;
}>;

function sameDimensions(a:SurfaceLayout,b:SurfaceLayout){
  return a.width===b.width&&a.height===b.height;
}
function sameSlot(a:Slot|null,b:Slot){
  if(!a)return false;
  const x=a.scene,y=b.scene;
  return x.points===y.points&&x.inspection===y.inspection&&x.yaw===y.yaw&&x.zoom===y.zoom&&x.focus===y.focus
    &&sameDimensions(a.layouts[0],b.layouts[0])&&sameDimensions(a.layouts[1],b.layouts[1]);
}
function rasterLayouts(bounds:SurfaceLayout):SizePair{
  function size(raw:number,scale:number){
    return Number.isFinite(raw)?Math.min(SURFACE_DIMENSION_MAX,Math.max(32,Math.round(raw*scale))):32;
  }
  return [{width:size(bounds.width,1),height:size(bounds.height,1)},
    {width:size(bounds.width,.52),height:size(bounds.height,.52)}];
}

/**
 * One controller per mounted canvas, one latest slot and at most one RAF.
 * Layout notifications only request work if they change the drawable size;
 * observer lifecycle is never coupled to an angle or material update.
 */
export function createReceiptPortraitSurfaceSchedule<Frame>(driver:Driver<Frame>){
  let active=true;
  let latestScene:SurfaceScene|null=null;
  let settled:Slot|null=null;
  let pending:Attempts|null=null;
  let frame:number|null=null;

  function queue(){
    if(!active||frame!==null||!pending)return;
    frame=driver.schedule(run);
  }
  function consider(scheduleNew=true){
    if(!active||!latestScene)return;
    const slot={scene:latestScene,layouts:rasterLayouts(driver.measure())};
    if(sameSlot(pending?.slot??null,slot))return; // preserve the same slot's reduced retry
    if(sameSlot(settled,slot)){
      // A newer change has returned to the last complete frame before
      // drawing intermediate work. Do not repaint unchanged pixels.
      pending=null;
      if(frame!==null){driver.cancel(frame);frame=null;}
      return;
    }
    pending={slot,reduced:false};
    if(scheduleNew)queue();
  }
  function run(){
    frame=null;
    if(!active||!pending)return;
    // A real resize might not have delivered an observer event yet.
    consider(false);
    const work=pending;
    if(!work)return;
    const result=driver.draw(work.slot.scene,work.slot.layouts[work.reduced?1:0]);
    if(!active||pending!==work)return; // synchronous drivers can be invalidated before publication
    if(result!==null){
      settled=work.slot;
      pending=null;
      driver.present(result,work.reduced);
      return;
    }
    if(!work.reduced){
      // A completed previous canvas is no longer evidence for this slot.
      // Reset settled before leaving it blank so reverting needs a repaint.
      settled=null;
      driver.clear();
      pending={slot:work.slot,reduced:true};
      queue();
    }else{
      // Do not repeatedly spend the same budget on a settled failure after
      // same-size observer deliveries. A changed input can make a new attempt.
      settled=work.slot;
      pending=null;
      driver.unavailable();
    }
  }

  return {
    setScene(scene:SurfaceScene){latestScene=scene;consider();},
    onResize(){consider();},
    dispose(){
      active=false;latestScene=null;pending=null;settled=null;
      if(frame!==null){driver.cancel(frame);frame=null;}
    },
  };
}

export type ReceiptPortraitSurfaceSchedule=ReturnType<typeof createReceiptPortraitSurfaceSchedule>;
