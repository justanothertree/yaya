/**
 * Riders for the Quarry, for tests: input as a function of the bike, so the same rider rides the
 * same run on every replay — trials.ts has nothing random in it.
 *
 * The scripted rider is the one trials.test.ts first finished the course with, a few lines long:
 * throttle on, and lean to keep the bike's angle near the ground's slope a little ahead, a touch
 * back in the air. It finishes in 1126 frames with no crash.
 */
import { QUARRY, groundAt, retry, startRun, tick, type Bike, type Input } from '../trials'

export function scriptedRider(b: Bike): Input {
  const ahead = groundAt(QUARRY, b.x + 1.2)
  const here = groundAt(QUARRY, b.x - 0.3)
  const want = ahead !== null && here !== null ? Math.atan2(ahead - here, 1.5) : 0.1
  const air = !b.touching[0] && !b.touching[1]
  const err = want + (air ? 0.05 : 0.08) - b.a
  return {
    gas: b.vx < (air ? 99 : 9),
    brake: false,
    lean: Math.max(-1, Math.min(1, err * 3 - b.w * 0.4)),
  }
}

/** a ride as it was pressed: the input at every tick, and the ticks after which it retried */
export type RideLog = { inputs: Input[]; retries: number[] }

/**
 * A rough rider's ride, as a log to replay: keys only (lean −1, 0 or 1), a change of mind on about
 * one tick in twelve — mostly the lean the slope wants, sometimes any lean, now and then the brake
 * — and a retry once it has lain crashed for 45 ticks. Seeded, so seed 2 is always the same 24 s
 * ride with three retries and seed 6 the same 81 s ride with twenty (measured 1 Dec 2026; the
 * design's chaos.ts, whose logs these reproduce).
 */
export function roughRide(seed: number): RideLog {
  let s = seed >>> 0
  const rand = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296
  let run = startRun(QUARRY)
  const log: RideLog = { inputs: [], retries: [] }
  let cur: Input = { gas: true, brake: false, lean: 0 }
  let crashedFor = 0
  for (let k = 0; k < 60 * 120 && !run.finished; k++) {
    if (rand() < 0.08) {
      const b = run.bike
      const ahead = groundAt(QUARRY, b.x + 1.2)
      const here = groundAt(QUARRY, b.x - 0.3)
      const want = ahead !== null && here !== null ? Math.atan2(ahead - here, 1.5) : 0.1
      const err = want + 0.08 - b.a - b.w * 0.15
      const lean =
        rand() < 0.75 ? (err > 0.12 ? 1 : err < -0.12 ? -1 : 0) : [-1, 0, 1][Math.floor(rand() * 3)]
      cur = { gas: rand() < 0.85 && b.vx < 10, brake: rand() < 0.05, lean }
    }
    log.inputs.push(cur)
    tick(run, QUARRY, cur)
    if (!run.bike.crashed) crashedFor = 0
    else if (++crashedFor > 45) {
      log.retries.push(k)
      run = retry(run, QUARRY)
      crashedFor = 0
    }
  }
  return log
}
