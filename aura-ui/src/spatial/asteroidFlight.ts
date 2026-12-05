import { asteroidPracticeRules, DEFAULT_PRACTICE_BRIEF, reviewAsteroidPracticeBrief, type AsteroidPracticeBrief } from "./asteroidPracticeBrief.ts";

export type FlightInput = readonly [left: boolean, right: boolean, up: boolean, down: boolean, boost: boolean];
export const FLIGHT_STEP_MS = 1000 / 30;
const WIDTH = 320, HEIGHT = 180, SHIP = 7;

export function isAsteroidPreviewRequest(raw: string) {
  return raw.length <= 100 && !/[\n\r]/.test(raw)
    && /^(?:asteroit(?:lerden)? kaçış|asteroitlerden kaçma) oyunu(?:nu)? aç[.!]?$/.test(raw.normalize("NFC").trim().toLocaleLowerCase("tr-TR"));
}
export function startAsteroidFlight(brief: AsteroidPracticeBrief = DEFAULT_PRACTICE_BRIEF) {
  const scenario = reviewAsteroidPracticeBrief(brief.density, brief.layout);
  if (!scenario) throw new RangeError("Invalid asteroid practice brief");
  const rocks: { id: number; x: number; y: number; radius: number }[] = [];
  return { scenario, tick: 0, seed: 965 + (scenario.layout - 1) * 317, x: WIDTH / 2, y: HEIGHT - 24, reserve: 90, rocks, crashed: false };
}
const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
export function asteroidFlightStep(state: ReturnType<typeof startAsteroidFlight>, input: FlightInput) {
  if (state.crashed) return state;
  const [left, right, up, down, boost] = input;
  const dx = +right - +left, dy = +down - +up;
  const accelerating = boost && state.reserve >= 3 && (dx !== 0 || dy !== 0);
  const speed = (accelerating ? 5 : 2.5) / (dx && dy ? Math.SQRT2 : 1);
  const x = clamp(state.x + dx * speed, SHIP, WIDTH - SHIP);
  const y = clamp(state.y + dy * speed, SHIP, HEIGHT - SHIP);
  const reserve = clamp(state.reserve + (accelerating ? -3 : boost ? 0 : 1), 0, 90);
  const tick = state.tick + 1;
  let seed = state.seed;
  const rules = asteroidPracticeRules(state.scenario.density);
  const fall = Math.min(rules.maxFall, rules.baseFall + tick / 500);
  const rocks = state.rocks.map(rock => ({ ...rock, y: rock.y + fall })).filter(rock => rock.y - rock.radius <= HEIGHT);
  if (tick % rules.interval === 0) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const radius = 8 + seed % 9;
    rocks.push({ id: tick, x: radius + ((seed >>> 8) % (WIDTH - 2 * radius)), y: -radius, radius });
  }
  const crashed = rocks.some(rock => Math.hypot(x - rock.x, y - rock.y) < SHIP + rock.radius);
  return { scenario: state.scenario, tick, seed, x, y, reserve, rocks, crashed };
}
