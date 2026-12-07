import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { exportLocalGlbPlacement, exportReviewedGlbCopy, reviewLocalGlbCopy, reviewLocalGlbRotation, type LocalGlbCopyReview, LocalGlbPlacementError, MAX_LOCAL_GLB_BYTES, MAX_PLACEMENT_EXPORT_TRIANGLES, projectLocalParts, readLocalGlbModel, type LocalGlbModel } from "../spatial/localGlbPreview";

import { DrawerImageVisibility } from "./drawerImageVisibility";

const defaultRotation = { axis: "X", degrees: "" };
const metres = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 6 });
const coordinates = (values: readonly number[]) => values.map(value => metres.format(Object.is(value, -0) ? 0 : value)).join(" / ");

export default function LocalGlbPreview({ blocked = false }: { blocked?: boolean }) {
  const visible = useContext(DrawerImageVisibility);
  const request = useRef(0);
  const approval = useRef<{ id: string } | null>(null);
  const reviewScope = useRef<LocalGlbCopyReview | null>(null);
  const angleScope = useRef(defaultRotation);
  const [orientation, setOrientation] = useState(defaultRotation);
  function changeOrientation(axis: string, degrees: string) {
    const next = { axis, degrees };
    angleScope.current = next;
    retireReview();
    setOrientation(next);
  }
  const [displacement, setDisplacement] = useState({ axis: "X", mm: "" });
  const [review, setReview] = useState<LocalGlbCopyReview | null>(null);
  function retireReview() { reviewScope.current = null; setReview(null); }
  const [picked, setPicked] = useState<File | null>(null);
  const [model, setModel] = useState<LocalGlbModel | null>(null);
  const [selected, setSelected] = useState("sahne");
  const [yaw, setYaw] = useState(30);
  const [pitch, setPitch] = useState(20);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => { request.current++; }, []);

  useLayoutEffect(() => { if (!visible || blocked) retireReview(); }, [visible, blocked]);

  function reset(file: File | null) {
    request.current++;
    approval.current = null;
    retireReview();
    setDisplacement({ axis: "X", mm: "" });
    changeOrientation("X", "");
    setPicked(file);
    setModel(null);
    setSelected("sahne");
    setYaw(30);
    setPitch(20);
    setWorking(false);
    setError("");
  }

  async function openFile() {
    if (!picked || working) return;
    if (!/\.glb$/i.test(picked.name) || !picked.size || picked.size > MAX_LOCAL_GLB_BYTES) {
      setError("En fazla 4 MB boyutunda dolu bir GLB dosyası seç.");
      return;
    }
    const token = ++request.current;
    setWorking(true);
    setError("");
    try {
      const bytes = await picked.arrayBuffer();
      if (token !== request.current) return;
      const parsed = readLocalGlbModel(bytes);
      setModel(parsed);
      setSelected(parsed.assembly ? "sahne" : "parca-0");
      setPicked(null);
    } catch (reason) {
      if (token === request.current) setError(reason instanceof Error ? reason.message : "GLB okunamadı.");
    } finally {
      if (token === request.current) setWorking(false);
    }
  }

  const instance = model?.instances.find(value => value.id === selected);
  const ticket = useMemo(() => instance && visible && !blocked && instance.totalTriangles <= MAX_PLACEMENT_EXPORT_TRIANGLES
    ? { id: instance.id } : null, [instance, visible, blocked]);
  useLayoutEffect(() => {
    approval.current = ticket;
    return () => { if (approval.current === ticket) approval.current = null; };
  }, [ticket]);

  function previewDisplacement() {
    if (!instance || !ticket || approval.current !== ticket) return;
    retireReview();
    const next = reviewLocalGlbCopy(instance, displacement.axis, displacement.mm);
    if (!next) { setError("Bir eksen ve sıfırdan farklı, en fazla 5000 mm yer değiştirme gir."); return; }
    reviewScope.current = next;
    setReview(next);
    setError("");
  }

  function previewOrientation() {
    if (!instance || !ticket || approval.current !== ticket || angleScope.current !== orientation) return;
    retireReview();
    try {
      const next = reviewLocalGlbRotation(instance, orientation.axis, orientation.degrees);
      if (!next) { setError("Dönüş açı ve koordinat sınırlarına uygun değil. Sıfırdan farklı, en fazla 180° gir."); return; }
      reviewScope.current = next;
      setReview(next);
      setError("");
    } catch { setError("Döndürülmüş kopya önizlenemedi."); }
  }

  function downloadPlacement(proposed?: LocalGlbCopyReview) {
    if (!instance || !ticket || approval.current !== ticket || (proposed && reviewScope.current !== proposed)) return;
    try {
      const file = new Blob([proposed ? exportReviewedGlbCopy(instance, proposed) : exportLocalGlbPlacement(instance)], { type: "model/gltf-binary" });
      const url = URL.createObjectURL(file);
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = `aura-yerlesim-${proposed?.kind === "rotation" ? "dondurulmus-" : proposed ? "tasinmis-" : ""}${instance.nodeIndex + 1}-${instance.primitiveIndex + 1}.glb`;
        link.click();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1_000); }
      setError("");
    } catch (reason) {
      setError(reason instanceof LocalGlbPlacementError ? reason.message : "Yerleşim kopyası indirilemedi.");
    }
  }

  const part = selected === "sahne" ? model?.assembly
    : instance ?? model?.parts.find((_, index) => selected === `parca-${index}`);
  const context = instance ? model?.assembly : null;
  const [path, contextPath] = useMemo(() => part ? projectLocalParts(context ? [part, context] : [part], yaw, pitch) : [], [part, context, yaw, pitch]);
  return <section aria-label="Yerel GLB önizleme" className="space-y-3 rounded border border-cyan-900 p-4">
    <h3 className="font-semibold text-cyan-100">Yerel GLB parça önizleme</h3>
    <p className="text-sm text-slate-400">
      Seçtiğin GLB’yi çevrimdışı, döndürülebilir tel kafes olarak incele. Aynı geometrinin sahnede birden fazla
      kullanımı varsa her yerleşimi ayrı seçebilirsin. Malzeme, doku ve animasyon gösterilmez.
    </p>
    <label className="block text-sm">GLB dosyası seç
      <input type="file" accept=".glb" className="mt-2 block max-w-full" onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) reset(file);
      }} />
    </label>
    {picked && <button className="astral-pill" type="button" disabled={working} onClick={() => void openFile()}>
      {working ? "Yerelde okunuyor…" : "Seçtiğim GLB’yi yerelde aç"}
    </button>}
    {(picked || part) && <button className="astral-pill" type="button" onClick={() => reset(null)}>Önizlemeyi temizle</button>}
    {error && <p role="alert" className="text-amber-300">{error}</p>}
    {part && <>
      <label className="block text-sm">Görünüm
        <select className="ml-2 max-w-full" value={selected} onChange={event => {
          if (selected === event.currentTarget.value) return;
          approval.current = null;
          retireReview();
          setDisplacement({ axis: "X", mm: "" });
          changeOrientation("X", "");
          setError("");
          setSelected(event.currentTarget.value);
        }}>
          {model?.assembly && <option value="sahne">Birleşik sahne</option>}
          {!!model?.instances.length && <optgroup label="Sahnedeki yerleşimler">
            {model.instances.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </optgroup>}
          <optgroup label="Yerleşim uygulanmamış parçalar">
            {model?.parts.map(({ label }, i) => <option key={i} value={`parca-${i}`}>{label}</option>)}
          </optgroup>
        </select>
      </label>
      <svg viewBox="0 0 320 200" role="img" aria-label="Seçilen parçanın döndürülebilir tel kafes görünümü"
        className="w-full rounded bg-slate-950 text-cyan-300">
        {contextPath && <path d={contextPath} fill="none" stroke="currentColor" opacity={0.25} strokeWidth="0.65" />}
        <path d={path} fill="none" stroke="currentColor" strokeWidth="0.65" />
      </svg>
      <label className="block text-sm">Yatay döndürme: {yaw}°
        <input type="range" min={-180} max={180} value={yaw} className="ml-2"
          onChange={event => setYaw(Number(event.currentTarget.value))} />
      </label>
      <label className="block text-sm">Dikey eğim: {pitch}°
        <input type="range" min={-90} max={90} value={pitch} className="ml-2"
          onChange={event => setPitch(Number(event.currentTarget.value))} />
      </label>
      {instance && <dl className="text-xs text-slate-400" aria-label="Sahne koordinatları">
        <dt>Düğümün başlangıç noktası (X / Y / Z)</dt><dd>{coordinates(instance.origin)} m</dd>
        <dt>Sahne sınır kutusunun en küçük köşesi (X / Y / Z)</dt><dd>{coordinates(instance.bounds.min)} m</dd>
        <dt>Sahne sınır kutusunun en büyük köşesi (X / Y / Z)</dt><dd>{coordinates(instance.bounds.max)} m</dd>
      </dl>}
      {instance && <div>
        <p className="text-xs text-slate-400">
          Ayrı kopya yalnız seçilen yerleşimin üçgen geometrisini ve sahnedeki konumunu korur; kaynak dosya, diğer yerleşimler,
          malzeme, doku ve animasyon kopyalanmaz.
        </p>
        {instance.totalTriangles <= MAX_PLACEMENT_EXPORT_TRIANGLES
          ? <button type="button" className="astral-pill" disabled={!ticket} onClick={() => downloadPlacement()}>Seçili yerleşimi ayrı GLB olarak indir</button>
          : <p className="text-xs text-slate-400">Ayrı kopya en fazla 60 bin üçgeni destekler.</p>}
        {instance.totalTriangles <= MAX_PLACEMENT_EXPORT_TRIANGLES && <fieldset className="space-y-2" disabled={!ticket}>
          <legend>Ayrı kopyanın konumunu değiştir</legend>
          <p>Yalnız yeni kopya taşınır. Kaynak, önizlemedeki sahne ve diğer parçalar değişmez.</p>
          <label>Eksen <select value={displacement.axis} onChange={event => {
            if (!ticket || approval.current !== ticket) return;
            retireReview(); setDisplacement({ ...displacement, axis: event.currentTarget.value });
          }}>{["X", "Y", "Z"].map(axis => <option key={axis}>{axis}</option>)}</select></label>
          <label>Yer değiştirme (mm) <input type="text" inputMode="decimal" maxLength={8} value={displacement.mm} onChange={event => {
            if (!ticket || approval.current !== ticket) return;
            retireReview(); setDisplacement({ ...displacement, mm: event.currentTarget.value });
          }} /></label>
          <button type="button" className="astral-pill" onClick={previewDisplacement}>Yeni konumu önizle</button>
          {review?.kind === "translation" && ticket && <div>
            <p>Yeni başlangıç noktası: {coordinates(review.origin)} m</p>
            <p>Yeni sınır kutusu: {coordinates(review.min)} – {coordinates(review.max)} m</p>
            <button type="button" className="astral-pill" onClick={() => downloadPlacement(review)}>Taşınmış kopyayı GLB olarak indir</button>
          </div>}
        </fieldset>}
        {instance.totalTriangles <= MAX_PLACEMENT_EXPORT_TRIANGLES && <fieldset className="mt-3 space-y-2" disabled={!ticket}>
          <legend>Ayrı kopyayı başlangıç noktasında döndür</legend>
          <p>Seçilen sahne eksenine göre döner; kaynağın ve önizlemedeki diğer parçaların konumu değişmez.</p>
          <label>Dönüş ekseni <select value={orientation.axis} onChange={event => {
            if (!ticket || approval.current !== ticket || angleScope.current !== orientation) return;
            changeOrientation(event.currentTarget.value, orientation.degrees);
          }}>{["X", "Y", "Z"].map(axis => <option key={axis}>{axis}</option>)}</select></label>
          <label>Dönüş açısı (°) <input aria-label="Dönüş açısı (derece)" type="text" inputMode="decimal" maxLength={7}
            value={orientation.degrees} onChange={event => {
              if (!ticket || approval.current !== ticket || angleScope.current !== orientation) return;
              changeOrientation(orientation.axis, event.currentTarget.value);
            }} /></label>
          <button type="button" className="astral-pill" onClick={previewOrientation}>Dönüşü önizle</button>
          {review?.kind === "rotation" && ticket && <div>
            <p>Sabit başlangıç noktası: {coordinates(review.origin)} m</p>
            <p>Dönüş sonrası sınır kutusu: {coordinates(review.min)} – {coordinates(review.max)} m</p>
            <button type="button" className="astral-pill" onClick={() => downloadPlacement(review)}>Döndürülmüş kopyayı GLB olarak indir</button>
          </div>}
        </fieldset>}
      </div>}
      <p className="text-xs text-slate-400">
        {part.points.length / 3} / {part.totalTriangles} üçgen çiziliyor. Karmaşık parçalar örneklenir.
      </p>
    </>}
  </section>;
}
