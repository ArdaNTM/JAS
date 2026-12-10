import { useEffect, useId, useRef } from "react";
import {
  REVIEW_MOTION_END, REVIEW_MOTION_MARKS, reviewMotionFrame,
} from "./astralReviewMotionState";
import type { AstralReviewMotionSource } from "./astralReviewMotionRenderer";
import type { useAstralReviewMotion } from "./useAstralReviewMotion";

export default function AstralReviewMotionControls({
  active, available, reasons, motion, current, staged, onActivate,
}:{
  active:boolean;
  available:boolean;
  reasons:string;
  motion:ReturnType<typeof useAstralReviewMotion>;
  current:AstralReviewMotionSource;
  staged:AstralReviewMotionSource;
  onActivate:()=>void;
}){
  const id=useId();
  const toggle=useRef<HTMLButtonElement>(null);
  const ownFocus=useRef(false);
  useEffect(()=>{
    if(!available&&ownFocus.current){
      ownFocus.current=false;
      toggle.current?.focus({preventScroll:true});
    }
  },[available]);
  const playing=motion.report==="playing";
  const notice={
    inactive:"",
    ready:"Aynı andaki kareleri inceleyebilir veya kısa karşılaştırmayı başlatabilirsin.",
    playing:"Karşılaştırma oynuyor.",
    paused:"Seçili kare korunuyor.",
    complete:"Karşılaştırma bitti. Akış profili gerçek kullanımda sürer.",
    clipped:"Örnekler sığmadığı için oynatma durdu. Tek örneği büyüt veya kareleri elle incele.",
    fallback:"Çizim hazırlanamadı; sabit işaretler görünür kalıyor.",
  }[motion.report];
  const clockLabel=(ms:number)=>new Intl.NumberFormat("tr",{maximumFractionDigits:2}).format(ms/1000)+" sn";
  return <section className="crest-review-motion" aria-labelledby={id+"-title"}>
    <header>
      <h4 id={id+"-title"}>Aynı anda hareketi karşılaştır</h4>
      <button ref={toggle} type="button" className="astral-pill"
        aria-pressed={active&&available} aria-disabled={!available} aria-describedby={id+"-guide"}
        onClick={()=>{if(available)onActivate();}}>Hareket kareleri</button>
    </header>
    <p id={id+"-guide"}>{available
      ?"İki örnek aynı zaman çizgisine bağlı. Oynatma ve kare seçimi yalnızca burada görünür."
      :reasons||"İşliyor veya Yanıt hazırlıyor örneğini seç. Diğer durumların sabit işareti değişmez."}</p>
    {active&&available&&<div className="crest-review-motion-active"
      onFocusCapture={()=>{ownFocus.current=true;}}
      onBlurCapture={event=>{
        if(event.relatedTarget&&!event.currentTarget.contains(event.relatedTarget))ownFocus.current=false;
      }}>
      <div className="crest-review-motion-controls">
        <label id={id+"-time-label"}>Karşılaştırma anı
          <input type="range" min={0} max={REVIEW_MOTION_END} step={40} value={motion.millis}
            aria-valuetext={clockLabel(motion.millis)}
            onChange={event=>motion.seek(Number(event.currentTarget.value))} />
        </label>
      </div>
      <div className="crest-review-motion-frames" role="group" aria-label="Önemli kareler">
        {REVIEW_MOTION_MARKS.map(mark=><button type="button" key={mark.id} className="astral-pill"
          aria-pressed={!playing&&motion.millis===mark.millis}
          onClick={()=>motion.seek(mark.millis)}>{mark.label}</button>)}
      </div>
      <p className="crest-review-clock-status" role="status">{notice}</p>
      <dl className="crest-review-motion-reading" aria-label={clockLabel(motion.millis)+" anındaki hareket"} aria-hidden={playing}
        style={{visibility:playing?"hidden":undefined}}>
        <div><dt>Kullanılan</dt><dd>{reviewMotionFrame(current.profile,current.mode,motion.millis).behavior}</dd></div>
        <div><dt>Taslak</dt><dd>{reviewMotionFrame(staged.profile,staged.mode,motion.millis).behavior}</dd></div>
      </dl>
      <div className="crest-review-motion-play">
          <button type="button" className="astral-pill" aria-disabled={playing}
            onClick={event=>{
              const row=event.currentTarget.parentElement;
              if(!playing&&row)motion.play(row);
            }}>Kısa karşılaştırmayı oynat</button>
          <button type="button" className="astral-pill" aria-disabled={!playing}
            onClick={()=>{if(playing)motion.stop();}}>Karşılaştırmayı durdur</button>
        </div>
    </div>}
  </section>;
}
