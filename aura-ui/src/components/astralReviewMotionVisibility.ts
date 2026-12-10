type Vertical = {top:number;bottom:number};
type Target = Vertical & {required:number};

export function reviewScrollOffset(lane:Vertical, targets:readonly Target[], scroll:Vertical) {
  let low=scroll.top, high=scroll.bottom;
  for(const {top,bottom,required} of targets){
    if(required<=0||bottom-top<required||lane.bottom-lane.top<required)return null;
    low=Math.max(low,top-lane.bottom+required);
    high=Math.min(high,bottom-lane.top-required);
  }
  return high<low?null:Math.min(high,Math.max(low,0));
}

function measure(plates:readonly HTMLElement[],actions:HTMLElement){
  const panel=actions.closest<HTMLDivElement>(".crest-links");
  const document=actions.ownerDocument;
  const window=document.defaultView;
  if(!panel||!window||!plates.length||document.hidden)return null;
  const viewport=window.visualViewport;
  const visualTop=viewport?.offsetTop??0;
  const visualBottom=visualTop+(viewport?.height??window.innerHeight);
  const clip=panel.getBoundingClientRect();
  const css=window.getComputedStyle(panel);
  const start=Number.parseFloat(css.scrollPaddingBlockStart)||0;
  const end=Number.parseFloat(css.scrollPaddingBlockEnd)||0;
  const lane={top:Math.max(visualTop,clip.top+start)+3,bottom:Math.min(visualBottom,clip.bottom-end)-3};
  const action=actions.getBoundingClientRect();
  const targets=[
    {top:action.top,bottom:action.bottom,required:action.height},
    ...plates.map(plate=>{
      const rect=plate.getBoundingClientRect();
      return {top:rect.top,bottom:rect.bottom,required:rect.height*.5};
    }),
  ];
  return {panel,lane,targets};
}

export function positionReviewMotion(plates:readonly HTMLElement[],actions:HTMLElement,reveal:boolean){
  const measurement=measure(plates,actions);
  if(!measurement)return false;
  const {panel,lane,targets}=measurement;
  const range=reveal?{
    top:-panel.scrollTop,
    bottom:Math.max(0,panel.scrollHeight-panel.clientHeight)-panel.scrollTop,
  }:{top:-.75,bottom:.75};
  const offset=reviewScrollOffset(lane,targets,range);
  if(offset===null)return false;
  if(reveal&&Math.abs(offset)>0)panel.scrollTop+=offset;
  // DOM scrollTop can be rounded to an integral pixel.
  return true;
}
