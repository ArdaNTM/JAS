import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deflateSync, inflateSync, crc32 } from "node:zlib";
import ts from "typescript";
import * as photo from "../src/image/offlinePhoto.ts";

const magic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function encode({ width, height, data }) {
  const part = (type, payload) => {
    const bytes = Buffer.concat([Buffer.from(type), payload]), result = Buffer.alloc(bytes.length + 8);
    result.writeUInt32BE(payload.length); bytes.copy(result, 4);
    result.writeUInt32BE(crc32(bytes), result.length - 4);
    return result;
  };
  const ihdr = Buffer.alloc(13), scanlines = Buffer.alloc((width * 4 + 1) * height);
  ihdr.writeUInt32BE(width); ihdr.writeUInt32BE(height, 4); ihdr.set([8, 6], 8);
  for (let y = 0; y < height; y++) scanlines.set(data.slice(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  return Buffer.concat([magic, part("IHDR", ihdr), part("IDAT", deflateSync(scanlines)), part("IEND", Buffer.alloc(0))]);
}

async function reopen(blob) {
  const bytes = Buffer.from(await blob.arrayBuffer());
  assert.deepEqual(bytes.subarray(0, 8), magic);
  let width, height;
  const chunks = [];
  for (let at = 8; at < bytes.length;) {
    const size = bytes.readUInt32BE(at), end = at + 8 + size, payload = bytes.subarray(at + 8, end);
    assert.equal(bytes.readUInt32BE(end), crc32(bytes.subarray(at + 4, end)));
    const type = bytes.toString("ascii", at + 4, at + 8);
    if (type === "IHDR") {
      width = payload.readUInt32BE(0); height = payload.readUInt32BE(4);
      assert.deepEqual([...payload.subarray(8)], [8, 6, 0, 0, 0]);
    }
    if (type === "IDAT") chunks.push(payload);
    at = end + 4;
  }
  const pixels = inflateSync(Buffer.concat(chunks));
  assert.equal(pixels.length, (width * 4 + 1) * height);
  const rows = [];
  for (let pos = 0; pos < pixels.length; pos += width * 4 + 1) {
    assert.equal(pixels[pos], 0);
    rows.push(pixels.subarray(pos + 1, pos + 1 + width * 4));
  }
  return { width, height, data: new Uint8ClampedArray(Buffer.concat(rows)) };
}

function mount() {
  const source = readFileSync(new URL("../src/components/OfflinePhotoStudio.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } });
  const state = [], refs = [], effects = [], memo = [], downloads = [], queued = [], urls = new Map(), frames = new Map();
  let ix, ir, ie, im, frameId = 0, visible = true;
  const mkImage = (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
  function makeCanvas() {
    let image;
    return {
      get image() { return image; },
      getContext: () => ({ createImageData: mkImage,
        drawImage(bitmap) { image = bitmap; },
        getImageData() { return image; },
        putImageData(value) { image = value; } }),
      toBlob(fn, type) {
        assert.equal(type, "image/png");
        const blob = new Blob([encode(image)], { type });
        queued.push(() => fn(blob));
      },
    };
  }
  const document = { createElement(tag) {
    if (tag === "canvas") return makeCanvas();
    assert.equal(tag, "a");
    return { click() { downloads.push({ filename: this.download, blob: urls.get(this.href) }); } };
  } };
  const jpeg = () => { throw new Error("Fixture uses PNG only"); };
  const jsx = (type, props) => ({ type, props });
  const mod = { exports: {} };
  new Function("require", "module", "exports", "document", "window", "URL", "createImageBitmap",
    "requestAnimationFrame", "cancelAnimationFrame", outputText)(
    id => ({
      "../image/offlinePhoto": photo,
      "./drawerImageVisibility": { DrawerImageVisibility: {} },
      "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: Symbol("Fragment") },
      react: {
        useContext: () => visible,
        useLayoutEffect(effect, deps) {
          const i = ie++, prev = effects[i];
          if (!prev || deps.some((d, j) => !Object.is(d, prev.deps[j]))) effects[i] = { effect, deps, cleanup: prev?.cleanup };
        },
        useMemo(create, deps) {
          const i = im++, prev = memo[i];
          if (!prev || deps.some((d, j) => !Object.is(d, prev.deps[j]))) memo[i] = { value: create(), deps };
          return memo[i].value;
        },
        useRef(initial) { return refs[ir++] ??= { current: initial }; },
        useState(initial) { const i = ix++; if (!(i in state)) state[i] = initial;
          return [state[i], value => { state[i] = typeof value === "function" ? value(state[i]) : value; }]; },
        useEffect(effect, deps) {
          const i = ie++, prev = effects[i];
          if (!prev || deps.some((d, j) => !Object.is(d, prev.deps[j]))) effects[i] = { effect, deps, cleanup: prev?.cleanup };
        },
      },
    })[id], mod, mod.exports, document, { setTimeout: fn => fn() }, {
      createObjectURL(blob) { const id = "blob:test-" + urls.size; urls.set(id, blob); return id; },
      revokeObjectURL(id) { urls.delete(id); },
    }, async blob => blob.type === "image/png" ? { ...await reopen(blob), close() {} } : jpeg(),
    fn => { frames.set(++frameId, fn); return frameId; }, id => frames.delete(id));
  function nodes(node) {
    if (Array.isArray(node)) return node.flatMap(nodes);
    return node?.props ? [node, ...nodes(node.props.children)] : [];
  }
  function content(node) {
    if (Array.isArray(node)) return node.map(content).join("");
    return node?.props ? content(node.props.children) : (typeof node === "string" || typeof node === "number") ? String(node) : "";
  }
  const render = () => {
    ix = ir = ie = im = 0;
    const tree = mod.exports.default();
    for (const n of nodes(tree).filter(n => n.type === "canvas")) n.props.ref.current ??= makeCanvas();
    for (const saved of effects) if (saved.effect) { saved.cleanup?.(); saved.cleanup = saved.effect(); saved.effect = null; }
    for (const [id, fn] of frames) { frames.delete(id); fn(); }
    return tree;
  };
  const button = name => nodes(render()).find(n => n.type === "button" && content(n) === name)?.props.onClick;
  function select(file) {
    nodes(render()).find(n => n.type === "input" && n.props.type === "file")
      .props.onChange({ currentTarget: { files: [file], value: "seçili" } });
  }
  const load = async file => { select(file); await new Promise(resolve => setImmediate(resolve)); };
  return { button, load, select, queued, downloads, visibility: next => { visible = next; render(); }, text: () => content(render()),
    image: () => nodes(render()).find(n => n.props["aria-label"] === "Düzenlenmiş önizleme").props.ref.current.image,
    warm: () => nodes(render()).find(n => n.type === "select").props.onChange({ target: { value: "warm" } }) };
}

const checkLabel = "Kırpma sınırlarını göster", applyLabel = "Kırpmayı uygula", undoLabel = "Kırpmayı geri al";
const downloadLabel = "PNG kopyasını indir";

test("the actual Turkish photo panel reviews and trims only alpha-zero edges, round-trips PNG, and can undo", async () => {
  const data = new Uint8ClampedArray(5 * 4 * 4);
  data.set([90, 110, 150, 128], (1 * 5 + 2) * 4);
  data.set([80, 100, 140, 255], (2 * 5 + 2) * 4);
  data.set([70, 90, 130, 255], (2 * 5 + 3) * 4);
  const file = new File([encode({ width: 5, height: 4, data })], "kaynak.png", { type: "image/png" });
  const original = await file.arrayBuffer(), panel = mount();
  await panel.load(file);
  panel.warm();
  const before = panel.image();
  panel.button(checkLabel)();
  assert.match(panel.text(), /5 × 4 → 2 × 2 piksel\. Soldan 2, üstten 1 piksel/);
  assert.deepEqual(panel.image(), before, "review does not modify the preview");
  const canceled = panel.button(applyLabel);
  panel.button("Kırpmadan vazgeç")();
  canceled();
  assert.equal(panel.button(applyLabel), undefined);
  assert.equal(panel.button(undoLabel), undefined);
  panel.button(checkLabel)();
  panel.button(downloadLabel)();
  panel.button(applyLabel)();
  panel.queued.shift()();
  assert.equal(panel.downloads.length, 0, "earlier canvas encode cannot download after crop");
  assert.deepEqual(panel.image(), { width: 2, height: 2, data: new Uint8ClampedArray([
    108, 114, 136, 128, 18, 4, 0, 0, 98, 104, 126, 255, 88, 94, 116, 255,
  ]) });
  panel.button(downloadLabel)();
  panel.queued.shift()();
  assert.equal(panel.downloads[0].filename, "aura-duzenlenmis-kopya.png");
  assert.deepEqual(await reopen(panel.downloads[0].blob), panel.image());
  panel.button(undoLabel)();
  assert.deepEqual(panel.image(), before);
  panel.button(downloadLabel)();
  panel.queued.shift()();
  assert.deepEqual(await reopen(panel.downloads[1].blob), before);
  panel.button(downloadLabel)();
  panel.visibility(false);
  panel.visibility(true);
  panel.queued.shift()();
  assert.equal(panel.downloads.length, 2, "hiding and reopening invalidates an earlier PNG encode");
  assert.deepEqual(await file.arrayBuffer(), original, "source file bytes unchanged");
});

test("no visible content or removable bounds, and stale file review, cannot apply a crop", async () => {
  const png = (data, name) => new File([encode({ width: 3, height: 3, data })], name, { type: "image/png" });
  const sparse = new Uint8ClampedArray(3 * 3 * 4);
  sparse[(1 * 3 + 1) * 4 + 3] = 1;
  const panel = mount();
  await panel.load(png(sparse, "A.png"));
  panel.button(checkLabel)();
  const staleApply = panel.button(applyLabel);
  assert.ok(staleApply, "even an alpha of 1 is content");
  const empty = png(new Uint8ClampedArray(sparse.length), "B.png");
  panel.select(empty);
  staleApply();
  assert.equal(panel.button(downloadLabel), undefined);
  await new Promise(resolve => setImmediate(resolve));
  panel.button(checkLabel)();
  assert.match(panel.text(), /Önizleme tamamen saydam/);
  assert.equal(panel.button(applyLabel), undefined);
  const full = new Uint8ClampedArray(sparse.length);
  full[3] = 255; full[full.length - 1] = 255;
  await panel.load(png(full, "C.png"));
  panel.button(checkLabel)();
  assert.match(panel.text(), /Dış kenarlarda kaldırılabilecek saydam alan yok/);
  assert.equal(panel.button(applyLabel), undefined);
});
