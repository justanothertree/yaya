import { describe, expect, it } from 'vitest'
import { roughRide, scriptedRider, type RideLog } from './__fixtures__/riders'
import { QUARRY, retry, startRun, tick, type Run } from './trials'
import {
  GHOST_EVERY,
  GHOST_MAX_FRAMES,
  MAX_GHOST_CHARS,
  ghostAt,
  newRecorder,
  packTrialsGhost,
  unpackTrialsGhost,
  type GhostSample,
} from './trialsGhost'

/** the scripted rider's ride as a log, so it replays like the rough ones */
function scriptedLog(): RideLog {
  const run = startRun(QUARRY)
  const log: RideLog = { inputs: [], retries: [] }
  while (!run.finished && run.frames < 60 * 120) {
    const input = scriptedRider(run.bike)
    log.inputs.push(input)
    tick(run, QUARRY, input)
  }
  return log
}

/** a ride, recorded as TrialsDemo records it: after every tick, a cut at every retry */
function record(log: RideLog) {
  const retries = new Set(log.retries)
  let run = startRun(QUARRY)
  const rec = newRecorder(run)
  log.inputs.forEach((input, k) => {
    tick(run, QUARRY, input)
    rec.after(run, input)
    if (retries.has(k)) {
      run = retry(run, QUARRY)
      rec.cut(run)
    }
  })
  return { run, samples: rec.finish(run) }
}

/**
 * The same ride again through trials.ts alone — never the recorder or the codec: the pose the clock
 * last showed at each of its frames (a retry shows the flag at the frame it was pressed on), and
 * where every retry put the bike.
 */
function replay(log: RideLog) {
  const retries = new Set(log.retries)
  let run = startRun(QUARRY)
  const at = (r: Run) => ({
    body: [r.bike.x, r.bike.y],
    wheels: r.bike.wheels.map((w) => [w.x, w.y]),
  })
  const poses = [at(run)]
  const flags: { frame: number; x: number }[] = []
  log.inputs.forEach((input, k) => {
    tick(run, QUARRY, input)
    poses[run.frames] = at(run)
    if (retries.has(k)) {
      run = retry(run, QUARRY)
      poses[run.frames] = at(run)
      flags.push({
        frame: run.frames,
        x: run.checkpoint >= 0 ? QUARRY.checkpoints[run.checkpoint] : QUARRY.start[0],
      })
    }
  })
  return { frames: run.frames, finished: run.finished, poses, flags }
}

const RIDES: [string, RideLog][] = [
  ['the scripted rider', scriptedLog()],
  ['a rough ride (seed 2)', roughRide(2)],
  ['a rough ride (seed 6)', roughRide(6)],
]

describe("a Bike trials run as a ghost: where a friend's bike was, at every frame of your clock", () => {
  for (const [name, log] of RIDES)
    it(`${name}: within 15 cm (body) and 20 cm (wheels) of the ride, finishing on its own frame, and back at the flag on every retry`, () => {
      const { run, samples } = record(log)
      const truth = replay(log)
      expect(truth.finished).toBe(true)
      const text = packTrialsGhost(samples)
      expect(text).not.toBeNull()
      const ghost = unpackTrialsGhost(text, GHOST_EVERY, run.frames)!
      expect(ghost).not.toBeNull()
      /* the ghost's last frame is the run's: it reaches the flag when the clock says it did */
      expect(ghost.samples[ghost.samples.length - 1].frame).toBe(truth.frames)
      expect(ghost.frames).toBe(truth.frames)
      let body = 0
      let wheel = 0
      for (let f = 0; f <= truth.frames; f++) {
        const p = ghostAt(ghost, f, 0)
        const t = truth.poses[f]
        body = Math.max(body, Math.hypot(p.body[0] - t.body[0], p.body[1] - t.body[1]))
        for (const [k, w] of [p.rear, p.front].entries())
          wheel = Math.max(wheel, Math.hypot(w[0] - t.wheels[k][0], w[1] - t.wheels[k][1]))
      }
      expect(body).toBeLessThan(0.15)
      expect(wheel).toBeLessThan(0.2)
      /* a retry jumps to the flag at the frame it was pressed on, never slides there */
      expect(truth.flags.length).toBe(log.retries.length)
      for (const flag of truth.flags) {
        const off = Math.abs(ghostAt(ghost, flag.frame, 0).body[0] - flag.x)
        expect([flag.frame, off < 0.01]).toEqual([flag.frame, true])
      }
      /* and parked there after its finish */
      expect(ghostAt(ghost, truth.frames + 600, 0).body[0]).toBeCloseTo(
        truth.poses[truth.frames].body[0],
        1,
      )
    })

  it('the rough rides are rough: retries, and a clock that stops while the bike lies crashed', () => {
    /* ⚠️ a fixture that never crashes cannot ask a cut anything (CLAUDE.md §2, defaults) */
    expect(RIDES.map(([, log]) => log.retries.length)).toEqual([0, 3, 20])
    for (const [, log] of RIDES.slice(1))
      expect(log.inputs.length).toBeGreaterThan(replay(log).frames)
  })
})

/** a hand-made run where no field sits on its default: an odd gap, a gap of 0 at a cut, deltas both
 *  ways, both leans, a cut, and both wheels off centre — so dropping any one field shows */
const EVERY_FIELD: GhostSample[] = [
  { frame: 0, x: 300, y: 78, a: 0, lean: 0, rear: -12, front: 9, cut: false },
  { frame: 3, x: 345, y: 70, a: -4, lean: -1, rear: -15, front: 11, cut: false },
  { frame: 5, x: 352, y: 91, a: 7, lean: 1, rear: 3, front: -6, cut: false },
  { frame: 5, x: 340, y: 60, a: 0, lean: 0, rear: -18, front: -17, cut: true },
  { frame: 8, x: 3360, y: -40, a: 315, lean: 1, rear: 21, front: 4, cut: false },
  { frame: 61, x: 3301, y: -35, a: -630, lean: -1, rear: -2, front: 30, cut: false },
]

/**
 * The wire as trialsGhost.ts's header describes it, written here from that description alone: flags
 * (lean + 1, + 3 for a cut, + 6 for a gap that is not GHOST_EVERY), the gap when odd, then x, y and
 * the angle as changes and each wheel's travel — every value a zigzag varint, five bits a base64url
 * character. A tab on an older build reads what a newer one sends, so the format is a contract.
 */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
function varint(v: number) {
  let z = v < 0 ? -2 * v - 1 : 2 * v
  let out = ''
  do {
    const d = z % 32
    z = Math.floor(z / 32)
    out += ALPHABET[d + (z ? 32 : 0)]
  } while (z)
  return out
}
function wire(samples: readonly GhostSample[]) {
  let prev = { frame: 0, x: 0, y: 0, a: 0 }
  return samples
    .map((s) => {
      const gap = s.frame - prev.frame
      const odd = gap !== 3
      const out =
        varint(s.lean + 1 + (s.cut ? 3 : 0) + (odd ? 6 : 0)) +
        (odd ? varint(gap) : '') +
        [s.x - prev.x, s.y - prev.y, s.a - prev.a, s.rear, s.front].map(varint).join('')
      prev = s
      return out
    })
    .join('')
}

describe('the wire', () => {
  it('is the format its header describes, and reads back exactly what was written, every field', () => {
    expect(packTrialsGhost(EVERY_FIELD)).toBe(wire(EVERY_FIELD))
    const text = packTrialsGhost(EVERY_FIELD)!
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(unpackTrialsGhost(text, GHOST_EVERY, 61)).toEqual({ frames: 61, samples: EVERY_FIELD })
    /* and every field reaches the wire: taking any one back to its default changes what is sent */
    const defaults = { x: 0, y: 0, a: 0, lean: 0, rear: 0, front: 0, cut: false } as const
    for (const k of Object.keys(defaults) as (keyof typeof defaults)[]) {
      const flat = EVERY_FIELD.map((s) => ({ ...s, [k]: defaults[k] }))
      expect([k, packTrialsGhost(flat) === text]).toEqual([k, false])
    }
  })

  it('fits every measured ride, at about 150 characters a second of riding', () => {
    for (const [name, log] of RIDES) {
      const { run, samples } = record(log)
      const text = packTrialsGhost(samples)!
      expect([name, text.length < MAX_GHOST_CHARS]).toEqual([name, true])
      expect([name, text.length / (run.frames / 60)]).toEqual([name, expect.closeTo(150, -1)])
    }
  })

  it('sends nothing longer than 2:30 on the clock, and never more than the cap', () => {
    const steady = (frames: number): GhostSample[] =>
      Array.from({ length: frames / 3 + 1 }, (_, i) => ({
        frame: i * 3,
        x: 300 + i,
        y: 78,
        a: 0,
        lean: 0,
        rear: 0,
        front: 0,
        cut: false,
      }))
    expect(packTrialsGhost(steady(GHOST_MAX_FRAMES))).not.toBeNull()
    expect(packTrialsGhost([...steady(GHOST_MAX_FRAMES), { ...steady(3)[1], frame: 9001 }])).toBe(
      null,
    )
    /* the most a run under 2:30 can say: every value as far as the course allows, every sample */
    const wild = steady(GHOST_MAX_FRAMES).map((s, i) => ({
      ...s,
      x: i % 2 ? -1400 : 18900,
      y: i % 2 ? -3900 : 1300,
      a: i % 2 ? -20000 : 20000,
      rear: i % 2 ? -200 : 200,
      front: i % 2 ? 200 : -200,
    }))
    expect(packTrialsGhost(wild)).toBe(null)
    expect(packTrialsGhost([])).toBe(null)
  })

  it('refuses anything it could not have written', () => {
    const text = packTrialsGhost(EVERY_FIELD)!
    const read = (t: unknown, every: unknown = GHOST_EVERY, frames: unknown = 61) =>
      unpackTrialsGhost(t, every, frames)
    expect(read(text)).not.toBeNull()
    expect(read('A'.repeat(MAX_GHOST_CHARS + 1))).toBe(null)
    expect(read(`${text.slice(0, 9)}*${text.slice(10)}`)).toBe(null)
    expect(read(text.slice(0, -1))).toBe(null)
    expect(read('')).toBe(null)
    expect(read(42)).toBe(null)
    /* the first sample at frame 0, the clock never backwards, a gap of 0 only at a cut */
    expect(read(packTrialsGhost([{ ...EVERY_FIELD[0], frame: 3 }, ...EVERY_FIELD.slice(1)]))).toBe(
      null,
    )
    expect(
      read(packTrialsGhost(EVERY_FIELD.map((s, i) => (i === 3 ? { ...s, cut: false } : s)))),
    ).toBe(null)
    /* the run's own length, a second to an hour, and the sampling it was written with */
    expect(read(text, GHOST_EVERY, 62)).toBe(null)
    expect(read(text, 2)).toBe(null)
    expect(read(text, GHOST_EVERY, 61.5)).toBe(null)
    const short = packTrialsGhost(EVERY_FIELD.map((s, i) => (i === 5 ? { ...s, frame: 59 } : s)))
    expect(read(short, GHOST_EVERY, 59)).toBe(null)
    /* on the Quarry and on a fork */
    expect(read(wire(EVERY_FIELD))).not.toBeNull()
    for (const off of [
      { x: 99_000 },
      { x: -1401 },
      { y: -4001 },
      { y: 1401 },
      { rear: 201 },
      { front: -201 },
    ])
      expect([
        off,
        read(wire(EVERY_FIELD.map((s, i) => (i === 4 ? { ...s, ...off } : s)))),
      ]).toEqual([off, null])
  })

  it('jumps to a retry that arrives after a gap, and never slides to it', () => {
    /* the recorder writes a retry on the frame the clock last moved, so only another build's wire
       can carry one after a gap: the ghost holds where it was until that frame, then jumps */
    const samples: GhostSample[] = [
      { frame: 0, x: 300, y: 78, a: 0, lean: 0, rear: -12, front: 9, cut: false },
      { frame: 6, x: 900, y: 78, a: 0, lean: 0, rear: -12, front: 9, cut: true },
      { frame: 63, x: 1500, y: 78, a: 0, lean: 0, rear: -12, front: 9, cut: false },
    ]
    const ghost = unpackTrialsGhost(packTrialsGhost(samples), GHOST_EVERY, 63)!
    expect([1, 3, 5].map((f) => ghostAt(ghost, f, 0).body[0])).toEqual([3, 3, 3])
    expect(ghostAt(ghost, 6, 0).body[0]).toBe(9)
    /* and an ordinary gap still glides */
    expect(ghostAt(ghost, 7, 0).body[0]).toBeCloseTo(9 + 6 / 57, 9)
  })

  it('refuses a wire over the cap even when everything in it is sound', () => {
    /* a steady roll, written by the header's own rules: six characters a sample, every one a pose
       on the course, the clock moving three frames at a time */
    const roll = (n: number): GhostSample[] =>
      Array.from({ length: n }, (_, i) => ({
        frame: i * 3,
        x: 300 + i,
        y: 78,
        a: 0,
        lean: 0,
        rear: 0,
        front: 0,
        cut: false,
      }))
    const under = wire(roll(3999))
    const over = wire(roll(4001))
    expect([under.length <= MAX_GHOST_CHARS, over.length > MAX_GHOST_CHARS]).toEqual([true, true])
    expect(unpackTrialsGhost(under, GHOST_EVERY, 3998 * 3)).not.toBeNull()
    expect(unpackTrialsGhost(over, GHOST_EVERY, 4000 * 3)).toBe(null)
  })

  it('refuses a first sample off frame 0 when nothing else is wrong', () => {
    /* every sample three frames later and the length to match: only the start is out */
    const late = EVERY_FIELD.map((s) => ({ ...s, frame: s.frame + 3 }))
    expect(unpackTrialsGhost(wire(EVERY_FIELD), GHOST_EVERY, 61)).not.toBeNull()
    expect(unpackTrialsGhost(wire(late), GHOST_EVERY, 64)).toBe(null)
  })

  it('never hands the wire a pose the far end would refuse', () => {
    /* a pose off the course is refused by the packer too, so a run is never sent that every
       friend would throw away */
    for (const off of [{ x: 99_000 }, { y: -4001 }, { rear: 201 }])
      expect([
        off,
        packTrialsGhost(EVERY_FIELD.map((s, i) => (i === 4 ? { ...s, ...off } : s))),
      ]).toEqual([off, null])
  })
})
