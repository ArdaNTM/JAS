import { forwardRef, lazy, type ComponentPropsWithoutRef } from "react";
import DeferredSceneBoundary from "./DeferredSceneBoundary";
import type HologramRenderer from "./DynamicHologram3D";
import type { HologramControls } from "./DynamicHologram3D";

const Scene = lazy(() => import("./DynamicHologram3D"));

export default forwardRef<HologramControls, ComponentPropsWithoutRef<typeof HologramRenderer>>(
  function DeferredHologram3D(props, ref) {
    if (!props.active || !props.target) return null;
    return <DeferredSceneBoundary surface="hologram"><Scene {...props} ref={ref} /></DeferredSceneBoundary>;
  },
);
