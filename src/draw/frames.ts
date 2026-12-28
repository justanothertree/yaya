import type { Stroke } from './strokes'

/**
 * What a frame is, away from the room that draws one: how long it stays up, which strokes are on
 * it, and what an undo step has to remember about the reel.
 *
 * ⚠️ PURE, AND ONLY TYPES COME FROM strokes.ts, so strokes.ts can import this without the two
 * going round in a circle. Every player on the site asks ticksOf the same question — the paint
 * room, minions, the park, the map maker, a profile, the visualiser and both GIFs — because five
 * of them working it out for themselves is five chances for one to hold a frame a tick too long.
 */

/** The longest a frame may stay up, in ticks of the drawing's own speed. */
export const HOLD_MOST = 24

/** How many ticks frame `f` stays up. One unless the drawing says otherwise. */
export const holdOf = (holds: Record<string, number> | undefined, f: number): number => {
  const n = holds?.[String(f)]
  return typeof n === 'number' && Number.isInteger(n) && n >= 2 && n <= HOLD_MOST ? n : 1
}

/**
 * The holds in something read from outside, or undefined when it says nothing.
 *
 * ⚠️ DROPPED, NEVER CLAMPED. A hold of 9000 is not somebody asking for a long time, it is a file
 * this site did not write — and clamping it to 24 would invent a pause nobody chose. A 1 goes too:
 * absent already means one, and keeping it would let one picture be written down two ways, which
 * is what the "is this unsaved" question is answered by comparing.
 *
 * ⚠️ AND A FRAME PAST THE LAST DRAWN ONE HAS NO HOLD. `frames` is how many there are, so the same
 * picture always packs the same way however many its reel once ran to. In a copy of your own that
 * counts the frames with only a guide layer on them, and in one anybody else reads it does not —
 * see heldFrames.
 */
export function readHolds(v: unknown, frames: number): Record<string, number> | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined
  const out: Record<string, number> = {}
  let any = false
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
    const f = Number(k)
    /* the ordinary spelling only: '03' and '3.0' are both 3 to Number and neither is a key
       anything here would ever look up */
    if (!Number.isInteger(f) || f < 0 || f >= frames || String(f) !== k) continue
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 2 || n > HOLD_MOST) continue
    out[k] = n
    any = true
  }
  return any ? out : undefined
}

/**
 * The reel written out tick by tick: which frame is up at tick n is `ticks[n % ticks.length]`.
 *
 * ⚠️ THE WHOLE MEANING OF A HOLD IS THIS ONE LINE. Frames 0, 1, 2 with frame 0 held for three
 * are [0, 0, 0, 1, 2] — the hold counts the tick the frame was already getting, so ×3 is three
 * ticks and not three more.
 *
 * ⚠️ AND IT DOES NOT SAY WHETHER A DRAWING IS ANIMATED. One frame held for three is three ticks
 * and still a still picture. Every player asks how many FRAMES there are first and only then how
 * long each is up; asking `ticks.length > 1` instead would take a minion with one drawn frame and
 * one named pose off its rig, where it breathes, and show it as a photograph of itself.
 */
export function ticksOf(frames: number[], holds?: Record<string, number>): number[] {
  const out: number[] = []
  for (const f of frames) for (let i = holdOf(holds, f); i > 0; i--) out.push(f)
  return out
}

/**
 * Baked frames, one to a tick.
 *
 * ⚠️ THE SAME CELL AGAIN, NEVER A COPY OF IT. The park pays for every canvas it bakes out of a
 * budget, and a held frame is one picture shown for longer — so a frame at ×24 costs what it cost
 * at ×1. `cells[i]` is the picture of `frames[i]`.
 */
export function spread<T>(cells: T[], frames: number[], holds?: Record<string, number>): T[] {
  const out: T[] = []
  for (let i = 0; i < cells.length; i++)
    for (let n = holdOf(holds, frames[i]); n > 0; n--) out.push(cells[i])
  return out
}

/**
 * The strokes on one frame: its own, and the ones on every frame. Null is every stroke there is.
 *
 * ⚠️ BECAUSE paintDrawing CLAMPS THE FRAME IT IS ASKED FOR. A frame is only a number on a stroke,
 * so a blank frame after three drawn ones is frame 3 of a drawing that has three — and asked for
 * it, the painter shows the third again. You would press "+ Blank frame" and be looking at the
 * frame you had just left. The room picks the strokes with this and hands them over already
 * chosen, so there is nothing left to clamp.
 */
export const onFrame = (strokes: Stroke[], frame: number | null): Stroke[] =>
  frame === null ? strokes : strokes.filter((s) => s.f === undefined || s.f === frame)

/** Which layer and which frame each number stands for, so a step can still find one that moved —
    see history.ts, which is the only thing that reads them. */
export type Ids = { rows: number[]; cells: number[] }

/** What an undo step remembers about the reel, besides the strokes themselves. */
export type Reel = {
  holds: Record<string, number>
  /** which layers are guides, by index */
  guides: number[]
  poses: Record<string, string>
  /** only stamped when a step changes the speed as well, as baking a morph does */
  fps?: number
  ids?: Ids
}

/**
 * The history with its newest step carrying the reel as it was.
 *
 * ⚠️ STAMPED ON RATHER THAN PUT IN BY EVERY CALLER. A step is made in one place from strokes,
 * names and paper, and a hold or a guide layer is none of those — so each would have needed its
 * own undo. Without this, taking out a frame and pressing Undo brought the strokes back and left
 * its name and its hold gone. A new list, because React keeps the old one.
 */
export function stampReel<S extends { reel?: Reel }>(past: S[], reel: Reel): S[] {
  if (!past.length) return past
  return [...past.slice(0, -1), { ...past[past.length - 1], reel }]
}
