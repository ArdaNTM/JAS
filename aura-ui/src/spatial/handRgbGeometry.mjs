/** Pure in-memory geometry for the pinned OpenCV Zoo hand model pair. */
const PALM = 192, HAND = 224;
const anchors = [24, 12].flatMap((side, i) =>
  Array.from({ length: side * side }, (_, n) =>
    Array(i === 0 ? 2 : 6).fill([(n % side + 0.5) / side, (Math.floor(n / side) + 0.5) / side])).flat());

export function checkHandRgb({ width, height, rgb }) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 16 || height < 16 ||
      width > 960 || height > 960 || !(rgb instanceof Uint8Array) || rgb.length !== width * height * 3) {
    throw new Error("Unsupported RGB frame");
  }
}

function sample({ width, height, rgb }, x, y, channel) {
  function pixel(ix, iy) {
    return ix >= 0 && ix < width && iy >= 0 && iy < height ? rgb[(iy * width + ix) * 3 + channel] : 0;
  }
  const ix = Math.floor(x), iy = Math.floor(y);
  const a = x - ix, b = y - iy;
  return ((1 - b) * ((1 - a) * pixel(ix, iy) + a * pixel(ix + 1, iy)) +
          b * ((1 - a) * pixel(ix, iy + 1) + a * pixel(ix + 1, iy + 1))) / 255;
}

export function preparePalmTensor(frame) {
  checkHandRgb(frame);
  const { width, height } = frame;
  const scale = PALM / Math.max(width, height);
  const w = Math.round(width * scale), h = Math.round(height * scale);
  const left = Math.floor((PALM - w) / 2), top = Math.floor((PALM - h) / 2);
  const rgb = new Float32Array(PALM * PALM * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = Math.max(0, Math.min(width - 1, (x + .5) * width / w - .5));
    const sy = Math.max(0, Math.min(height - 1, (y + .5) * height / h - .5));
    const out = ((y + top) * PALM + x + left) * 3;
    for (let c = 0; c < 3; c++) rgb[out + c] = sample(frame, sx, sy, c);
  }
  return { rgb, point: (x, y) => [(x - left) * width / w, (y - top) * height / h] };
}

function iou(a, b) {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const overlap = x * y;
  return overlap / (a.w * a.h + b.w * b.h - overlap);
}

export function decodePalmCandidates(deltas, scores, point) {
  if (deltas.length !== 2016 * 18 || scores.length !== 2016 ||
      !deltas.every(Number.isFinite) || !scores.every(Number.isFinite)) throw new Error("Invalid palm output");
  const keep = [];
  const ranks = Array.from(scores.keys()).filter(i => scores[i] >= Math.log(.7 / .3))
    .sort((a, b) => scores[b] - scores[a] || a - b).slice(0, 64);
  for (const index of ranks) {
    const start = index * 18, [ax, ay] = anchors[index];
    const x = ax * PALM + deltas[start], y = ay * PALM + deltas[start + 1];
    const w = deltas[start + 2], h = deltas[start + 3];
    if (w < 4 || h < 4 || w > PALM * 2 || h > PALM * 2) continue;
    const rect = { x: x - w / 2, y: y - h / 2, w, h };
    if (keep.some(hit => iou(hit.rect, rect) > .3)) continue;
    const points = Array.from({ length: 7 }, (_, j) =>
      point(ax * PALM + deltas[start + 4 + j * 2], ay * PALM + deltas[start + 5 + j * 2]));
    keep.push({ rect, points });
    if (keep.length === 4) break;
  }
  return keep.map(item => item.points);
}

export function prepareHandTensor(frame, points) {
  checkHandRgb(frame);
  if (!Array.isArray(points) || points.length !== 7 ||
      !points.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) return null;
  const dx = points[2][0] - points[0][0], dy = points[2][1] - points[0][1];
  const distance = Math.hypot(dx, dy);
  if (!Number.isFinite(distance) || distance < 3) return null;
  const ux = dx / distance, uy = dy / distance;
  const rx = -uy, ry = ux;
  const xs = points.map(([x, y]) => rx * x + ry * y), ys = points.map(([x, y]) => ux * x + uy * y);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  const side = 3 * Math.max(w, h);
  if (!Number.isFinite(side) || side < 10 || side > 3000) return null;
  const left = (Math.min(...xs) + Math.max(...xs) - side) / 2;
  const top = (Math.min(...ys) + Math.max(...ys) + side) / 2 + .4 * h;
  const fixed = side / HAND;
  const point = (x, y) => {
    const a = left + x * fixed, b = top - y * fixed;
    return [rx * a + ux * b, ry * a + uy * b];
  };
  const rgb = new Float32Array(HAND * HAND * 3);
  for (let y = 0; y < HAND; y++) for (let x = 0; x < HAND; x++) {
    const [sx, sy] = point(x, y);
    const out = (y * HAND + x) * 3;
    for (let c = 0; c < 3; c++) rgb[out + c] = sample(frame, sx, sy, c);
  }
  return { rgb, point };
}

export function projectHand(frame, points, confidence, toFrame) {
  if (points.length !== 63 || !points.every(Number.isFinite) || !(confidence >= .8 && confidence <= 1)) return null;
  const out = [];
  for (let i = 0; i < 63; i += 3) {
    const [px, py] = toFrame(points[i], points[i + 1]);
    const x = px / frame.width, y = py / frame.height;
    if (![x, y].every(n => Number.isFinite(n) && n >= -.02 && n <= 1.02)) return null;
    out.push([Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))]);
  }
  return { confidence, points: out };
}
