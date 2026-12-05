import type { FlightInput } from "./asteroidFlight";

export const FLIGHT_CONTROLS = [
  ["ArrowLeft", "Sol", "←"], ["ArrowRight", "Sağ", "→"],
  ["ArrowUp", "Yukarı", "↑"], ["ArrowDown", "Aşağı", "↓"], ["Space", "Hızlan", "Hızlan"],
] as const;
type Control = typeof FLIGHT_CONTROLS[number][0];

export function createAsteroidFlightInput() {
  const keys = new Set<string>();
  const pointers = new Map<number, Control>();
  return {
    key(code: string, down: boolean) {
      if (!FLIGHT_CONTROLS.some(([control]) => control === code)) return false;
      if (down) keys.add(code);
      else keys.delete(code);
      return true;
    },
    hold(pointerId: number, control: Control) { pointers.set(pointerId, control); },
    release(pointerId: number) { pointers.delete(pointerId); },
    clear() { keys.clear(); pointers.clear(); },
    read(): FlightInput {
      const held = new Set([...keys, ...pointers.values()]);
      const [left, right, up, down, boost] = FLIGHT_CONTROLS.map(([control]) => held.has(control));
      return [left, right, up, down, boost];
    },
  };
}
