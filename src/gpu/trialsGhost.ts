/**
 * A Bike trials run as a ghost: what one friend's ride sends to the call, and where that ride's bike
 * was at any frame of YOUR clock. Pure, so trialsGhost.test.ts asks it every question without a
 * call or a GPU; src/lab/social/useCallGhosts.ts carries it and TrialsDemo.tsx records and draws it.
 *
 * ⚠️ POSES, NOT INPUTS. An input log is smaller (about a fifth), but it replays through the
 * RECEIVER's trials.ts — a tab hours old, on another build, would ride somebody's inputs through
 * different physics — and replaying costs about 70 µs a tick in V8 (90 in JavaScriptCore), a
 * millisecond a frame for eleven ghosts here and several on a phone. Poses are what happened, and
 * looking one up costs nothing. Measured 3 Dec 2026 (docs/2026-12-01-lab-trials-ghosts.md): the
 * same ten input logs replayed in V8 and in JavaScriptCore disagree bit for bit from tick 12–110
 * on and stay within 3.11e-7 m of each other, finishing on the same frame 10 of 10 — the physics
 * is damped rather than chaotic — but an input log still belongs to checked times, not to this.
 *
 * ⚠️ SAMPLED ON THE RUN'S CLOCK, NEVER ON TICKS. The clock stops while the bike lies crashed and a
 * retry puts it back at the last flag with the clock kept, so on the clock a crash lasts no time at
 * all: the ghost is where the bike was at the last frame the clock moved, and then — at the same
 * frame — at the flag. A sample every GHOST_EVERY frames (20 a second, as Time trial's ghost), the
 * last pose before each retry, each retry itself as a CUT the ghost jumps across and never slides
 * along, and the finish.
 *
 * The wire: each sample is flags (lean + 1, + 3 for a cut, + 6 when its gap is not GHOST_EVERY),
 * that gap when it is odd, then x, y (cm) and the angle (centiradians) as changes from the sample
 * before, and each wheel's travel along its fork (cm) — every value a zigzag varint, five bits a
 * base64url character, nothing between them. About 150 characters a second of riding.
 */
import { ANCHORS, QUARRY, TEXEL, WHEEL_R, bodyPoint, fieldFor } from './trials'
import type { Bike, GhostPose, Input, Run } from './trials'
import type { GhostCodec } from '../lab/social/ghosts'

/** a sample every this many frames of the clock: 20 a second */
export const GHOST_EVERY = 3
/** runs longer than 2:30 on the clock are not sent; the finish line says so */
export const GHOST_MAX_FRAMES = 150 * 60
/**
 * The most a ghost may be, sent or read: the densest ride measured would be 22.9 k at 2:30, and
 * the party already sends 48 k `art` chunks (party/draw.ts).
 */
export const MAX_GHOST_CHARS = 24_000
/** the course a ghost was ridden on: a ghost from another course would ride through this ground */
export const COURSE_ID = 'quarry'
/** a run's length as the receiver believes it, frames: readBest's second to an hour (trials.ts) */
const MIN_FRAMES = 60
const MAX_FRAMES = 60 * 60 * 60
/**
 * How far a wheel may be along its fork, cm, either way: past this it is not a bike, and is refused
 * rather than drawn. Measured over ten logged rides on 1 Dec 2026: 33 cm on the scripted rider's
 * clean run, up to 74 cm in a rough ride's crashes.
 */
const MAX_TRAVEL = 200

/**
 * One sample, in the units it is sent in: whole frames of the clock, centimetres and centiradians.
 * Kept in integers from the moment it is taken, so what is packed is exactly what is read back.
 */
export type GhostSample = {
  frame: number
  /** cm */
  x: number
  y: number
  /** centiradians */
  a: number
  lean: -1 | 0 | 1
  /** each wheel's travel along its fork, from where it hangs, cm */
  rear: number
  front: number
  /** a retry: the ghost jumps here, never slides */
  cut: boolean
}

/** a friend's run, read: its samples and how long it took */
export type TrialsGhost = { frames: number; samples: readonly GhostSample[] }

/** a wheel's travel along the fork, from where it hangs, in the chassis's own frame (metres) */
function travel(b: Bike, k: 0 | 1) {
  const q = bodyPoint(b, ANCHORS[k])
  const dx = b.wheels[k].x - q.x
  const dy = b.wheels[k].y - q.y
  return -dx * Math.sin(b.a) + dy * Math.cos(b.a)
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * ⚠️ HELD TO FIELD AND THE FORK, BECAUSE A FINISHED RUN MUST NEVER BE ONE THE CALL REFUSES. The gap
 * has no floor and the clock runs while you fall: measured 3 Dec 2026, a rider who drops in and
 * waits 4 s to press R is 126 m down — past FIELD's bottom, so the whole run, finished in 0:41.97,
 * was thrown away with "This run can't be sent". A pose past an edge is drawn AT that edge, which
 * is off the drawn course just as the truth was (the baked field ends 35 m above FIELD's bottom),
 * and the decoder stays strict: the clamp is here, on our own run, never on a friend's.
 */
function sampleOf(run: Run, lean: number, cut: boolean): GhostSample {
  const b = run.bike
  const cm = (v: number, lo: number, hi: number) => clamp(Math.round(v * 100), lo, hi)
  return {
    frame: run.frames,
    x: cm(b.x, FIELD.x0, FIELD.x1),
    y: cm(b.y, FIELD.y0, FIELD.y1),
    a: Math.round(b.a * 100),
    lean: lean > 0.5 ? 1 : lean < -0.5 ? -1 : 0,
    rear: cm(travel(b, 0), -MAX_TRAVEL, MAX_TRAVEL),
    front: cm(travel(b, 1), -MAX_TRAVEL, MAX_TRAVEL),
    cut,
  }
}

/**
 * A run's recorder. `after` goes after every tick, with the input that tick was given; `cut` after
 * every retry, with the run the retry returned; `finish` once it is over, and answers the samples.
 * A new run is a new recorder.
 */
export function newRecorder(run: Run) {
  const samples: GhostSample[] = [sampleOf(run, 0, false)]
  /* the pose at the last frame the clock moved, and whether it is in `samples` yet */
  let last = samples[0]
  let kept = true
  const keep = () => {
    if (!kept) samples.push(last)
    kept = true
  }
  return {
    get samples(): readonly GhostSample[] {
      return samples
    },
    after(r: Run, input: Input) {
      if (r.frames === last.frame) return
      last = sampleOf(r, input.lean, false)
      kept = false
      if (r.frames % GHOST_EVERY === 0 || r.finished) keep()
    },
    cut(r: Run) {
      keep()
      last = sampleOf(r, 0, true)
      samples.push(last)
    },
    finish(r: Run): readonly GhostSample[] {
      if (r.frames !== last.frame) {
        last = sampleOf(r, 0, false)
        kept = false
      }
      keep()
      return samples
    },
  }
}

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const VALUE = new Map([...ABC].map((c, i) => [c, i]))
/** a varint is at most this many characters: 35 bits, far past any field's range */
const MAX_DIGITS = 7

function put(out: string[], v: number) {
  let z = v >= 0 ? 2 * v : -2 * v - 1
  do {
    const d = z % 32
    z = Math.floor(z / 32)
    out.push(ABC[d | (z ? 32 : 0)])
  } while (z)
}

/**
 * Where a ghost's bike may be, cm: across the Quarry's baked field and up to its top, and down to
 * ten metres under the deepest edge of the course — ⚠️ NOT THE FIELD'S OWN BOTTOM, because the gap
 * has no floor: a rough ride measured on 1 Dec 2026 fell 26.55 m into it with the clock running,
 * retried, and finished in 74.6 s, and the field's bottom (4.8 m down) would have refused it. Nor
 * is any depth enough on its own — a rider who waits longer falls further — so this bounds what a
 * friend's wire is believed to hold, and sampleOf holds our own poses to it.
 */
const FIELD = (() => {
  const { origin, grid } = fieldFor(QUARRY)
  const deepest = Math.min(...QUARRY.chains.flat().map((p) => p[1]))
  return {
    x0: Math.floor(origin[0] * 100),
    y0: Math.floor((deepest - 10) * 100),
    x1: Math.ceil((origin[0] + grid[0] * TEXEL) * 100),
    y1: Math.ceil((origin[1] + grid[1] * TEXEL) * 100),
  }
})()
/** whether a sample is a pose on the course this file could have written */
const fits = (s: Pick<GhostSample, 'x' | 'y' | 'rear' | 'front'>) =>
  s.x >= FIELD.x0 &&
  s.x <= FIELD.x1 &&
  s.y >= FIELD.y0 &&
  s.y <= FIELD.y1 &&
  Math.abs(s.rear) <= MAX_TRAVEL &&
  Math.abs(s.front) <= MAX_TRAVEL

/**
 * A run for the wire, or null when it may not go: empty, longer than GHOST_MAX_FRAMES, past
 * MAX_GHOST_CHARS, or anywhere unpackTrialsGhost would refuse — so a run is never sent that every
 * friend would throw away. ⚠️ NEVER AN OVERSIZE STRING: it stops as soon as the cap is passed.
 */
export function packTrialsGhost(samples: readonly GhostSample[]): string | null {
  if (!samples.length || samples[samples.length - 1].frame > GHOST_MAX_FRAMES) return null
  const out: string[] = []
  let f = 0
  let x = 0
  let y = 0
  let a = 0
  for (const s of samples) {
    if (!fits(s)) return null
    const odd = s.frame - f !== GHOST_EVERY
    put(out, s.lean + 1 + 3 * +s.cut + 6 * +odd)
    if (odd) put(out, s.frame - f)
    put(out, s.x - x)
    put(out, s.y - y)
    put(out, s.a - a)
    put(out, s.rear)
    put(out, s.front)
    f = s.frame
    x = s.x
    y = s.y
    a = s.a
    if (out.length > MAX_GHOST_CHARS) return null
  }
  return out.join('')
}

/**
 * A friend's run as it arrived, or null. ⚠️ EVERYTHING ON THE WIRE IS A CLAIM, under the same
 * trust as the sender's own `from`: so it is believed only as something this file could have
 * written — within the cap, every character the alphabet's, the first sample at frame 0, the clock
 * never running backwards (and standing still only for a retry), the last sample at the run's own
 * length, that length a second to an hour, every pose on the Quarry's own field and every wheel on
 * a fork. A ghost that passes cannot be drawn off the course or hold much memory.
 */
export function unpackTrialsGhost(
  text: unknown,
  every: unknown,
  frames: unknown,
): TrialsGhost | null {
  if (typeof text !== 'string' || !text.length || text.length > MAX_GHOST_CHARS) return null
  if (every !== GHOST_EVERY) return null
  if (
    !Number.isInteger(frames) ||
    (frames as number) < MIN_FRAMES ||
    (frames as number) > MAX_FRAMES
  )
    return null
  let i = 0
  const next = (): number | null => {
    let z = 0
    let scale = 1
    for (let n = 0; n < MAX_DIGITS; n++) {
      const d = VALUE.get(text[i++])
      if (d === undefined) return null
      z += (d & 31) * scale
      if (!(d & 32)) return z % 2 ? -(z + 1) / 2 : z / 2
      scale *= 32
    }
    return null
  }
  const samples: GhostSample[] = []
  let f = 0
  let x = 0
  let y = 0
  let a = 0
  while (i < text.length) {
    const flags = next()
    if (flags === null || flags < 0 || flags > 11) return null
    const odd = flags >= 6
    const cut = flags % 6 >= 3
    const gap = odd ? next() : GHOST_EVERY
    const dx = next()
    const dy = next()
    const da = next()
    const rear = next()
    const front = next()
    if (
      gap === null ||
      dx === null ||
      dy === null ||
      da === null ||
      rear === null ||
      front === null
    )
      return null
    const first = !samples.length
    if (first ? gap !== 0 : gap < 0 || (gap === 0 && !cut)) return null
    f += gap
    x += dx
    y += dy
    a += da
    if (!fits({ x, y, rear, front })) return null
    samples.push({ frame: f, x, y, a, lean: ((flags % 3) - 1) as -1 | 0 | 1, rear, front, cut })
  }
  if (!samples.length || f !== frames) return null
  return { frames: f, samples }
}

/** a sample in metres and radians, with its wheels put back where they hang */
function poseOf(s: GhostSample, colour: number, from?: GhostSample, t = 0): GhostPose {
  const m = (k: 'x' | 'y' | 'a' | 'rear' | 'front') =>
    (from ? from[k] + (s[k] - from[k]) * t : s[k]) / 100
  const x = m('x')
  const y = m('y')
  const a = m('a')
  const up: [number, number] = [-Math.sin(a), Math.cos(a)]
  const wheel = (k: 0 | 1, along: number): [number, number, number] => {
    const [ax, ay] = ANCHORS[k]
    const wx = x + ax * Math.cos(a) - ay * Math.sin(a) + up[0] * along
    const wy = y + ax * Math.sin(a) + ay * Math.cos(a) + up[1] * along
    /* rolling: the spin a wheel would have turned to get here along the ground */
    return [wx, wy, -wx / WHEEL_R]
  }
  return {
    body: [x, y, a, (from ?? s).lean],
    rear: wheel(0, m('rear')),
    front: wheel(1, m('front')),
    colour,
  }
}

/**
 * Where a ghost's bike is at a frame of YOUR clock: between the samples either side of it, never
 * across a cut (a retry jumps), the last sample at or after its finish — parked at the flag — and
 * its first before the start.
 */
export function ghostAt(ghost: TrialsGhost, frame: number, colour: number): GhostPose {
  const s = ghost.samples
  /* the last sample at or before this frame, a cut at the same frame included */
  let lo = 0
  let hi = s.length - 1
  if (frame <= s[0].frame) return poseOf(s[0], colour)
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (s[mid].frame <= frame) lo = mid
    else hi = mid - 1
  }
  const from = s[lo]
  const to = s[lo + 1]
  if (!to || to.cut) return poseOf(from, colour)
  return poseOf(to, colour, from, (frame - from.frame) / (to.frame - from.frame))
}

/** what useCallGhosts carries for Bike trials */
export const TRIALS_GHOSTS: GhostCodec<TrialsGhost> = {
  course: COURSE_ID,
  every: GHOST_EVERY,
  read: (run, frames, every) => unpackTrialsGhost(run, every, frames),
}
