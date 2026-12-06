import { Box3, Group, Matrix4, Vector3, type Object3D } from "three";

export const FIT_AXES = ["width", "height", "depth"] as const;
type FitAxis = typeof FIT_AXES[number];
export type FitEnvelope = Readonly<Record<FitAxis, number>>;
export const FIT_TOLERANCE_MM = 0.001;
const axisOrders = [
  ["width", "height", "depth"],
  ["width", "depth", "height"],
  ["height", "width", "depth"],
  ["height", "depth", "width"],
  ["depth", "width", "height"],
  ["depth", "height", "width"],
] as const;

export function validFitOpening(opening: FitEnvelope) {
  return FIT_AXES.every(axis => Number.isFinite(opening[axis]) && opening[axis] >= 1 && opening[axis] <= 30_000);
}

export function inspectAssemblyOrientations(assembly: Object3D, opening: FitEnvelope, includeAlternatives: boolean) {
  if (!validFitOpening(opening)) return null;
  assembly.updateWorldMatrix(true, true);
  const bounds = new Box3().setFromObject(assembly, true);
  if (bounds.isEmpty()) return null;
  const { x, y, z } = bounds.getSize(new Vector3());
  const extent = { width: x * 1000, height: y * 1000, depth: z * 1000 };
  if (Object.values(extent).some(value => !Number.isFinite(value) || value <= 0)) return null;

  // Signed right-angle turns can realize each axis permutation; signs do not
  // affect extents. This is a static envelope, not a rotation path.
  return (includeAlternatives ? axisOrders : axisOrders.slice(0, 1)).map(order => {
    const axes = FIT_AXES.map((axis, i) => {
      const required = extent[order[i]];
      const difference = opening[axis] - required;
      return { axis, required, difference, fits: difference >= -FIT_TOLERANCE_MM };
    });
    return { order, axes, fits: axes.every(axis => axis.fits) };
  });
}

export function inspectAssemblyEnvelope(assembly: Object3D, opening: FitEnvelope) {
  const orientations = inspectAssemblyOrientations(assembly, opening, false);
  if (!orientations) return null;
  const { axes, fits } = orientations[0];
  return { axes, fits };
}

/** Takes ownership of a detached, fresh procedural assembly after an explicit review. */
export function orientReviewedFitCopy(assembly: Object3D, opening: FitEnvelope, rowIndex: number) {
  if (assembly.parent || !Number.isInteger(rowIndex) || rowIndex < 0 || rowIndex >= axisOrders.length) return null;
  const row = inspectAssemblyOrientations(assembly, opening, true)?.[rowIndex];
  if (!row?.fits) return null;
  const [x, y, z] = row.order.map(axis => FIT_AXES.map(target => Number(axis === target)));
  const rotation = new Matrix4().set(x[0],x[1],x[2],0, y[0],y[1],y[2],0, z[0],z[1],z[2],0, 0,0,0,1);
  // An odd axis permutation needs a sign flip, not a reflected copy.
  if (rotation.determinant() < 0) rotation.scale(new Vector3(1, 1, -1));
  const holder = new Group();
  holder.name = "İncelenen montaj yönelimi";
  holder.quaternion.setFromRotationMatrix(rotation);
  holder.add(assembly);
  return holder;
}
