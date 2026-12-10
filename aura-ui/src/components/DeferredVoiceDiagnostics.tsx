import { useEffect, useRef, useState, type ComponentType } from "react";

type OptionalView<P extends object> = () => Promise<{ default:ComponentType<P> }>;

function deferredDiagnostic<P extends object>(load:OptionalView<P>) {
  // Cache code, not component instances, measurements, files or consent.
  let loaded:ComponentType<P>|undefined;
  return function DeferredDiagnostic(props:P) {
    const [view,setView]=useState<ComponentType<P>|undefined>(()=>loaded);
    const [failed,setFailed]=useState(false);
    useEffect(()=>{
      if (view) return;
      let current=true;
      void load().then(module=>{
        loaded=module.default;
        if (current) setView(()=>loaded);
      },()=>{
        if (current) setFailed(true);
      });
      return ()=>{current=false;};
    },[view]);
    if (failed) return <p role="status">Bu ölçüm bölümü yüklenemedi. Ses oturumu etkilenmedi.</p>;
    const Ready=view;
    if (!Ready) return <p role="status">Ölçüm bölümü yükleniyor…</p>;
    return <Ready {...props} />;
  };
}

function VoiceDiagnosticDisclosure({ title, View }: { title:string; View:ComponentType }) {
  const panel=useRef<HTMLDetailsElement>(null);
  const [open,setOpen]=useState(false);
  const [revision,setRevision]=useState(0);
  return <details ref={panel} className="mt-3 min-w-0 rounded border border-cyan-950 p-3 text-xs" onToggle={event=>{
    if (event.target===event.currentTarget) setOpen(event.currentTarget.open);
  }}>
    <summary className="cursor-pointer" onClick={()=>{
      if (!panel.current?.open) return;
      // Native toggle can coalesce a rapid close/reopen. The new revision
      // ensures a fresh instance, including if React batches both actions.
      setRevision(value=>value+1);
      setOpen(false);
    }}>{title}</summary>
    {open && <View key={revision} />}
  </details>;
}

const LocalModelView=deferredDiagnostic(()=>import("./LiveVoiceDiagnostics"));
const LocalReceiptView=deferredDiagnostic(()=>import("./LocalAcousticComparison"));
export const DeferredAcousticTurnTrace=deferredDiagnostic(()=>import("./LocalAcousticTurnTrace"));
export const DeferredLocalTtsBenchmark=deferredDiagnostic(()=>import("./LocalTtsBenchmark"));

export default function DeferredVoiceDiagnostics() {
  return <>
    <VoiceDiagnosticDisclosure title="Yerel sohbet modeli ölçümleri" View={LocalModelView} />
    <VoiceDiagnosticDisclosure title="Kayıtlı ses ölçümlerini karşılaştır" View={LocalReceiptView} />
  </>;
}
