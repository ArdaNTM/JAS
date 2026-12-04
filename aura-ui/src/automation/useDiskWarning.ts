import { useEffect, useRef, useState } from "react";
import { canWatchLocalDisk, readLocalDiskBand } from "../api/client";
import { startDiskWarning, type DiskReading } from "./diskWarning";

export function useDiskWarning() {
  const handle = useRef<(() => void) | null>(null);
  const [active, setActive] = useState(false);
  const [reading, setReading] = useState<DiskReading | null>(null);
  useEffect(() => () => { handle.current?.(); handle.current = null; }, []);
  const available = canWatchLocalDisk();

  function stop() {
    handle.current?.();
    handle.current = null;
    setActive(false);
    setReading(null);
  }

  function start() {
    if (!available || handle.current) return;
    setReading(null);
    setActive(true);
    handle.current = startDiskWarning(readLocalDiskBand, setReading);
  }

  return { active, available, reading, start, stop };
}
