import { Color, Matrix4, Vector3, type Camera, type Line, type Mesh, type Scene } from "three";

const MAX_SEGMENTS = 18_000;
const MIN_FRAME_INTERVAL_MS = 1000 / 24;

/** Projects the same scene into Canvas 2D; does not need a GPU or a network. */
export class CanvasHologramRenderer {
  readonly domElement: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly matrix = new Matrix4();
  private readonly viewProjection = new Matrix4();
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly tint = new Color();
  private readonly glow = new Color(0x84e7ee);
  private ratio = 1;
  private width = 1;
  private height = 1;
  private lastFrame = -Infinity;

  constructor(canvas: HTMLCanvasElement = document.createElement("canvas")) {
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) throw new Error("Canvas 2D is not available");
    this.domElement = canvas;
    this.context = context;
  }

  setPixelRatio(ratio: number) {
    this.ratio = Math.min(1.5, Math.max(1, ratio));
  }

  setSize(width: number, height: number, _updateStyle?: boolean) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.domElement.width = this.width * this.ratio;
    this.domElement.height = this.height * this.ratio;
    this.context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    this.lastFrame = -Infinity;
  }

  render(scene: Scene, camera: Camera) {
    const now = performance.now();
    if (now - this.lastFrame < MIN_FRAME_INTERVAL_MS) return;
    this.lastFrame = now;
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const ctx = this.context;
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.lineWidth = 1;
    let remaining = MAX_SEGMENTS;
    const visible = (point: Vector3) =>
      Number.isFinite(point.x) && Number.isFinite(point.y) && point.z >= -1 && point.z <= 1;
    const x = (p: Vector3) => (Math.max(-2, Math.min(2, p.x)) + 1) * this.width / 2;
    const y = (p: Vector3) => (1 - Math.max(-2, Math.min(2, p.y))) * this.height / 2;

    scene.traverseVisible(object => {
      if (remaining <= 0) return;
      const line = object as Line;
      const mesh = object as Mesh;
      if (!line.isLine && !object.userData.flowCurve && !object.userData.canvasPath) return;
      this.matrix.multiplyMatrices(this.viewProjection, object.matrixWorld);
      const surface = (object.parent as Mesh | null)?.isMesh ? (object.parent as Mesh).material : mesh.material;
      const namedColor = surface && !Array.isArray(surface) && "color" in surface ? surface.color : undefined;
      this.tint.copy(namedColor instanceof Color ? namedColor : this.glow).lerp(this.glow, .30);
      ctx.strokeStyle = ctx.fillStyle = "#" + this.tint.getHexString();
      ctx.globalAlpha = object.userData.creativeEdges ? .8 : .58;

      if (object.userData.flowCurve) {
        this.a.set(0, 0, 0).applyMatrix4(this.matrix);
        if (!visible(this.a)) return;
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(x(this.a), y(this.a), 3, 0, Math.PI * 2);
        ctx.fill();
        return;
      }

      const path = object.userData.canvasPath as Vector3[] | undefined;
      const vertices = line.isLine ? line.geometry.getAttribute("position") : undefined;
      const count = path?.length ?? vertices?.count ?? 0;
      const loadPoint = (target: Vector3, index: number) =>
        (path ? target.copy(path[index]) : target.fromBufferAttribute(vertices!, index)).applyMatrix4(this.matrix);
      const lineColor = line.isLine && !Array.isArray(line.material) && "opacity" in line.material
        ? line.material.opacity : 1;
      ctx.globalAlpha = Math.min(.95, .4 + lineColor * .55);
      ctx.beginPath();
      for (let i = 0; i + 1 < count && remaining > 0; i += (line as Line & { isLineSegments?: boolean }).isLineSegments ? 2 : 1) {
        remaining--;
        loadPoint(this.a, i);
        loadPoint(this.b, i + 1);
        if (!visible(this.a) || !visible(this.b)) continue;
        ctx.moveTo(x(this.a), y(this.a));
        ctx.lineTo(x(this.b), y(this.b));
      }
      ctx.stroke();
    });
    ctx.globalAlpha = 1;
  }

  dispose() {
    this.domElement.width = this.domElement.height = 0;
  }
}
