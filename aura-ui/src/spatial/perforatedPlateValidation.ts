import { Group } from "three";
import { reviewCreativePartMesh } from "../components/creativeMeshReview.ts";
import { makePerforatedContourPlate, type PerforatedContourPlate } from "./localContourPlate.ts";
import { inspectPlateSurface } from "./plateSurfaceReport.ts";

export function inspectPerforatedPlate(plate: PerforatedContourPlate) {
  const mesh = makePerforatedContourPlate(plate);
  try {
    const report = inspectPlateSurface(mesh.geometry);
    const topology = reviewCreativePartMesh(new Group().add(mesh), mesh.name);
    const closed = topology.status === "measured" && !topology.open && !topology.overShared &&
      !topology.sameWinding && !topology.collapsed && !topology.invalid;
    return { report, closed, clean: Boolean(report && !report.zeroArea && !report.incorrectNormals && closed) };
  } finally { mesh.geometry.dispose(); mesh.material.dispose(); }
}
