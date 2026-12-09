import { useEffect, useRef, useState } from "react";
import {
  inspectPortraitSheet, inspectPortraitSheetPng, SHEET_MANIFEST,
  type PortraitSheetView, type PortraitSheetViewId, type ReadOnlyPortraitSheet,
} from "../spatial/storyPortraitReviewSheets";
import "./localStoryPortraitSheetReview.css";

type StoryScope = Readonly<{ source: ArrayBuffer; actor: string }>;
type Side = "first" | "second";
const names = { first: "Birinci kare", second: "İkinci kare" } as const;

export default function LocalStoryPortraitSheetReview({ source, actor }: StoryScope) {
  const [open, setOpen] = useState(false);
  return <section className="story-portrait-sheet" aria-label="Kaydedilmiş portre kareleri">
    <h5>Üretilmiş portreyi karşılaştır</h5>
    <p>Seçili karakterin daha önce yerelde çıkarılan iki Blender karesini yan yana incele. Buradan model veya görüntü üretilmez.</p>
    <button className="astral-pill" type="button" aria-expanded={open} onClick={() => setOpen(previous => !previous)}>
      {open ? "Kare incelemesini kapat" : "Kaydedilmiş kareleri incele"}
    </button>
    {open && <PortraitSheetSession source={source} actor={actor} />}
  </section>;
}

function PortraitSheetSession({ source, actor }: StoryScope) {
  const [file, setFile] = useState<File | null>(null);
  const [expected, setExpected] = useState("");
  const [proof, setProof] = useState<ReadOnlyPortraitSheet | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);

  function invalidate() {
    generation.current++;
    setProof(null);
    setError("");
    setBusy(false);
  }
  useEffect(() => {
    invalidate();
    setFile(null);
    setExpected("");
    return () => { generation.current++; };
  }, [source, actor]);

  async function review() {
    if (!file) return;
    invalidate();
    const ticket = generation.current;
    setBusy(true);
    try {
      const match = await inspectPortraitSheet(file, expected, source, actor);
      if (ticket === generation.current) setProof(match);
    } catch (reason) {
      if (ticket === generation.current) setError(reason instanceof Error ? reason.message : "Portre teslimi doğrulanamadı.");
    } finally {
      if (ticket === generation.current) setBusy(false);
    }
  }

  return <div className="story-portrait-sheet-fields">
    <p>Blender inceleme çıktısından <code>{SHEET_MANIFEST}</code> dosyasını seç. Yerel aracın verdiği SHA-256 izini kendin gir. HTML dosyası burada açılmaz.</p>
    <label className="aura-stage-field">Yerel portre teslim makbuzu
      <input type="file" accept=".json,application/json" onChange={event => {
        invalidate();
        setFile(event.currentTarget.files?.[0] ?? null);
        event.currentTarget.value = "";
      }} aria-label="Yerel portre teslim makbuzu" />
    </label>
    {file && <p className="story-portrait-sheet-file">{file.name}</p>}
    <label className="aura-stage-field">Yerel üretimden not aldığın teslim izi
      <input type="text" maxLength={70} value={expected} autoComplete="off" spellCheck={false}
        onChange={event => { invalidate(); setExpected(event.currentTarget.value); }} />
    </label>
    <button className="astral-pill" type="button" disabled={!file || !expected.trim() || busy}
      onClick={() => void review()}>Portre teslim izini denetle</button>
    {busy && <p role="status">Yerel öykü ve teslim izleri karşılaştırılıyor…</p>}
    {error && <p role="alert">{error}</p>}
    {proof && <PortraitSheetCompare key={proof.manifestSha256} proof={proof} />}
  </div>;
}

function PortraitSheetCompare({ proof }: { proof: ReadOnlyPortraitSheet }) {
  const [first, setFirst] = useState<PortraitSheetViewId>("on");
  const [second, setSecond] = useState<PortraitSheetViewId>("on-bicim");
  const front = proof.views.find(view => view.id === first)!;
  const alternate = proof.views.find(view => view.id === second)!;

  return <div>
    <p role="status">Teslim izi seçili öyküye ve karaktere ait. Her PNG dosyasını ayrı seç.</p>
    <p>İki farklı açı veya aynı önden görünüşün iki ışığını karşılaştır. Dosya değişirse eski görüntü kaldırılır.</p>
    <dl className="story-portrait-sheet-provenance">
      <dt>Asıl üretim bildirimi izi</dt><dd><code>{proof.assetManifestSha256}</code></dd>
      <dt>Blender çalışma dosyası izi</dt><dd><code>{proof.blendSha256}</code></dd>
      <dt>Karelerin alındığı GLB izi</dt><dd><code>{proof.glbSha256}</code></dd>
    </dl>
    <div className="story-portrait-sheet-compare">
      <SheetSide side="first" view={front} blocked={second} onPick={setFirst} options={proof.views} />
      <SheetSide side="second" view={alternate} blocked={first} onPick={setSecond} options={proof.views} />
    </div>
    <p>PNG eşleşmesi Blender veya Godot’un şu anda çalıştığını doğrulamaz.</p>
  </div>;
}

function SheetSide({ side, view, blocked, onPick, options }: {
  side: Side; view: PortraitSheetView; blocked: PortraitSheetViewId; onPick: (id: PortraitSheetViewId) => void;
  options: readonly PortraitSheetView[];
}) {
  const name = names[side];
  return <fieldset className="story-portrait-sheet-side">
    <legend>{name}</legend>
    <label>{name} açısı
      <select aria-label={`${name} açısı`} value={view.id} onChange={event => {
        const picked = options.find(item => item.id === event.currentTarget.value && item.id !== blocked);
        if (picked) onPick(picked.id);
      }}>
        {options.map(item => <option key={item.id} value={item.id} disabled={item.id === blocked}>{item.label}</option>)}
      </select>
    </label>
    <SheetPng key={view.id} name={name} view={view} />
  </fieldset>;
}

function SheetPng({ name, view }: { name: string; view: PortraitSheetView }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const live = useRef({ generation: 0, url: "" });

  function retire() {
    const current = live.current;
    current.generation++;
    if (current.url) URL.revokeObjectURL(current.url);
    current.url = "";
    return current.generation;
  }

  useEffect(() => () => { retire(); }, []);

  async function load(file: File | undefined) {
    const ticket = retire();
    setError("");
    setBusy(Boolean(file));
    setUrl("");
    if (!file) return;
    try {
      const picture = await inspectPortraitSheetPng(file, view);
      if (ticket !== live.current.generation) return;
      const verifiedUrl = URL.createObjectURL(picture);
      live.current.url = verifiedUrl;
      setUrl(verifiedUrl);
    } catch (reason) {
      if (ticket === live.current.generation) {
        setError(reason instanceof Error ? reason.message : "Seçilen portre karesi okunamadı.");
      }
    } finally {
      if (ticket === live.current.generation) setBusy(false);
    }
  }

  function cannotDecode(candidate: string) {
    if (candidate !== live.current.url) return;
    retire();
    setUrl("");
    setError("İzi eşleşse de PNG tarayıcıda açılamadı.");
  }

  return <>
    <p>Beklenen dosya: <code>{view.fileName}</code></p>
    <label>{name} PNG dosyası
      <input type="file" accept=".png,image/png" aria-label={`${name} PNG dosyası`}
        onChange={event => {
          void load(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }} />
    </label>
    {busy && <p role="status">PNG boyutu ve dosya izi denetleniyor…</p>}
    {error && <p role="alert">{error}</p>}
    {url && <figure>
      <img src={url} alt={view.label} width={view.width} height={view.height} onError={() => cannotDecode(url)} />
      <figcaption>{view.label} · {view.width} × {view.height} · makbuzla eşleşen PNG</figcaption>
    </figure>}
  </>;
}
