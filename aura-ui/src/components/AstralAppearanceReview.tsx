import { useEffect, useId, useRef, useState } from "react";
import AstralContrastDial from "./AstralContrastDial";
import AstralSignalMark from "./AstralSignalMark";
import AstralAppearanceSignalGuide from "./AstralAppearanceSignalGuide";
import AstralReviewMotionControls from "./AstralReviewMotionControls";
import { hasReviewWorkMotion } from "./astralReviewMotionState";
import { useAstralReviewMotion } from "./useAstralReviewMotion";
import SovereignEmblem from "./SovereignEmblem";
import { astralAppearanceReview, astralReviewLayouts, type AstralReviewLayout, type AstralReviewPolicy, type AstralReviewPreferences } from "./astralAppearanceReviewState";
import { astralSignals, type AstralSignalMode } from "./astralSignals";
import { readSurfaceGallery as readCrestGallery } from "./astralSurfaceReading";
import "./astral-appearance-review.css";

export default function AstralAppearanceReview({ applied,draft,policy,liveMode,follow,example,onFollow,onExample,marked,onMark,layout,onLayout }:{
  applied:AstralReviewPreferences;
  draft:AstralReviewPreferences;
  policy:AstralReviewPolicy;
  liveMode:AstralSignalMode;
  follow:boolean;
  example:AstralSignalMode;
  onFollow:(value:boolean)=>void;
  onExample:(mode:AstralSignalMode)=>void;
  marked:ReadonlySet<AstralSignalMode>;
  layout:AstralReviewLayout;
  onLayout:(layout:AstralReviewLayout)=>void;
  onMark:(mode:AstralSignalMode)=>void;
}){
  const id=useId();
  const report=astralAppearanceReview(applied,draft,policy);
  const mode=follow?liveMode:example;
  const rows=[
    { key:"current",label:"Kullanılan görünüm",settings:applied,review:report.active },
    { key:"staged",label:"Taslak görünüm",settings:draft,review:report.staged },
  ] as const;
  const gallery=useRef<HTMLDivElement>(null);
  const [motionOpen,setMotionOpen]=useState(false);
  const sourceFor=(settings:AstralReviewPreferences,profile:typeof report.active.effective.id)=>({
    mode,profile,shape:settings.shape,appearance:settings.appearance,
  });
  const currentSource=sourceFor(applied,report.active.effective.id);
  const stagedSource=sourceFor(draft,report.staged.effective.id);
  const motionAvailable=hasReviewWorkMotion(mode)&&(currentSource.profile!=="still"||stagedSource.profile!=="still");
  const motionReason=policy.forcedColors||policy.systemReduced||policy.fixed?report.active.effective.reasons
    :hasReviewWorkMotion(mode)?"Her iki profil de sabit; farklı bir hareket seçimini taslağa alabilirsin.":"";
  const motion=useAstralReviewMotion({
    gallery,layout,active:motionOpen,canDraw:motionAvailable,current:currentSource,staged:stagedSource,
  });
  useEffect(()=>{
    // Returning after a reduced motion/forced color change never restarts a
    // comparison or silently reopens its controls.
    if(!motionAvailable)setMotionOpen(false);
  },[motionAvailable]);
  return <section className="crest-appearance-review" aria-labelledby={id+"-title"}>
    <header>
      <h3 id={id+"-title"}>Son kontrol</h3>
      <p>Yüzeyi, biçimi ve hareket seçimini birlikte incele. Ana amblem yalnızca Görünümü uygula seçildiğinde değişir.</p>
    </header>
    <AstralAppearanceSignalGuide mode={mode} example={example} follow={follow}
      onFollow={onFollow} onExample={onExample} marked={marked} onMark={onMark}>
      <fieldset className="crest-review-layout">
        <legend>Örnek boyutu</legend>
        {astralReviewLayouts.map(option=><label key={option.id} data-selected={layout===option.id}>
          <input type="radio" name={id+"-layout"} value={option.id} checked={layout===option.id}
            aria-controls={id+"-specimens"} onChange={()=>onLayout(option.id)} />
          {option.label}
        </label>)}
      </fieldset>
      <AstralReviewMotionControls active={motionOpen} available={motionAvailable}
        reasons={motionReason} motion={motion} current={currentSource} staged={stagedSource}
        onActivate={()=>setMotionOpen(open=>!open)} />
      <p id={id+"-reading"} className="crest-activation-description">Görünümü oklarla incele. Home ve End örnek alanının başına ve sonuna gider; Tab bir sonraki denetime geçer.</p>
      <div ref={gallery} className="crest-review-pair crest-profile-review-pair" tabIndex={0} role="region"
        id={id+"-specimens"} data-review-layout={layout}
        aria-label={layout==="pair"?"Kullanılan ve taslak görünüm":"Büyük amblem örneği"} aria-describedby={id+"-reading"}
        onFocus={event=>{
          if(event.currentTarget.matches(":focus-visible"))readCrestGallery(event.currentTarget,"entering");
        }}
        onKeyDown={event=>{
          if(event.target!==event.currentTarget||event.nativeEvent.isComposing
            ||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
          if(readCrestGallery(event.currentTarget,event.key))event.preventDefault();
        }}>
        {rows.filter(({key})=>layout==="pair"||key===layout).map(({key,label,settings,review})=><figure key={key} aria-label={label}
          data-profile-review={key} data-review={key==="current"?"applied":"draft"} data-appearance={settings.appearance} data-presence={mode}>
          <div className="crest-review-plate" data-presence={mode}>
            <AstralContrastDial shape={settings.shape} mode={mode} study={settings.appearance} />
            {motionOpen&&motionAvailable&&<canvas width={0} height={0} data-review-motion={key} aria-hidden="true"/>}
            <SovereignEmblem shape={settings.shape} sample={mode} />
          </div>
          <figcaption>
            <strong>{label}</strong>
            <span>{review.shape} · {review.material}</span>
            <span className="crest-review-status"><AstralSignalMark mode={mode}/>{astralSignals[mode].label}</span>
            <dl>
              <div><dt>Hareket seçimi</dt><dd>{review.requested}</dd></div>
              <div><dt>Bu sistemde</dt><dd>{review.effective.label}</dd></div>
            </dl>
          </figcaption>
        </figure>)}
      </div>
      {!motionOpen&&<p>Amblem sabit karede gösteriliyor. Duruma bağlı halka hareketini açabilir veya Hareket bölümünde örnek akışı oynatabilirsin.</p>}
    </AstralAppearanceSignalGuide>
    {report.active.effective.reasons&&<p className="crest-review-policy">{report.active.effective.reasons}</p>}
    {policy.forcedColors&&<p className="crest-review-policy">Sistem renkleri yüzey renklerinin yerini alır. Yüzey seçimin silinmez.</p>}
    <section className="crest-review-changes" aria-labelledby={id+"-changes"}>
      <h4 id={id+"-changes"}>Uygulanmayı bekleyen değişiklikler</h4>
      {report.changeCount===0?<p>Taslak ve kullanılan görünüm aynı.</p>:<ul>
        {report.changes.filter(change=>change.changed).map(change=><li key={change.id}>
          <strong>{change.label}</strong>
          <span>Kullanılan: {change.before}</span>
          <span>Taslak: {change.after}</span>
        </li>)}
      </ul>}
    </section>
  </section>;
}
