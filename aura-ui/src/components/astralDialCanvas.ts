import type { AstralSignalMode } from "./astralSignals";
import { type CrestShape } from "./astralCrestDesign.ts";
import { ASTRAL_DIAL_RADIUS, ASTRAL_DIAL_NORTH, astralDialCardinals, astralDialRails, astralDialRailScales } from "./astralDialGeometry.ts";
import { ASTRAL_BAND_FLOOR } from "./astralLiveBands.ts";
import type { AstralAppearanceId } from "./astralAppearance.ts";
import { astralDialMaterials } from "./astralDialMaterials.ts";

const TAU = Math.PI * 2;
const NORTH = ASTRAL_DIAL_NORTH;
const ACCENT = {
  idle: "#94dbe6", checking: "#ccd5e5", arming: "#f6d29b", wake: "#a1aec4", listening: "#94f4f2", speaking: "#b9ffcf",
  processing: "#ffd29b", responding: "#ffd29b", awaiting_approval: "#ffcc7c",
  acoustic_stopped: "#f6ca9d", recognizing: "#b9d6f1", limited: "#f7d38b", offline: "#8290a1", error: "#ffaaa4",
} satisfies Record<AstralSignalMode, string>;

type DialFrame = {
  width: number;
  mode: AstralSignalMode;
  elapsed: number;
  stationary: boolean;
  energy: number;
  spectrum: Float32Array | null;
  shape?: CrestShape;
  appearance?: AstralAppearanceId;
};

/** A dial is decorative. Motion and spectrum only communicate states established elsewhere. */
export function drawAstralDial(ctx: CanvasRenderingContext2D, frame: DialFrame) {
  const { width, mode, elapsed, stationary, energy, spectrum, shape } = frame;
  const horizon = shape === "horizon";
  const r = width * ASTRAL_DIAL_RADIUS;
  const rails = astralDialRails(shape ?? "armor");
  const railScale = astralDialRailScales;
  const tone = ACCENT[mode];
  const material = astralDialMaterials[frame.appearance ?? "astral"];
  const clock = stationary ? 0 : elapsed;
  const arcs = (radius: number, marks: ReadonlyArray<readonly [number, number]>, stroke: string, thickness = 1) => {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = thickness;
    ctx.beginPath();
    for (const [center, extent] of marks) {
      const start = center - extent;
      ctx.moveTo(Math.cos(start) * radius, Math.sin(start) * radius);
      ctx.arc(0, 0, radius, start, center + extent);
    }
    ctx.stroke();
  };
  const bearings = (inner: number, outer: number, count: number, phase: number) => {
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const angle = phase + i * TAU / count;
      const x = Math.cos(angle), y = Math.sin(angle);
      ctx.moveTo(x * r * inner, y * r * inner);
      ctx.lineTo(x * r * outer, y * r * outer);
    }
    ctx.stroke();
  };

  ctx.clearRect(0, 0, width, width);
  ctx.save();
  ctx.translate(width / 2, width / 2);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.16);
  glow.addColorStop(0, material.glow[0]);
  glow.addColorStop(.55, material.glow[1]);
  glow.addColorStop(1, material.glow[2]);
  ctx.fillStyle = glow;
  ctx.fillRect(-r * 1.16, -r * 1.16, r * 2.32, r * 2.32);

  // The perimeter reads as an instrument frame, never a second emblem.
  ctx.lineCap = "round";
  arcs(r, rails.rim, material.rails[0], material.weights[0]);
  arcs(r * railScale.rail, rails.rail, material.rails[1], material.weights[1]);
  ctx.strokeStyle = material.fittings[0];
  ctx.globalAlpha = mode === "offline" ? .26 : .69;
  ctx.lineWidth = 1.25;
  const cardinals = astralDialCardinals;
  bearings(cardinals.inner, cardinals.outer, cardinals.count, cardinals.phase);
  ctx.strokeStyle = material.fittings[1];
  ctx.globalAlpha = .52;
  ctx.lineWidth = .8;
  if (!horizon) bearings(.955, .997, 8, NORTH + TAU / 16);
  ctx.globalAlpha = 1;

  // Interior clearance keeps the metal monogram legible on a compact screen.
  const scale = 1 + (!stationary && spectrum ? energy * .035 : 0);
  arcs(r * railScale.interior * scale, rails.interior, material.rails[2], material.weights[2]);
  arcs(r * railScale.shoulders * scale, rails.shoulders, material.rails[3], material.weights[3]);
  const opposed = (angle: number, extent: number) => [[angle, extent], [angle + Math.PI, extent]] as const;
  if (mode === "idle") {
    arcs(r * .865, opposed(NORTH, .16), "#9dc6ce8a", 1.65);
  } else if (mode === "checking") {
    // Two pairs of fixed corners suggest a link check, not an alarm,
    // microphone activity, or a determinate loading percentage.
    arcs(r * .865, [...opposed(NORTH - .155, .045), ...opposed(NORTH + .155, .045)], tone, 1.65);
  } else if (mode === "arming") {
    // A small fixed double index, not microphone level or fake progress.
    arcs(r * .865, opposed(NORTH, .13), tone, 1.65);
    arcs(r * .795, opposed(NORTH, .075), tone + "88", 1.25);
  } else if (mode === "acoustic_stopped") {
    // Closed, fixed rails; no pulse or meter implies another session.
    arcs(r * .865, opposed(NORTH, .2), tone, 1.65);
    arcs(r * .82, [...opposed(NORTH - .23, .05), ...opposed(NORTH + .23, .05)], tone + "88", 1.25);
  } else if (mode === "recognizing") {
    // A held reading head, not a waveform, simulated input, or progress.
    arcs(r * .865, opposed(0, .085), tone, 1.65);
    arcs(r * .812, [...opposed(-.12, .055), ...opposed(.12, .055)], tone + "88", 1.25);
  } else if (mode === "limited") {
    // Uneven fixed notches echo the split availability glyph, not a meter.
    arcs(r * .865, opposed(NORTH - .13, .065), tone, 1.65);
    arcs(r * .865, opposed(NORTH + .14, .06), tone, 1.55);
    arcs(r * .8, opposed(NORTH + .14, .06), tone + "88", 1.25);
  } else if (mode === "wake") {
    arcs(r * .865, opposed(0, .22), tone + "ab", 1.55);
  } else if (mode === "processing" || mode === "responding") {
    // Abstract sweep, not a determinate progress display.
    const phase = NORTH + clock * (mode === "processing" ? .7 : -.9);
    arcs(r * .865, opposed(phase, mode === "processing" ? .37 : .19), tone, 2.1);
    arcs(r * .815, [[phase - .23, .125]], tone + "89", 1);
  } else if (mode === "listening" || mode === "speaking") {
    const axis = mode === "speaking" ? NORTH : 0;
    arcs(r * .865, opposed(axis, .32), tone, 1.9);
    if (!stationary && spectrum) {
      ctx.strokeStyle = tone;
      ctx.globalAlpha = .75;
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const sample = Math.max(spectrum[i * 2], spectrum[i * 2 + 1]);
        if (sample < ASTRAL_BAND_FLOOR) continue;
        const angle = axis + (i >= 16 ? Math.PI : 0) + ((i % 16) / 15 - .5) * 1.05;
        const x = Math.cos(angle), y = Math.sin(angle);
        const outer = r * (.71 + .115 * sample);
        ctx.moveTo(x * r * .71, y * r * .71);
        ctx.lineTo(x * outer, y * outer);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  } else if (mode === "awaiting_approval") {
    arcs(r * .865, [[NORTH + .52,.14], [NORTH - .52,.14], [-NORTH + .52,.14], [-NORTH - .52,.14]], tone, 2.2);
  } else {
    arcs(r * .865, opposed(NORTH, mode === "offline" ? .08 : .23), tone, mode === "offline" ? 1 : 1.8);
  }
  ctx.restore();
}
