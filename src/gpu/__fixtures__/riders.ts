/**
 * Riders for the Quarry, for tests: input as a function of the bike, so the same rider rides the
 * same run on every replay — trials.ts has nothing random in it.
 *
 * The scripted rider is the one trials.test.ts first finished the course with, a few lines long:
 * throttle on, and lean to keep the bike's angle near the ground's slope a little ahead, a touch
 * back in the air. It finishes in 1126 frames with no crash.
 */
import { QUARRY, groundAt, type Bike, type Input } from '../trials'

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
