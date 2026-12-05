import { Box3, Vector3, type Object3D } from "three";

export const FIT_AXES = ["width", "height", "depth"] as const;
export type FitEnvelope = Readonly<Record<typeof FIT_AXES[number], number>>;
export const FIT_TOLERANCE_MM = 0.001;

export function inspectAssemblyEnvelope(assembly: Object3D, opening: FitEnvelope) {
  if (!FIT_AXES.every(axis => Number.isFinite(opening[axis]) && opening[axis] >= 1 && opening[axis] <= 30_000)) return null;
  assembly.updateWorldMatrix(true, true);
  const bounds = new Box3().setFromObject(assembly, true);
  if (bounds.isEmpty()) return null;
  const extent = bounds.getSize(new Vector3()).toArray();
  if (extent.some(value => !Number.isFinite(value) || value <= 0)) return null;
  const axes = FIT_AXES.map((axis, i) => {
    const required = extent[i] * 1000;
    const difference = opening[axis] - required;
    return { axis, required, difference, fits: difference >= -FIT_TOLERANCE_MM };
  });
  return { axes, fits: axes.every(axis => axis.fits) };
}
