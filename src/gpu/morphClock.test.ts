import { describe, expect, it } from 'vitest'
import { EASINGS } from './morph'
import {
  FPS,
  FRAMES,
  advance,
  frameLabel,
  lapOf,
  refit,
  scrubFrame,
  scrubValue,
  seek,
  settle,
  startClock,
  stepBy,
  tOf,
  type Playback,
} from './morphClock'

/** the frames shown, one per frame's worth of time */
const play = (p: Playback, frames: number, from = startClock()) => {
  const seen: number[] = []
  for (let i = 0; i < frames; i++) {
    advance(from, p, 1 / p.fps)
    seen.push(from.frame)
  }
  return seen
}

describe('playing', () => {
  it('loops round: the last frame, then the first', () => {
    expect(play({ frames: 4, fps: 10, mode: 'loop' }, 9)).toEqual([1, 2, 3, 0, 1, 2, 3, 0, 1])
  })

  it('ping-pongs back the way it came, showing neither end twice in a row', () => {
    expect(play({ frames: 4, fps: 10, mode: 'pingpong' }, 12)).toEqual([
      1, 2, 3, 2, 1, 0, 1, 2, 3, 2, 1, 0,
    ])
    expect(play({ frames: 2, fps: 10, mode: 'pingpong' }, 5)).toEqual([1, 0, 1, 0, 1])
    const long = [0, ...play({ frames: 7, fps: 12, mode: 'pingpong' }, 300)]
    for (let i = 1; i < long.length; i++) expect(long[i]).not.toBe(long[i - 1])
  })

  it('waits for a whole frame’s time, however the time is handed over', () => {
    /* a 60 Hz screen playing 12 frames a second: a frame every five screen frames */
    const c = startClock()
    const p: Playback = { frames: 24, fps: 12, mode: 'loop' }
    let moved = 0
    const at: number[] = []
    for (let i = 1; i <= 60; i++) {
      const m = advance(c, p, 1 / 60)
      moved += m
      if (m) at.push(i)
    }
    expect(moved).toBe(12)
    expect(c.frame).toBe(12)
    expect(at).toEqual([5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60])
  })

  it('steps once for every frame’s worth of time, without rounding a step away', () => {
    for (const fps of [1, 3, 7, 10, 12, 24, 30, 60]) {
      const c = startClock()
      const p: Playback = { frames: 120, fps, mode: 'loop' }
      for (let i = 0; i < 1000; i++) expect(advance(c, p, 1 / fps)).toBe(1)
      expect(c.frame).toBe(1000 % 120)
    }
  })

  it('shows every frame it owes on a slow screen, at every speed the slider offers', () => {
    /* ten seconds is ten seconds' worth of frames, at 30 Hz (the stage's own cap on a frame), 60
       and 144 — a frame dropped to rounding is a frame the filmstrip shows and the stage skipped */
    for (const hz of [30, 60, 144])
      for (let fps = FPS.min; fps <= FPS.max; fps++) {
        const c = startClock()
        const p: Playback = { frames: 120, fps, mode: 'loop' }
        let moved = 0
        for (let i = 0; i < hz * 10; i++) moved += advance(c, p, 1 / hz)
        expect(moved).toBe(10 * fps)
        expect(c.frame).toBe((10 * fps) % 120)
      }
  })

  it('moves under a lap after an hour asleep, landing where it would have been', () => {
    /* an hour at 12 a second is 43,200 frames: a whole number of 24-frame loops, so the loop is
       where it started; a 24-frame ping-pong's lap is 46, and 43,200 is 939 laps and 6 frames */
    const loop: Playback = { frames: 24, fps: 12, mode: 'loop' }
    const c = startClock()
    seek(c, loop, 5)
    const moved = advance(c, loop, 3600)
    expect(moved).toBeLessThan(lapOf(loop))
    expect(c.frame).toBe(5)
    expect(c.part).toBe(0)

    const pp: Playback = { frames: 24, fps: 12, mode: 'pingpong' }
    const d = startClock()
    expect(advance(d, pp, 3600)).toBe(6)
    expect([d.frame, d.dir]).toEqual([6, 1])
    /* and from there it plays on as normal, not paying back an hour of frames */
    expect(advance(d, pp, 1 / 12)).toBe(1)
    expect(d.frame).toBe(7)
  })

  it('shrugs off a gap no clock could ever owe, and time that is not time', () => {
    const p: Playback = { frames: 24, fps: 60, mode: 'pingpong' }
    const c = startClock()
    expect(advance(c, p, 1e12)).toBeLessThan(lapOf(p))
    expect(c.frame).toBeGreaterThanOrEqual(0)
    expect(c.frame).toBeLessThan(24)
    expect(c.part).toBeLessThan(1)
    const where = { ...c }
    for (const dt of [Infinity, NaN, -1, 0]) {
      expect(advance(c, p, dt)).toBe(0)
      expect(c).toEqual(where)
    }
  })
})

describe('frames and the slider', () => {
  it('maps the slider’s ends and middle onto the first, last and middle frames', () => {
    expect(scrubFrame(0, 24)).toBe(0)
    expect(scrubFrame(1, 24)).toBe(23)
    expect(scrubFrame(0.5, 25)).toBe(12)
    /* an even count has no middle frame; halfway rounds to the later of the two */
    expect(scrubFrame(0.5, 24)).toBe(12)
    expect(scrubFrame(-0.3, 24)).toBe(0)
    expect(scrubFrame(1.7, 24)).toBe(23)
    expect(scrubValue(0, 24)).toBe(0)
    expect(scrubValue(23, 24)).toBe(1)
    expect(scrubValue(12, 25)).toBe(0.5)
    for (let k = 0; k < 24; k++) expect(scrubFrame(scrubValue(k, 24), 24)).toBe(k)
  })

  it('names frames counting from one', () => {
    expect(frameLabel(0, 24)).toBe('frame 1 of 24')
    expect(frameLabel(23, 24)).toBe('frame 24 of 24')
  })

  it('shows A on the first frame and B on the last, whatever the easing', () => {
    for (const { id } of EASINGS) {
      expect(tOf(0, 24, id)).toBe(0)
      expect(tOf(23, 24, id)).toBe(1)
    }
    expect(tOf(12, 25, 'linear')).toBe(0.5)
    /* Overshoot's frames go past both ends — the shaders' business to cope with */
    const ts = Array.from({ length: 24 }, (_, k) => tOf(k, 24, 'overshoot'))
    expect(Math.min(...ts)).toBeLessThan(-0.05)
    expect(Math.max(...ts)).toBeGreaterThan(1.05)
  })

  it('steps by hand round the end to the other end', () => {
    const p: Playback = { frames: 5, fps: 12, mode: 'loop' }
    const c = startClock()
    stepBy(c, p, -1)
    expect(c.frame).toBe(4)
    stepBy(c, p, 1)
    expect(c.frame).toBe(0)
    stepBy(c, p, 1)
    expect(c.frame).toBe(1)
  })

  it('sets off back the way it came from the last frame of a ping-pong', () => {
    const p: Playback = { frames: 5, fps: 10, mode: 'pingpong' }
    const c = startClock()
    seek(c, p, 4)
    expect(play(p, 5, c)).toEqual([3, 2, 1, 0, 1])
    seek(c, p, 2)
    expect(play(p, 3, c)).toEqual([3, 4, 3])
  })

  it('keeps its place in the morph when the frame count changes', () => {
    const from: Playback = { frames: 25, fps: 12, mode: 'loop' }
    const c = startClock()
    seek(c, from, 12) // halfway
    refit(c, from, { ...from, frames: 13 })
    expect(c.frame).toBe(6) // still halfway
    seek(c, from, 24)
    refit(c, from, { ...from, frames: 2 })
    expect(c.frame).toBe(1) // still the last
  })

  it('keeps going back on a ping-pong when the count changes on the way back', () => {
    const from: Playback = { frames: 9, fps: 12, mode: 'pingpong' }
    const c = startClock()
    play(from, 11, c) // out to 8, back to 5
    expect([c.frame, c.dir]).toEqual([5, -1])
    refit(c, from, { ...from, frames: 17 })
    expect([c.frame, c.dir]).toEqual([10, -1])
    expect(play({ ...from, frames: 17 }, 2, c)).toEqual([9, 8])
  })

  it('settles the controls on whole numbers inside their ranges', () => {
    expect(settle({ frames: 1, fps: 0, mode: 'loop' })).toEqual({ frames: 2, fps: 1, mode: 'loop' })
    expect(settle({ frames: 500, fps: 99, mode: 'pingpong' })).toEqual({
      frames: 120,
      fps: 60,
      mode: 'pingpong',
    })
    expect(settle({ frames: 23.6, fps: NaN, mode: 'loop' })).toEqual({
      frames: 24,
      fps: FPS.start,
      mode: 'loop',
    })
    expect([FRAMES.start, FPS.start]).toEqual([24, 12])
  })
})
