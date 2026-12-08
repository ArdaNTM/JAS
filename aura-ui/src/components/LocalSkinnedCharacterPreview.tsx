import { useContext, useEffect, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import modelUrl from "../assets/aura-skinned-character.glb?url";

type Session = {
  clips: string[];
  downloadUrl: string;
  action: (index: number) => void;
  paused: (value: boolean) => void;
  angle: (degrees: number) => void;
  dispose: () => void;
};
const MAX_BYTES = 400 * 1024;
const EXPECTED_SHA = "94f3238f818b977e58a713b400890193553d2f03c9e81bfa0ece8e6851508f6e";
const LABELS: Record<string, string> = { Selamlama: "Selamlama", Bekleme: "Bekleme", "Adım": "Adım" };

function invalid(): never { throw new Error("Örnek karakter doğrulanamadı."); }

async function readBundledSample(signal: AbortSignal) {
  const localUrl = new URL(modelUrl, window.location.href);
  if (localUrl.origin !== window.location.origin || !/^https?:$/.test(localUrl.protocol)) invalid();
  const response = await fetch(localUrl, { signal, redirect: "error", credentials: "same-origin" });
  if (!response.ok || !response.body) invalid();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const row = await reader.read();
      if (row.done) break;
      size += row.value.length;
      if (size > MAX_BYTES) invalid();
      chunks.push(row.value);
    }
  } finally { await reader.cancel().catch(() => undefined); }
  if (size < 32) invalid();
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.length; }
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (Array.from(digest, n => n.toString(16).padStart(2, "0")).join("") !== EXPECTED_SHA) invalid();
  return bytes.buffer;
}

async function startSession(host: HTMLDivElement, signal: AbortSignal): Promise<Session> {
  const bytes = await readBundledSample(signal);
  const [three, { GLTFLoader }] = await Promise.all([import("three"), import("three/addons/loaders/GLTFLoader.js")]);
  signal.throwIfAborted();
  const manager = new three.LoadingManager();
  manager.setURLModifier(() => invalid()); // Bundled binary has no separately loaded resources.
  const model = await new GLTFLoader(manager).parseAsync(bytes, "");
  const meshes = new Set<import("three").Mesh>();
  let mapped = 0;
  model.scene.traverse(object => {
    const mesh = object as import("three").SkinnedMesh;
    if (mesh.isMesh) meshes.add(mesh);
    if (mesh.isSkinnedMesh) mapped++;
  });
  function disposeMeshes() {
    const geometries = new Set(Array.from(meshes, mesh => mesh.geometry));
    const materials = new Set(Array.from(meshes).flatMap(mesh => mesh.material));
    geometries.forEach(geo => geo.dispose());
    materials.forEach(material => material.dispose());
  }
  if (signal.aborted || !mapped || model.animations.length !== 3 ||
      model.animations.some(clip => !Object.hasOwn(LABELS, clip.name))) { disposeMeshes(); invalid(); }

  let renderer: import("three").WebGLRenderer;
  try { renderer = new three.WebGLRenderer({ antialias: true, powerPreference: "low-power" }); }
  catch { disposeMeshes(); throw new Error("Bu cihazda 3B görünüm açılamadı."); }
  const scene = new three.Scene();
  scene.background = new three.Color("#101922");
  const camera = new three.PerspectiveCamera(36, 1, .01, 30);
  const bounds = new three.Box3().setFromObject(model.scene);
  const center = bounds.getCenter(new three.Vector3());
  const height = bounds.getSize(new three.Vector3()).y;
  const spin = new three.Group();
  model.scene.position.sub(center);
  spin.add(model.scene);
  scene.add(spin, new three.HemisphereLight("#d0e9fa", "#334552", 2.5));
  const key = new three.DirectionalLight("#ffe1c1", 2.6);
  key.position.set(1.7, 2.5, 3.2);
  scene.add(key);
  camera.position.set(0, .05 * height, 2.55 * height);
  camera.lookAt(0, 0, 0);
  const canvas = renderer.domElement;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "İskeletli karakterin 3B önizlemesi");
  canvas.style.display = "block";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  host.appendChild(canvas);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  const mixer = new three.AnimationMixer(model.scene);
  let active: import("three").AnimationAction | null = null;
  let frame = 0, last = 0, playing = false, disposed = false;

  function draw() { if (!disposed) renderer.render(scene, camera); }
  function stopFrame() { cancelAnimationFrame(frame); frame = 0; last = 0; }
  function tick(now: number) {
    if (disposed || !playing || document.hidden) { stopFrame(); return; }
    if (last) mixer.update(Math.min((now - last) / 1000, .05));
    last = now;
    draw();
    frame = requestAnimationFrame(tick);
  }
  function schedule() { if (!frame && playing && !document.hidden && !disposed) frame = requestAnimationFrame(tick); }
  function visibility() { if (document.hidden) stopFrame(); else schedule(); }
  function resize() {
    const width = Math.max(1, host.clientWidth), height = Math.max(1, host.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    draw();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  document.addEventListener("visibilitychange", visibility);
  resize();

  const downloadUrl = URL.createObjectURL(new Blob([bytes], { type: "model/gltf-binary" }));
  return {
    downloadUrl,
    clips: model.animations.map(clip => LABELS[clip.name]),
    action(index) {
      const clip = model.animations[index];
      if (!clip) return;
      active?.stop();
      active = mixer.clipAction(clip).reset().play();
      mixer.update(0);
      draw();
    },
    paused(value) {
      playing = !value;
      if (playing) schedule(); else stopFrame();
    },
    angle(degrees) { spin.rotation.y = degrees * Math.PI / 180; draw(); },
    dispose() {
      if (disposed) return;
      disposed = true;
      stopFrame();
      document.removeEventListener("visibilitychange", visibility);
      observer.disconnect();
      mixer.stopAllAction();
      mixer.uncacheRoot(model.scene);
      disposeMeshes();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      URL.revokeObjectURL(downloadUrl);
    },
  };
}

export default function LocalSkinnedCharacterPreview({ blocked = false }: { blocked?: boolean }) {
  const visible = useContext(DrawerImageVisibility);
  const host = useRef<HTMLDivElement>(null);
  const session = useRef<Session | null>(null);
  const [open, setOpen] = useState(false);
  const [clips, setClips] = useState<string[]>([]);
  const [clip, setClip] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [angle, setAngle] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!visible || blocked) setOpen(false);
  }, [visible, blocked]);
  useEffect(() => {
    if (!open || !visible || blocked || !host.current) return;
    const controller = new AbortController();
    setClips([]);
    setClip(0);
    setPlaying(false);
    setAngle(0);
    setError("");
    void startSession(host.current, controller.signal).then(result => {
      if (controller.signal.aborted) { result.dispose(); return; }
      session.current = result;
      result.action(0);
      setClips(result.clips);
    }).catch(reason => {
      if (!controller.signal.aborted)
        setError(reason instanceof Error && reason.message === "Bu cihazda 3B görünüm açılamadı."
          ? reason.message : "Örnek karakter yüklenemedi veya doğrulanamadı.");
    });
    return () => {
      controller.abort();
      session.current?.dispose();
      session.current = null;
    };
  }, [open, visible, blocked]);
  return <section aria-label="İskeletli karakter önizlemesi" className="space-y-3 rounded border border-cyan-900 p-4">
    <h3 className="font-semibold text-cyan-100">İskeletli karakter önizlemesi</h3>
    <p className="text-sm text-slate-400">Örnek karakterin dirsek ve dizlerinin animasyonda nasıl büküldüğünü incele. Bu, özgün bir deneme modeli; karakter üretim düğmesi değil.</p>
    {!open ? <button type="button" className="astral-pill" disabled={!visible || blocked} onClick={() => setOpen(true)}>
      İskeletli örneği aç
    </button> : <>
      <button type="button" className="astral-pill" onClick={() => setOpen(false)}>İskeletli örneği kapat</button>
      {error ? <p role="alert" className="text-amber-300">{error}</p> : !clips.length && <p role="status">Örnek yerelde yükleniyor…</p>}
      <div ref={host} className="h-72 w-full overflow-hidden rounded bg-slate-950" />
      {clips.length > 0 && <>
        <label className="block text-sm">Karakter animasyonu
          <select className="ml-2" value={clip} onChange={event => {
            const index = Number(event.currentTarget.value);
            setClip(index);
            session.current?.action(index);
          }}>{clips.map((name, i) => <option key={name} value={i}>{name}</option>)}</select>
        </label>
        <button type="button" className="astral-pill" onClick={() => {
          session.current?.paused(playing);
          setPlaying(!playing);
        }}>{playing ? "Karakter animasyonunu duraklat" : "Karakter animasyonunu oynat"}</button>
        <label className="block text-sm">Karakteri döndür: {angle}°
          <input type="range" min={-180} max={180} value={angle} className="ml-2" onChange={event => {
            const value = Number(event.currentTarget.value);
            setAngle(value);
            session.current?.angle(value);
          }} />
        </label>
        <a className="astral-pill inline-block" href={session.current?.downloadUrl} download="aura-iskeletli-karakter.glb">Örnek karakter GLB’sini indir</a>
      </>}
    </>}
  </section>;
}
