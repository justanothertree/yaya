import { describe, expect, it } from 'vitest'
import { roughRide, scriptedRider, type RideLog } from './__fixtures__/riders'
import { QUARRY, WHEEL_R, groundAt, retry, startRun, tick, type Bike, type Run } from './trials'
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

  /* ⚠️ THE GAP HAS NO FLOOR, AND THE CLOCK RUNS WHILE YOU FALL. Its walls stop at the bottom of
     the course's own chains, and below them the bike falls for as long as the rider waits to press
     R — so how deep a finished run went is a matter of patience, never of a mistake to refuse */
  const bottom = Math.min(...QUARRY.chains.flat().map((p) => p[1]))
  for (const wait of [2, 4])
    it(`a ride that drops into the gap and waits ${wait} s to press R is sent, and its ghost follows the bike down to the decoder's floor`, () => {
      const log = intoTheGap(wait)
      const { run, samples } = record(log)
      const truth = replay(log)
      expect(truth.finished).toBe(true)
      /* the fixture did what it says: the bike went under the bottom of the course */
      const fell = Math.min(...truth.poses.map((p) => p.body[1]))
      expect(fell).toBeLessThan(bottom)
      const text = packTrialsGhost(samples)
      expect(text).not.toBeNull()
      const ghost = unpackTrialsGhost(text, GHOST_EVERY, run.frames)!
      expect(ghost.frames).toBe(truth.frames)
      let along = 0
      let body = 0
      let wheel = 0
      let deep = 0
      let low = Infinity
      for (let f = 0; f <= truth.frames; f++) {
        const p = ghostAt(ghost, f, 0)
        const t = truth.poses[f]
        low = Math.min(low, p.body[1])
        along = Math.max(along, Math.abs(p.body[0] - t.body[0]))
        if (t.body[1] >= bottom) {
          /* anywhere the course reaches, the ghost is where the bike was */
          body = Math.max(body, Math.hypot(p.body[0] - t.body[0], p.body[1] - t.body[1]))
          for (const [k, w] of [p.rear, p.front].entries())
            wheel = Math.max(wheel, Math.hypot(w[0] - t.wheels[k][0], w[1] - t.wheels[k][1]))
        } else {
          /* under it, the ghost is under it too: never drawn back up in the gap */
          deep++
          expect([f, p.body[1] < bottom]).toEqual([f, true])
        }
      }
      expect(deep).toBeGreaterThan(0)
      /* as deep as the bike went, down to the decoder's own floor (ten metres under the course's
         deepest edge) and held there: not a metre short of it, and never past it */
      const floor = Math.floor((bottom - 10) * 100) / 100
      expect(Math.abs(low - Math.max(floor, fell))).toBeLessThan(0.15)
      expect(along).toBeLessThan(0.15)
      expect(body).toBeLessThan(0.15)
      expect(wheel).toBeLessThan(0.2)
      /* R in the gap is a jump to the flag, at the frame it was pressed on */
      for (const flag of replay(log).flags)
        expect([
          flag.frame,
          Math.abs(ghostAt(ghost, flag.frame, 0).body[0] - flag.x) < 0.01,
        ]).toEqual([flag.frame, true])
    })

  it('holds a pose past the edges of the course to them, so no finished run is one the call refuses', () => {
    /* what trials.ts cannot be made to do today — off either end, above the sky, a wheel torn off
       its fork — put on the bike for one recorded frame and taken off again */
    const edge = {
      left: Math.min(...QUARRY.chains.flat().map((p) => p[0])),
      right: Math.max(...QUARRY.chains.flat().map((p) => p[0])),
      top: Math.max(...QUARRY.chains.flat().map((p) => p[1])),
    }
    const warps: [string, (b: Bike) => void, (p: ReturnType<typeof ghostAt>) => boolean][] = [
      ['a kilometre right', (b) => void (b.x += 1000), (p) => p.body[0] > edge.right],
      ['a kilometre left', (b) => void (b.x -= 1000), (p) => p.body[0] < edge.left],
      ['a kilometre up', (b) => void (b.y += 1000), (p) => p.body[1] > edge.top],
      ['a kilometre down', (b) => void (b.y -= 1000), (p) => p.body[1] < bottom],
      [
        'the back wheel five metres off its fork',
        (b) => void (b.wheels[0].y -= 5),
        (p) => p.rear[1] < p.body[1] - 1,
      ],
      [
        'the front wheel five metres off its fork',
        (b) => void (b.wheels[1].y += 5),
        (p) => p.front[1] > p.body[1] + 1,
      ],
    ]
    for (const [what, warp, past] of warps) {
      const run = startRun(QUARRY)
      const rec = newRecorder(run)
      while (run.frames < 90) {
        const input = scriptedRider(run.bike)
        tick(run, QUARRY, input)
        if (run.frames !== 45) rec.after(run, input)
        else {
          const kept = structuredClone(run.bike)
          warp(run.bike)
          rec.after(run, input)
          run.bike = kept
        }
      }
      const ghost = unpackTrialsGhost(packTrialsGhost(rec.finish(run)), GHOST_EVERY, 90)
      expect([what, ghost !== null]).toEqual([what, true])
      /* and still the way it went: held at the edge, never brought back onto the course */
      expect([what, past(ghostAt(ghost!, 45, 0))]).toEqual([what, true])
    }
  })
})

/**
 * Seed 53's rough rider rolls into the gap and, never crashing, never presses R: from the tick its
 * bike is under the lips it rides on, falling, for `wait` seconds with the clock running; then R
 * puts it on the flag and the scripted rider rides it home (R again after any crash). Measured
 * 3 Dec 2026: 2 s in the gap is 36 m down, 4 s is 126 m.
 */
function intoTheGap(wait: number): RideLog {
  const rough = roughRide(53)
  const retries = new Set(rough.retries)
  let run = startRun(QUARRY)
  const log: RideLog = { inputs: [], retries: [] }
  const ride = (input: (typeof log.inputs)[number]) => {
    log.inputs.push(input)
    tick(run, QUARRY, input)
  }
  const again = () => {
    log.retries.push(log.inputs.length - 1)
    run = retry(run, QUARRY)
  }
  let k = 0
  for (; k < rough.inputs.length; k++) {
    ride(rough.inputs[k])
    if (retries.has(k)) again()
    else if (groundAt(QUARRY, run.bike.x) === null && run.bike.y < 0) break
  }
  if (groundAt(QUARRY, run.bike.x) !== null) throw new Error('seed 53 no longer falls in the gap')
  /* still riding as it falls: a bike left alone turns over and lands on its head against a wall,
     which stops the clock — measured, within 1.7 s — and that is a different ride */
  for (const end = k + wait * 60; k < end; ) ride(rough.inputs[++k])
  expect(run.bike.crashed).toBe(false)
  again()
  while (!run.finished && log.inputs.length < 60 * 120) {
    ride(scriptedRider(run.bike))
    if (run.bike.crashed) again()
  }
  return log
}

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

  /**
   * A wire written value by value, for what no packer writes: each row is one sample's numbers in
   * the header's order — flags, the gap when flags says it is odd, then x, y and the angle as
   * changes, then each wheel's travel. A valid one first, so each refusal below is about one thing.
   */
  const raw = (...rows: number[][]) => rows.map((r) => r.map(varint).join('')).join('')
  const start = [7, 0, 300, 78, 0, -12, 9]
  const sound = raw(start, [1, 45, -8, -4, -15, 11], [8, 60, 7, 21, 7, 3, -6])

  it('refuses a character from outside the alphabet anywhere, never reading round it', () => {
    expect(unpackTrialsGhost(sound, GHOST_EVERY, 63)).not.toBeNull()
    for (const k of [1, 9, sound.length - 1])
      for (const c of ['!', '=', ' ', '+', '/'])
        expect([
          k,
          c,
          unpackTrialsGhost(`${sound.slice(0, k)}${c}${sound.slice(k)}`, GHOST_EVERY, 63),
        ]).toEqual([k, c, null])
  })

  it('refuses a clock that runs backwards, even when it comes back to the right length', () => {
    /* 0, 6, 9, then a minute: sound — and 0, 6, 3, then a minute, which ends on the length too */
    expect(
      unpackTrialsGhost(
        raw(start, [7, 6, 1, 0, 0, 0, 0], [7, 3, 1, 0, 0, 0, 0], [7, 60, 1, 0, 0, 0, 0]),
        GHOST_EVERY,
        69,
      ),
    ).not.toBeNull()
    expect(
      unpackTrialsGhost(
        raw(start, [7, 6, 1, 0, 0, 0, 0], [7, -3, 1, 0, 0, 0, 0], [7, 60, 1, 0, 0, 0, 0]),
        GHOST_EVERY,
        63,
      ),
    ).toBe(null)
  })

  it('reads a run of an hour and not a frame more', () => {
    const hour = 60 * 60 * 60
    expect(
      unpackTrialsGhost(raw(start, [7, hour, 1, 0, 0, 0, 0]), GHOST_EVERY, hour),
    ).not.toBeNull()
    expect(unpackTrialsGhost(raw(start, [7, hour + 1, 1, 0, 0, 0, 0]), GHOST_EVERY, hour + 1)).toBe(
      null,
    )
  })

  it('refuses flags past what the header can mean, either way', () => {
    /* 6 is a lean back and an odd gap of 3; 12 is nothing. 0 is a lean back; -1 is nothing */
    const second = (flags: number, ...rest: number[]) =>
      unpackTrialsGhost(
        raw(start, [flags, ...rest, 45, -8, -4, -15, 11], [8, 60, 7, 21, 7, 3, -6]),
        GHOST_EVERY,
        63,
      )
    expect(second(6, 3)).not.toBeNull()
    expect(second(12, 3)).toBe(null)
    expect(second(0)).not.toBeNull()
    expect(second(-1)).toBe(null)
  })

  it("draws each friend's pose in that friend's colour, and turns its wheels as they roll", () => {
    const ghost = unpackTrialsGhost(packTrialsGhost(EVERY_FIELD), GHOST_EVERY, 61)!
    /* before the start, between samples, at a cut, between distant samples, after the finish */
    for (const f of [-5, 0, 1, 4, 5, 6, 30, 61, 600])
      expect([f, ghostAt(ghost, f, 3).colour, ghostAt(ghost, f, 14).colour]).toEqual([f, 3, 14])
    /* a wheel that rolls its own circumference along the ground (to the centimetre) has turned
       once, clockwise: the way trials.ts's own wheels turn going forward (measured on the
       scripted ride, 3 Dec 2026: every two seconds of it turned the back wheel the same way) */
    const once = Math.round(2 * Math.PI * WHEEL_R * 100)
    const roll = unpackTrialsGhost(
      packTrialsGhost([
        { frame: 0, x: 300, y: 78, a: 0, lean: 0, rear: 0, front: 0, cut: false },
        { frame: 60, x: 300 + once, y: 78, a: 0, lean: 0, rear: 0, front: 0, cut: false },
      ]),
      GHOST_EVERY,
      60,
    )!
    for (const k of ['rear', 'front'] as const)
      expect([k, ghostAt(roll, 60, 0)[k][2] - ghostAt(roll, 0, 0)[k][2]]).toEqual([
        k,
        expect.closeTo(-2 * Math.PI, 1),
      ])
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
