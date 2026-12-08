type CaptureState = Readonly<{ active:boolean; starting:boolean }>;

export function astralCapturePresentation({duplex,dictation,continuous}:{
  duplex:CaptureState;dictation:string;continuous:CaptureState;
}) {
  const sources=[
    {id:"duplex",active:duplex.active,starting:duplex.starting,activeLabel:"Mikrofonu kapat",pendingLabel:"Başlatmayı iptal et"},
    {id:"dictation",active:dictation==="recording",starting:dictation==="starting",activeLabel:"Durdur",pendingLabel:"Mikrofon açılışını iptal et"},
    {id:"continuous",active:continuous.active,starting:continuous.starting,activeLabel:"Dinlemeyi kapat",pendingLabel:"Dinleme hazırlığını iptal et"},
  ] as const;
  const ready=sources.filter(source=>source.active||source.starting);
  if (!ready.length) return null;
  const active=ready.some(source=>source.active), primary=ready[0];
  return {active,label:ready.length>1 ? (active?"Mikrofonu kapat":"Başlatmayı iptal et")
    : primary.active?primary.activeLabel:primary.pendingLabel,status:active?"Mikrofon açık":"Mikrofon hazırlanıyor",ready};
}
