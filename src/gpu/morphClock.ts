/**
 * The morph's playhead: which frame is showing, and when the next one comes. Pure — no timers and
 * no clock of its own; whoever runs the animation hands it the seconds that passed — so
 * morphClock.test.ts can write a whole playback out frame by frame.
 *
 * ⚠️ IT MOVES IN WHOLE FRAMES. Every frame is a step from one keyframe to the next and a point in
 * it (`tAt`), so what plays is exactly the filmstrip, one thumbnail after another, and a paused
 * morph always rests on a frame the strip can show — never somewhere between two of them.
 *
 * ⚠️ AND IT HAS NO TIMER BECAUSE IT CANNOT ASSUME A GPU. The stage's own loop caps a frame at
 * 1/30 s, but the playhead also runs where there is no WebGPU at all — the filmstrip still plays —
 * on whatever loop the demo keeps, so the bound on a long gap belongs here, not in a caller.
 */
import { ease, type Easing } from './morph'

export type Mode = 'loop' | 'pingpong'
export type Playback = {
  /** how many drawings the morph passes through, A first: 2 to MAX_KEYS */
  keys: number
  /** frames in each STEP from one drawing to the next, both drawings included — so a step's last
   *  frame is the next step's first, and the whole morph has `totalFrames` of them */
  frames: number
  /** frames per second */
  fps: number
  /** round again from the start, or back the way it came */
  mode: Mode
}

export const FRAMES = { min: 2, max: 120, start: 24 } as const
export const FPS = { min: 1, max: 60, start: 12 } as const
/** drawings in a morph: it opens with two, and eight is the most */
export const KEYS = { min: 2, max: 8, start: 2 } as const
export const MAX_KEYS = KEYS.max

/** a playback with whole numbers inside the ranges the controls offer */
export function settle(p: Playback): Playback {
  const fit = (v: number, r: { min: number; max: number; start: number }) =>
    Number.isFinite(v) ? Math.max(r.min, Math.min(r.max, Math.round(v))) : r.start
  return {
    keys: fit(p.keys, KEYS),
    frames: fit(p.frames, FRAMES),
    fps: fit(p.fps, FPS),
    mode: p.mode,
  }
}

type Shape = Pick<Playback, 'keys' | 'frames'>

/**
 * Frames in the whole morph: K − 1 steps of F frames, each step's last frame being the next one's
 * first, so (K − 1)(F − 1) + 1. Eight drawings at 120 frames a step is 834.
 */
export const totalFrames = (p: Shape) => (p.keys - 1) * (p.frames - 1) + 1

/** the letter a keyframe goes by, counted from A */
export const keyLetter = (i: number) => String.fromCharCode(65 + i)

/**
 * Which step frame k is in, and how far through it (0 to 1, not yet eased).
 *
 * ⚠️ WORKED IN WHOLE FRAMES, SO A KEYFRAME IS EXACT BY CONSTRUCTION. Keyframe j is frame j(F − 1),
 * and the part of a step is what is left of k after the whole steps, over F − 1: on a keyframe
 * that is 0 over something, not a hair either side. (The same sum done as a share of the whole
 * morph also lands exactly for every count the controls offer — measured, 22 Dec 2026 — but by
 * the luck of small divisors.) A keyframe between two steps belongs to
 * the step it STARTS (t = 0), and the very last frame to the last step's end (t = 1): either way it
 * is that drawing whole, and an easing that swings past an end (Overshoot) swings inside a step,
 * never across the frame where the next one begins.
 */
export function placeAt(k: number, p: Shape): { step: number; x: number } {
  const per = p.frames - 1
  const f = Math.max(0, Math.min(totalFrames(p) - 1, Math.round(k)))
  const step = Math.min(p.keys - 2, Math.floor(f / per))
  return { step, x: (f - step * per) / per }
}

/** frame k's step and its t, eased within that step: every step eases from one drawing to the
 *  next, so every keyframe is held exactly, whatever the curve */
export function tAt(k: number, p: Shape, easing: Easing): { step: number; t: number } {
  const { step, x } = placeAt(k, p)
  return { step, t: ease(easing, x) }
}

/** where frame k is, for people: the drawing it shows whole ("B"), or the step it is in ("B → C") */
export function stepLabel(k: number, p: Shape): string {
  const { step, x } = placeAt(k, p)
  if (x === 0) return keyLetter(step)
  if (x === 1) return keyLetter(step + 1)
  return `${keyLetter(step)} → ${keyLetter(step + 1)}`
}

/**
 * Where the playhead is. `dir` is -1 while a ping-pong is on its way back and 1 otherwise; at
 * either end the two are the same place on the ring, so there it makes no difference. `part` is
 * how much of the next frame's time has already passed, from 0 to 1 — in frames rather than
 * seconds, so a change of speed keeps it in proportion and the frames a gap owes are one sum.
 * ⚠️ MUTABLE, because `advance` runs every animation frame and nothing per frame should leave
 * garbage behind; everything that changes it is in this file.
 */
export type Clock = { frame: number; dir: 1 | -1; part: number }

export const startClock = (): Clock => ({ frame: 0, dir: 1, part: 0 })

/** steps before it is back where it started, facing the same way */
export const lapOf = (p: Playback) =>
  p.mode === 'loop' ? totalFrames(p) : 2 * (totalFrames(p) - 1)

/**
 * A ping-pong of F frames as a ring of 2(F − 1) places: 0 up to F − 1 on the way out, then F − 2
 * down to 1 on the way back. Each end appears once in the ring, which is why it is never shown
 * twice running; the loop is the ring 0 to F − 1 with no way back.
 */
function placeOf(c: Clock, p: Playback): number {
  if (p.mode === 'loop' || c.dir === 1) return c.frame
  return (lapOf(p) - c.frame) % lapOf(p)
}
function goTo(c: Clock, p: Playback, place: number) {
  const f = totalFrames(p)
  if (p.mode === 'loop') {
    c.frame = place
    c.dir = 1
    return
  }
  c.frame = place < f ? place : lapOf(p) - place
  c.dir = place < f - 1 ? 1 : -1
}

/**
 * A millionth of a frame of slack. ⚠️ WITHOUT IT A SLOW SCREEN DROPS FRAMES: thirty steps of 1/30 s
 * at 1 frame a second add up to a hair under 1, so ten seconds showed nine frames. Measured 22 Dec
 * 2026: over ten seconds, 291 of the 660 pairings of eleven common refresh rates with 1 to 60 fps
 * lost frames that way.
 */
const SLACK = 1e-6

/**
 * Let `dt` seconds pass. Returns how many frames the playhead moved — 0 if the picture is the same,
 * so a caller knows whether to draw.
 *
 * ⚠️ A HUGE dt MOVES LESS THAN ONE LAP, IN ONE SUM, AND NEVER LOOPS. A tab that slept for an hour
 * hands over 3,600 seconds; stepping through those a frame at a time is 43,200 trips round a loop
 * to arrive somewhere a remainder gets to at once. Whole laps change nothing, so only what is
 * left after them moves — less than one lap — and the playhead lands where it would have been had
 * it played all along, owing nothing afterwards but the part of a frame it was already into.
 */
export function advance(c: Clock, p: Playback, dt: number): number {
  const lap = lapOf(p)
  if (!(dt > 0) || lap < 2) return 0
  const owed = c.part + dt * p.fps
  if (!Number.isFinite(owed)) return 0
  const whole = Math.floor(owed + SLACK)
  c.part = Math.max(0, owed - whole)
  const moved = whole % lap
  if (moved) goTo(c, p, (placeOf(c, p) + moved) % lap)
  return moved
}

/**
 * Put the playhead on frame k (rounded, kept in range), ready to play on from there — forwards,
 * which on the last frame of a ping-pong is the way back: that end is one place on the ring.
 */
export function seek(c: Clock, p: Playback, k: number) {
  c.frame = Math.max(0, Math.min(totalFrames(p) - 1, Math.round(k)))
  c.dir = 1
  c.part = 0
}

/** a frame on or back by hand — round the end to the other end, as a loop of frames does */
export function stepBy(c: Clock, p: Playback, delta: number) {
  const n = totalFrames(p)
  seek(c, p, (((c.frame + delta) % n) + n) % n)
}

/**
 * The playback changed (frames, speed, mode or how many drawings): keep the playhead at the same
 * point of the morph. ⚠️ MEASURED IN STEPS, NOT AS A SHARE OF THE WHOLE: frame 12 of a 25-frame
 * step is half a step in, so with 13 frames a step it becomes frame 6 — the picture hardly moves,
 * where keeping the number 12 would jump a whole step. And a drawing added at the end leaves every
 * frame before it where it was, where a share of the whole would slide the picture back towards A.
 * A place past the new end (the last drawing taken away) is the new end.
 */
export function refit(c: Clock, from: Playback, to: Playback) {
  const steps = from.frames > 1 ? c.frame / (from.frames - 1) : 0
  const dir = c.dir
  seek(c, to, steps * (to.frames - 1))
  /* on its way back it stays on its way back, unless that has brought it to the start */
  if (to.mode === 'pingpong' && dir === -1 && c.frame > 0) c.dir = -1
}

/** the slider's value (0 to 1) for frame k of the whole morph's `frames`, and the frame for a
 *  value — the nearest one */
export const scrubValue = (k: number, frames: number) => k / (frames - 1)
export const scrubFrame = (v: number, frames: number) =>
  Math.round(Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0)) * (frames - 1))

/** counted from one, for people: "frame 1 of 24" is the first and "frame 24 of 24" the last */
export const frameLabel = (k: number, frames: number) => `frame ${k + 1} of ${frames}`
