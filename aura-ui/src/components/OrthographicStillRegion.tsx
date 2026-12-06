import { useEffect, useRef, useState } from "react";
import { measureStillRegion, readOrthographicStill, STILL_FIELDS, type StillDimensions, type StillRegion, type StillSource } from "../spatial/orthographicStill";
import type { ViewMeasurement } from "../spatial/orthographicEnvelope";

const label: Readonly<Record<typeof STILL_FIELDS[number], string>> = {
  x: "Bölgenin soldan başlangıcı", y: "Bölgenin üstten başlangıcı", width: "Bölge genişliği",
  height: "Bölge yüksekliği", refX: "Referansın soldan başlangıcı", refY: "Referansın üstten başlangıcı",
  refWidth: "Yatay referans uzunluğu",
};
const blank = () => Object.fromEntries(STILL_FIELDS.map(field => [field, ""])) as Record<typeof STILL_FIELDS[number], string>;

export function StillRegionOverlay({ url, image, region, onPoint }: {
  url: string; image: StillDimensions; region: StillRegion | null; onPoint?: (x: number, y: number) => void;
}) {
  // The drawing scales for viewing; bounds always refer to original image pixels.
  return <svg viewBox={`0 0 ${image.width} ${image.height}`} width={Math.min(480, image.width)} className="max-w-full"
    role="img" aria-label="Seçilen görsel ve elle işaretlenen ölçü bölgesi" onClick={event => {
      const matrix = event.currentTarget.getScreenCTM();
      if (!matrix || !onPoint) return;
      const point = event.currentTarget.createSVGPoint();
      point.x = event.clientX; point.y = event.clientY;
      const local = point.matrixTransform(matrix.inverse());
      if (local.x >= 0 && local.y >= 0 && local.x < image.width && local.y < image.height) {
        onPoint(Math.floor(local.x), Math.floor(local.y));
      }
    }}>
    <image href={url} x="0" y="0" width={image.width} height={image.height} />
    {region && <>
      <rect x={region.x} y={region.y} width={region.width} height={region.height} fill="none" stroke="#61ddff"
        strokeWidth="2" vectorEffect="non-scaling-stroke" />
      <line x1={region.refX} x2={region.refX + region.refWidth} y1={region.refY} y2={region.refY}
        stroke="#fdd45b" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </>}
  </svg>;
}

export default function OrthographicStillRegion({ onMeasure }: { onMeasure: (measurement: ViewMeasurement, source: StillSource) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const objectUrl = useRef<string | null>(null);
  const [picked, setPicked] = useState<{ url: string; dimensions: StillSource } | null>(null);
  const [notice, setNotice] = useState("");
  const [values, setValues] = useState(blank);
  const [point, setPoint] = useState<string | null>(null);
  useEffect(() => () => {
    request.current?.abort();
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
  }, []);

  function clear() {
    request.current?.abort();
    request.current = null;
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = null;
    if (input.current) input.current.value = "";
    setPicked(null);
    setValues(blank());
    setPoint(null);
    setNotice("");
  }
  async function pick(file: File) {
    clear();
    const controller = new AbortController();
    request.current = controller;
    setNotice("PNG bu cihazda açılıyor…");
    const result = await readOrthographicStill(file, controller.signal);
    if (request.current !== controller || controller.signal.aborted) return;
    if (result.kind !== "ready") {
      setNotice("PNG doğrulanamadı. En fazla 12 MB boyutunda geçerli bir PNG seç.");
      return;
    }
    try {
      const url = URL.createObjectURL(result.image);
      objectUrl.current = url;
      setPicked({ url, dimensions: result.source });
      setNotice("");
    } catch { setNotice("Bu cihazda PNG önizlemesi açılamadı."); }
  }
  const region = Object.fromEntries(STILL_FIELDS.map(field => [
    field, /^\d{1,4}$/.test(values[field].trim()) ? Number(values[field]) : NaN,
  ])) as StillRegion;
  const measured = picked ? measureStillRegion(picked.dimensions, region) : null;
  return <section className="space-y-2" aria-label="Yerel PNG ölçü bölgesi">
    <label>Bu görünüş için PNG seç (en fazla 12 MB)
      <input ref={input} type="file" accept="image/png,.png" onChange={event => {
        const file = event.currentTarget.files?.[0];
        if (file) void pick(file);
      }} />
    </label>
    {(notice || picked) && <button type="button" className="astral-pill" onClick={clear}>PNG’yi kapat</button>}
    {notice && <p role="status">{notice}</p>}
    {picked && <>
      <p>Kaynak: yerel PNG, {picked.dimensions.width} × {picked.dimensions.height} piksel. Sağdaki ve alttaki sınırlar bölgeye dahil edilmez.</p>
      <p>Sol üst köşe (0, 0). Nesne çevresini mavi kutuyla, bilinen yatay çizgiyi sarı işaretle elle belirt. Görünüş ve referansın aynı düzlemde olup olmadığını AURA belirlemez.</p>
      <p>İstersen piksel konumunu öğrenmek için görselin bir noktasına tıkla.</p>
      <StillRegionOverlay url={picked.url} image={picked.dimensions} region={measured ? region : null}
        onPoint={(x, y) => setPoint(`Son tıklama: soldan ${x}, üstten ${y} piksel.`)} />
      {point && <p role="status">{point}</p>}
      {STILL_FIELDS.map(field => <label key={field}>{label[field]} (piksel)
        <input type="text" inputMode="numeric" maxLength={4} value={values[field]} onChange={event => {
          const value = event.currentTarget.value;
          setValues(current => ({ ...current, [field]: value }));
        }} />
      </label>)}
      {!measured && <p>Koordinatlar görüntünün içinde, referans çizgisi en az 10 piksel olmalı.</p>}
      <button type="button" className="astral-pill" disabled={!measured} onClick={() => {
        if (!measured) return;
        onMeasure(measured, picked.dimensions);
        clear();
      }}>Bölgeyi bu görünüşte kullan</button>
    </>}
  </section>;
}
